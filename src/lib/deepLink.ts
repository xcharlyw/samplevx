// Links that open a tool of the app directly ("?open=songtext"), e.g. from the Ableton Bridge: "Stil trainieren in der SAMPLEVX-App".

// iPhone widgets (`targets/widget`) use `samplevxnative://?open=project|record|idea|packs`.
export type LinkTarget = 'songtext' | 'vocals' | 'arranger' | 'notes' | 'packs' | 'project' | 'record' | 'idea';
const TARGETS: LinkTarget[] = ['songtext', 'vocals', 'arranger', 'notes', 'packs', 'project', 'record', 'idea'];

/** The tool a link asks for (`?open=songtext`), or null. */
export function targetFromSearch(search: string): LinkTarget | null {
  const v = new URLSearchParams(search).get('open')?.toLowerCase() ?? '';
  return (TARGETS as string[]).includes(v) ? (v as LinkTarget) : null;
}

/** The query without `open`, to put back into the address bar ("" when nothing is left). */
export function withoutOpen(search: string): string {
  const p = new URLSearchParams(search);
  p.delete('open');
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** The tool a full URL asks for (`samplevxnative://?open=record`, as the widgets send it), or null. */
export function targetFromUrl(url: string): LinkTarget | null {
  const q = url.indexOf('?');
  return q < 0 ? null : targetFromSearch(url.slice(q).split('#')[0]);
}

/** What the app shows for a link (a state patch for the store). "project" shows the last project, which is already open. */
export function patchForTarget(target: LinkTarget):
  | { vocalsOpen: true }
  | { panel: 'songtext' | 'arranger' | 'notes' | 'packs' | 'create' | 'library' | 'none'; browserCat?: 'record' } {
  switch (target) {
    case 'vocals':
      return { vocalsOpen: true };
    case 'record':
      return { panel: 'library', browserCat: 'record' };
    case 'idea':
      return { panel: 'create' };
    case 'project':
      return { panel: 'none' };
    default:
      return { panel: target };
  }
}
