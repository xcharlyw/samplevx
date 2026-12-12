import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { C, font } from '../constants/theme';
import { installStarterKit, loadStarterManifest } from '../lib/starter';
import { starterContentsText, starterCount, starterHasPlaceholders, type StarterManifest } from '../lib/starterKit';
import { setState, toast, useStore } from '../lib/store';
import { Btn, Txt } from './kit';

/**
 * The free Starter-Kit (issue #187): 25 samples for every user, no Drive and no purchase. Shown in the empty Library and in Packs.
 * The upsell line points to the full DRKNSS pack in the shop. `inPacks` = already inside the Packs panel (opens the shop entry instead).
 */
export function StarterKitCard({ inPacks = false, onOpenPack }: { inPacks?: boolean; onOpenPack?: () => void }) {
  const have = useStore((st) => starterCount(st.samples));
  const [manifest, setManifest] = useState<StarterManifest | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    void loadStarterManifest().then(setManifest, () => undefined);
  }, []);
  const total = manifest?.entries.length ?? 25;
  const load = async () => {
    setBusy('Lädt …');
    try {
      const n = await installStarterKit((d, t) => setBusy(`Lädt ${d}/${t} …`));
      toast(n ? `${n} Starter-Samples in der Library.` : 'Starter-Kit ist schon komplett.');
      setState({ libraryJump: 'Starter-Kit' });
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setBusy(null);
    }
  };
  return (
    <View style={s.card}>
      <Txt style={s.title}>Starter-Kit · gratis</Txt>
      <Txt style={s.meta}>{`${manifest ? starterContentsText(manifest) : '5 Kick · 5 Hats · 5 Perc & Clap · 5 Bass · 5 Synth & Loops'} · Hard Techno, Hard Bounce, Hard Groove, Schranz`}</Txt>
      {manifest && starterHasPlaceholders(manifest) && <Txt style={s.warn}>Platzhalter: synthetische Testklänge. Die finalen Carl-Haze-Samples folgen.</Txt>}
      <View style={s.row}>
        <Btn small onPress={load} disabled={!!busy || (have >= total && have > 0)}>{busy ?? (have >= total ? `${have} von ${total} geladen` : have > 0 ? `${have} von ${total} · Rest laden` : 'Starter-Kit laden')}</Btn>
        {have > 0 && <Btn small onPress={() => setState({ panel: 'library', libraryJump: 'Starter-Kit' })}>In Library öffnen</Btn>}
      </View>
      <Txt style={s.meta}>Läuft ohne Konto und offline, sobald es geladen ist. Die eingebauten Synth-Drums bleiben nur als optionale Ebene („Synth“).</Txt>
      {onOpenPack && <Btn small onPress={onOpenPack}>{inPacks ? 'Das volle Pack: DRKNSS Vol. 1 ansehen ›' : 'Mehr davon: DRKNSS Vol. 1 im Shop ›'}</Btn>}
    </View>
  );
}

const s = StyleSheet.create({
  card: { margin: 10, padding: 12, gap: 8, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: C.panel2 },
  title: { color: C.text, fontSize: 15, ...font(700) },
  meta: { color: C.muted, fontSize: 12 },
  warn: { color: '#ffc53d', fontSize: 12, ...font(600) },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
});
