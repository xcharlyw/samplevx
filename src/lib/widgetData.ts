// Data for the iPhone widgets (`targets/widget`): a small snapshot in the App Group's UserDefaults.
// Pure part (testable) here; the native write is in `widgetSync.ts` / `widgetSync.web.ts`.

export const WIDGET_APP_GROUP = 'group.com.samplevx.app';

export interface WidgetSnapshot {
  name: string;
  bpm: number;
  key: string;
  packs: number;
}

/** The values the Swift widgets read (keys `widget.*`); a name is cut at 60 characters. */
export function widgetValues(s: WidgetSnapshot): Record<string, string | number> {
  const bpm = Number.isFinite(s.bpm) ? Math.round(s.bpm) : 0;
  return {
    'widget.project.name': s.name.trim().slice(0, 60),
    'widget.project.bpm': bpm > 0 ? bpm : 0,
    'widget.project.key': (s.key ?? '').trim().slice(0, 20),
    'widget.packs.count': Math.max(0, Math.floor(s.packs) || 0),
  };
}

/** Same snapshot as before? Then the widgets need no reload. */
export function sameSnapshot(a: WidgetSnapshot | null, b: WidgetSnapshot): boolean {
  if (!a) return false;
  const x = widgetValues(a);
  const y = widgetValues(b);
  return Object.keys(y).every((k) => x[k] === y[k]);
}
