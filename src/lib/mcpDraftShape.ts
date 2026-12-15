import type { Project } from '../types';
import { createProject } from './project';

// Pure part of the MCP draft import (no store, no network), so jest can load it. Runtime: mcpDrafts.ts.

export interface McpDraft {
  id: string;
  name: string;
  bpm: number;
  created_at: string;
  updated_at: string;
  data: Project;
}

/** The draft's data as a project the app can open, or null when it is not one (tracks missing). Missing fields come from a fresh project. */
export function projectFromDraft(d: Pick<McpDraft, 'id' | 'name' | 'bpm' | 'updated_at'> & { data: unknown }): Project | null {
  const raw = d.data as Partial<Project> | null;
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tracks) || raw.tracks.length === 0) return null;
  const base = createProject(d.name, d.bpm);
  const updated = Date.parse(d.updated_at);
  // `lyrics` / `vocalRequest` are the connector's own notes (issue #198); the app's Project has no such fields, so they are not copied.
  const { lyrics: _l, vocalRequest: _v, ...clean } = raw as Partial<Project> & { lyrics?: unknown; vocalRequest?: unknown };
  return { ...base, ...clean, id: typeof clean.id === 'string' && clean.id ? clean.id : d.id, name: clean.name || d.name, bpm: clean.bpm || d.bpm, updatedAt: Number.isFinite(updated) ? updated : Date.now(), tracks: clean.tracks } as Project;
}

/** Sample ids of the Starter-Kit the project plays (instrument or clip). */
export function starterIdsOf(p: Project): string[] {
  const ids = new Set<string>();
  for (const t of p.tracks) {
    if (t.synth?.sampleId?.startsWith('starter:')) ids.add(t.synth.sampleId);
    for (const c of t.clips) if (c.sampleId.startsWith('starter:')) ids.add(c.sampleId);
  }
  return [...ids];
}

