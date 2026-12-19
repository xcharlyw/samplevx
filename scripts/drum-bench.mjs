#!/usr/bin/env node
/**
 * Drum split benchmark (#209, phase 0/1 of docs/DRUM-SPLIT-PLAN.md). Offline only, never part of the app build.
 *
 *   node scripts/drum-bench.mjs                    scores the app's DSP split (Kick / Clap + Snare / HiHats / Perc) on synthetic loops
 *   node scripts/drum-bench.mjs --wav <dir>        also writes <dir>/<case>/mix.wav and the four reference parts (for running a model)
 *   node scripts/drum-bench.mjs --eval <dir> [--name <label>]
 *                                                  scores a model's output: <dir>/<case>/{kick,clap,hat,perc}.wav (mono or stereo,
 *                                                  16/24/32-bit PCM or 32-bit float); a missing part counts as silence
 *   --cases <n> (default 12), --bars <n> (default 8)
 */
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drum-bench-'));
const entry = path.join(tmp, 'entry.ts');
fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(root, 'src/lib/drumBench.ts'))};\nexport { makeFineSplitter, transcribeDrums } from ${JSON.stringify(path.join(root, 'src/lib/drumSplit.ts'))};\n`);
const out = path.join(tmp, 'bench.mjs');
await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' });
const B = await import(pathToFileURL(out).href);

const nCases = Number(opt('cases', 12));
const bars = Number(opt('bars', 8));
const cases = Array.from({ length: nCases }, (_, i) => B.benchCase(i + 1, { bars }));

function writeWav(file, data, sampleRate) {
  const buf = Buffer.alloc(44 + data.length * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + data.length * 4, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(3, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sampleRate, 24); buf.writeUInt32LE(sampleRate * 8, 28); buf.writeUInt16LE(8, 32); buf.writeUInt16LE(32, 34);
  buf.write('data', 36); buf.writeUInt32LE(data.length * 8, 40);
  // Stereo float: the models take stereo; both channels are the same.
  const out = Buffer.alloc(44 + data.length * 8);
  buf.copy(out, 0, 0, 44);
  for (let i = 0; i < data.length; i++) { out.writeFloatLE(data[i], 44 + i * 8); out.writeFloatLE(data[i], 48 + i * 8); }
  fs.writeFileSync(file, out);
}

/** Reads a PCM/float WAV into a mono Float32Array (channels averaged). */
function readWav(file) {
  const b = fs.readFileSync(file);
  let off = 12, fmt, data;
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4), size = b.readUInt32LE(off + 4);
    if (id === 'fmt ') fmt = { tag: b.readUInt16LE(off + 8), ch: b.readUInt16LE(off + 10), sr: b.readUInt32LE(off + 12), bits: b.readUInt16LE(off + 22) };
    if (id === 'data') data = b.subarray(off + 8, off + 8 + size);
    off += 8 + size + (size & 1);
  }
  if (!fmt || !data) throw new Error(`${file}: not a WAV`);
  const tag = fmt.tag === 0xfffe ? (fmt.bits === 32 && fmt.float !== false ? 3 : 1) : fmt.tag;
  const bytes = fmt.bits / 8, frames = Math.floor(data.length / (bytes * fmt.ch));
  const outBuf = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let s = 0;
    for (let c = 0; c < fmt.ch; c++) {
      const p = (i * fmt.ch + c) * bytes;
      s += tag === 3 ? (bytes === 8 ? data.readDoubleLE(p) : data.readFloatLE(p))
        : bytes === 2 ? data.readInt16LE(p) / 32768 : bytes === 3 ? data.readIntLE(p, 3) / 8388608 : data.readInt32LE(p) / 2147483648;
    }
    outBuf[i] = s / fmt.ch;
  }
  return { data: outBuf, sampleRate: fmt.sr };
}

const fmt = (v) => (Number.isFinite(v) ? v.toFixed(1).padStart(6) : '     –');
function table(label, mean, extra = '') {
  console.log(`\n${label}${extra}`);
  console.log('part          SDR dB  SI-SDR dB  cases');
  for (const p of B.BENCH_PARTS) console.log(`${p.padEnd(12)} ${fmt(mean[p].sdr)}     ${fmt(mean[p].siSdr)}     ${mean[p].n}`);
}

const wavDir = opt('wav');
if (wavDir) {
  for (const c of cases) {
    const d = path.join(wavDir, c.id);
    fs.mkdirSync(d, { recursive: true });
    writeWav(path.join(d, 'mix.wav'), c.mix, c.sampleRate);
    for (const p of B.BENCH_PARTS) writeWav(path.join(d, `ref_${p}.wav`), c.stems[p], c.sampleRate);
  }
  console.log(`wrote ${cases.length} cases to ${wavDir}`);
}

const evalDir = opt('eval');
if (evalDir) {
  const scores = cases.map((c) => {
    const est = Object.fromEntries(B.BENCH_PARTS.map((p) => {
      const f = path.join(evalDir, c.id, `${p}.wav`);
      if (!fs.existsSync(f)) return [p, new Float32Array(c.mix.length)];
      const w = readWav(f);
      if (w.sampleRate !== c.sampleRate) throw new Error(`${f}: ${w.sampleRate} Hz, expected ${c.sampleRate}`);
      return [p, w.data];
    }));
    return { s: B.scoreSplit(c, est), sum: B.sumErrorDb(c.mix, B.BENCH_PARTS.map((p) => est[p])) };
  });
  const sums = scores.map((x) => x.sum).filter(Number.isFinite);
  table(opt('name', path.basename(evalDir)), B.meanScores(scores.map((x) => x.s)), sums.length ? `  (parts vs mix: ${(sums.reduce((a, v) => a + v, 0) / sums.length).toFixed(1)} dB)` : '');
} else {
  const t0 = Date.now();
  const dsp = cases.map((c) => {
    const split = B.makeFineSplitter([c.mix], c.sampleRate, B.transcribeDrums(c.mix, c.sampleRate, c.bpm));
    const est = Object.fromEntries(B.BENCH_PARTS.map((p) => [p, split.part(p)[0]]));
    return B.scoreSplit(c, est);
  });
  table('DSP split (app today)', B.meanScores(dsp), `  ${cases.length} loops x ${bars} bars, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  console.log('\n0 dB = no better than an empty part. Per case:');
  dsp.forEach((s, i) => console.log(`${cases[i].id.padEnd(18)} ${B.BENCH_PARTS.map((p) => `${p} ${fmt(s[p].sdr)}`).join('  ')}`));
}
fs.rmSync(tmp, { recursive: true, force: true });
