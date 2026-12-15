import { arrangeProject, buildProject, parseSections, tileNotes, type Project } from '../supabase/functions/_shared/music';
import { handle, type McpEnv } from '../supabase/functions/mcp/handler';

let n = 0;
const id = () => `id-${++n}`;
const SECTIONS = [{ name: 'Intro', bars: 8 }, { name: 'Drop', bars: 16 }, { name: 'Outro', bars: 4 }];
const KICK = 'x---x---x---x---';

describe('song sections (issue #197 part B)', () => {
  it('validates sections', () => {
    expect(parseSections([{ name: 'A', bars: 8 }, { name: 'a', bars: 8 }]).errors[0]).toContain('twice');
    expect(parseSections([{ name: 'A', bars: 0 }]).errors).toHaveLength(1);
    expect(parseSections([{ name: 'A', bars: 128 }, { name: 'B', bars: 128 }, { name: 'C', bars: 1 }]).errors[0]).toContain('256');
    expect(parseSections([]).errors).toHaveLength(1);
    expect(parseSections(SECTIONS).sections.map((s) => s.start)).toEqual([0, 8, 24]);
  });

  it('tiles a block over a length and cuts at the end', () => {
    const block = [{ pitch: 60, start: 0, length: 0.25, velocity: 0.8 }, { pitch: 62, start: 0.75, length: 0.5, velocity: 0.8 }];
    const t = tileNotes(block, 1, 2.5);
    expect(t.filter((x) => x.pitch === 60).map((x) => x.start)).toEqual([0, 1, 2]);
    expect(t.find((x) => x.pitch === 62 && x.start === 2.75)).toBeUndefined();
    expect(t.filter((x) => x.pitch === 62).map((x) => x.start)).toEqual([0.75, 1.75]);
    expect(tileNotes([{ pitch: 60, start: 0.75, length: 0.5, velocity: 1 }], 1, 1)[0].length).toBe(0.25);
  });

  it('builds one clip per section, markers and variants', () => {
    const r = buildProject({
      title: 'Song', sections: SECTIONS, bars: 4,
      tracks: [
        { role: 'kick', pattern: KICK, bars: 1, plays_in: ['drop', 'Outro'] },
        { role: 'hats', pattern: '--x---x---x---x-', bars: 1, variants: { Intro: { pattern: 'x-------x-------' } } },
      ],
    }, id);
    expect(r.errors).toEqual([]);
    const p = r.project!;
    expect(p.markers!.map((m) => [m.name, m.bar])).toEqual([['Intro', 0], ['Drop', 8], ['Outro', 24]]);
    const kick = p.tracks[0];
    expect(kick.clips.map((c) => [c.start, c.length])).toEqual([[8, 16], [24, 4]]);
    expect(kick.clips[0].notes).toHaveLength(16 * 4);
    const hats = p.tracks[1];
    expect(hats.clips.map((c) => c.start)).toEqual([0, 8, 24]);
    expect(hats.clips[0].notes).toHaveLength(8 * 2); // 2 hits per bar over the 8-bar intro
    expect(hats.clips[1].notes).toHaveLength(4 * 16);
  });

  it('reports bad plays_in, variants and the note cap', () => {
    const bad = buildProject({ title: 'S', sections: SECTIONS, tracks: [{ role: 'kick', pattern: KICK, plays_in: ['Nope'], variants: { Bridge: { pattern: KICK } } }] }, id);
    expect(bad.project).toBeUndefined();
    expect(bad.errors.join()).toContain('plays_in "Nope"');
    expect(bad.errors.join()).toContain('"Bridge" is not a section');
    const big = buildProject({ title: 'S', sections: [{ name: 'A', bars: 128 }, { name: 'B', bars: 128 }], tracks: Array.from({ length: 6 }, () => ({ role: 'hats', pattern: 'xxxxxxxxxxxxxxxx', bars: 1 })) }, id);
    expect(big.errors.join()).toContain('more than 20000 notes');
  });

  it('keeps the old behaviour without sections', () => {
    const r = buildProject({ title: 'Old', bars: 4, tracks: [{ role: 'kick', pattern: KICK }] }, id);
    expect(r.project!.markers).toBeUndefined();
    expect(r.project!.tracks[0].clips).toHaveLength(1);
    expect(r.project!.tracks[0].clips[0].length).toBe(4);
  });

  it('arranges: copy, sections, all-or-nothing', () => {
    const p = buildProject({ title: 'A', bars: 4, tracks: [{ role: 'kick', pattern: KICK }] }, id).project!;
    const ok = arrangeProject(p, [{ op: 'copy', role: 'kick', from_bar: 1, to_bar: 5, times: 2 }, { op: 'section', name: 'Drop', bar: 5 }, { op: 'section', name: 'drop', bar: 9 }], id);
    expect(ok.errors).toEqual([]);
    expect(ok.project.tracks[0].clips.map((c) => c.start)).toEqual([0, 4, 8]);
    expect(ok.project.markers!.map((m) => [m.name, m.bar])).toEqual([['drop', 8]]);
    expect(p.tracks[0].clips).toHaveLength(1); // input untouched
    const bad = arrangeProject(p, [{ op: 'copy', role: 'kick', from_bar: 1, to_bar: 3 }, { op: 'remove_section', name: 'x' }], id);
    expect(bad.errors).toHaveLength(2);
    expect(bad.errors[0]).toContain('overlap');
  });
});

