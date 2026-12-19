import { BENCH_PARTS, benchCase, meanScores, rng, scoreSplit, sdr, siSdr, sumErrorDb } from './drumBench';

const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);

describe('benchCase', () => {
  it('is deterministic per seed and differs between seeds', () => {
    const a = benchCase(3, { bars: 2 });
    const b = benchCase(3, { bars: 2 });
    const c = benchCase(4, { bars: 2 });
    expect(a.id).toBe(b.id);
    expect(Array.from(a.mix.slice(0, 2000))).toEqual(Array.from(b.mix.slice(0, 2000)));
    expect(sdr(a.mix, c.mix.slice(0, a.mix.length))).toBeLessThan(3);
  });

  it('mix is exactly the sum of the parts, tempo in the hard techno range, every part but perc always plays', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const c = benchCase(seed, { bars: 2 });
      expect(c.bpm).toBeGreaterThanOrEqual(145);
      expect(c.bpm).toBeLessThanOrEqual(160);
      expect(sumErrorDb(c.mix, BENCH_PARTS.map((p) => c.stems[p]))).toBeLessThan(-120);
      for (const p of ['kick', 'clap', 'hat'] as const) expect(rms(c.stems[p])).toBeGreaterThan(0.005);
      expect(c.mix.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeLessThan(4);
    }
  });

  it('kicks sit on the beats and the energy of each part lies in its own band', () => {
    const c = benchCase(7, { bars: 1, bpm: 150 });
    const beat = Math.round((60 / 150) * c.sampleRate);
    const at = (x: Float32Array, i: number) => Math.max(...Array.from(x.slice(i, i + 200), Math.abs));
    expect(at(c.stems.kick, 0)).toBeGreaterThan(0.3);
    expect(at(c.stems.kick, beat)).toBeGreaterThan(0.3);
    // A hat has far more zero crossings than a kick.
    const zc = (x: Float32Array) => x.reduce((n, v, i) => (i && Math.sign(v) !== Math.sign(x[i - 1]) ? n + 1 : n), 0);
    expect(zc(c.stems.hat)).toBeGreaterThan(zc(c.stems.kick) * 10);
  });
});

describe('metrics', () => {
  const r = rng(1);
  const ref = Float32Array.from({ length: 4000 }, () => r() - 0.5);

  it('sdr: perfect estimate is huge, silence is 0 dB, half the level is ~6 dB', () => {
    expect(sdr(ref, ref)).toBeGreaterThan(100);
    expect(sdr(ref, new Float32Array(ref.length))).toBeCloseTo(0, 6);
    expect(sdr(ref, ref.map((v) => v * 0.5))).toBeCloseTo(6.02, 1);
    expect(Number.isNaN(sdr(new Float32Array(10), ref))).toBe(true);
  });

  it('siSdr ignores the level but not other signals', () => {
    expect(siSdr(ref, ref.map((v) => v * 0.5))).toBeGreaterThan(100);
    const other = Float32Array.from({ length: 4000 }, () => r() - 0.5);
    const mixed = ref.map((v, i) => v + other[i]);
    expect(siSdr(ref, mixed)).toBeCloseTo(0, 0);
  });

  it('scores and means per part, leaving out silent references', () => {
    const c = benchCase(2, { bars: 1 });
    const perfect = scoreSplit(c, c.stems);
    expect(perfect.kick.sdr).toBeGreaterThan(100);
    const silent = { ...c, stems: { ...c.stems, perc: new Float32Array(c.mix.length) } };
    const m = meanScores([scoreSplit(silent, silent.stems), perfect]);
    expect(m.perc.n).toBe(Number.isFinite(perfect.perc.sdr) ? 1 : 0);
    expect(m.kick.n).toBe(2);
  });
});
