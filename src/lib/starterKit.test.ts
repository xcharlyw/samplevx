import { encodeWav } from '../audio/wav';
import { normalizeWav16, parseStarterManifest, starterContentsText, starterId, starterSampleOf, starterToInstall, PLACEHOLDER_TAG } from './starterKit';
import manifestJson from '../../public/starter/manifest.json';
import fs from 'fs';
import path from 'path';

const entry = (o: Record<string, unknown>) => ({ file: 'Kick_01.wav', name: 'Kick 01', group: 'kick', type: 'kick', form: 'shot', genre: 'Hard Techno', ...o });

describe('parseStarterManifest', () => {
  it('keeps valid entries, drops unsafe or unknown ones', () => {
    const m = parseStarterManifest({ entries: [entry({}), entry({ file: '../x.wav' }), entry({ file: 'a/b.wav' }), entry({ file: 'c.mp3' }), entry({ file: 'd.wav', group: 'nope' }), entry({ file: 'Kick_01.wav' })] })!;
    expect(m.entries.map((e) => e.file)).toEqual(['Kick_01.wav']);
  });
  it('reads key, tempo only for loops, placeholder default true', () => {
    const m = parseStarterManifest({ entries: [entry({ file: 'S.wav', form: 'loop', bpm: 155, key: 'Fmin', group: 'synth', type: 'lead' }), entry({ file: 'K.wav', bpm: 150 })] })!;
    expect(m.entries[0]).toMatchObject({ bpm: 155, key: 'F minor', placeholder: true, rev: 1 });
    expect(m.entries[1].bpm).toBeUndefined();
    expect(parseStarterManifest({ entries: [entry({ placeholder: false })] })!.entries[0].placeholder).toBe(false);
  });
  it('rejects a manifest without a list', () => {
    expect(parseStarterManifest({})).toBeNull();
    expect(parseStarterManifest(null)).toBeNull();
  });
});

describe('starterSampleOf', () => {
  it('marks a placeholder in the name and files it by type', () => {
    const e = parseStarterManifest({ entries: [entry({ file: 'Bass_01_155_Fmin.wav', group: 'bass', type: 'bass', form: 'loop', bpm: 155, key: 'Fmin' })] })!.entries[0];
    const s = starterSampleOf(e, 1000, 5);
    expect(s).toMatchObject({ id: 'starter:Bass_01_155_Fmin', category: 'synth', form: 'loop', bpm: 155, key: 'F minor', folder: 'Starter-Kit/Bass', starterRev: 1 });
    expect(s.name.endsWith(PLACEHOLDER_TAG)).toBe(true);
    expect(starterSampleOf({ ...e, placeholder: false }, 1).name).toBe(e.name);
  });
  it('a one-shot has no tempo and no warp', () => {
    const s = starterSampleOf(parseStarterManifest({ entries: [entry({})] })!.entries[0], 1);
    expect(s.bpm).toBeUndefined();
    expect(s.warp).toBeUndefined();
    expect(s.category).toBe('kick');
  });
});

describe('starterToInstall', () => {
  const m = parseStarterManifest({ entries: [entry({ file: 'A.wav' }), entry({ file: 'B.wav', rev: 2 })] })!;
  it('lists missing and outdated files only', () => {
    expect(starterToInstall(m, []).length).toBe(2);
    expect(starterToInstall(m, [{ id: starterId('A.wav'), starterRev: 1 }, { id: starterId('B.wav'), starterRev: 1 }]).map((e) => e.file)).toEqual(['B.wav']);
    expect(starterToInstall(m, [{ id: starterId('A.wav'), starterRev: 1 }, { id: starterId('B.wav'), starterRev: 2 }])).toEqual([]);
  });
});

describe('normalizeWav16', () => {
  const peakOf = (buf: ArrayBuffer) => {
    const v = new DataView(buf);
    let p = 0;
    for (let i = 44; i + 1 < buf.byteLength; i += 2) p = Math.max(p, Math.abs(v.getInt16(i, true)));
    return p / 32767;
  };
  it('brings a quiet and a hot file to -1 dBFS', () => {
    const sine = (amp: number) => encodeWav({ sampleRate: 22050, channels: [Float32Array.from({ length: 2000 }, (_, i) => amp * Math.sin(i / 7))] });
    for (const amp of [0.1, 1]) expect(20 * Math.log10(peakOf(normalizeWav16(sine(amp))))).toBeCloseTo(-1, 1);
  });
  it('leaves silence and non-WAV data alone', () => {
    const silent = encodeWav({ sampleRate: 22050, channels: [new Float32Array(100)] });
    expect(normalizeWav16(silent)).toBe(silent);
    const junk = new ArrayBuffer(10);
    expect(normalizeWav16(junk)).toBe(junk);
  });
});

describe('the shipped placeholder kit (public/starter)', () => {
  const m = parseStarterManifest(manifestJson)!;
  it('is 5 groups x 5, all marked as placeholders, every file exists as a WAV', () => {
    expect(m.entries.length).toBe(25);
    for (const g of ['kick', 'hats', 'perc', 'bass', 'synth']) expect(m.entries.filter((e) => e.group === g).length).toBe(5);
    expect(m.entries.every((e) => e.placeholder)).toBe(true);
    for (const e of m.entries) {
      const bytes = fs.readFileSync(path.join(__dirname, '../../public/starter', e.file));
      expect(bytes.subarray(0, 4).toString()).toBe('RIFF');
    }
    expect(starterContentsText(m)).toContain('5 Kick');
  });
  it('loops carry tempo and key, the four genres appear', () => {
    for (const e of m.entries.filter((x) => x.form === 'loop')) expect(e.bpm && e.key).toBeTruthy();
    expect(new Set(m.entries.map((e) => e.genre)).size).toBe(4);
  });
});
