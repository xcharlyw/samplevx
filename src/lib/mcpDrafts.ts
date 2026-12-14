import { db } from '../storage/db';
import type { Project } from '../types';
import { projectFromDraft, starterIdsOf, type McpDraft } from './mcpDraftShape';
import { getState, openProject } from './store';
import { supabase } from './supabase';
import { installStarterKit } from './starter';
import { isStarterSample } from './starterKit';

export type { McpDraft };

// Project drafts built by Claude through the SampleVX MCP connector (issue #197): `mcp_project_drafts.data` holds the app's own Project JSON
// (tracks, MIDI clips, notes, sampler = Starter-Kit sample). The table is closed to the app's keys; two security-definer functions
// (supabase/mcp.sql) hand the signed-in user's own drafts over. Importing saves the project like any other and opens it.

export async function loadMcpDrafts(): Promise<McpDraft[]> {
  const { data, error } = await supabase().rpc('mcp_drafts_list');
  if (error) throw new Error(error.message);
  return ((data ?? []) as McpDraft[]).filter((d) => projectFromDraft(d));
}

export async function removeMcpDraft(id: string): Promise<void> {
  const { error } = await supabase().rpc('mcp_draft_remove', { p_id: id });
  if (error) throw new Error(error.message);
}

/** Saves the draft as a project (the same id again updates it), makes sure the Starter-Kit sounds it plays are in the library, opens it. */
export async function importMcpDraft(d: McpDraft): Promise<string> {
  const project = projectFromDraft(d);
  if (!project) throw new Error('Der Entwurf enthält kein Projekt.');
  const need = starterIdsOf(project);
  let note = '';
  if (need.some((id) => !getState().samples.some((s) => s.id === id))) {
    try {
      await installStarterKit();
    } catch {
      note = ' Das Starter-Kit konnte nicht geladen werden (offline?): die Spuren bleiben stumm, bis es da ist (Library → Starter-Kit laden).';
    }
  }
  await db.putProject(project);
  await openProject(project);
  const midi = project.tracks.filter((t) => t.kind === 'midi').length;
  const notes = project.tracks.reduce((n, t) => n + t.clips.reduce((m, c) => m + (c.notes?.length ?? 0), 0), 0);
  const missing = need.filter((id) => !getState().samples.some((s) => s.id === id && isStarterSample(s)));
  return `„${project.name}“ von Claude geöffnet: ${project.tracks.length} Spuren (${midi} MIDI), ${notes} Noten, ${project.bpm} BPM.${missing.length ? ` Fehlende Starter-Sounds: ${missing.length}.` : ''}${note}`;
}
