import { zipSync } from 'fflate';

const mockStored: { id: string; name: string; folder?: string; bytes: number }[] = [];
let mockSamples: any[] = [];
jest.mock('./samples', () => ({
  pickFiles: jest.fn(),
  deleteSample: jest.fn(async () => {}),
  storeSampleAudio: jest.fn(async (s: any, data: ArrayBuffer) => {
    mockStored.push({ id: s.id, name: s.name, folder: s.folder, bytes: data.byteLength });
    return s;
  }),
}));
jest.mock('./stems', () => ({ oneTempo: jest.fn(async (added: any[]) => { mockSamples = mockSamples.map((s) => (added.some((a) => a.id === s.id) ? { ...s, bpm: 155 } : s)); }) }));
const mockToasts: string[] = [];
const mockState: any = {};
jest.mock('./store', () => ({
  getState: () => ({ samples: mockSamples, stemStatus: null }),
  setSamples: (next: any[]) => (mockSamples = next),
  setState: (p: any) => Object.assign(mockState, p),
  toast: (t: string) => mockToasts.push(t),
  errorText: (e: any) => String(e?.message ?? e),
  removeSamples: jest.fn(async (list: any[]) => { mockSamples = mockSamples.filter((s) => !list.includes(s)); }),
}));

import { importColabFiles, zipSources } from './colabImport';

const bytes = (n: number) => new Uint8Array(n).fill(7);

describe('importColabFiles', () => {
  beforeEach(() => {
    mockStored.length = 0;
    mockSamples = [];
    mockToasts.length = 0;
  });
  it('reads Karl\'s ZIP one stem at a time and files it under the tune', async () => {
    const zip = zipSync({
      main_stems: { 'drums.wav': bytes(40), 'bass.wav': bytes(30) },
      granular_drums: { 'drums_(Kick)_MDX23C-DrumSep-aufr33-jarredou.wav': bytes(20), 'drums_(HH)_MDX23C-DrumSep-aufr33-jarredou.wav': bytes(10) },
    });
    expect(zipSources(zip).map((s) => s.path).sort()).toEqual([
      'granular_drums/drums_(HH)_MDX23C-DrumSep-aufr33-jarredou.wav',
      'granular_drums/drums_(Kick)_MDX23C-DrumSep-aufr33-jarredou.wav',
      'main_stems/bass.wav',
      'main_stems/drums.wav',
    ]);
    const added = await importColabFiles([{ name: 'uploaded_mix_all_stems.zip', read: async () => zip.buffer.slice(0) as ArrayBuffer }], 'Kirk');
    expect(mockStored.map((s) => [s.name, s.folder, s.bytes])).toEqual([
      ['Kirk - Drums.wav', 'Stems Export/Kirk', 40],
      ['Kirk - Kick.wav', 'Stems Export/Kirk', 20],
      ['Kirk - HiHats.wav', 'Stems Export/Kirk', 10],
      ['Kirk - Bass.wav', 'Stems Export/Kirk', 30],
    ]);
    expect(added.every((s) => s.id.startsWith('colab:'))).toBe(true);
    expect(mockState.libraryJump).toBe('Stems Export/Kirk');
    expect(mockToasts[0]).toContain('4 Stems von „Kirk“ importiert (155 BPM)');
  });
  it('takes loose WAVs and replaces an earlier import of the same tune', async () => {
    mockSamples = [{ id: 'colab:old', name: 'Kirk - Drums.wav', folder: 'Stems Export/Kirk' }, { id: 'drive:x', name: 'Kirk - Vocal.mp3', folder: 'Stems Export/Kirk' }];
    await importColabFiles([{ name: 'drums.wav', read: async () => bytes(5).buffer }], 'Kirk');
    expect(mockSamples.map((s) => s.id).filter((id) => id === 'colab:old')).toEqual([]);
    expect(mockSamples.some((s) => s.id === 'drive:x')).toBe(true);
  });
  it('says so when nothing is a stem', async () => {
    await expect(importColabFiles([{ name: 'readme.txt', read: async () => bytes(1).buffer }], '')).rejects.toThrow('Keine Stems erkannt');
  });
});
