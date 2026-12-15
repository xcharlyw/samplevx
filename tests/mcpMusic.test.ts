import { handle, TOOLS, type McpEnv } from '../supabase/functions/mcp/handler';
import { buildProject, lyricStats, releaseCheck, validateLyrics, MAX_LYRIC_CHARS, MAX_LYRIC_LINE, convertNotes, normKey, parseSteps, patternNotes, pickSound, pitchName, pitchOf, STARTER } from '../supabase/functions/_shared/music';
import { oauthConfig, signAccessToken } from '../supabase/functions/_shared/oauth';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '33333333-3333-4333-8333-333333333333';
const TOKEN = 'test-token-'.padEnd(40, 'x');
const env: McpEnv = { token: TOKEN, userId: USER, supabaseUrl: 'https://sb.example', serviceKey: 'service-fake' };

// ---------------------------------------------------------------- pure

describe('pitch', () => {
  it('reads numbers and names (C3 = 60, Ableton naming)', () => {
    expect(pitchOf(60)).toBe(60);
    expect(pitchOf('C3')).toBe(60);
    expect(pitchOf('c3')).toBe(60);
    expect(pitchOf('F2')).toBe(53);
    expect(pitchOf('A#1')).toBe(46);
    expect(pitchOf('Bb1')).toBe(46);
    expect(pitchOf('C-2')).toBe(0);
    expect(pitchOf('G8')).toBe(127);
    expect(pitchOf('48')).toBe(48);
    expect(pitchName(60)).toBe('C3');
    expect(pitchName(53)).toBe('F2');
  });
  it('refuses out of range and nonsense', () => {
    for (const bad of [128, -1, 60.5, 'H3', 'C', 'G#8', '', null, undefined, {}]) expect(pitchOf(bad)).toBeNull();
  });
  it('reads keys', () => {
    expect(normKey('F minor')).toBe('F minor');
    expect(normKey('Fm')).toBe('F minor');
    expect(normKey('f#min')).toBe('F# minor');
    expect(normKey('Bb Major')).toBe('Bb major');
    expect(normKey('C')).toBe('C major');
    expect(normKey('H minor')).toBeNull();
  });
});

describe('convertNotes', () => {
  it('converts beats and steps to bars relative to the clip', () => {
    const r = convertNotes([{ pitch: 'F1', start_beat: 1, length_beats: 0.5, velocity: 1 }, { pitch: 36, start_step: 8, length_steps: 2 }], 4);
    expect(r.errors).toEqual([]);
    expect(r.notes).toEqual([
      { pitch: 41, start: 0.25, length: 0.125, velocity: 1 },
      { pitch: 36, start: 0.5, length: 0.125, velocity: 0.8 },
    ]);
  });
  it('converts MIDI velocity 1..127', () => {
    expect(convertNotes([{ pitch: 60, start_beat: 0, length_beats: 1, velocity: 127 }], 1).notes[0].velocity).toBe(1);
  });
  it('validates pitch, start, length, velocity, clip end', () => {
    const bad = [
      { pitch: 200, start_beat: 0, length_beats: 1 },
      { pitch: 60, start_beat: -1, length_beats: 1 },
      { pitch: 60, start_beat: 0, start_step: 0, length_beats: 1 },
      { pitch: 60, start_beat: 0 },
      { pitch: 60, start_beat: 0, length_beats: 0 },
      { pitch: 60, start_beat: 0, length_beats: 1, velocity: 0 },
      { pitch: 60, start_beat: 3.5, length_beats: 1 },
    ];
    const r = convertNotes(bad, 1);
    expect(r.notes).toHaveLength(0);
    expect(r.errors).toHaveLength(bad.length);
  });
  it('rejects same-pitch overlap but allows chords', () => {
    expect(convertNotes([{ pitch: 60, start_beat: 0, length_beats: 2 }, { pitch: 60, start_beat: 1, length_beats: 1 }], 1).errors[0]).toMatch(/Overlap/);
    const chord = [48, 51, 55].map((pitch) => ({ pitch, start_beat: 0, length_beats: 4 }));
    expect(convertNotes(chord, 1).errors).toEqual([]);
    expect(convertNotes([{ pitch: 60, start_beat: 0, length_beats: 1 }, { pitch: 60, start_beat: 1, length_beats: 1 }], 1).errors).toEqual([]);
  });
  it('limits the count and needs a list', () => {
    expect(convertNotes('x', 1).errors).toHaveLength(1);
    expect(convertNotes(Array.from({ length: 2001 }, () => ({})), 1).errors[0]).toMatch(/At most/);
  });
});

