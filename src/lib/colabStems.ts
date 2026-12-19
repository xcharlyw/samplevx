// Stems and drum parts made outside the app (Karl's Colab notebook: Demucs htdemucs for the stems, then audio-separator with the
// MDX23C DrumSep model for the drums) brought into the library under the app's own stem names, so the rebuild ("Aufbau nachbauen")
// takes the drum parts instead of running its own split. Pure, tested.

/** Main stems of Demucs ("drums.wav", "other.wav" …) under the names the app's stem separation gives. */
const DEMUCS: Record<string, string> = { drums: 'Drums', bass: 'Bass', other: 'Synth + FX', vocals: 'Vocal', piano: 'Keys', guitar: 'Gitarre' };

/** The stem names audio-separator puts in brackets ("drums_(Kick)_MDX23C-DrumSep-aufr33-jarredou.wav"). */
const PARTS: [RegExp, string][] = [
  [/^kick$/, 'Kick'],
  [/^snare$/, 'Snare'],
  [/^toms?$/, 'Toms'],
  [/^(hh|hi[\s_-]?hats?|hats?)$/, 'HiHats'],
  [/^ride$/, 'Ride'],
  [/^crash$/, 'Crash'],
  [/^(cymbals?|overheads?)$/, 'Becken'],
  [/^(clap|claps)$/, 'Clap'],
  [/^perc(ussion)?$/, 'Perc'],
];

/** Every stem the app's names know, in the order the rebuild shows them. */
export const COLAB_STEMS = ['Drums', 'Kick', 'Snare', 'Clap', 'Toms', 'HiHats', 'Ride', 'Crash', 'Becken', 'Perc', 'Bass', 'Synth + FX', 'Keys', 'Gitarre', 'Vocal'];

const AUDIO = /\.(wav|wave|flac|mp3|m4a|aif|aiff|ogg)$/i;

const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** Which stem a file of the notebook is, or undefined for anything else. */
export function colabStemOf(path: string): string | undefined {
  const file = baseName(path);
  if (!AUDIO.test(file)) return undefined;
  const stem = file.replace(/\.[a-z0-9]{2,5}$/i, '');
  // Already named like the app's stems ("<tune> - Kick").
  const named = / - ([^-]+)$/.exec(stem)?.[1]?.trim();
  if (named) {
    const hit = COLAB_STEMS.find((s) => s.toLowerCase() === named.toLowerCase());
    if (hit) return hit;
  }
  const bracket = /\(([^()]+)\)/.exec(stem)?.[1]?.trim().toLowerCase();
  if (bracket) return PARTS.find(([re]) => re.test(bracket))?.[1];
  return DEMUCS[stem.trim().toLowerCase()];
}

const GENERIC = /^(uploaded[_ ]mix|mix|track|song|audio|stems?|export|separated|htdemucs|main[_ ]stems|granular[_ ]drum(s|[_ ]parts)?)$/i;

/** The tune's name from what was typed, else from the ZIP or folder name; Karl's notebook always says "uploaded_mix", so that gives none. */
export function colabTuneName(sources: string[], typed: string, now = new Date()): string {
  const clean = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (clean(typed)) return clean(typed);
  // Files the SampleVX notebook stored are already named "<Tune> - <Stem>.wav" (the iPhone picker gives no folder name).
  const named = sources.filter((src) => AUDIO.test(src)).map((src) => {
    const stem = baseName(src).replace(/\.[a-z0-9]{2,5}$/i, '');
    const at = stem.lastIndexOf(' - ');
    return at > 0 && colabStemOf(src) ? clean(stem.slice(0, at)) : '';
  });
  if (named.length && named[0] && named.every((n) => n === named[0])) return named[0];
  for (const src of sources) {
    // A loose stem ("drums.wav") names no tune; a ZIP or folder may.
    if (AUDIO.test(src)) continue;
    const name = clean(baseName(src).replace(/\.zip$/i, '').replace(/_all_stems$/i, '').replace(/_export$/i, '').replace(/\s*\+\s*sep[ae]ration$/i, ''));
    if (name && !GENERIC.test(name)) return name;
  }
  const two = (n: number) => String(n).padStart(2, '0');
  return `Colab-Import ${two(now.getDate())}.${two(now.getMonth() + 1)}. ${two(now.getHours())}:${two(now.getMinutes())}`;
}

export interface ColabEntry {
  /** Path inside the ZIP or the picked file's name. */
  path: string;
}

export interface ColabPlan<T extends ColabEntry> {
  files: { entry: T; stem: string; name: string }[];
  /** A second file of a stem already taken. */
  doubles: string[];
  /** Files that are no stem (not audio, or a name the notebook does not give). */
  skipped: string[];
}

/** One file per stem, named "<tune> - <Stem>.<ext>" so the stem and drum part readers know it; folders in a ZIP are ignored. */
export function planColabImport<T extends ColabEntry>(entries: T[], tune: string): ColabPlan<T> {
  const plan: ColabPlan<T> = { files: [], doubles: [], skipped: [] };
  const taken = new Set<string>();
  for (const entry of entries) {
    const file = baseName(entry.path);
    if (!file || entry.path.endsWith('/') || file.startsWith('.') || entry.path.includes('__MACOSX')) continue;
    const stem = colabStemOf(entry.path);
    if (!stem) {
      plan.skipped.push(file);
      continue;
    }
    if (taken.has(stem)) {
      plan.doubles.push(file);
      continue;
    }
    taken.add(stem);
    const ext = (/\.([a-z0-9]{2,5})$/i.exec(file)?.[1] ?? 'wav').toLowerCase();
    plan.files.push({ entry, stem, name: `${tune} - ${stem}.${ext}` });
  }
  plan.files.sort((a, b) => COLAB_STEMS.indexOf(a.stem) - COLAB_STEMS.indexOf(b.stem));
  return plan;
}

/** The library category a stem goes in: the drums and the kick to the kick tracks, the other drum parts to the tops. */
export function colabCategory(stem: string): 'kick' | 'top' | 'synth' | 'vocal' {
  if (stem === 'Drums' || stem === 'Kick' || stem === 'Bass') return 'kick';
  if (stem === 'Vocal') return 'vocal';
  if (stem === 'Synth + FX' || stem === 'Keys' || stem === 'Gitarre') return 'synth';
  return 'top';
}

/** The one-line result for the toast. */
export function colabImportText(tune: string, count: number, bpm: number | undefined, parts: number, plan: { doubles: string[]; skipped: string[] }): string {
  const tempo = bpm ? ` (${Math.round(bpm * 100) / 100} BPM)` : ' (Tempo nicht erkannt: bitte bei einem Stem eintragen)';
  const use = parts ? ' Arrangement → „Aufbau nachbauen“ nimmt jetzt die Drum-Teile aus Colab.' : '';
  const extra = [plan.doubles.length ? `doppelt übersprungen: ${plan.doubles.join(', ')}` : '', plan.skipped.length ? `kein Stem: ${plan.skipped.slice(0, 4).join(', ')}${plan.skipped.length > 4 ? ' …' : ''}` : '']
    .filter(Boolean)
    .join('; ');
  return `${count} Stems von „${tune}“ importiert${tempo}.${use}${extra ? ` (${extra})` : ''}`;
}
