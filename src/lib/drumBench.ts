/**
 * Benchmark for the drum split (#209, phase 0 of docs/DRUM-SPLIT-PLAN.md): synthetic techno drum loops whose four parts are known
 * exactly, and the separation metrics to score any split against them. Used by `scripts/drum-bench.mjs` (offline, not shipped).
 *
 * The loops are synthesized here, so the ground truth is exact and no one's audio is needed; they are a simplified stand-in for real
 * drums (no room, no compression, no layered samples). A good score on them is necessary, not sufficient.
 */
import type { FinePart } from './drumSplit';

export const BENCH_PARTS: FinePart[] = ['kick', 'clap', 'hat', 'perc'];

export interface BenchCase {
  id: string;
  sampleRate: number;
  bpm: number;
  bars: number;
  /** The ground truth of each part, mono. */
  stems: Record<FinePart, Float32Array>;
  /** The drums stem a splitter gets: the sum of the parts. */
  mix: Float32Array;
}

/** Deterministic random numbers (mulberry32), so a seed always gives the same loop. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Filter = { b0: number; b1: number; b2: number; a1: number; a2: number };

/** RBJ cookbook biquads. */
function biquad(kind: 'lowpass' | 'highpass' | 'bandpass', freq: number, q: number, sr: number): Filter {
  const w = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
  const alpha = Math.sin(w) / (2 * q);
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  if (kind === 'lowpass') return { b0: (1 - cos) / 2 / a0, b1: (1 - cos) / a0, b2: (1 - cos) / 2 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0 };
  if (kind === 'highpass') return { b0: (1 + cos) / 2 / a0, b1: -(1 + cos) / a0, b2: (1 + cos) / 2 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0 };
  return { b0: alpha / a0, b1: 0, b2: -alpha / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0 };
}

function filter(x: Float32Array, f: Filter): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = f.b0 * x[i] + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

const noise = (n: number, r: () => number) => Float32Array.from({ length: n }, () => r() * 2 - 1);

/** Adds `hit` into `out` at sample `at`, scaled by `gain`. */
function place(out: Float32Array, hit: Float32Array, at: number, gain: number): void {
  for (let i = 0; i < hit.length && at + i < out.length; i++) if (at + i >= 0) out[at + i] += hit[i] * gain;
}

/** A hard techno kick: pitch sweep to a low tone, a short click, and (when `rumble` > 0) a low, ringing rumble tail. */
export function kickHit(sr: number, r: () => number, rumble: number): Float32Array {
  const len = Math.round(sr * 0.45);
  const f0 = 44 + r() * 12;
  const decay = 0.18 + r() * 0.12;
  const out = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const f = f0 + (190 - f0) * Math.exp(-t / 0.028);
    phase += (2 * Math.PI * f) / sr;
    out[i] = Math.tanh(1.6 * Math.sin(phase)) * Math.exp(-t / decay);
  }
  const click = filter(noise(Math.round(sr * 0.004), r), biquad('highpass', 2500, 0.7, sr));
  for (let i = 0; i < click.length; i++) out[i] += click[i] * 0.5 * (1 - i / click.length);
  if (rumble > 0) {
    const tail = filter(filter(noise(len, r), biquad('bandpass', f0 * 1.5, 2, sr)), biquad('lowpass', 140, 0.7, sr));
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      out[i] += tail[i] * rumble * 6 * Math.min(1, t / 0.05) * Math.exp(-t / 0.35);
    }
  }
  return out;
}

