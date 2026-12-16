// Native: the system file picker cannot choose a folder (and drive.file cannot browse Drive), so folder import is web only.

export interface PickedFile {
  file: File;
  path: string;
}

export const canPickFolder = false;

export async function pickFolder(): Promise<PickedFile[] | null> {
  return null;
}

export function droppedFolderEntries(_items: unknown): never[] {
  return [];
}

export async function readFolderEntries(_entries: unknown[]): Promise<PickedFile[]> {
  return [];
}
