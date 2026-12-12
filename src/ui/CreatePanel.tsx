import { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, font } from '../constants/theme';
import { createMidiClipOnTrack } from '../lib/actions';
import { uploadFromDevice } from '../lib/deviceUpload';
import { trackKind } from '../lib/project';
import { errorText, getState, setState, toast } from '../lib/store';
import { addTrack, newProject } from './commands';
import { Txt } from './kit';
import { useAppDims } from './hooks';
import { radialLayout, type Anchor } from '../lib/radialMenu';
import { NATIVE_TABS, TAB_BAR_EXTRA } from '../lib/nativeTabs';

// The centre "Erstellen" button (issue #181, #192): the things a producer starts with open as a round panel (a fan of buttons)
// around the plus icon. The bar reports where the plus is (`setCreateAnchor`); without a report it sits at the bottom centre.

let anchor: Anchor | null = null;
export function setCreateAnchor(a: Anchor | null) {
  anchor = a;
}

/** A MIDI clip at the playhead: on the selected MIDI track, else on a new MIDI track. */
function newMidiClip() {
  const st = getState();
  const sel = st.project.tracks.find((t) => t.id === st.selectedTrackId);
  if (!sel || trackKind(sel) !== 'midi') addTrack(true);
  const id = getState().selectedTrackId;
  if (id) createMidiClipOnTrack(id);
}

interface Item {
  label: string;
  /** Short caption inside the round button. */
  short: string;
  hint: string;
  icon: string;
  run: () => void;
}

const ITEMS: Item[] = [
  { label: 'Neues Projekt', short: 'Projekt', hint: 'Leeres Projekt anlegen und öffnen', icon: '✚', run: () => void newProject() },
  { label: 'MIDI-Clip', short: 'Clip', hint: 'Leerer Clip am Cursor, öffnet den Piano Roll', icon: '♪', run: newMidiClip },
  { label: 'AI Vocals', short: 'Vocals', hint: 'Vocals aus einem Text erzeugen', icon: '✦', run: () => setState({ panel: 'none', vocalsOpen: true }) },
  {
    label: 'Sample importieren',
    short: 'Import',
    hint: 'Audio oder MIDI vom Gerät in die Library',
    icon: '⤓',
    run: () => void uploadFromDevice().catch((e) => toast(errorText(e), 'error')),
  },
  { label: 'Audio-Spur', short: 'Audio', hint: 'Neue Spur für Samples und Aufnahmen', icon: '≋', run: () => addTrack(false) },
  { label: 'MIDI-Spur', short: 'MIDI', hint: 'Neue Spur für Noten und Instrumente', icon: '▤', run: () => addTrack(true) },
  { label: 'AI Arranger', short: 'Arranger', hint: 'Ein ganzes Arrangement planen lassen', icon: '◈', run: () => setState({ panel: 'arranger' }) },
  { label: 'AI Songtext', short: 'Songtext', hint: 'Textideen für Hooks und Strophen', icon: '✎', run: () => setState({ panel: 'songtext' }) },
  { label: 'Projekte öffnen', short: 'Projekte', hint: 'Alle Projekte, Kopien und Backups', icon: '☰', run: () => setState({ panel: 'projects' }) },
];

/** These do not open a panel themselves, so the menu is closed for them. */
const CLOSES_FIRST = new Set(['Neues Projekt', 'Sample importieren', 'Audio-Spur', 'MIDI-Spur']);

export function CreatePanel() {
  const { width, height } = useAppDims();
  const insets = useSafeAreaInsets();
  const close = () => setState({ panel: 'none' });

  // Escape closes the menu (web).
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const fallback: Anchor = { x: width / 2, y: height - insets.bottom - (NATIVE_TABS ? TAB_BAR_EXTRA - 8 : 36) };
  const a = anchor ?? fallback;
  const lay = radialLayout(a, ITEMS.length, { width, height }, insets.top + 8);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Outside tap closes. */}
      <Pressable accessibilityRole="button" accessibilityLabel="Menü schließen" onPress={close} style={[StyleSheet.absoluteFill, s.backdrop]} />
      <View accessibilityRole="menu" accessibilityLabel="Erstellen" pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        {ITEMS.map((it, i) => {
          const pos = lay.items[i];
          return (
            <Pressable
              key={it.label}
              accessibilityRole="menuitem"
              accessibilityLabel={it.label}
              accessibilityHint={it.hint}
              // @ts-expect-error web-only tooltip
              title={Platform.OS === 'web' ? `${it.label}: ${it.hint}` : undefined}
              onPress={() => {
                // The menu closes first, so a panel the action opens is not closed again.
                if (CLOSES_FIRST.has(it.label)) setState({ panel: 'none' });
                it.run();
              }}
              style={({ pressed }) => [s.item, { left: pos.x - lay.size / 2, top: pos.y - lay.size / 2, width: lay.size, height: lay.size, borderRadius: lay.size / 2 }, pressed && s.itemPressed]}
            >
              <Txt style={s.iconText}>{it.icon}</Txt>
              <Txt numberOfLines={1} style={s.short}>
                {it.short}
              </Txt>
            </Pressable>
          );
        })}
        {/* The lit centre: the plus turned into a close button. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Erstellen schließen"
          accessibilityState={{ selected: true }}
          onPress={close}
          style={[s.hub, { left: a.x - 26, top: a.y - 26 }]}
        >
          <Txt style={s.hubText}>×</Txt>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0,0,0,0.45)' },
  item: { position: 'absolute', alignItems: 'center', justifyContent: 'center', backgroundColor: C.panel, borderWidth: 1.5, borderColor: C.accent, gap: 1 },
  itemPressed: { backgroundColor: C.panel2 },
  iconText: { ...font(700), fontSize: 18, color: C.accent },
  short: { ...font(600), fontSize: 9, color: C.text },
  hub: { position: 'absolute', width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: C.accent, borderWidth: 2, borderColor: '#fff' },
  hubText: { ...font(700), fontSize: 28, lineHeight: 30, color: C.accentInk },
});
