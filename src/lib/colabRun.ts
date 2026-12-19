import type { Sample } from '../types';
import { db } from '../storage/db';
import { importColabFiles } from './colabImport';
import { JOB_FILE, SILENT_LIMIT_MS, filledStems, jobBody, jobLine, parseJob, placeholderNames } from './colabJob';
import { childrenOf, createFile, download, driveLinked } from './drive';
import { pickFile } from './samples';
import { tuneName } from './stemNames';
import { uploadTuneSource } from './stems';
import { errorText, setState, toast } from './store';
import { sampleData } from './sync';

// "Mit Colab trennen" (Library → Stems): the app uploads the tune and prepares the job, the user starts the SampleVX notebook in Colab
// once (Strg+F9, allow Drive), the app follows the job file and imports the stems when Colab is done. See colabJob.ts for why every
// file Colab writes is made by the app first.

interface StoredJob {
  tune: string;
  folderId: string;
  jobId: string;
  startedAt: number;
}

const POLL_MS = 10_000;
let job: StoredJob | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let lastText = '';
let lastChange = 0;
let busy = false;

const show = (line: string, ready = true, failed = false) => job && setState({ colabJob: { tune: job.tune, line, ready, failed } });

function stopTimer() {
  if (timer) clearTimeout(timer);
  timer = null;
}

async function forget() {
  stopTimer();
  job = null;
  lastText = '';
  await db.setKv('colabJob', null).catch(() => undefined);
}

/** Uploads the tune, makes the job file and one empty file per stem, then waits for Colab. */
export async function startColabJob(file: { name: string; data?: ArrayBuffer; driveId?: string }): Promise<void> {
  if (job) {
    toast('Es läuft schon ein Colab-Auftrag. Erst abbrechen oder fertig werden lassen.');
    return;
  }
  if (!(await driveLinked())) throw new Error('Für Colab braucht die App Google Drive: bitte in den Einstellungen verbinden.');
  const tune = tuneName(file.name);
  setState({ colabJob: { tune, line: `„${tune}“ wird nach Google Drive geladen …`, ready: false } });
  try {
    const { tuneDir } = await uploadTuneSource(file, tune);
    for (const name of placeholderNames(tune)) {
      await createFile({ name, parents: [tuneDir.id], appProperties: { loopvx: 'colab-out' } }, new Uint8Array(0), 'audio/wav');
    }
    const enc = new TextEncoder();
    const jobFile = await createFile({ name: JOB_FILE, parents: [tuneDir.id], appProperties: { loopvx: 'colab-job' } }, enc.encode(jobBody(tune, file.name)), 'application/json');
    job = { tune, folderId: tuneDir.id, jobId: jobFile.id, startedAt: Date.now() };
    await db.setKv('colabJob', job);
    lastText = '';
    lastChange = Date.now();
    show(jobLine({ status: 'waiting' }));
    schedule(POLL_MS);
  } catch (e) {
    setState({ colabJob: null });
    throw e;
  }
}

/** The tap on "Tune vom Gerät": the picker inside the gesture, then the upload. */
export async function startColabFromDevice(): Promise<void> {
  try {
    const picked = await pickFile(['audio/*', '.mp3', '.wav', '.aif', '.aiff', '.flac', '.m4a']);
    if (picked) await startColabJob(picked);
  } catch (e) {
    toast(errorText(e), 'error');
  }
}

/** A tune of the Library: a Drive tune is copied inside Drive, any other is read from this device. */
export async function startColabFromLibrary(sample: Sample): Promise<void> {
  try {
    if (sample.driveId) return await startColabJob({ name: sample.name, driveId: sample.driveId });
    await startColabJob({ name: sample.name, data: await sampleData(sample) });
  } catch (e) {
    toast(errorText(e), 'error');
  }
}

function schedule(ms: number) {
  stopTimer();
  timer = setTimeout(() => void pollColabJob(), ms);
}

/** One look at the job file. Exported for tests and for "Jetzt prüfen". */
export async function pollColabJob(now = Date.now()): Promise<void> {
  if (!job || busy) return;
  busy = true;
  try {
    const text = new TextDecoder().decode(new Uint8Array(await download(job.jobId)));
    if (text !== lastText) {
      lastText = text;
      lastChange = now;
    }
    const state = parseJob(text);
    if (state.status === 'error') {
      show(jobLine(state), true, true);
      await forget();
      return;
    }
    if (state.status === 'done') {
      show(jobLine(state));
      await finish();
      return;
    }
    if (now - lastChange > SILENT_LIMIT_MS) {
      show('Keine Rückmeldung von Colab. Läuft das Notebook? Sonst die Stems unten mit „Colab-Stems importieren“ holen.', true, true);
      await forget();
      return;
    }
    show(jobLine(state));
    schedule(POLL_MS);
  } catch (e) {
    // A network hiccup: try again later, the job stays.
    show(`Colab-Status nicht lesbar (${errorText(e)}), neuer Versuch …`);
    schedule(POLL_MS * 3);
  } finally {
    busy = false;
  }
}

async function finish() {
  if (!job) return;
  const { tune, folderId } = job;
  const files = await childrenOf(folderId);
  const filled = filledStems(files, tune);
  if (!filled.length) {
    show('Colab ist fertig, aber die App sieht die Stems nicht. Bitte unten mit „Colab-Stems importieren“ aus LOOPVX/Stems Export holen.', true, true);
    await forget();
    return;
  }
  const picked = filled.map((f) => {
    const id = files.find((x) => x.name === f.name)?.id ?? '';
    return { name: f.name, read: () => download(id) };
  });
  try {
    await importColabFiles(picked, tune);
    setState({ colabJob: null });
  } catch (e) {
    show(`Import fehlgeschlagen: ${errorText(e)}`, true, true);
  } finally {
    setState({ stemStatus: null });
    await forget();
  }
}

/** Stops waiting (the files stay in Drive; Colab may still finish them, they can then be imported by hand). */
export async function cancelColabJob(): Promise<void> {
  await forget();
  setState({ colabJob: null });
}

/** Closes a finished or failed status line. */
export function dismissColabJob() {
  if (!job) setState({ colabJob: null });
}

/** After a restart (iPhone locked, tab reloaded): follow a job that was still open. */
export async function resumeColabJob(): Promise<void> {
  if (job) return;
  const stored = await db.getKv<StoredJob | null>('colabJob').catch(() => null);
  if (!stored || typeof stored.jobId !== 'string' || typeof stored.folderId !== 'string' || typeof stored.tune !== 'string') return;
  job = stored;
  lastText = '';
  lastChange = Date.now();
  show(jobLine({ status: 'waiting' }));
  void pollColabJob();
}

/** Test helper. */
export function _resetColabRun() {
  stopTimer();
  job = null;
  lastText = '';
  busy = false;
}

