// Pure music logic of the MCP tools (issue #197): note names, step patterns, note validation, the Starter-Kit catalogue and the
// project built from structured parameters. No imports (the Edge Function and jest run the same code).
// The data is the app's own `Project` / `Track` / `Clip` / `Note` shape (src/types.ts): positions in BARS (4/4, 0-based), a note's start
// is relative to its clip, velocity 0..1, pitch = MIDI number with C3 = 60 (Ableton naming). tests/mcpMusic.test.ts checks the output
// against the app's real createProject / createTrack / withSamplerSample, so this does not drift into a parallel data model.

export type Role = 'kick' | 'bass' | 'lead' | 'chords' | 'hats' | 'clap' | 'fx' | 'vocal';
export const ROLES: Role[] = ['kick', 'bass', 'lead', 'chords', 'hats', 'clap', 'fx', 'vocal'];

export type NoteIn = { pitch?: unknown; start_beat?: unknown; start_step?: unknown; length_beats?: unknown; length_steps?: unknown; velocity?: unknown };
export type Note = { pitch: number; start: number; length: number; velocity: number };

export const MAX_NOTES = 2000;
export const MAX_BARS = 64;
export const STEPS_PER_BAR = 16;
const BEATS_PER_BAR = 4;
const MIN_LEN_BARS = 1 / 64;

// ------------------------------------------------------------------ pitch

const SEMI: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