/** A clap (three noise bursts and a tail, band-passed around 1.5 kHz) or a snare (a 190 Hz tone and noise). */
export function clapHit(sr: number, r: () => number, snare: boolean): Float32Array {
  const len = Math.round(sr * 0.25);
  const out = new Float32Array(len);
  const n = filter(noise(len, r), biquad('bandpass', snare ? 2500 : 1200 + r() * 600, snare ? 0.6 : 1.1, sr));
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const bursts = snare ? 1 : [0, 0.011, 0.022].reduce((a, s) => a + (t >= s ? Math.exp(-(t - s) / 0.006) : 0), 0);
    out[i] = n[i] * 2.5 * (bursts * 0.7 + Math.exp(-t / (snare ? 0.09 : 0.07)));
    if (snare) out[i] += 0.5 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t / 0.05);
  }
  return out;
}

/** A closed (short) or open (long) hi-hat: high-passed noise. */
export function hatHit(sr: number, r: () => number, open: boolean): Float32Array {
  const len = Math.round(sr * (open ? 0.3 : 0.08));
  const n = filter(filter(noise(len, r), biquad('highpass', 7000, 0.7, sr)), biquad('highpass', 7000, 0.7, sr));
  const decay = open ? 0.12 : 0.018 + r() * 0.012;
  return n.map((v, i) => v * 1.6 * Math.exp(-i / sr / decay));
}

/** Percussion: a tom (pitch-dropping sine), a rim (short 800 Hz ping) or a conga (higher, shorter tom). */
export function percHit(sr: number, r: () => number, kind: 'tom' | 'rim' | 'conga'): Float32Array {
  const len = Math.round(sr * (kind === 'rim' ? 0.05 : 0.3));
  const base = kind === 'tom' ? 110 + r() * 60 : kind === 'conga' ? 260 + r() * 80 : 800;
  const decay = kind === 'tom' ? 0.15 : kind === 'conga' ? 0.08 : 0.012;
  const out = new Float32Array(len);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    phase += (2 * Math.PI * base * (1 + 0.5 * Math.exp(-t / 0.02))) / sr;
    out[i] = Math.sin(phase) * Math.exp(-t / decay) * 0.8;
  }
  return out;
}

/**
 * One benchmark loop: `bars` bars of four-on-the-floor at `bpm`, claps (or snares) on 2 and 4, hats on 16ths and/or open hats on the
 * off-beats, syncopated percussion, all varied by the seed. Starts on the downbeat.
 */
export function benchCase(seed: number, opts: { sampleRate?: number; bars?: number; bpm?: number } = {}): BenchCase {
  const r = rng(seed);
  const sr = opts.sampleRate ?? 44100;
  const bars = opts.bars ?? 8;
  const bpm = opts.bpm ?? 145 + Math.round(r() * 15);
  const step = (60 / bpm / 4) * sr;
  const total = Math.round(bars * 16 * step + sr * 0.5);
  const stems = Object.fromEntries(BENCH_PARTS.map((p) => [p, new Float32Array(total)])) as Record<FinePart, Float32Array>;

  const rumble = r() < 0.6 ? 0.4 + r() * 0.6 : 0;
  const snare = r() < 0.3;
  const hats16 = r() < 0.75;
  const openHats = !hats16 || r() < 0.6;
  const percKinds: ('tom' | 'rim' | 'conga')[] = ['tom', 'rim', 'conga'];
  const percSteps = [3, 6, 7, 10, 11, 14].filter(() => r() < 0.4);
  const percKind = percKinds[Math.floor(r() * 3)];
  const kicks = [kickHit(sr, r, rumble), kickHit(sr, r, rumble)];
  const claps = [clapHit(sr, r, snare), clapHit(sr, r, snare)];
  const closed = [hatHit(sr, r, false), hatHit(sr, r, false), hatHit(sr, r, false)];
  const open = hatHit(sr, r, true);
  const percs = [percHit(sr, r, percKind), percHit(sr, r, percKind === 'tom' ? 'conga' : 'tom')];

  for (let s = 0; s < bars * 16; s++) {
    const at = Math.round(s * step);
    const inBar = s % 16;
    if (inBar % 4 === 0) place(stems.kick, kicks[s % 2], at, 0.9);
    if (inBar === 4 || inBar === 12) place(stems.clap, claps[(s >> 4) % 2], at, 0.55);
    if (hats16) place(stems.hat, closed[s % 3], at, inBar % 4 === 2 ? 0.35 : 0.2);
    if (openHats && inBar % 4 === 2) place(stems.hat, open, at, 0.3);
    if (percSteps.includes(inBar)) place(stems.perc, percs[inBar % 2], at, 0.45);
  }
  const mix = new Float32Array(total);
  for (const p of BENCH_PARTS) for (let i = 0; i < total; i++) mix[i] += stems[p][i];
  return { id: `case${seed}-${bpm}bpm`, sampleRate: sr, bpm, bars, stems, mix };
}

