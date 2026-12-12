// The Starter-Kit (issue #187): 25 free samples (5 groups x 5) that every user gets, no Drive and no purchase needed.
// Files and manifest live in public/starter (see docs/STARTER-KIT.md); replacing the WAVs needs no code change.
// This file is the pure part (manifest check, sample metadata, loudness); the download is in starter.ts.

import { TYPE_CATEGORY } from '../audio/category';
import { parseKey } from '../audio/timing';
import type { Sample, SampleType } from '../types';
import type { PackGenre } from './packs';

export type StarterGroup = 'kick' | 'hats' | 'perc' | 'bass' | 'synth';
export const STARTER_GROUPS: { id: StarterGroup; label: string }[] = [
  { id: 'kick', label: 'Kick' },
  { id: 'hats', label: 'Hats' },
  { id: 'perc', label: 'Perc & Clap' },
  { id: 'bass', label: 'Bass' },
  { id: 'synth', label: 'Synth & Loops' },
];
export const STARTER_PER_GROUP = 5;
export const STARTER_FOLDER = 'Starter-Kit';
export const PLACEHOLDER_TAG = '[PLATZHALTER]';
/** The loudest peak of an installed Starter file. One-shots and loops end up at the same ceiling, so nothing jumps out of the mix. */
export const STARTER_PEAK_DB = -1;

const GENRES: PackGenre[] = ['Hard Techno', 'Hard Bounce', 'Hard Groove', 'Schranz'];
const TYPES = Object.keys(TYPE_CATEGORY) as SampleType[];

export interface StarterEntry {
  /** A plain file name next to manifest.json (no folders), .wav. */
  file: string;
  name: string;
  group: StarterGroup;
  type: SampleType;
  form: 'shot' | 'loop';
  genre: PackGenre;
  bpm?: number;
  key?: string;
  warp?: 'repitch' | 'stretch';
  /** A synthesized test sound until the final file is delivered. */
  placeholder: boolean;
  /** Counted up when the file is replaced: a device holding an older revision downloads it again. */
  rev: number;
}

export interface StarterManifest {
  kit: string;
  /** The Packs-shop pack this kit points to (upsell). */
  packId: string;
  entries: StarterEntry[];
}

const FILE_OK = /^[A-Za-z0-9][A-Za-z0-9 ._()+-]*\.wav$/;

/** Checks a manifest.json. Entries that are not usable are dropped (never fatal); a missing list gives null. */
export function parseStarterManifest(raw: unknown): StarterManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.entries)) return null;
  const seen = new Set<string>();
  const entries: StarterEntry[] = [];
  for (const e of o.entries as Record<string, unknown>[]) {
    if (!e || typeof e !== 'object') continue;
    const file = typeof e.file === 'string' ? e.file : '';
    if (!FILE_OK.test(file) || file.includes('..') || seen.has(file)) continue;
    const group = STARTER_GROUPS.find((g) => g.id === e.group)?.id;
    const type = TYPES.find((t) => t === e.type);
    if (!group || !type) continue;
    const form = e.form === 'loop' ? 'loop' : 'shot';
    const bpm = typeof e.bpm === 'number' && e.bpm >= 60 && e.bpm <= 220 ? e.bpm : undefined;
    const key = typeof e.key === 'string' ? parseKey(e.key.trim()) : undefined;
    const genre = GENRES.find((g) => g === e.genre) ?? 'Hard Techno';
    const rev = typeof e.rev === 'number' && Number.isInteger(e.rev) && e.rev >= 1 ? e.rev : 1;
    seen.add(file);
    entries.push({
      file,
      name: typeof e.name === 'string' && e.name.trim() ? e.name.trim().slice(0, 80) : file.replace(/\.wav$/i, '').replace(/_/g, ' '),
      group,
      type,
      form,
      genre,
      // A one-shot has no tempo; a loop without one is not time-stretchable, so it is kept but plays at its own speed.
      bpm: form === 'loop' ? bpm : undefined,
      key,
      warp: e.warp === 'stretch' ? 'stretch' : e.warp === 'repitch' ? 'repitch' : undefined,
      placeholder: e.placeholder !== false,
      rev,
    });
  }
  return {
    kit: typeof o.kit === 'string' && o.kit ? o.kit : 'Starter-Kit',
    packId: typeof o.packId === 'string' ? o.packId : '',
    entries,
  };
}

