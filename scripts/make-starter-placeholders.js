// Writes the PLACEHOLDER starter kit: public/starter/manifest.json + 25 small test WAVs (5 groups x 5).
// These are synthesized test sounds, NOT Carl Haze / Stanix samples. When the final WAVs arrive, copy them over the files
// (same names) and set "placeholder": false in the manifest: see docs/STARTER-KIT.md. Do not run this script again after that.
// Usage: node scripts/make-starter-placeholders.js
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'public', 'starter');
const SR = 22050;
const BPM = 155;
const BAR = (4 * 60) / BPM;

let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
const hz = (semi) => 440 * Math.pow(2, (semi - 69) / 12);

function wav(samples) {
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  const g = peak > 0 ? 0.7 / peak : 1; // about -3 dBFS
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * g)) * 32767), 44 + i * 2));
  return buf;
}

const make = (sec, fn) => Float64Array.from({ length: Math.round(SR * sec) }, (_, i) => fn(i / SR, i));

const kick = (f0, f1, decay, click) => make(0.5, (t) => {
  const ph = 2 * Math.PI * (f1 * t + ((f0 - f1) * 0.03) * (1 - Math.exp(-t / 0.03)));
  return (Math.sin(ph) * Math.exp(-t / decay) + (t < 0.004 ? rnd() * click : 0)) * Math.min(1, t / 0.0015);
});
const hat = (len, bright) => {
  let prev = 0;
  return make(len + 0.02, (t) => {
    const x = rnd();
    const hp = x - prev * bright; // crude high-pass
    prev = x;
    return hp * Math.exp(-t / (len / 4));
  });
};
const clap = (tail) => make(0.35, (t) => {
  const bursts = [0, 0.012, 0.024].reduce((a, s) => a + (t >= s ? Math.exp(-(t - s) / 0.006) : 0), 0);
  return rnd() * (bursts * 0.5 + Math.exp(-t / tail));
});
const tom = (f) => make(0.35, (t) => Math.sin(2 * Math.PI * f * t * (1 + 0.3 * Math.exp(-t / 0.05))) * Math.exp(-t / 0.12));
const rim = () => make(0.12, (t) => (Math.sin(2 * Math.PI * 1700 * t) + Math.sin(2 * Math.PI * 520 * t)) * Math.exp(-t / 0.015));
const snare = () => make(0.3, (t) => (rnd() * 0.8 + Math.sin(2 * Math.PI * 190 * t)) * Math.exp(-t / 0.09));

// One-bar loops at 155 BPM: 16 steps, a note list of [step, semitone offset from the root, steps long].
function loop(root, steps, wave, cutoffMul) {
  const stepLen = BAR / 16;
  return make(BAR, (t) => {
    let out = 0;
    for (const [s, off, len] of steps) {
      const t0 = t - s * stepLen;
      if (t0 < 0 || t0 > len * stepLen) continue;
      const f = hz(root + off);
      const env = Math.min(1, t0 / 0.004) * Math.exp(-t0 / (len * stepLen * 0.8));
      let v = 0;
      if (wave === 'saw') for (let h = 1; h <= 12 && f * h < SR / 2; h++) v += Math.sin(2 * Math.PI * f * h * t0) / h;
      else v = Math.sin(2 * Math.PI * f * t0) + 0.3 * Math.sin(2 * Math.PI * f * 2 * t0);
      out += v * env * cutoffMul;
    }
    return out;
  });
}