/** 60 or "C3" / "f#2" / "Bb-1" -> MIDI number (C3 = 60 like Ableton, so C-2 = 0 and G8 = 127), else null. */
export function pitchOf(v: unknown): number | null {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 && v <= 127 ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (/^\d+$/.test(t)) return pitchOf(Number(t));
  const m = /^([A-Ga-g])([#b♯♭]?)(-?\d)$/.exec(t);
  if (!m) return null;
  const acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0;
  const p = (Number(m[3]) + 2) * 12 + SEMI[m[1].toLowerCase()] + acc;
  return p >= 0 && p <= 127 ? p : null;
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const pitchName = (p: number) => `${NAMES[p % 12]}${Math.floor(p / 12) - 2}`;

// ------------------------------------------------------------------ notes

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Converts the tool's notes (beats or 16th steps, from the clip start) to the app's notes (bars) and checks them:
 * pitch 0..127, start >= 0, a note inside the clip, length > 0, velocity 0..1 (or 1..127 = MIDI, divided), no two notes of the same
 * pitch that overlap (different pitches may: chords). Returns every problem, not only the first.
 */
export function convertNotes(input: unknown, clipBars: number): { notes: Note[]; errors: string[] } {
  const errors: string[] = [];
  if (!Array.isArray(input)) return { notes: [], errors: ['notes must be a list.'] };
  if (input.length > MAX_NOTES) return { notes: [], errors: [`At most ${MAX_NOTES} notes per call.`] };
  const notes: Note[] = [];
  input.forEach((raw, i) => {
    const at = `notes[${i}]`;
    if (!raw || typeof raw !== 'object') return void errors.push(`${at}: must be an object.`);
    const n = raw as NoteIn;
    const pitch = pitchOf(n.pitch);
    if (pitch === null) return void errors.push(`${at}: pitch must be a MIDI number 0-127 or a note name like "F2" (C3 = 60).`);
    const hasBeat = n.start_beat !== undefined, hasStep = n.start_step !== undefined;
    if (hasBeat === hasStep) return void errors.push(`${at}: give exactly one of start_beat or start_step.`);
    const startBeats = hasBeat ? num(n.start_beat) : num(n.start_step) === null ? null : num(n.start_step)! / 4;
    if (startBeats === null || startBeats < 0) return void errors.push(`${at}: start must be a number >= 0.`);
    const lb = n.length_beats !== undefined, ls = n.length_steps !== undefined;
    if (lb === ls) return void errors.push(`${at}: give exactly one of length_beats or length_steps.`);
    const lenBeats = lb ? num(n.length_beats) : num(n.length_steps) === null ? null : num(n.length_steps)! / 4;
    if (lenBeats === null || lenBeats <= 0) return void errors.push(`${at}: length must be a number > 0.`);
    let vel = n.velocity === undefined ? 0.8 : num(n.velocity);
    if (vel === null || vel <= 0 || vel > 127) return void errors.push(`${at}: velocity must be 0..1 (or 1..127).`);
    if (vel > 1) vel = vel / 127;
    const start = round(startBeats / BEATS_PER_BAR);
    const length = round(lenBeats / BEATS_PER_BAR);
    if (length < MIN_LEN_BARS - 1e-9) return void errors.push(`${at}: shorter than a 64th note.`);
    if (start + length > clipBars + 1e-9) return void errors.push(`${at}: ends after bar ${clipBars} (the clip is ${clipBars} bars long).`);
    notes.push({ pitch, start, length, velocity: round(vel) });
  });
  const byPitch = new Map<number, Note[]>();
  for (const n of notes) byPitch.set(n.pitch, [...(byPitch.get(n.pitch) ?? []), n]);
  for (const [p, list] of byPitch) {
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i++) {
      if (list[i].start < list[i - 1].start + list[i - 1].length - 1e-9) errors.push(`Overlap: two ${pitchName(p)} notes at beat ${round(list[i].start * 4)} (same pitch must not overlap).`);
    }
  }
  notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return { notes, errors };
}

export function noteSummary(notes: Note[], clipBars: number) {
  if (!notes.length) return { note_count: 0, bars: clipBars };
  const ps = notes.map((n) => n.pitch);
  const lo = Math.min(...ps), hi = Math.max(...ps);
  const end = Math.max(...notes.map((n) => n.start + n.length));
  return {
    note_count: notes.length,
    pitch_range: { low: pitchName(lo), high: pitchName(hi), low_midi: lo, high_midi: hi },
    bars: clipBars,
    bars_used: Math.ceil(end - 1e-9),
    polyphonic: notes.some((a, i) => notes.some((b, j) => i !== j && a.start < b.start + b.length - 1e-9 && b.start < a.start + a.length - 1e-9)),
  };
}

// ------------------------------------------------------------------ step patterns

/**
 * A drum pattern: a string of 16th steps ("x---x---x---x---": x = hit, X = accent, - . _ = rest), a list of step indexes ([0,4,8,12]) or a
 * list of booleans. 16 steps = one bar and the pattern repeats over the clip; 32 = two bars, and so on. Returns step indexes + accents.
 */
export function parseSteps(p: unknown): { steps: { step: number; accent: boolean }[]; length: number } | string {
  if (typeof p === 'string') {
    const s = p.replace(/[\s|]/g, '');
    if (!s || !/^[xX.\-_0]+$/.test(s)) return 'pattern string may only contain x X - . _ (and | or spaces).';
    if (s.length % STEPS_PER_BAR) return `pattern needs a multiple of ${STEPS_PER_BAR} steps (it has ${s.length}).`;
    return { steps: [...s].flatMap((c, step) => (c === 'x' || c === 'X' ? [{ step, accent: c === 'X' }] : [])), length: s.length };
  }
  if (Array.isArray(p) && p.length && p.every((v) => typeof v === 'boolean')) {
    if (p.length % STEPS_PER_BAR) return `pattern needs a multiple of ${STEPS_PER_BAR} steps (it has ${p.length}).`;
    return { steps: (p as boolean[]).flatMap((v, step) => (v ? [{ step, accent: false }] : [])), length: p.length };
  }
  if (Array.isArray(p) && p.every((v) => Number.isInteger(v) && (v as number) >= 0)) {
    const idx = [...new Set(p as number[])].sort((a, b) => a - b);
    const length = Math.max(STEPS_PER_BAR, Math.ceil((((idx[idx.length - 1] ?? 0) + 1) / STEPS_PER_BAR)) * STEPS_PER_BAR);
    return { steps: idx.map((step) => ({ step, accent: false })), length };
  }
  return 'pattern must be a string like "x---x---x---x---", a list of step numbers or a list of booleans.';
}

/** The pattern repeated over `bars` bars as notes on `pitch`. A hit lasts a 16th (a drum sample plays out by itself). */
export function patternNotes(steps: { step: number; accent: boolean }[], length: number, bars: number, pitch = 60): Note[] {
  const out: Note[] = [];
  const total = bars * STEPS_PER_BAR;
  for (let base = 0; base < total; base += length) {
    for (const s of steps) {
      const at = base + s.step;
      if (at >= total) continue;
      out.push({ pitch, start: round(at / STEPS_PER_BAR), length: round(1 / STEPS_PER_BAR), velocity: s.accent ? 1 : 0.8 });
    }
  }
  return out;
}

// ------------------------------------------------------------------ Starter-Kit

export type StarterSound = { id: string; name: string; group: 'kick' | 'hats' | 'perc' | 'bass' | 'synth'; key?: string };
// Mirrors public/starter/manifest.json (the test compares them). Ids are the library ids `starter:<file without .wav>`.
export const STARTER: StarterSound[] = [
  { id: 'starter:Kick_01_Hard', name: 'Kick 01 Hard', group: 'kick' },
  { id: 'starter:Kick_02_Rumble', name: 'Kick 02 Rumble', group: 'kick' },
  { id: 'starter:Kick_03_Bounce', name: 'Kick 03 Bounce', group: 'kick' },
  { id: 'starter:Kick_04_Groove', name: 'Kick 04 Groove', group: 'kick' },
  { id: 'starter:Kick_05_Schranz', name: 'Kick 05 Schranz', group: 'kick' },
  { id: 'starter:Hat_01_Closed', name: 'Hat 01 Closed', group: 'hats' },
  { id: 'starter:Hat_02_Closed_Tight', name: 'Hat 02 Closed Tight', group: 'hats' },
  { id: 'starter:Hat_03_Open', name: 'Hat 03 Open', group: 'hats' },
  { id: 'starter:Hat_04_Open_Long', name: 'Hat 04 Open Long', group: 'hats' },
  { id: 'starter:Hat_05_Shaker', name: 'Hat 05 Shaker', group: 'hats' },
  { id: 'starter:Perc_01_Clap', name: 'Perc 01 Clap', group: 'perc' },
  { id: 'starter:Perc_02_Clap_Long', name: 'Perc 02 Clap Long', group: 'perc' },
  { id: 'starter:Perc_03_Snare', name: 'Perc 03 Snare', group: 'perc' },
  { id: 'starter:Perc_04_Tom', name: 'Perc 04 Tom', group: 'perc' },
  { id: 'starter:Perc_05_Rim', name: 'Perc 05 Rim', group: 'perc' },
  { id: 'starter:Bass_01_155_Fmin', name: 'Bass 01 Rumble', group: 'bass', key: 'F minor' },
  { id: 'starter:Bass_02_155_Fmin', name: 'Bass 02 Offbeat', group: 'bass', key: 'F minor' },
  { id: 'starter:Bass_03_155_Gmin', name: 'Bass 03 Bounce', group: 'bass', key: 'G minor' },
  { id: 'starter:Bass_04_155_Amin', name: 'Bass 04 Rolling', group: 'bass', key: 'A minor' },
  { id: 'starter:Bass_05_155_Dmin', name: 'Bass 05 Schranz', group: 'bass', key: 'D minor' },
  { id: 'starter:Synth_01_155_Fmin', name: 'Synth 01 Stab', group: 'synth', key: 'F minor' },
  { id: 'starter:Synth_02_155_Fmin', name: 'Synth 02 Hook', group: 'synth', key: 'F minor' },
  { id: 'starter:Synth_03_155_Gmin', name: 'Synth 03 Arp', group: 'synth', key: 'G minor' },
  { id: 'starter:Synth_04_155_Amin', name: 'Synth 04 Screech', group: 'synth', key: 'A minor' },
  { id: 'starter:Synth_05_155_Dmin', name: 'Synth 05 Pad', group: 'synth', key: 'D minor' },
];

const ROLE_GROUP: Record<Role, StarterSound['group'] | null> = { kick: 'kick', hats: 'hats', clap: 'perc', bass: 'bass', lead: 'synth', chords: 'synth', fx: 'synth', vocal: null };
const ROLE_DEFAULT_WORD: Partial<Record<Role, string>> = { kick: 'hard', hats: 'closed', clap: 'clap', fx: 'screech', lead: 'hook', chords: 'stab' };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** "F minor" / "Fm" / "F#min" -> "F minor"; major keys stay "C major". Unknown -> null. */
export function normKey(k: unknown): string | null {
  if (typeof k !== 'string') return null;
  const m = /^\s*([A-Ga-g])([#b]?)\s*([Mm]inor|[Mm]in|m|[Mm]ajor|[Mm]aj|M)?\s*$/.exec(k);
  if (!m) return null;
  const minor = m[3] === 'm' || /^min/i.test(m[3] ?? '');
  return `${m[1].toUpperCase()}${m[2]} ${minor ? 'minor' : 'major'}`;
}

export type SoundPick = { id: string; name: string; requested?: string; substituted: boolean; reason?: string };

/** The Starter sound for a role. An exact id/name/file match wins; otherwise the closest by words, then the role's default (key-matching first). */
export function pickSound(role: Role, requested: unknown, key: string | null): SoundPick | null {
  const group = ROLE_GROUP[role];
  if (!group) return null;
  const pool = STARTER.filter((s) => s.group === group);
  const want = typeof requested === 'string' && requested.trim() ? requested.trim() : null;
  if (want) {
    const w = norm(want).replace(/^starter /, '');
    const hit = STARTER.find((s) => s.id.toLowerCase() === want.toLowerCase() || norm(s.name) === w || norm(s.id.slice(8)) === w);
    if (hit) return { id: hit.id, name: hit.name, substituted: false };
    const words = w.split(' ').filter((x) => x.length > 1);
    const scored = pool.map((s) => ({ s, n: words.filter((x) => norm(s.name).includes(x) || norm(s.id).includes(x)).length })).sort((a, b) => b.n - a.n);
    const best = scored[0];
    if (best && best.n > 0) return { id: best.s.id, name: best.s.name, requested: want, substituted: true, reason: `"${want}" is not in the Starter-Kit; closest ${group} sound.` };
  }
  const word = ROLE_DEFAULT_WORD[role];
  const pick = (key && pool.find((s) => s.key === key)) || (word && pool.find((s) => norm(s.name).includes(word))) || pool[0];
  return { id: pick.id, name: pick.name, ...(want ? { requested: want } : {}), substituted: !!want, ...(want ? { reason: `"${want}" is not in the Starter-Kit; default ${role} sound.` } : {}) };
}

// ------------------------------------------------------------------ project

const COLORS = { kick: '#ff5a36', top: '#ffc53d', synth: '#3dd6ff', vocal: '#c6ff3d', other: '#b28cff' } as const;
const CATEGORY: Record<Role, keyof typeof COLORS> = { kick: 'kick', bass: 'synth', lead: 'synth', chords: 'synth', hats: 'top', clap: 'top', fx: 'other', vocal: 'vocal' };
const ROLE_LABEL: Record<Role, string> = { kick: 'Kick', bass: 'Bass', lead: 'Lead', chords: 'Chords', hats: 'Hats', clap: 'Clap', fx: 'FX', vocal: 'Vocals' };
// Sampler settings of the app (SAMPLER_PRESET in src/audio/synth.ts); the app fills the rest from its defaults.
export const SAMPLER_SETTINGS = { wave: 'sample', cutoff: 16000, resonance: 0.7, attack: 0.001, decay: 1.5, sustain: 1, release: 0.05, oneShot: true } as const;

export type Clip = { id: string; sampleId: string; notes?: Note[]; start: number; length: number; offset: number };
export type Track = {
  id: string; name: string; kind: 'audio' | 'midi'; category: string; color: string; volume: number; muted: boolean; solo: boolean;
  clips: Clip[]; slots: null[]; role?: Role; synth?: Record<string, unknown>; fx?: { pan?: number };
};
export type Project = { id: string; name: string; bpm: number; key: string; scale?: string; genre?: string; sceneCount: number; tracks: Track[]; loop: { enabled: boolean; start: number; end: number }; markers?: { id: string; bar: number; name: string }[]; lyrics?: Lyrics; vocalRequest?: VocalRequest; updatedAt: number };

export const SCENE_COUNT = 8;
export function uuid(): string {
  return (globalThis as { crypto?: { randomUUID?: () => string } }).crypto?.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

export type TrackIn = { name?: unknown; role?: unknown; sound?: unknown; pattern?: unknown; notes?: unknown; bars?: unknown; volume?: unknown; pan?: unknown; plays_in?: unknown; variants?: unknown };

// ------------------------------------------------------------------ song arrangement (issue #197, part B)
export const MAX_SONG_BARS = 256;
export const MAX_SECTION_BARS = 128;
export const MAX_SECTIONS = 32;
export const MAX_PROJECT_NOTES = 20000;
export type Section = { name: string; bars: number; start: number };

/** The song's sections (intro, build, drop ...) in order, each with its start bar (0-based). */
export function parseSections(input: unknown): { sections: Section[]; errors: string[] } {
  const errors: string[] = [];
  if (!Array.isArray(input) || !input.length) return { sections: [], errors: ['sections must be a list with at least one section.'] };
  if (input.length > MAX_SECTIONS) return { sections: [], errors: [`At most ${MAX_SECTIONS} sections.`] };
  const sections: Section[] = [];
  let start = 0;
  input.forEach((raw, i) => {
    const at = `sections[${i}]`;
    const r = (raw ?? {}) as { name?: unknown; bars?: unknown };
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    if (!name || name.length > 40) return void errors.push(`${at}: name must be 1 to 40 characters.`);
    if (sections.some((x) => x.name.toLowerCase() === name.toLowerCase())) return void errors.push(`${at}: the section name "${name}" is used twice.`);
    if (typeof r.bars !== 'number' || !Number.isInteger(r.bars) || r.bars < 1 || r.bars > MAX_SECTION_BARS) return void errors.push(`${at}: bars must be a whole number 1-${MAX_SECTION_BARS}.`);
    sections.push({ name, bars: r.bars, start });
    start += r.bars;
  });
  if (!errors.length && start > MAX_SONG_BARS) errors.push(`The song is ${start} bars long; at most ${MAX_SONG_BARS}.`);
  return { sections, errors };
}

/** A block of notes (`block` bars long) repeated until `total` bars are filled; notes starting after the end are dropped, the last one is cut. */
export function tileNotes(notes: Note[], block: number, total: number): Note[] {
  const out: Note[] = [];
  if (!notes.length || block <= 0) return out;
  for (let off = 0; off < total - 1e-9; off += block) {
    for (const n of notes) {
      const st = round(n.start + off);
      if (st >= total - 1e-9) continue;
      out.push({ ...n, start: st, length: round(Math.min(n.length, total - st)) });
    }
  }
  return out;
}

/** Notes from a pattern or a note list (one of them), checked for `len` bars. Problems go to `errors`. */
function notesOf(s: { pattern?: unknown; notes?: unknown }, len: number, at: string, errors: string[]): Note[] {
  if (s.pattern !== undefined && s.notes !== undefined) {
    errors.push(`${at}: give pattern or notes, not both.`);
    return [];
  }
  if (s.pattern !== undefined) {
    const p = parseSteps(s.pattern);
    if (typeof p === 'string') {
      errors.push(`${at}: ${p}`);
      return [];
    }
    return patternNotes(p.steps, p.length, len);
  }
  if (s.notes !== undefined) {
    const c = convertNotes(s.notes, len);
    c.errors.forEach((e) => errors.push(`${at}.${e}`));
    return c.notes;
  }
  return [];
}

/** Whole project from the tool's parameters. Returns every problem found, and what was substituted. */
export function buildProject(a: { title?: unknown; genre?: unknown; bpm?: unknown; key?: unknown; bars?: unknown; tracks?: unknown; sections?: unknown }, newId: () => string = uuid, now = Date.now()): { project?: Project; errors: string[]; substitutions: SoundPick[]; summary?: unknown[] } {
  const errors: string[] = [];
  const title = typeof a.title === 'string' ? a.title.trim() : '';
  if (!title || title.length > 80) errors.push('title must be 1 to 80 characters.');
  const bpm = a.bpm === undefined ? 155 : a.bpm;
  if (typeof bpm !== 'number' || !Number.isInteger(bpm) || bpm < 40 || bpm > 250) errors.push('bpm must be a whole number from 40 to 250.');
  const key = a.key === undefined ? 'E minor' : normKey(a.key);
  if (!key) errors.push('key must look like "F minor", "Fm" or "C major".');
  const barsAll = a.bars === undefined ? 8 : a.bars;
  if (typeof barsAll !== 'number' || !Number.isInteger(barsAll) || barsAll < 1 || barsAll > MAX_BARS) errors.push(`bars must be a whole number 1-${MAX_BARS}.`);
  if (!Array.isArray(a.tracks) || !a.tracks.length) errors.push('tracks must be a list with at least one track.');
  else if (a.tracks.length > 16) errors.push('At most 16 tracks.');
  const song = a.sections === undefined ? null : parseSections(a.sections);
  if (song) errors.push(...song.errors);
  if (errors.length) return { errors, substitutions: [] };
  const sections = song?.sections ?? [];
  let totalNotes = 0;

  const substitutions: SoundPick[] = [];
  const tracks: Track[] = [];
  const summary: unknown[] = [];
  (a.tracks as TrackIn[]).forEach((t, i) => {
    const at = `tracks[${i}]`;
    if (!t || typeof t !== 'object') return void errors.push(`${at}: must be an object.`);
    const role = ROLES.find((r) => r === t.role);
    if (!role) return void errors.push(`${at}: role must be one of ${ROLES.join(', ')}.`);
    const bars = t.bars === undefined ? (barsAll as number) : t.bars;
    if (typeof bars !== 'number' || !Number.isInteger(bars) || bars < 1 || bars > MAX_BARS) return void errors.push(`${at}: bars must be a whole number 1-${MAX_BARS}.`);
    const volume = t.volume === undefined ? 0.8 : t.volume;
    if (typeof volume !== 'number' || volume < 0 || volume > 1.5) errors.push(`${at}: volume must be 0..1.5 (1 = 0 dB).`);
    if (t.pan !== undefined && (typeof t.pan !== 'number' || t.pan < -1 || t.pan > 1)) errors.push(`${at}: pan must be -1 (left) .. 1 (right).`);
    const name = typeof t.name === 'string' && t.name.trim() ? t.name.trim().slice(0, 40) : ROLE_LABEL[role];

    const base = notesOf(t, bars, at, errors);
    // With sections: each section a track plays in gets a clip, the pattern repeated over the section (or the section's own variant).
    let playsIn: Section[] = sections;
    const variants = new Map<string, Note[]>();
    if (sections.length) {
      if (t.plays_in !== undefined) {
        const names = Array.isArray(t.plays_in) ? t.plays_in : null;
        if (!names) errors.push(`${at}: plays_in must be a list of section names.`);
        else {
          const hit = names.map((nm) => sections.find((x) => typeof nm === 'string' && x.name.toLowerCase() === nm.trim().toLowerCase()));
          hit.forEach((h, k) => h || errors.push(`${at}: plays_in "${String(names[k])}" is not a section.`));
          playsIn = sections.filter((x) => hit.includes(x));
        }
      }
      if (t.variants !== undefined) {
        const v = t.variants;
        if (!v || typeof v !== 'object' || Array.isArray(v)) errors.push(`${at}: variants must be an object: section name -> { pattern | notes, bars? }.`);
        else {
          for (const [key, spec] of Object.entries(v as Record<string, { pattern?: unknown; notes?: unknown; bars?: unknown }>)) {
            const sec = sections.find((x) => x.name.toLowerCase() === key.trim().toLowerCase());
            if (!sec) { errors.push(`${at}.variants: "${key}" is not a section.`); continue; }
            const vb = spec?.bars === undefined ? sec.bars : spec.bars;
            if (typeof vb !== 'number' || !Number.isInteger(vb) || vb < 1 || vb > sec.bars) { errors.push(`${at}.variants.${key}: bars must be a whole number 1-${sec.bars}.`); continue; }
            variants.set(sec.name, tileNotes(notesOf(spec ?? {}, vb, `${at}.variants.${key}`, errors), vb, sec.bars));
          }
        }
      }
    }
    const notes = sections.length ? playsIn.flatMap((sec) => variants.get(sec.name) ?? tileNotes(base, bars, sec.bars)) : base;
    totalNotes += notes.length;
    if (totalNotes > MAX_PROJECT_NOTES) return void errors.push(`The project would hold more than ${MAX_PROJECT_NOTES} notes. Use shorter sections or fewer notes.`);
    // Drums and fx always get a sound; bass / lead / chords with notes use the built-in synth unless a sound was asked for.
    const melodic = role === 'bass' || role === 'lead' || role === 'chords';
    const wantsSound = t.sound !== undefined || !melodic || notes.length === 0;
    const sound = role === 'vocal' ? null : wantsSound ? pickSound(role, t.sound, key) : null;
    if (sound?.substituted) substitutions.push({ ...sound, reason: `${name}: ${sound.reason}` });
    if (role === 'vocal' && (t.pattern !== undefined || t.notes !== undefined)) return void errors.push(`${at}: a vocal track is an audio track and takes no notes or pattern.`);
    if (errors.length) return;

    const cat = CATEGORY[role];
    const midi = role !== 'vocal';
    const track: Track = {
      id: newId(), name, kind: midi ? 'midi' : 'audio', category: cat, color: COLORS[cat], volume: volume as number, muted: false, solo: false,
      clips: [], slots: Array.from({ length: SCENE_COUNT }, () => null), role,
    };
    if (sound) track.synth = { ...SAMPLER_SETTINGS, sampleId: sound.id };
    if (typeof t.pan === 'number' && t.pan !== 0) track.fx = { pan: t.pan };
    if (midi && sections.length) {
      for (const sec of playsIn) {
        const sn = variants.get(sec.name) ?? tileNotes(base, bars, sec.bars);
        if (sn.length) track.clips.push({ id: newId(), sampleId: '', start: sec.start, length: sec.bars, offset: 0, notes: sn });
      }
    } else if (midi && notes.length) track.clips.push({ id: newId(), sampleId: '', start: 0, length: bars, offset: 0, notes });
    tracks.push(track);
    summary.push({ track: name, role, kind: track.kind, sound: sound ? sound.name : midi && !sound ? 'built-in synth' : null, ...(sections.length ? { plays_in: playsIn.map((x) => x.name), note_count: notes.length } : notes.length ? noteSummary(notes, bars) : { note_count: 0 }) });
  });
  if (errors.length) return { errors, substitutions: [] };
  const project: Project = {
    id: newId(), name: title, bpm: bpm as number, key: key!, genre: typeof a.genre === 'string' ? a.genre.slice(0, 40) : undefined, sceneCount: SCENE_COUNT,
    tracks, loop: { enabled: true, start: 0, end: Math.min(8, sections.length ? sections[0].bars : (barsAll as number)) }, updatedAt: now,
    ...(sections.length ? { markers: sections.map((x) => ({ id: newId(), bar: x.start, name: x.name })) } : {}),
  };
  return { project, errors, substitutions, summary };
}

export type ArrangeOp = { op?: unknown; track_id?: unknown; role?: unknown; from_bar?: unknown; to_bar?: unknown; times?: unknown; name?: unknown; bar?: unknown };

const isBar = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_SONG_BARS;

/** Applies copy / section ops to a copy of the project; all or nothing. Bars count from 1 in the ops. */
export function arrangeProject(project: Project, ops: ArrangeOp[], newId: () => string = uuid): { project: Project; errors: string[]; applied: string[] } {
  const errors: string[] = [];
  const applied: string[] = [];
  const tracks = project.tracks.map((t) => ({ ...t, clips: [...t.clips] }));
  let markers = [...(project.markers ?? [])];
  ops.forEach((o, i) => {
    const at = `ops[${i}]`;
    if (o?.op === 'copy') {
      const role = o.role === undefined ? undefined : ROLES.find((r) => r === o.role);
      if ((o.track_id === undefined) === (role === undefined)) return void errors.push(`${at}: give exactly one of track_id or a valid role.`);
      if (!isBar(o.from_bar) || !isBar(o.to_bar)) return void errors.push(`${at}: from_bar and to_bar must be whole bars 1-${MAX_SONG_BARS}.`);
      const times = o.times === undefined ? 1 : o.times;
      if (typeof times !== 'number' || !Number.isInteger(times) || times < 1 || times > 64) return void errors.push(`${at}: times must be a whole number 1-64.`);
      const hits = tracks.filter((t) => (o.track_id !== undefined ? t.id === o.track_id : t.role === role));
      if (hits.length !== 1) return void errors.push(`${at}: ${hits.length ? 'several tracks have this role, use track_id' : 'no such track'}.`);
      const track = hits[0];
      const fromBar = o.from_bar;
      const src = track.clips.find((c) => c.start === fromBar - 1);
      if (!src) return void errors.push(`${at}: "${track.name}" has no clip starting at bar ${o.from_bar}.`);
      for (let k = 0; k < times; k++) {
        const start = o.to_bar - 1 + k * src.length;
        if (start + src.length > MAX_SONG_BARS) return void errors.push(`${at}: the copy would end after bar ${MAX_SONG_BARS}.`);
        if (track.clips.some((c) => c.start < start + src.length && start < c.start + c.length)) return void errors.push(`${at}: a copy at bar ${start + 1} would overlap another clip of "${track.name}".`);
        track.clips.push({ ...src, id: newId(), start, ...(src.notes ? { notes: src.notes.map((n) => ({ ...n })) } : {}) });
      }
      applied.push(`${track.name}: bar ${o.from_bar} copied to bar ${o.to_bar}${times > 1 ? ` x${times}` : ''}`);
    } else if (o?.op === 'section') {
      const name = typeof o.name === 'string' ? o.name.trim() : '';
      if (!name || name.length > 40 || !isBar(o.bar)) return void errors.push(`${at}: section needs a name (1-40 characters) and a bar 1-${MAX_SONG_BARS}.`);
      markers = markers.filter((m) => m.name.toLowerCase() !== name.toLowerCase());
      markers.push({ id: newId(), bar: o.bar - 1, name });
      applied.push(`section "${name}" at bar ${o.bar}`);
    } else if (o?.op === 'remove_section') {
      const name = typeof o.name === 'string' ? o.name.trim().toLowerCase() : '';
      if (!markers.some((m) => m.name.toLowerCase() === name)) return void errors.push(`${at}: no section named "${String(o.name)}".`);
      markers = markers.filter((m) => m.name.toLowerCase() !== name);
      applied.push(`section "${String(o.name)}" removed`);
    } else errors.push(`${at}: op must be copy, section or remove_section.`);
  });
  markers.sort((a, b) => a.bar - b.bar);
  return { project: { ...project, tracks, ...(markers.length || project.markers ? { markers } : {}) }, errors, applied };
}

// ------------------------------------------------------------------ reading

/** Compact, reasoning-friendly view of a project (no audio, no automation curves). */
export function summarizeProject(p: Project, row?: { created_at?: string; updated_at?: string }) {
  return {
    id: p.id,
    name: p.name,
    bpm: p.bpm,
    key: p.key,
    ...(p.scale ? { scale: p.scale } : {}),
    ...(p.genre ? { genre: p.genre } : {}),
    created_at: row?.created_at,
    updated_at: row?.updated_at,
    track_count: p.tracks.length,
    tracks: p.tracks.map((t) => {
      const midiClips = t.clips.filter((c) => c.notes);
      const all = midiClips.flatMap((c) => c.notes!);
      return {
        id: t.id,
        name: t.name,
        role: t.role ?? null,
        kind: t.kind,
        volume: t.volume,
        pan: t.fx?.pan ?? 0,
        muted: t.muted,
        instrument: t.synth ? (t.synth.wave === 'sample' ? `sampler: ${String(t.synth.sampleId ?? '')}` : String(t.synth.wave)) : t.kind === 'midi' ? 'built-in synth' : null,
        clips: t.clips.map((c) => ({ id: c.id, start_bar: c.start + 1, bars: c.length, ...(c.notes ? { notes: c.notes.length } : { sample: c.sampleId }) })),
        notes: all.length ? noteSummary(all, Math.max(...midiClips.map((c) => c.start + c.length))) : undefined,
        pattern: t.role && ['kick', 'hats', 'clap', 'fx'].includes(t.role) && midiClips[0]?.notes ? stepString(midiClips[0].notes, midiClips[0].length) : undefined,
      };
    }),
    arrangement: { bars: Math.max(0, ...p.tracks.flatMap((t) => t.clips.map((c) => c.start + c.length))), sections: (p.markers ?? []).map((m) => ({ bar: m.bar + 1, name: m.name })) },
  };
}

/** The first bar of a drum clip as "x---x---" (accents X). */
export function stepString(notes: Note[], clipBars: number): string {
  const steps = Array.from({ length: STEPS_PER_BAR * Math.min(clipBars, 1) }, () => '-');
  for (const n of notes) {
    const s = Math.round(n.start * STEPS_PER_BAR);
    if (s >= 0 && s < steps.length) steps[s] = n.velocity >= 0.95 ? 'X' : 'x';
  }
  return steps.join('');
}

// ------------------------------------------------------------------ lyrics + AI vocal request (issue #198)

export const LYRIC_TYPES = ['intro', 'verse', 'chorus', 'drop', 'bridge', 'outro'] as const;
export type LyricType = (typeof LYRIC_TYPES)[number];
export type LyricSection = { type: LyricType; text: string };
export type Lyrics = { title: string; sections: LyricSection[]; updatedAt: number };
export type VocalRequest = { status: 'queued'; queuedAt: number; chars: number; lines: number; mode: 'speech' };

// Mirrors api/vocals.ts (MAX_SPEAK_CHARS, MAX_LINE_CHARS); tests/mcpMusic.test.ts compares them.
export const MAX_LYRIC_CHARS = 2500;
export const MAX_LYRIC_LINE = 200;
export const MAX_LYRIC_SECTIONS = 16;

/** The lyrics as the app's vocal request takes them: sections as blocks, a blank line between, lines verbatim. */
export function lyricsText(sections: LyricSection[]): string {
  return sections.map((s) => s.text).join('\n\n');
}

export function lyricStats(sections: LyricSection[]) {
  const lines = sections.reduce((n, s) => n + s.text.split('\n').filter((l) => l.trim()).length, 0);
  return { sections: sections.length, lines, chars: lyricsText(sections).length };
}

/** Checks the tool's lyrics: title, section types, per-line and total limits. Text is kept verbatim (only line ends and edges are tidied). */
export function validateLyrics(a: { title?: unknown; sections?: unknown }): { lyrics?: Lyrics; errors: string[] } {
  const errors: string[] = [];
  const title = typeof a.title === 'string' ? a.title.trim() : '';
  if (a.title !== undefined && (typeof a.title !== 'string' || title.length > 80)) errors.push('title must be at most 80 characters.');
  if (!Array.isArray(a.sections) || !a.sections.length) return { errors: [...errors, 'sections must be a list with at least one section.'] };
  if (a.sections.length > MAX_LYRIC_SECTIONS) return { errors: [...errors, `At most ${MAX_LYRIC_SECTIONS} sections.`] };
  const sections: LyricSection[] = [];
  a.sections.forEach((raw, i) => {
    const at = `sections[${i}]`;
    if (!raw || typeof raw !== 'object') return void errors.push(`${at}: must be an object.`);
    const r = raw as { type?: unknown; text?: unknown };
    const type = LYRIC_TYPES.find((t) => t === r.type);
    if (!type) return void errors.push(`${at}: type must be one of ${LYRIC_TYPES.join(', ')}.`);
    if (typeof r.text !== 'string') return void errors.push(`${at}: text must be a string.`);
    const lines = r.text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return void errors.push(`${at}: text is empty.`);
    lines.forEach((l, j) => l.length > MAX_LYRIC_LINE && errors.push(`${at}: line ${j + 1} has ${l.length} characters (at most ${MAX_LYRIC_LINE}).`));
    sections.push({ type, text: lines.join('\n') });
  });
  if (errors.length) return { errors };
  const stats = lyricStats(sections);
  if (stats.chars > MAX_LYRIC_CHARS) return { errors: [`The lyrics have ${stats.chars} characters, the limit is ${MAX_LYRIC_CHARS}. Shorten them or split them into two parts.`] };
  return { lyrics: { title, sections, updatedAt: Date.now() }, errors };
}

// ------------------------------------------------------------------ release check (issue #198)

export type CheckStatus = 'pass' | 'warn' | 'missing';
export type CheckItem = { id: string; label: string; status: CheckStatus; detail: string; next?: string };

const DEFAULT_NAME = /^(neues projekt|new project|untitled|unbenannt)/i;

/**
 * Release readiness from stored metadata only: no audio is analysed, nothing is heard. `next` names the tool that can fix an item,
 * or says that it has to be done in the app.
 */
export function releaseCheck(p: Project, lyrics?: Lyrics | null, vocal?: VocalRequest | null) {
  const items: CheckItem[] = [];
  const add = (id: string, label: string, status: CheckStatus, detail: string, next?: string) => items.push({ id, label, status, detail, ...(next ? { next } : {}) });

  const bars = Math.max(0, ...p.tracks.flatMap((t) => t.clips.map((c) => c.start + c.length)));
  const seconds = p.bpm > 0 ? Math.round((bars * 4 * 60) / p.bpm) : 0;
  const mmss = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  if (bars === 0) add('duration', 'Length', 'missing', 'No clips: the arrangement is empty.', 'samplevx_build_project / samplevx_write_midi: add clips.');
  else if (bars < 64) add('duration', 'Length', 'warn', `${bars} bars = ${mmss} at ${p.bpm} BPM. A club track is usually 3-6 minutes (about 96-224 bars at 150 BPM).`, 'Extend the clips (samplevx_write_midi with more bars) or arrange sections in the app.');
  else add('duration', 'Length', 'pass', `${bars} bars = ${mmss} at ${p.bpm} BPM.`);

  add('bpm', 'BPM', Number.isFinite(p.bpm) && p.bpm >= 40 && p.bpm <= 250 ? 'pass' : 'missing', `${p.bpm}`, 'Set bpm with samplevx_build_project (replace + confirm).');
  add('key', 'Key', p.key ? 'pass' : 'missing', p.key || 'no key stored', 'Set key with samplevx_build_project (replace + confirm).');

  add('tracks', 'Tracks', p.tracks.length >= 3 ? 'pass' : p.tracks.length ? 'warn' : 'missing', `${p.tracks.length} track(s).`, p.tracks.length >= 3 ? undefined : 'Add tracks with samplevx_build_project.');
  const hasRole = (r: Role) => p.tracks.some((t) => t.role === r);
  for (const r of ['kick', 'bass', 'lead'] as Role[]) {
    add(`role_${r}`, `Role: ${r}`, hasRole(r) ? 'pass' : 'missing', hasRole(r) ? 'present' : `no ${r} track.`, hasRole(r) ? undefined : `Add a ${r} track with samplevx_build_project (replace + confirm) and fill it with samplevx_write_midi.`);
  }

  const empty = p.tracks.filter((t) => !t.clips.length || (t.kind === 'midi' && t.clips.every((c) => !c.notes?.length)));
  const emptyNonVocal = empty.filter((t) => t.role !== 'vocal');
  if (!empty.length) add('empty', 'Empty tracks', 'pass', 'Every track has content.');
  else add('empty', 'Empty tracks', emptyNonVocal.length ? 'warn' : 'pass', `Empty: ${empty.map((t) => `${t.name} (${t.id})`).join(', ')}${emptyNonVocal.length ? '' : ' (vocal tracks wait for a vocal)'}.`, emptyNonVocal.length ? 'Fill them with samplevx_write_midi or ask the user whether to remove them (in the app).' : undefined);

  const noteCount = p.tracks.flatMap((t) => t.clips).reduce((n, c) => n + (c.notes?.length ?? 0), 0);
  add('notes', 'MIDI notes', noteCount ? 'pass' : 'missing', `${noteCount} note(s) in total.`, noteCount ? undefined : 'Write notes with samplevx_write_midi.');

  if (lyrics?.sections.length) {
    const s = lyricStats(lyrics.sections);
    add('lyrics', 'Lyrics', 'pass', `${s.sections} section(s), ${s.lines} line(s), ${s.chars} characters.`);
    add('vocal', 'AI vocal', vocal?.status === 'queued' ? 'warn' : 'missing', vocal?.status === 'queued' ? 'A vocal is queued; it is generated in the app, not by this connector. Not generated yet as far as stored data shows.' : 'Lyrics exist, no vocal requested.', vocal ? 'Open the project in the app and generate the vocal there.' : 'samplevx_set_lyrics with generate: true and confirm: true (costs ElevenLabs credits).');
  } else {
    add('lyrics', 'Lyrics', 'warn', 'No lyrics stored (fine for an instrumental).', 'samplevx_set_lyrics saves lyrics if the track needs a vocal.');
  }

  add('title', 'Title', p.name && !DEFAULT_NAME.test(p.name.trim()) ? 'pass' : 'warn', p.name || 'no title', 'Pick a final title (samplevx_build_project with replace + confirm).');
  // Projects of this connector have no cover image field: say so instead of guessing.
  add('cover', 'Cover', 'missing', 'No cover image is stored with drafts.', 'Make the cover outside this connector; it cannot be stored here.');
  add('export', 'Export formats', 'pass', 'In the app: WAV mixdown, stems, Ableton set (ZIP / Drive), .loopvx backup. Not run or checked by this connector.', 'Open the project in the app (Projekte → Aus Claude) and export there.');

  const missing = items.filter((i) => i.status === 'missing').length, warn = items.filter((i) => i.status === 'warn').length;
  return {
    project: { id: p.id, name: p.name },
    ready: missing === 0 && warn === 0,
    counts: { pass: items.length - missing - warn, warn, missing },
    checklist: items,
    next_steps: items.filter((i) => i.status !== 'pass' && i.next).map((i) => `${i.label}: ${i.next}`),
    note: 'Based on stored project data only. No audio was analysed or heard: loudness, mix balance and sound quality are not judged.',
  };
}
