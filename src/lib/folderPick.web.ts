// Web: pick a folder (hidden <input webkitdirectory>) or read a dropped one, always with every sub-folder.

export interface PickedFile {
  file: File;
  /** Relative path including the file name, "/" separated. */
  path: string;
}

export const canPickFolder = true;

export function pickFolder(): Promise<PickedFile[] | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    (input as HTMLInputElement & { webkitdirectory: boolean }).webkitdirectory = true;
    input.style.display = 'none';
    input.onchange = () => {
      const files = [...(input.files ?? [])].map((file) => ({ file, path: file.webkitRelativePath || file.name }));
      input.remove();
      resolve(files.length ? files : null);
    };
    input.addEventListener('cancel', () => {
      input.remove();
      resolve(null);
    });
    document.body.appendChild(input);
    input.click();
  });
}

interface Entry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
  file?: (ok: (f: File) => void, err: (e: unknown) => void) => void;
  createReader?: () => { readEntries: (ok: (e: Entry[]) => void, err: (e: unknown) => void) => void };
}

async function walk(entry: Entry, base: string, out: PickedFile[]): Promise<void> {
  const path = base ? `${base}/${entry.name}` : entry.name;
  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((ok, err) => entry.file!(ok, err));
    out.push({ file, path });
  } else if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    // readEntries returns at most ~100 entries per call: read until it answers empty.
    for (;;) {
      const batch = await new Promise<Entry[]>((ok, err) => reader.readEntries(ok, err));
      if (!batch.length) break;
      for (const child of batch) await walk(child, path, out);
    }
  }
}

/** The items of a drop that are folders, read recursively. Call before the first await of the drop handler (the list is cleared afterwards). */
export function droppedFolderEntries(items: DataTransferItemList | undefined): Entry[] {
  const out: Entry[] = [];
  for (const it of [...(items ?? [])]) {
    const entry = (it as DataTransferItem & { webkitGetAsEntry?: () => Entry | null }).webkitGetAsEntry?.();
    if (entry?.isDirectory) out.push(entry);
  }
  return out;
}

export async function readFolderEntries(entries: Entry[]): Promise<PickedFile[]> {
  const out: PickedFile[] = [];
  for (const e of entries) await walk(e, '', out);
  return out;
}