// [file, name, group, type, form, bpm, key, genre, sound]
const KEYS = { F: 41, G: 43, A: 45, C: 36, D: 38 };
const files = [
  ['Kick_01_Hard.wav', 'Kick 01 Hard', 'kick', 'kick', 'shot', null, null, 'Hard Techno', kick(160, 48, 0.16, 0.5)],
  ['Kick_02_Rumble.wav', 'Kick 02 Rumble', 'kick', 'kick', 'shot', null, null, 'Hard Techno', kick(140, 42, 0.32, 0.25)],
  ['Kick_03_Bounce.wav', 'Kick 03 Bounce', 'kick', 'kick', 'shot', null, null, 'Hard Bounce', kick(190, 55, 0.2, 0.4)],
  ['Kick_04_Groove.wav', 'Kick 04 Groove', 'kick', 'kick', 'shot', null, null, 'Hard Groove', kick(150, 50, 0.14, 0.3)],
  ['Kick_05_Schranz.wav', 'Kick 05 Schranz', 'kick', 'kick', 'shot', null, null, 'Schranz', kick(170, 45, 0.24, 0.6)],
  ['Hat_01_Closed.wav', 'Hat 01 Closed', 'hats', 'closedhat', 'shot', null, null, 'Hard Techno', hat(0.05, 0.9)],
  ['Hat_02_Closed_Tight.wav', 'Hat 02 Closed Tight', 'hats', 'closedhat', 'shot', null, null, 'Hard Groove', hat(0.03, 0.95)],
  ['Hat_03_Open.wav', 'Hat 03 Open', 'hats', 'openhat', 'shot', null, null, 'Hard Techno', hat(0.3, 0.9)],
  ['Hat_04_Open_Long.wav', 'Hat 04 Open Long', 'hats', 'openhat', 'shot', null, null, 'Hard Bounce', hat(0.45, 0.85)],
  ['Hat_05_Shaker.wav', 'Hat 05 Shaker', 'hats', 'closedhat', 'shot', null, null, 'Schranz', hat(0.09, 0.7)],
  ['Perc_01_Clap.wav', 'Perc 01 Clap', 'perc', 'clap', 'shot', null, null, 'Hard Techno', clap(0.09)],
  ['Perc_02_Clap_Long.wav', 'Perc 02 Clap Long', 'perc', 'clap', 'shot', null, null, 'Hard Bounce', clap(0.16)],
  ['Perc_03_Snare.wav', 'Perc 03 Snare', 'perc', 'snare', 'shot', null, null, 'Schranz', snare()],
  ['Perc_04_Tom.wav', 'Perc 04 Tom', 'perc', 'perc', 'shot', null, null, 'Hard Groove', tom(120)],
  ['Perc_05_Rim.wav', 'Perc 05 Rim', 'perc', 'perc', 'shot', null, null, 'Hard Techno', rim()],
  ['Bass_01_155_Fmin.wav', 'Bass 01 Rumble', 'bass', 'bass', 'loop', BPM, 'Fmin', 'Hard Techno', loop(KEYS.F, [[2, 0, 2], [6, 0, 2], [10, 0, 2], [14, 0, 2]], 'sine', 1)],
  ['Bass_02_155_Fmin.wav', 'Bass 02 Offbeat', 'bass', 'bass', 'loop', BPM, 'Fmin', 'Hard Techno', loop(KEYS.F, [[2, 0, 1.5], [6, 0, 1.5], [10, 0, 1.5], [14, 3, 1.5]], 'saw', 0.6)],
  ['Bass_03_155_Gmin.wav', 'Bass 03 Bounce', 'bass', 'bass', 'loop', BPM, 'Gmin', 'Hard Bounce', loop(KEYS.G, [[0, 0, 3], [3, 0, 1], [6, 7, 2], [10, 0, 3], [13, 5, 2]], 'sine', 1)],
  ['Bass_04_155_Amin.wav', 'Bass 04 Rolling', 'bass', 'bass', 'loop', BPM, 'Amin', 'Hard Groove', loop(KEYS.A, Array.from({ length: 12 }, (_, i) => [i + 4, i % 4 === 3 ? 12 : 0, 1]), 'saw', 0.5)],
  ['Bass_05_155_Dmin.wav', 'Bass 05 Schranz', 'bass', 'bass', 'loop', BPM, 'Dmin', 'Schranz', loop(KEYS.D, [[1, 0, 1], [3, 0, 1], [5, 0, 1], [9, 0, 1], [11, 0, 1], [13, 1, 1]], 'saw', 0.5)],
  ['Synth_01_155_Fmin.wav', 'Synth 01 Stab', 'synth', 'lead', 'loop', BPM, 'Fmin', 'Hard Techno', loop(KEYS.F + 24, [[0, 0, 2], [3, 3, 2], [8, 0, 2], [11, 7, 2]], 'saw', 0.4)],
  ['Synth_02_155_Fmin.wav', 'Synth 02 Hook', 'synth', 'lead', 'loop', BPM, 'Fmin', 'Hard Bounce', loop(KEYS.F + 24, [[0, 0, 1], [2, 0, 1], [4, 3, 2], [8, 0, 1], [10, 5, 1], [12, 3, 3]], 'saw', 0.4)],
  ['Synth_03_155_Gmin.wav', 'Synth 03 Arp', 'synth', 'seq', 'loop', BPM, 'Gmin', 'Hard Groove', loop(KEYS.G + 24, Array.from({ length: 16 }, (_, i) => [i, [0, 3, 7, 12][i % 4], 1]), 'saw', 0.35)],
  ['Synth_04_155_Amin.wav', 'Synth 04 Screech', 'synth', 'screech', 'loop', BPM, 'Amin', 'Hard Techno', loop(KEYS.A + 36, [[4, 0, 12]], 'saw', 0.3)],
  ['Synth_05_155_Dmin.wav', 'Synth 05 Pad', 'synth', 'pad', 'loop', BPM, 'Dmin', 'Schranz', loop(KEYS.D + 24, [[0, 0, 16], [0, 3, 16], [0, 7, 16]], 'sine', 0.5)],
];

fs.mkdirSync(OUT, { recursive: true });
const entries = files.map(([file, name, group, type, form, bpm, key, genre, pcm]) => {
  fs.writeFileSync(path.join(OUT, file), wav(pcm));
  const e = { file, name, group, type, form, genre, placeholder: true, rev: 1 };
  if (bpm) e.bpm = bpm;
  if (key) e.key = key;
  if (form === 'loop' && group === 'synth') e.warp = 'stretch';
  return e;
});
const manifest = {
  version: 1,
  kit: 'Starter-Kit',
  packId: 'drknss-vol1',
  placeholder: true,
  note: 'PLATZHALTER: synthetische Testklänge, keine Carl-Haze-/Stanix-Samples. Dateien ersetzen, placeholder auf false setzen. Siehe docs/STARTER-KIT.md.',
  entries,
};
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`wrote ${entries.length} placeholder WAVs + manifest.json to ${path.relative(process.cwd(), OUT)}`);