describe('patterns', () => {
  it('parses strings, step lists and booleans', () => {
    const s = parseSteps('x---X---x---x---');
    expect(s).toEqual({ steps: [{ step: 0, accent: false }, { step: 4, accent: true }, { step: 8, accent: false }, { step: 12, accent: false }], length: 16 });
    expect(parseSteps([0, 4, 8, 12])).toMatchObject({ length: 16 });
    expect(parseSteps(Array.from({ length: 16 }, (_, i) => i % 4 === 0))).toMatchObject({ length: 16 });
    expect(typeof parseSteps('x--')).toBe('string');
    expect(typeof parseSteps('hello world 1234')).toBe('string');
  });
  it('repeats over the bars on one pitch', () => {
    const p = parseSteps('x---x---x---x---') as Exclude<ReturnType<typeof parseSteps>, string>;
    const n = patternNotes(p.steps, p.length, 4);
    expect(n).toHaveLength(16);
    expect(n[1].start).toBeCloseTo(0.25);
    expect(new Set(n.map((x) => x.pitch))).toEqual(new Set([60]));
  });
});

describe('starter sounds', () => {
  it('picks exact, closest and fallback sounds and reports substitutions', () => {
    expect(pickSound('kick', 'Kick 01 Hard', null)).toMatchObject({ id: 'starter:Kick_01_Hard', substituted: false });
    expect(pickSound('kick', 'starter:Kick_05_Schranz', null)).toMatchObject({ id: 'starter:Kick_05_Schranz', substituted: false });
    expect(pickSound('kick', 'big schranz kick', null)).toMatchObject({ id: 'starter:Kick_05_Schranz', substituted: true });
    const sub = pickSound('hats', 'Vinyl Crackle', null)!;
    expect(sub.substituted).toBe(true);
    expect(sub.id).toBe('starter:Hat_01_Closed');
    expect(pickSound('bass', undefined, 'G minor')!.id).toBe('starter:Bass_03_155_Gmin');
    expect(pickSound('vocal', 'x', null)).toBeNull();
  });
});

describe('buildProject', () => {
  const ids = (() => { let i = 0; return () => `id-${++i}`; })();
  it('builds the hard techno starter', () => {
    const r = buildProject({
      title: 'Test', genre: 'Hard Techno', bpm: 155, key: 'Fm', bars: 4,
      tracks: [
        { role: 'kick', sound: 'Kick 01 Hard', pattern: 'x---x---x---x---' },
        { role: 'hats', sound: 'Vinyl', pattern: '--x---x---x---x-', pan: 0.3 },
        { role: 'bass', notes: [{ pitch: 'F1', start_step: 2, length_steps: 2 }] },
        { role: 'vocal' },
      ],
    }, ids, 1);
    expect(r.errors).toEqual([]);
    const p = r.project!;
    expect(p).toMatchObject({ name: 'Test', bpm: 155, key: 'F minor', genre: 'Hard Techno' });
    expect(p.tracks.map((t) => t.kind)).toEqual(['midi', 'midi', 'midi', 'audio']);
    expect(p.tracks[0].clips[0].notes).toHaveLength(16);
    expect(p.tracks[0].synth).toMatchObject({ wave: 'sample', sampleId: 'starter:Kick_01_Hard' });
    expect(p.tracks[2].synth).toBeUndefined(); // built-in synth
    expect(p.tracks[1].fx).toEqual({ pan: 0.3 });
    expect(r.substitutions).toHaveLength(1);
    expect(r.substitutions[0].reason).toContain('Vinyl');
  });
  it('collects errors and writes nothing', () => {
    const r = buildProject({ title: '', bpm: 5, key: 'Q', tracks: [] });
    expect(r.project).toBeUndefined();
    expect(r.errors.length).toBeGreaterThanOrEqual(4);
    const t = buildProject({ title: 'x', tracks: [{ role: 'banjo' }, { role: 'kick', pattern: 'x', volume: 9 }, { role: 'vocal', notes: [] }] });
    expect(t.project).toBeUndefined();
    expect(t.errors.join()).toMatch(/role must be/);
  });
});