export const starterId = (file: string) => `starter:${file.replace(/\.wav$/i, '')}`;
export const isStarterSample = (s: { id: string }) => s.id.startsWith('starter:');

const groupLabel = (g: StarterGroup) => STARTER_GROUPS.find((x) => x.id === g)!.label;

/** The library sample of a Starter file. A placeholder says so in its name, so it cannot be mistaken for a finished sound. */
export function starterSampleOf(e: StarterEntry, bytes: number, now = Date.now()): Sample {
  return {
    id: starterId(e.file),
    name: e.placeholder ? `${e.name} ${PLACEHOLDER_TAG}` : e.name,
    category: TYPE_CATEGORY[e.type],
    type: e.type,
    categorySet: true,
    form: e.form,
    bpm: e.bpm,
    key: e.key,
    warp: e.form === 'loop' ? (e.warp ?? (e.group === 'synth' ? 'stretch' : 'repitch')) : undefined,
    folder: `${STARTER_FOLDER}/${groupLabel(e.group)}`,
    size: bytes,
    starterRev: e.rev,
    addedAt: now,
  };
}

/** What has to be downloaded: files that are not in the library yet, or whose revision is older than the manifest's. */
export function starterToInstall(m: StarterManifest, samples: Pick<Sample, 'id' | 'starterRev'>[]): StarterEntry[] {
  const have = new Map(samples.map((s) => [s.id, s.starterRev ?? 0]));
  return m.entries.filter((e) => (have.get(starterId(e.file)) ?? -1) < e.rev);
}

export const starterCount = (samples: { id: string }[]) => samples.filter(isStarterSample).length;

/** "5 Kick · 5 Hats …" for the card. */
export function starterContentsText(m: Pick<StarterManifest, 'entries'>): string {
  return STARTER_GROUPS.map((g) => ({ g, n: m.entries.filter((e) => e.group === g.id).length }))
    .filter((x) => x.n > 0)
    .map((x) => `${x.n} ${x.g.label}`)
    .join(' · ');
}

export const starterHasPlaceholders = (m: Pick<StarterManifest, 'entries'>) => m.entries.some((e) => e.placeholder);

/**
 * Scales a 16-bit PCM WAV so its peak sits at `targetDb` (default -1 dBFS): one-shots and loops from different people end up equally loud
 * without a compressor. Anything that is not 16-bit PCM, or is silent, comes back unchanged. Gain is limited to +/-24 dB.
 */
export function normalizeWav16(data: ArrayBuffer, targetDb = STARTER_PEAK_DB): ArrayBuffer {
  const v = new DataView(data);
  if (data.byteLength < 44 || v.getUint32(0) !== 0x52494646 || v.getUint32(8) !== 0x57415645) return data; // RIFF .. WAVE
  let pos = 12;
  let bits = 0;
  let fmt = 0;
  while (pos + 8 <= data.byteLength) {
    const id = v.getUint32(pos);
    const size = v.getUint32(pos + 4, true);
    if (id === 0x666d7420) {
      fmt = v.getUint16(pos + 8, true);
      bits = v.getUint16(pos + 22, true);
    } else if (id === 0x64617461) {
      if (fmt !== 1 || bits !== 16) return data;
      const start = pos + 8;
      const end = Math.min(data.byteLength, start + size) & ~1;
      let peak = 0;
      for (let i = start; i + 1 < end; i += 2) peak = Math.max(peak, Math.abs(v.getInt16(i, true)));
      if (peak === 0) return data;
      const gain = Math.min(16, Math.max(1 / 16, (Math.pow(10, targetDb / 20) * 32767) / peak));
      if (Math.abs(gain - 1) < 0.005) return data;
      const out = data.slice(0);
      const o = new DataView(out);
      for (let i = start; i + 1 < end; i += 2) o.setInt16(i, Math.max(-32768, Math.min(32767, Math.round(v.getInt16(i, true) * gain))), true);
      return out;
    }
    pos += 8 + size + (size & 1);
  }
  return data;
}
