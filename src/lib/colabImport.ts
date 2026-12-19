import { unzipSync } from 'fflate';
import type { Sample } from '../types';
import { colabCategory, colabImportText, colabTuneName, planColabImport } from './colabStems';
import { drumPartLabel } from './referenceArrange';
import { uid } from './project';
import { deleteSample, pickFiles, storeSampleAudio } from './samples';
import { stemFolder } from './stemNames';
import { oneTempo } from './stems';
import { errorText, getState, removeSamples, setSamples, setState, toast } from './store';

// Library → Stems → "Colab-Stems importieren": the ZIP of Karl's Colab notebook (main_stems/drums.wav …, granular_drums/drums_(Kick)_….wav)
// or the WAVs themselves (on the iPhone through Files → Drive, folder "<song> + seperation") become the stems of one tune in
// "Stems Export/<tune>". The rebuild then finds the drum parts there and does not split the drums itself.

/** The SampleVX notebook (scripts/colab/samplevx_stems.ipynb) opened in Colab; it stores into LOOPVX/Stems Export/<tune>. */
export const COLAB_NOTEBOOK_URL = 'https://colab.research.google.com/github/xcharlyw/samplevx/blob/main/scripts/colab/samplevx_stems.ipynb';

interface Source {
  path: string;
  read: () => Promise<ArrayBuffer>;
}

/** The audio files inside a ZIP, each read on demand (only the ZIP and one stem in memory at a time). */
export function zipSources(zip: Uint8Array): Source[] {
  const names: string[] = [];
  unzipSync(zip, {
    filter: (f) => {
      if (!f.name.endsWith('/')) names.push(f.name);
      return false;
    },
  });
  return names.map((name) => ({
    path: name,
    read: async () => {
      const out = unzipSync(zip, { filter: (f) => f.name === name })[name];
      return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
    },
  }));
}

/** Imports picked files (or ZIPs) as one tune's stems. Returns the stored samples. */
export async function importColabFiles(picked: { name: string; read: () => Promise<ArrayBuffer> }[], typedName: string): Promise<Sample[]> {
  const sources: Source[] = [];
  for (const p of picked) {
    if (/\.zip$/i.test(p.name)) sources.push(...zipSources(new Uint8Array(await p.read())));
    else sources.push({ path: p.name, read: p.read });
  }
  const tune = colabTuneName(picked.map((p) => p.name), typedName);
  const plan = planColabImport(sources, tune);
  if (!plan.files.length) throw new Error('Keine Stems erkannt. Wähle die ZIP aus deinem Colab-Notebook oder WAVs wie drums.wav, bass.wav, drums_(Kick)_….wav.');
  const folder = stemFolder(tune);
  // A second import of the same tune replaces the earlier one.
  const old = getState().samples.filter((s) => s.folder === folder && s.id.startsWith('colab:'));
  if (old.length) await removeSamples(old, deleteSample);
  const added: Sample[] = [];
  for (const f of plan.files) {
    setState({ stemStatus: `Importiere ${f.stem} …` });
    const data = await f.entry.read();
    const ext = f.name.split('.').pop() ?? 'wav';
    const sample = await storeSampleAudio({ id: `colab:${uid()}`, name: f.name, folder, category: colabCategory(f.stem), size: data.byteLength, addedAt: Date.now() }, data, ext);
    added.push(sample);
    setSamples([...getState().samples.filter((x) => x.id !== sample.id), sample]);
  }
  setState({ stemStatus: 'Tempo messen …' });
  await oneTempo(added);
  const bpm = getState().samples.find((s) => s.id === added[0].id)?.bpm;
  const parts = added.filter((s) => drumPartLabel(s.name)).length;
  setState({ libraryJump: folder });
  toast(colabImportText(tune, added.length, bpm, parts, plan));
  return added;
}

/** The whole flow from the tap: pick (inside the gesture), import, show the folder. */
export async function importColabStems(typedName: string): Promise<void> {
  if (getState().stemStatus) {
    toast('Es läuft schon eine Stem-Trennung oder ein Import.');
    return;
  }
  try {
    const picked = await pickFiles('*/*');
    if (!picked.length) return;
    setState({ stemStatus: 'Dateien lesen …' });
    await importColabFiles(picked, typedName);
  } catch (e) {
    toast(errorText(e), 'error');
  } finally {
    setState({ stemStatus: null });
  }
}