// ---------------------------------------------------------------- handler (fake database)

type Row = Record<string, unknown>;
function fakeDb() {
  const drafts: Row[] = [];
  const calls: { url: string; method: string }[] = [];
  let n = 0;
  const f = jest.fn(async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url));
    const method = init?.method ?? 'GET';
    calls.push({ url: String(url), method });
    const q = u.searchParams;
    if (u.pathname.endsWith('/mcp_oauth_grants')) return new Response(JSON.stringify([{ id: 'g' }]));
    if (!u.pathname.endsWith('/mcp_project_drafts')) return new Response('[]');
    const match = (r: Row) => [...q.entries()].every(([k, v]) => !/_id$|^id$|name_key|updated_at/.test(k) || !v.startsWith('eq.') || String(r[k]) === v.slice(3));
    const strip = (r: Row) => ({ ...r });
    if (method === 'POST') {
      const row = JSON.parse(String(init!.body));
      if (drafts.some((d) => d.user_id === row.user_id && d.name_key === row.name_key)) return new Response('[]');
      const made = { id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, created_at: 'c', updated_at: `u${n}`, data: null, ...row };
      drafts.push(made);
      return new Response(JSON.stringify([strip(made)]));
    }
    if (method === 'PATCH') {
      const hit = drafts.filter(match);
      const body = JSON.parse(String(init!.body));
      hit.forEach((d) => Object.assign(d, body, { updated_at: `u${++n}` }));
      return new Response(JSON.stringify(hit.map(strip)));
    }
    return new Response(JSON.stringify(drafts.filter(match).map(strip)));
  }) as unknown as typeof fetch;
  return { f, drafts, calls };
}

