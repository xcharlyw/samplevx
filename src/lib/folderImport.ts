import { dupKey } from './duplicates';
import { deviceFileKind } from './deviceFiles';

// Importing a whole folder with all its sub-folders (pure, tested). The browser gives every file a relative path
// ("Pack/Kicks/Rumble/Kick 1.wav"); the library folder keeps that structure ("Pack/Kicks/Rumble"). Audio only: MIDI and other
// files are counted, not imported. A file whose name and size the library (or an earlier file of the same folder) already has is a duplicate.

export interface FolderFile {
  /** Path relative to the picked folder's parent, "/" separated, including the file name. */
  path: string;
  size: number;
  mime?: string;
}

export interface FolderPlan<T extends FolderFile> {
  /** Audio files to import, with the library folder each belongs in. */
  items: { file: T; name: string; folder: string }[];
  dupes: T[];
  /** Non-audio files (MIDI, text, images …). */
  skipped: number;
}

const clean = (p: string) => p.replace(/\\/g, '/').split('/').map((s) => s.trim()).filter((s) => s && s !== '.' && s !== '..');

/** File name and library folder of a relative path; a file without a folder goes to `fallback`. */
export function splitPath(path: string, fallback = 'Uploads'): { name: string; folder: string } {
  const parts = clean(path);
  const name = parts.pop() ?? '';
  return { name, folder: parts.length ? parts.join('/') : fallback };
}

export function planFolderImport<T extends FolderFile>(files: T[], have: { name: string; size?: number }[]): FolderPlan<T> {
  const seen = new Set<string>();
  for (const s of have) {
    const k = dupKey(s.name, s.size);
    if (k) seen.add(k);
  }
  const plan: FolderPlan<T> = { items: [], dupes: [], skipped: 0 };
  for (const file of files) {
    const { name, folder } = splitPath(file.path);
    if (!name || name.startsWith('.') || deviceFileKind(name, file.mime) !== 'audio') {
      // Hidden files (".DS_Store", "._Kick.wav" resource forks) are no samples, not even "skipped" ones worth naming.
      if (name && !name.startsWith('.')) plan.skipped++;
      continue;
    }
    const k = dupKey(name, file.size);
    if (k && seen.has(k)) {
      plan.dupes.push(file);
      continue;
    }
    if (k) seen.add(k);
    plan.items.push({ file, name, folder });
  }
  return plan;
}

/** One-line result for the toast. */
export function folderImportText(added: number, dupes: number, skipped: number): string {
  const parts = [`${added} Sample(s) importiert`];
  if (dupes) parts.push(`${dupes} Duplikat(e) übersprungen`);
  if (skipped) parts.push(`${skipped} andere Datei(en) ignoriert`);
  return parts.join(' · ');
}

export const progressText = (done: number, total: number) => `Ordner-Import: ${done} von ${total}`;
