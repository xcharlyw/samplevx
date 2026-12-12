// Starter-Kit runtime (issue #187): downloads public/starter/manifest.json and its WAVs once into the library (IndexedDB / document
// directory), so they play offline afterwards and need no Drive and no account. Pure parts: starterKit.ts.

import { STARTER_BASE } from '../config';
import { db } from '../storage/db';
import { getState, setSamples } from './store';
import { storeSampleAudio } from './samples';
import { normalizeWav16, parseStarterManifest, starterSampleOf, starterToInstall, type StarterManifest } from './starterKit';

let manifestCache: StarterManifest | null = null;
let running: Promise<number> | null = null;

/** The kit's manifest (cached per session). Throws when it cannot be reached. */
export async function loadStarterManifest(): Promise<StarterManifest> {
  if (manifestCache) return manifestCache;
  const res = await fetch(`${STARTER_BASE}/manifest.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error('Starter-Kit nicht erreichbar');
  const m = parseStarterManifest(await res.json());
  if (!m || m.entries.length === 0) throw new Error('Starter-Kit ist leer');
  manifestCache = m;
  return m;
}

/**
 * Puts the missing (or outdated) Starter files into the library. Each is levelled to -1 dBFS peak while it is stored. Returns how many were
 * added. One run at a time; a file that fails is skipped and the next one still comes (the next call retries it).
 */
export function installStarterKit(onProgress?: (done: number, total: number) => void): Promise<number> {
  running ??= (async () => {
    const m = await loadStarterManifest();
    const todo = starterToInstall(m, getState().samples);
    let added = 0;
    let failed = 0;
    for (const [i, e] of todo.entries()) {
      onProgress?.(i, todo.length);
      try {
        const res = await fetch(`${STARTER_BASE}/${encodeURIComponent(e.file)}`);
        if (!res.ok) throw new Error(e.file);
        const data = normalizeWav16(await res.arrayBuffer());
        const sample = await storeSampleAudio(starterSampleOf(e, data.byteLength), data, 'wav');
        setSamples([...getState().samples.filter((x) => x.id !== sample.id), sample]);
        added++;
      } catch {
        failed++;
      }
    }
    onProgress?.(todo.length, todo.length);
    if (failed && !added) throw new Error('Starter-Kit konnte nicht geladen werden');
    return added;
  })().finally(() => {
    running = null;
  });
  return running;
}

const AUTO_KEY = 'starterAuto';

/**
 * At app start: fills in the kit quietly, once per kit version (a user who deletes a Starter sample does not get it back on every start;
 * delivering new files raises the manifest revisions and runs it again). Offline or a missing file is no error.
 */
export function ensureStarterKit(): void {
  void (async () => {
    const m = await loadStarterManifest();
    const version = m.entries.map((e) => `${e.file}:${e.rev}`).join('|');
    if ((await db.getKv<string>(AUTO_KEY)) === version) return;
    await installStarterKit();
    await db.setKv(AUTO_KEY, version);
  })().catch(() => undefined);
}