function rpc(method: string, params?: unknown, auth = `Bearer ${TOKEN}`) {
  return new Request('http://x/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: auth }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
}
const call = async (db: ReturnType<typeof fakeDb>, name: string, args: unknown, e: McpEnv = env, auth?: string) => {
  const res = await handle(rpc('tools/call', { name, arguments: args }, auth), e, db.f);
  if (res.status !== 200) return { status: res.status, body: await res.json().catch(() => null) } as never;
  const r = (await res.json()).result;
  return { text: r.content[0].text as string, isError: !!r.isError, json: () => JSON.parse(r.content[0].text) } as { text: string; isError: boolean; json: () => any };
};

const STARTER_ARGS = {
  title: 'Hard Techno 155', genre: 'Hard Techno', bpm: 155, key: 'F minor', bars: 4,
  tracks: [
    { role: 'kick', sound: 'Kick 01 Hard', pattern: 'x---x---x---x---' },
    { role: 'bass', notes: [{ pitch: 'F1', start_step: 2, length_steps: 2 }, { pitch: 'F1', start_step: 6, length_steps: 2 }] },
    { role: 'lead' },
  ],
  confirm: true,
};

describe('build_project + read + write_midi', () => {
  it('asks before writing, then writes once, no overwrite without replace', async () => {
    const db = fakeDb();
    const ask = await call(db, 'samplevx_build_project', { ...STARTER_ARGS, confirm: undefined });
    expect(ask.text).toContain('Not written yet');
    expect(db.drafts).toHaveLength(0);
    const ok = await call(db, 'samplevx_build_project', STARTER_ARGS);
    expect(ok.json().created.tracks).toHaveLength(3);
    expect(db.drafts).toHaveLength(1);
    const projectId = () => (db.drafts[0].data as { id: string }).id;
    expect(projectId()).toBe(db.drafts[0].id);
    const firstId = projectId();
    const again = await call(db, 'samplevx_build_project', STARTER_ARGS);
    expect(again.text).toContain('already exists');
    const noConfirm = await call(db, 'samplevx_build_project', { ...STARTER_ARGS, replace: true, confirm: undefined });
    expect(noConfirm.text).toContain('REPLACE');
    expect(db.drafts).toHaveLength(1);
    const rep = await call(db, 'samplevx_build_project', { ...STARTER_ARGS, replace: true, bpm: 150 });
    expect(rep.json().created.replaced).toBe(true);
    expect(db.drafts[0].bpm).toBe(150);
    expect(projectId()).toBe(firstId); // the app updates the same project
    expect(db.drafts).toHaveLength(1);
  });

  it('answers validation errors without touching the database', async () => {
    const db = fakeDb();
    const r = await call(db, 'samplevx_build_project', { title: 'x', tracks: [{ role: 'kick', pattern: 'x--' }], confirm: true });
    expect(r.isError).toBe(true);
    expect(db.calls).toHaveLength(0);
  });

  it('lists and reads compactly', async () => {
    const db = fakeDb();
    await call(db, 'samplevx_build_project', STARTER_ARGS);
    const list = (await call(db, 'samplevx_list_projects', {})).json();
    expect(list.projects[0]).toMatchObject({ name: 'Hard Techno 155', bpm: 155, key: 'F minor', track_count: 3 });
    const id = list.projects[0].id;
    const p = (await call(db, 'samplevx_get_project', { id })).json();
    expect(p.tracks.map((t: { role: string }) => t.role)).toEqual(['kick', 'bass', 'lead']);
    expect(p.tracks[0].pattern).toBe('x---x---x---x---');
    expect(p.tracks[0].instrument).toContain('starter:Kick_01_Hard');
    expect(p.tracks[1].notes).toMatchObject({ note_count: 2, pitch_range: { low: 'F1', high: 'F1' } });
    expect(p.arrangement.bars).toBe(4);
    expect(JSON.stringify(p)).not.toContain('"slots"');
  });

  it('writes MIDI: append, overlap, replace needs confirm', async () => {
    const db = fakeDb();
    await call(db, 'samplevx_build_project', STARTER_ARGS);
    const project_id = db.drafts[0].id as string;
    const lead = [{ pitch: 'C4', start_beat: 0, length_beats: 1 }, { pitch: 'Eb4', start_beat: 1, length_beats: 1 }, { pitch: 'G4', start_beat: 2, length_beats: 2 }];
    const w = await call(db, 'samplevx_write_midi', { project_id, role: 'lead', notes: lead });
    expect(w.json().written).toMatchObject({ note_count: 3, added: 3, pitch_range: { low: 'C4', high: 'G4' }, bars: 4, mode: 'append' });
    // append more, overlapping the same pitch -> refused, nothing changes
    const bad = await call(db, 'samplevx_write_midi', { project_id, role: 'lead', notes: [{ pitch: 'C4', start_beat: 0.5, length_beats: 1 }] });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/Overlap/);
    const more = await call(db, 'samplevx_write_midi', { project_id, role: 'lead', notes: [{ pitch: 'C4', start_beat: 4, length_beats: 1 }] });
    expect(more.json().written.note_count).toBe(4);
    // replace without confirm asks
    const ask = await call(db, 'samplevx_write_midi', { project_id, role: 'lead', mode: 'replace', notes: lead });
    expect(ask.text).toContain('REPLACE');
    expect((db.drafts[0].data as any).tracks[2].clips[0].notes).toHaveLength(4);
    const rep = await call(db, 'samplevx_write_midi', { project_id, role: 'lead', mode: 'replace', confirm: true, notes: lead.slice(0, 1) });
    expect(rep.json().written.note_count).toBe(1);
    // chords: three pitches at once
    const ch = await call(db, 'samplevx_write_midi', { project_id, role: 'bass', notes: ['F2', 'Ab2', 'C3'].map((pitch) => ({ pitch, start_beat: 8, length_beats: 4 })) });
    expect(ch.json().written.polyphonic).toBe(true);
  });

  it('rejects bad targets', async () => {
    const db = fakeDb();
    await call(db, 'samplevx_build_project', { ...STARTER_ARGS, tracks: [...STARTER_ARGS.tracks, { role: 'vocal' }, { role: 'lead', name: 'Lead 2' }] });
    const project_id = db.drafts[0].id as string;
    const n = [{ pitch: 60, start_beat: 0, length_beats: 1 }];
    expect((await call(db, 'samplevx_write_midi', { project_id, role: 'vocal', notes: n })).text).toMatch(/audio track/);
    expect((await call(db, 'samplevx_write_midi', { project_id, role: 'lead', notes: n })).text).toMatch(/2 tracks/);
    expect((await call(db, 'samplevx_write_midi', { project_id, notes: n })).text).toMatch(/exactly one/);
    expect((await call(db, 'samplevx_write_midi', { project_id: 'nope', role: 'kick', notes: n })).isError).toBe(true);
    expect((await call(db, 'samplevx_write_midi', { project_id, role: 'kick', notes: n, mode: 'x' })).isError).toBe(true);
    expect((await call(db, 'samplevx_write_midi', { project_id: '99999999-9999-4999-8999-999999999999', role: 'kick', notes: n })).text).toMatch(/No project/);
  });

  it('refuses a write when the project changed since it was read', async () => {
    const db = fakeDb();
    await call(db, 'samplevx_build_project', STARTER_ARGS);
    const project_id = db.drafts[0].id as string;
    const realFetch = db.f;
    let stale = true;
    const f = (async (url: string | URL, init?: RequestInit) => {
      const res = await realFetch(url, init);
      if (stale && (init?.method ?? 'GET') === 'GET') { stale = false; db.drafts[0].updated_at = 'changed'; }
      return res;
    }) as typeof fetch;
    const r = await handle(rpc('tools/call', { name: 'samplevx_write_midi', arguments: { project_id, role: 'lead', notes: [{ pitch: 60, start_beat: 0, length_beats: 1 }] } }), env, f);
    expect((await r.json()).result.content[0].text).toMatch(/changed in the meantime/);
  });

  it('never reads another user\'s project (query is filtered by the token\'s sub)', async () => {
    const db = fakeDb();
    await call(db, 'samplevx_build_project', STARTER_ARGS);
    const id = db.drafts[0].id as string;
    db.drafts[0].user_id = OTHER;
    // the fake keeps user_id out of its matcher on purpose: assert on the request instead
    await call(db, 'samplevx_get_project', { id });
    await call(db, 'samplevx_write_midi', { project_id: id, role: 'lead', notes: [{ pitch: 60, start_beat: 0, length_beats: 1 }] });
    for (const c of db.calls.filter((x) => x.url.includes('mcp_project_drafts') && x.method !== 'POST')) expect(c.url).toContain(`user_id=eq.${USER}`);
  });
});

