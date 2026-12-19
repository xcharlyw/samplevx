const mockFiles = new Map<string, { name: string; parents?: string[]; data: Uint8Array }>();
let mockNext = 0;
jest.mock('./drive', () => ({
  driveLinked: async () => true,
  createFile: jest.fn(async (meta: any, data?: Uint8Array) => {
    const id = `f${++mockNext}`;
    mockFiles.set(id, { name: meta.name, parents: meta.parents, data: data ?? new Uint8Array(0) });
    return { id, name: meta.name };
  }),
  download: jest.fn(async (id: string) => {
    const f = mockFiles.get(id);
    if (!f) throw new Error('missing');
    return f.data.slice().buffer;
  }),
  childrenOf: jest.fn(async (parent: string) =>
    [...mockFiles.entries()].filter(([, f]) => f.parents?.includes(parent)).map(([id, f]) => ({ id, name: f.name, size: String(f.data.length) })),
  ),
}));
jest.mock('./stems', () => ({ uploadTuneSource: jest.fn(async () => ({ tuneDir: { id: 'dir' }, sourceId: 'src' })) }));
jest.mock('./samples', () => ({ pickFile: jest.fn() }));
jest.mock('./sync', () => ({ sampleData: jest.fn() }));
const mockImported: { picked: string[]; tune: string; sizes: number[] }[] = [];
jest.mock('./colabImport', () => ({
  importColabFiles: jest.fn(async (picked: any[], tune: string) => {
    const sizes: number[] = [];
    for (const p of picked) sizes.push((await p.read()).byteLength);
    mockImported.push({ picked: picked.map((p) => p.name), tune, sizes });
    return [];
  }),
}));
const mockKv = new Map<string, unknown>();
jest.mock('../storage/db', () => ({ db: { getKv: async (k: string) => mockKv.get(k), setKv: async (k: string, v: unknown) => void mockKv.set(k, v) } }));
const mockState: any = {};
const mockToasts: string[] = [];
jest.mock('./store', () => ({
  setState: (p: any) => Object.assign(mockState, p),
  toast: (t: string) => mockToasts.push(t),
  errorText: (e: any) => String(e?.message ?? e),
}));

import { SILENT_LIMIT_MS } from './colabJob';
import { _resetColabRun, cancelColabJob, pollColabJob, resumeColabJob, startColabJob } from './colabRun';

const enc = (s: string) => new TextEncoder().encode(s);
const jobId = () => [...mockFiles.entries()].find(([, f]) => f.name === '_samplevx_job.json')![0];
const write = (name: string, data: Uint8Array) => {
  const id = [...mockFiles.entries()].find(([, f]) => f.name === name)![0];
  mockFiles.get(id)!.data = data;
};

describe('colab run', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    _resetColabRun();
    mockFiles.clear();
    mockKv.clear();
    mockImported.length = 0;
    mockToasts.length = 0;
    for (const k of Object.keys(mockState)) delete mockState[k];
  });
  afterEach(() => jest.useRealTimers());

  it('prepares the job, follows Colab and imports the filled stems', async () => {
    await startColabJob({ name: 'Kirk - The Clock.mp3', data: new ArrayBuffer(10) });
    const names = [...mockFiles.values()].map((f) => f.name);
    expect(names).toHaveLength(11);
    expect(names).toContain('Kirk - The Clock - Kick.wav');
    expect(mockKv.get('colabJob')).toMatchObject({ tune: 'Kirk - The Clock', folderId: 'dir' });
    expect(mockState.colabJob).toMatchObject({ ready: true });
    expect(mockState.colabJob.line).toContain('Strg+F9');

    mockFiles.get(jobId())!.data = enc('{"status":"running","step":"Stems trennen","pct":40}');
    await pollColabJob();
    expect(mockState.colabJob.line).toBe('Colab: Stems trennen 40 %');

    write('Kirk - The Clock - Drums.wav', new Uint8Array(500));
    write('Kirk - The Clock - Kick.wav', new Uint8Array(300));
    mockFiles.get(jobId())!.data = enc('{"status":"done","stems":["Drums","Kick"]}');
    await pollColabJob();
    expect(mockImported).toEqual([{ picked: ['Kirk - The Clock - Drums.wav', 'Kirk - The Clock - Kick.wav'], tune: 'Kirk - The Clock', sizes: [500, 300] }]);
    expect(mockState.colabJob).toBeNull();
    expect(mockKv.get('colabJob')).toBeNull();
  });

  it('shows Colab\'s error and forgets the job', async () => {
    await startColabJob({ name: 'T.wav', data: new ArrayBuffer(4) });
    mockFiles.get(jobId())!.data = enc('{"status":"error","message":"Kein LOOPVX-Ordner"}');
    await pollColabJob();
    expect(mockState.colabJob).toMatchObject({ failed: true });
    expect(mockState.colabJob.line).toContain('Kein LOOPVX-Ordner');
    expect(mockKv.get('colabJob')).toBeNull();
  });

  it('says so when Colab is done but the stems are not visible', async () => {
    await startColabJob({ name: 'T.wav', data: new ArrayBuffer(4) });
    mockFiles.get(jobId())!.data = enc('{"status":"done"}');
    await pollColabJob();
    expect(mockImported).toHaveLength(0);
    expect(mockState.colabJob.line).toContain('Colab-Stems importieren');
  });

  it('stops after a long silence', async () => {
    await startColabJob({ name: 'T.wav', data: new ArrayBuffer(4) });
    await pollColabJob(Date.now());
    await pollColabJob(Date.now() + SILENT_LIMIT_MS + 1000);
    expect(mockState.colabJob.failed).toBe(true);
    expect(mockState.colabJob.line).toContain('Keine Rückmeldung');
  });

  it('refuses a second job, cancels and resumes a stored one', async () => {
    await startColabJob({ name: 'T.wav', data: new ArrayBuffer(4) });
    await startColabJob({ name: 'U.wav', data: new ArrayBuffer(4) });
    expect(mockToasts[0]).toContain('schon ein Colab-Auftrag');
    const stored = mockKv.get('colabJob');
    _resetColabRun();
    mockKv.set('colabJob', stored);
    await resumeColabJob();
    expect(mockState.colabJob).toMatchObject({ tune: 'T' });
    await cancelColabJob();
    expect(mockState.colabJob).toBeNull();
    expect(mockKv.get('colabJob')).toBeNull();
  });
});
