// "Mit Colab trennen": the app puts the tune into LOOPVX/Stems Export/<tune> together with a job file and an empty file for every
// stem the SampleVX notebook makes. The notebook (scripts/colab/samplevx_stems.ipynb) finds the waiting job, writes its progress into
// the job file and the stems into those empty files, overwriting them in place. With the drive.file scope the app can only read files
// it created itself, so Colab must never make new files for the app to read. Pure, tested.

export const JOB_FILE = '_samplevx_job.json';

/** What the notebook writes: the four htdemucs stems and the six parts of the MDX23C DrumSep model (names as in colabStems.ts). */
export const COLAB_OUT_STEMS = ['Drums', 'Bass', 'Synth + FX', 'Vocal', 'Kick', 'Snare', 'Toms', 'HiHats', 'Ride', 'Crash'];

export const placeholderName = (tune: string, stem: string) => `${tune} - ${stem}.wav`;

export const placeholderNames = (tune: string) => COLAB_OUT_STEMS.map((stem) => placeholderName(tune, stem));

export type JobStatus = 'waiting' | 'running' | 'done' | 'error';

export interface ColabJob {
  status: JobStatus;
  tune?: string;
  source?: string;
  step?: string;
  pct?: number;
  stems?: string[];
  message?: string;
  updated?: number;
}

/** The job file the app writes first. */
export function jobBody(tune: string, source: string, now = Date.now()): string {
  return JSON.stringify({ v: 1, status: 'waiting', tune, source, created: now });
}

const STATUSES: JobStatus[] = ['waiting', 'running', 'done', 'error'];

/** The job file as the notebook left it. Anything unreadable (an empty or half-written file) reads as still waiting. */
export function parseJob(text: string): ColabJob {
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    const status = STATUSES.includes(raw.status as JobStatus) ? (raw.status as JobStatus) : 'waiting';
    const job: ColabJob = { status };
    if (typeof raw.tune === 'string') job.tune = raw.tune;
    if (typeof raw.source === 'string') job.source = raw.source;
    if (typeof raw.step === 'string') job.step = raw.step.slice(0, 80);
    if (typeof raw.pct === 'number' && Number.isFinite(raw.pct)) job.pct = Math.max(0, Math.min(100, Math.round(raw.pct)));
    if (Array.isArray(raw.stems)) job.stems = raw.stems.filter((x): x is string => typeof x === 'string');
    if (typeof raw.message === 'string') job.message = raw.message.slice(0, 300);
    if (typeof raw.updated === 'number') job.updated = raw.updated;
    return job;
  } catch {
    return { status: 'waiting' };
  }
}

/** One German line for the status in the Library. */
export function jobLine(job: ColabJob): string {
  if (job.status === 'waiting') return 'Warte auf Colab: dort „Alle ausführen“ (Strg+F9) drücken und Google Drive erlauben.';
  if (job.status === 'error') return `Colab meldet einen Fehler: ${job.message || 'unbekannt'}`;
  if (job.status === 'done') return 'Colab ist fertig, Stems werden geladen …';
  const pct = job.pct !== undefined ? ` ${job.pct} %` : '';
  return `Colab: ${job.step || 'arbeitet'}${pct}`;
}

/** Waiting stops after this long without a change of the job file. */
export const SILENT_LIMIT_MS = 45 * 60 * 1000;

/** Which placeholders now hold a stem (a WAV header alone is 44 bytes). */
export function filledStems(files: { name: string; size?: number | string }[], tune: string): { name: string; stem: string }[] {
  const out: { name: string; stem: string }[] = [];
  for (const stem of COLAB_OUT_STEMS) {
    const f = files.find((x) => x.name === placeholderName(tune, stem));
    if (f && Number(f.size ?? 0) > 44) out.push({ name: f.name, stem });
  }
  return out;
}