describe('scope gating', () => {
  const OAUTH = oauthConfig((n) => ({ MCP_OAUTH_SECRET: 'x'.repeat(40) })[n as 'MCP_OAUTH_SECRET'])!;
  const oenv: McpEnv = { supabaseUrl: 'https://sb.example', serviceKey: 'k', oauth: OAUTH };
  const bearer = async (scope: string[]) => `Bearer ${await signAccessToken(OAUTH, { sub: USER, scope, clientId: 'c', grantId: '44444444-4444-4444-8444-444444444444' }, Math.floor(Date.now() / 1000))}`;
  const WRITE_TOOLS = ['samplevx_create_project', 'samplevx_build_project', 'samplevx_write_midi', 'samplevx_set_lyrics'];

  it('hides write tools and answers 403 insufficient_scope without samplevx:write', async () => {
    const db = fakeDb();
    const auth = await bearer(['samplevx:read']);
    const list = (await (await handle(rpc('tools/list', undefined, auth), oenv, db.f)).json()).result.tools.map((t: { name: string }) => t.name);
    for (const w of WRITE_TOOLS) expect(list).not.toContain(w);
    for (const r of ['samplevx_list_projects', 'samplevx_get_project', 'samplevx_release_check']) expect(list).toContain(r);
    for (const w of WRITE_TOOLS) {
      const res = await handle(rpc('tools/call', { name: w, arguments: { confirm: true } }, auth), oenv, db.f);
      expect(res.status).toBe(403);
      expect((await res.json()).error).toBe('insufficient_scope');
    }
    expect(db.calls.filter((c) => c.url.includes('mcp_project_drafts'))).toHaveLength(0);
  });

  it('shows and allows write tools with samplevx:write, per user sub', async () => {
    const db = fakeDb();
    const auth = await bearer(['samplevx:read', 'samplevx:write']);
    const list = (await (await handle(rpc('tools/list', undefined, auth), oenv, db.f)).json()).result.tools.map((t: { name: string }) => t.name);
    for (const w of WRITE_TOOLS) expect(list).toContain(w);
    const r = await call(db, 'samplevx_build_project', STARTER_ARGS, oenv, auth);
    expect(r.json().created.title).toBe('Hard Techno 155');
    expect(db.drafts[0].user_id).toBe(USER);
  });

  it('marks overwriting tools as destructive and every write tool as not read-only', () => {
    for (const n of WRITE_TOOLS) expect((TOOLS.find((t) => t.name === n)!.annotations as { readOnlyHint: boolean }).readOnlyHint).toBe(false);
    for (const n of ['samplevx_build_project', 'samplevx_write_midi', 'samplevx_set_lyrics']) expect((TOOLS.find((t) => t.name === n)!.annotations as { destructiveHint: boolean }).destructiveHint).toBe(true);
  });
});