/** Signal-to-distortion ratio in dB (plain BSS-eval-free form: the reference's energy over the error's). Silent reference = NaN. */
export function sdr(ref: Float32Array, est: Float32Array): number {
  let s = 0, e = 0;
  const n = Math.min(ref.length, est.length);
  for (let i = 0; i < n; i++) {
    s += ref[i] * ref[i];
    const d = ref[i] - est[i];
    e += d * d;
  }
  for (let i = n; i < ref.length; i++) { s += ref[i] * ref[i]; e += ref[i] * ref[i]; }
  if (s < 1e-12) return NaN;
  return 10 * Math.log10(s / Math.max(e, 1e-12));
}

/** Scale-invariant SDR in dB: like `sdr`, but a split that is right up to its level is not punished for the level. */
export function siSdr(ref: Float32Array, est: Float32Array): number {
  const n = Math.min(ref.length, est.length);
  let dot = 0, rr = 0;
  for (let i = 0; i < n; i++) { dot += ref[i] * est[i]; rr += ref[i] * ref[i]; }
  if (rr < 1e-12) return NaN;
  const a = dot / rr;
  let s = 0, e = 0;
  for (let i = 0; i < n; i++) {
    const t = a * ref[i];
    s += t * t;
    const d = est[i] - t;
    e += d * d;
  }
  return 10 * Math.log10(Math.max(s, 1e-12) / Math.max(e, 1e-12));
}

/** How far the parts are from adding up to the mix, in dB below the mix (−Infinity = exact; the DSP split is exact by design). */
export function sumErrorDb(mix: Float32Array, parts: Float32Array[]): number {
  let m = 0, e = 0;
  for (let i = 0; i < mix.length; i++) {
    let sum = 0;
    for (const p of parts) sum += p[i] ?? 0;
    m += mix[i] * mix[i];
    e += (mix[i] - sum) ** 2;
  }
  return e === 0 ? -Infinity : 10 * Math.log10(e / Math.max(m, 1e-12));
}

export type PartScores = Record<FinePart, { sdr: number; siSdr: number }>;

/** Scores one split of a case, part by part. */
export function scoreSplit(c: BenchCase, est: Record<FinePart, Float32Array>): PartScores {
  return Object.fromEntries(BENCH_PARTS.map((p) => [p, { sdr: sdr(c.stems[p], est[p]), siSdr: siSdr(c.stems[p], est[p]) }])) as PartScores;
}

/** Mean per part over many cases (NaN entries, e.g. a loop without percussion, are left out), rounded to 0.1 dB. */
export function meanScores(all: PartScores[]): Record<FinePart, { sdr: number; siSdr: number; n: number }> {
  return Object.fromEntries(
    BENCH_PARTS.map((p) => {
      const ok = all.map((s) => s[p]).filter((s) => Number.isFinite(s.sdr));
      const avg = (k: 'sdr' | 'siSdr') => (ok.length ? Math.round((ok.reduce((a, s) => a + s[k], 0) / ok.length) * 10) / 10 : NaN);
      return [p, { sdr: avg('sdr'), siSdr: avg('siSdr'), n: ok.length }];
    }),
  ) as Record<FinePart, { sdr: number; siSdr: number; n: number }>;
}
