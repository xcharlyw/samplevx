// The MCP tools (supabase/functions/_shared/music.ts, issue #197) build the app's own Project shape without importing app code
// (an Edge Function cannot). This test keeps the two from drifting apart.
import { buildProject, SAMPLER_SETTINGS, STARTER } from '../../supabase/functions/_shared/music';
import { createProject, createTrack, DEFAULT_SYNTH } from './project';
import { SAMPLER_PRESET } from '../audio/synth';
import { parseStarterManifest, starterId } from './starterKit';
import { projectFromDraft, starterIdsOf } from './mcpDraftShape';
import manifest from '../../public/starter/manifest.json';

describe('MCP project shape', () => {
  const built = buildProject({ title: 'Shape', tracks: [{ role: 'kick', pattern: 'x---x---x---x---' }, { role: 'vocal' }] }).project!;

  it('has every key the app\'s createProject / createTrack makes', () => {
    const app = createProject('Shape');
    for (const k of Object.keys(app)) expect(built).toHaveProperty(k);
    expect(built.sceneCount).toBe(app.sceneCount);
    const appTrack = createTrack('kick', app.sceneCount, 'Kick', 'midi');
    for (const k of Object.keys(appTrack)) expect(built.tracks[0]).toHaveProperty(k);
    expect(built.tracks[0].slots).toHaveLength(app.sceneCount);
  });

  it('sampler settings are exactly the app\'s SAMPLER_PRESET, and the app default fills the rest', () => {
    expect(SAMPLER_SETTINGS).toEqual(SAMPLER_PRESET);
    expect({ ...DEFAULT_SYNTH, ...SAMPLER_SETTINGS, sampleId: 'starter:Kick_01_Hard' }).toMatchObject(SAMPLER_PRESET);
  });

  it('knows exactly the Starter-Kit of public/starter/manifest.json', () => {
    const m = parseStarterManifest(manifest)!;
    expect(m).not.toBeNull();
    expect(STARTER.map((s) => s.id).sort()).toEqual(m.entries.map((e) => starterId(e.file)).sort());
    for (const s of STARTER) expect(m.entries.find((e) => starterId(e.file) === s.id)!.group).toBe(s.group);
  });
});

describe('MCP draft import (app side)', () => {
  const built = buildProject({
    title: 'Import',
    bpm: 155,
    tracks: [{ role: 'kick', sound: 'Kick 01 Hard', pattern: 'x---x---x---x---' }, { role: 'bass', notes: [{ pitch: 'F2', start_beat: 0, length_beats: 1 }] }],
  }).project!;
  const draft = { id: 'd1', name: 'Import', bpm: 155, updated_at: '2026-12-14T12:00:00Z', data: built };

  it('turns a built draft into an app project with tracks, notes and sampler intact', () => {
    const p = projectFromDraft(draft)!;
    expect(p.id).toBe(built.id);
    expect(p.tracks).toHaveLength(2);
    expect(p.tracks[0].synth?.sampleId).toBe('starter:Kick_01_Hard');
    expect(p.tracks[1].clips[0].notes?.[0].pitch).toBe(53);
    expect(p.updatedAt).toBe(Date.parse('2026-12-14T12:00:00Z'));
    expect(starterIdsOf(p)).toEqual(['starter:Kick_01_Hard']);
  });

  it('does not copy the connector\'s lyrics / vocal request into the app project', () => {
    const withLyrics = { ...built, lyrics: { title: 't', sections: [], updatedAt: 1 }, vocalRequest: { status: 'queued' } };
    const p = projectFromDraft({ ...draft, data: withLyrics })! as unknown as Record<string, unknown>;
    expect('lyrics' in p).toBe(false);
    expect('vocalRequest' in p).toBe(false);
    expect(p.name).toBe(built.name);
  });

  it('refuses data that is not a project', () => {
    expect(projectFromDraft({ ...draft, data: null })).toBeNull();
    expect(projectFromDraft({ ...draft, data: { tracks: [] } })).toBeNull();
    expect(projectFromDraft({ ...draft, data: 'x' })).toBeNull();
  });
});