// ---------------------------------------------------------------- lyrics + release check (issue #198)

const LYR = [{ type: 'verse', text: 'Dunkle Halle, Bass im Bauch\nLicht geht aus' }, { type: 'drop', text: 'HARD TECHNO' }];

describe('validateLyrics', () => {
  it('accepts sections and keeps the text line by line', () => {
    const r = validateLyrics({ title: ' Nacht ', sections: [{ type: 'verse', text: ' a \r\n\n b ' }] });
    expect(r.errors).toEqual([]);
    expect(r.lyrics).toMatchObject({ title: 'Nacht', sections: [{ type: 'verse', text: 'a\nb' }] });
    expect(lyricStats(r.lyrics!.sections)).toEqual({ sections: 1, lines: 2, chars: 3 });
  });
  it('checks types, empty text, line and total limits', () => {
    expect(validateLyrics({ sections: [] }).errors[0]).toMatch(/at least one/);
    expect(validateLyrics({ sections: [{ type: 'hook', text: 'x' }] }).errors[0]).toMatch(/type must be/);
    expect(validateLyrics({ sections: [{ type: 'verse', text: '  \n ' }] }).errors[0]).toMatch(/empty/);
    expect(validateLyrics({ sections: [{ type: 'verse', text: 'x'.repeat(MAX_LYRIC_LINE + 1) }] }).errors[0]).toMatch(/line 1/);
    const long = Array.from({ length: 16 }, () => ({ type: 'verse', text: Array.from({ length: 4 }, () => 'y'.repeat(60)).join('\n') }));
    expect(validateLyrics({ sections: long }).errors[0]).toContain(String(MAX_LYRIC_CHARS));
    expect(validateLyrics({ sections: Array.from({ length: 17 }, () => ({ type: 'verse', text: 'a' })) }).errors[0]).toMatch(/At most 16/);
  });
  it('mirrors the app\'s vocal limits', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '../api/vocals.ts'), 'utf8');
    expect(src).toContain(`MAX_SPEAK_CHARS = ${MAX_LYRIC_CHARS}`);
    expect(src).toContain(`MAX_LINE_CHARS = ${MAX_LYRIC_LINE}`);
  });
});