describe('write_midi start_bar and samplevx_arrange over MCP', () => {
  const TOKEN = 'test-token-'.padEnd(40, 'x');
  const env: McpEnv = { token: TOKEN, userId: '11111111-1111-4111-8111-111111111111', supabaseUrl: 'https://sb.example', serviceKey: 'service-fake' };
  const PID = '33333333-3333-4333-8333-333333333333';
  function setup() {
    const project: Project = buildProject({ title: 'Song', sections: [{ name: 'A', bars: 4 }, { name: 'B', bars: 4 }], bars: 4, tracks: [{ role: 'bass', notes: [{ pitch: 'F1', start_beat: 0, length_beats: 1 }], bars: 4 }] }, id).project!;
    const row: Record<string, unknown> = { id: PID, name: 'Song', bpm: 155, created_at: 'c', updated_at: 'u1', data: project };
    const f = jest.fn(async (url: string | URL, init?: RequestInit) => {
      if (String(url).includes('/mcp_project_drafts')) {
        if (init?.method === 'PATCH') {
          Object.assign(row, JSON.parse(String(init.body)));
          return new Response(JSON.stringify([row]));
        }
        return new Response(JSON.stringify([row]));
      }
      return new Response('[]');
    }) as unknown as typeof fetch;
    const call = async (name: string, args: unknown) => {
      const res = await handle(new Request('http://x/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), env, f);
      return (await res.json()).result as { isError?: boolean; content: { text: string }[] };
    };
    return { row, call, data: () => row.data as Project };
  }
  const note = { pitch: 'G1', start_beat: 0, length_beats: 1 };

  it('asks for start_bar when a track has several clips', async () => {
    const s = setup();
    const r = await s.call('samplevx_write_midi', { project_id: PID, role: 'bass', notes: [note] });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain('give start_bar');
  });

  it('edits the clip at start_bar and leaves the others alone', async () => {
    const s = setup();
    const r = await s.call('samplevx_write_midi', { project_id: PID, role: 'bass', start_bar: 5, notes: [note] });
    expect(r.isError).toBeUndefined();
    const clips = s.data().tracks[0].clips;
    expect(clips.map((c) => [c.start, c.notes!.length])).toEqual([[0, 1], [4, 2]]);
  });

  it('makes a new clip at a free bar and refuses an overlap', async () => {
    const s = setup();
    const ok = await s.call('samplevx_write_midi', { project_id: PID, role: 'bass', start_bar: 9, bars: 2, notes: [note] });
    expect(ok.isError).toBeUndefined();
    expect(s.data().tracks[0].clips.map((c) => c.start)).toEqual([0, 4, 8]);
    const no = await s.call('samplevx_write_midi', { project_id: PID, role: 'bass', start_bar: 7, bars: 4, notes: [note] });
    expect(no.isError).toBe(true);
    expect(no.content[0].text).toContain('overlap');
  });

  it('arranges through the tool', async () => {
    const s = setup();
    const r = await s.call('samplevx_arrange', { project_id: PID, ops: [{ op: 'copy', role: 'bass', from_bar: 1, to_bar: 9 }, { op: 'section', name: 'C', bar: 9 }] });
    expect(r.isError).toBeUndefined();
    expect(s.data().tracks[0].clips.map((c) => c.start)).toEqual([0, 4, 8]);
    expect(s.data().markers!.map((m) => m.name)).toEqual(['A', 'B', 'C']);
    const bad = await s.call('samplevx_arrange', { project_id: PID, ops: [{ op: 'copy', role: 'bass', from_bar: 2, to_bar: 20 }] });
    expect(bad.isError).toBe(true);
  });
});