describe('samplevx_set_lyrics', () => {
  const setup = async () => {
    const db = fakeDb();
    await call(db, 'samplevx_build_project', STARTER_ARGS);
    return { db, project_id: db.drafts[0].id as string };
  };
  it('saves new lyrics without confirm and does not queue a vocal', async () => {
    const { db, project_id } = await setup();
    const r = await call(db, 'samplevx_set_lyrics', { project_id, title: 'Nacht', sections: LYR });
    expect(r.json().saved).toMatchObject({ title: 'Nacht', lines: 3, sections: 2, replaced: false });
    expect(r.json().saved.text).toBe('Dunkle Halle, Bass im Bauch\nLicht geht aus\n\nHARD TECHNO');
    expect(r.json().vocal.status).toBe('none');
    expect((db.drafts[0].data as any).vocalRequest).toBeUndefined();
  });
  it('replacing lyrics needs confirm', async () => {
    const { db, project_id } = await setup();
    await call(db, 'samplevx_set_lyrics', { project_id, sections: LYR });
    const ask = await call(db, 'samplevx_set_lyrics', { project_id, sections: [{ type: 'chorus', text: 'neu' }] });
    expect(ask.text).toContain('REPLACE');
    expect((db.drafts[0].data as any).lyrics.sections).toHaveLength(2);
    const ok = await call(db, 'samplevx_set_lyrics', { project_id, sections: [{ type: 'chorus', text: 'neu' }], confirm: true });
    expect(ok.json().saved.replaced).toBe(true);
  });
  it('queues the vocal only with generate + confirm, says it is speech and spends nothing', async () => {
    const { db, project_id } = await setup();
    const ask = await call(db, 'samplevx_set_lyrics', { project_id, sections: LYR, generate: true });
    expect(ask.text).toContain('Not queued yet');
    expect(ask.text).toMatch(/not singing/);
    expect((db.drafts[0].data as any).lyrics).toBeUndefined();
    const ok = await call(db, 'samplevx_set_lyrics', { project_id, sections: LYR, generate: true, confirm: true });
    expect(ok.json().vocal).toMatchObject({ status: 'queued', mode: 'speech' });
    expect(ok.json().vocal.note).toMatch(/does not sing/);
    expect((db.drafts[0].data as any).vocalRequest).toMatchObject({ status: 'queued', lines: 3, mode: 'speech' });
    expect(db.calls.every((c) => c.url.startsWith('https://sb.example'))).toBe(true); // no ElevenLabs call
  });
  it('refuses bad input without touching the database; reports a stale write', async () => {
    const { db, project_id } = await setup();
    const before = db.calls.length;
    expect((await call(db, 'samplevx_set_lyrics', { project_id, sections: [{ type: 'verse', text: '' }] })).isError).toBe(true);
    expect((await call(db, 'samplevx_set_lyrics', { project_id: 'x', sections: LYR })).isError).toBe(true);
    expect((await call(db, 'samplevx_set_lyrics', { project_id, sections: LYR, generate: 'yes' })).isError).toBe(true);
    expect(db.calls.length).toBe(before);
    expect((await call(db, 'samplevx_set_lyrics', { project_id: '99999999-9999-4999-8999-999999999999', sections: LYR })).text).toMatch(/No project/);
  });
  it('only touches the caller\'s rows', async () => {
    const { db, project_id } = await setup();
    await call(db, 'samplevx_set_lyrics', { project_id, sections: LYR });
    for (const c of db.calls.filter((x) => x.url.includes('mcp_project_drafts') && x.method !== 'POST')) expect(c.url).toContain(`user_id=eq.${USER}`);
  });
});

describe('release check', () => {
  const built = (a: object = {}) => buildProject({ ...STARTER_ARGS, ...a }).project!;
  const status = (r: ReturnType<typeof releaseCheck>, id: string) => r.checklist.find((c) => c.id === id)!.status;
  it('flags a short starter and names next steps with tools', () => {
    const r = releaseCheck(built());
    expect(status(r, 'duration')).toBe('warn');
    expect(status(r, 'bpm')).toBe('pass');
    expect(status(r, 'role_kick')).toBe('pass');
    expect(status(r, 'role_bass')).toBe('pass');
    expect(status(r, 'empty')).toBe('warn'); // the lead is empty
    expect(status(r, 'cover')).toBe('missing');
    expect(status(r, 'lyrics')).toBe('warn');
    expect(r.ready).toBe(false);
    expect(r.next_steps.join('\n')).toMatch(/samplevx_write_midi/);
    expect(r.note).toMatch(/No audio was analysed/);
  });
  it('finds missing roles and notes', () => {
    const r = releaseCheck(built({ tracks: [{ role: 'hats', pattern: 'x-x-x-x-x-x-x-x-' }] }));
    expect(status(r, 'role_kick')).toBe('missing');
    expect(status(r, 'role_bass')).toBe('missing');
    expect(status(r, 'role_lead')).toBe('missing');
    expect(status(r, 'tracks')).toBe('warn');
    expect(r.counts.missing).toBeGreaterThanOrEqual(4);
  });
  it('treats an empty vocal track as fine and a long project as passing', () => {
    const p = built({ bars: 64, tracks: [{ role: 'kick', pattern: 'x---x---x---x---' }, { role: 'bass', notes: [{ pitch: 'F1', start_step: 0, length_steps: 2 }] }, { role: 'lead', notes: [{ pitch: 'C4', start_beat: 0, length_beats: 1 }] }, { role: 'vocal' }] });
    const r = releaseCheck(p);
    expect(status(r, 'duration')).toBe('pass');
    expect(status(r, 'empty')).toBe('pass');
    expect(status(r, 'notes')).toBe('pass');
  });
  it('knows lyrics and a queued vocal', () => {
    const lyr = validateLyrics({ sections: LYR }).lyrics!;
    expect(status(releaseCheck(built(), lyr), 'lyrics')).toBe('pass');
    expect(status(releaseCheck(built(), lyr), 'vocal')).toBe('missing');
    const q = releaseCheck(built(), lyr, { status: 'queued', queuedAt: 1, chars: 5, lines: 1, mode: 'speech' });
    expect(status(q, 'vocal')).toBe('warn');
  });
  it('flags a default title and an empty project', () => {
    expect(status(releaseCheck({ ...built(), name: 'Neues Projekt' }), 'title')).toBe('warn');
    const empty = releaseCheck({ ...built(), tracks: [] });
    expect(status(empty, 'duration')).toBe('missing');
    expect(status(empty, 'tracks')).toBe('missing');
  });
  it('is read-only and works with the read scope', async () => {
    const db = fakeDb();
    await call(db, 'samplevx_build_project', STARTER_ARGS);
    const writes = () => db.calls.filter((c) => c.method !== 'GET').length;
    const w0 = writes();
    const r = await call(db, 'samplevx_release_check', { project_id: db.drafts[0].id });
    expect(r.json().checklist.length).toBeGreaterThan(10);
    expect(writes()).toBe(w0);
    expect((TOOLS.find((t) => t.name === 'samplevx_release_check')!.annotations as { readOnlyHint: boolean }).readOnlyHint).toBe(true);
    expect((await call(db, 'samplevx_release_check', { project_id: 'x' })).isError).toBe(true);
  });
});
