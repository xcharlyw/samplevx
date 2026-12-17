import { useRouter } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { C, font } from '../constants/theme';
import type { LegalDoc } from '../lib/legalText';
import { Txt } from './kit';

/** Public text page (/privacy, /terms): no sign-in, SAMPLEVX look (dark, lime). */
export function LegalPage({ doc }: { doc: LegalDoc }) {
  const router = useRouter();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={s.wrap}>
      <View style={s.col}>
        <Pressable accessibilityRole="link" onPress={() => (Platform.OS === 'web' && window.history.length <= 1 ? router.replace('/') : router.back())}>
          <Txt style={s.back}>← SAMPLEVX</Txt>
        </Pressable>
        <Txt style={s.h1}>{doc.title}</Txt>
        <Txt style={s.intro}>{doc.intro}</Txt>
        {doc.sections.map((sec) => (
          <View key={sec.title} style={s.sec}>
            <Txt style={s.h2}>{sec.title}</Txt>
            {sec.body.map((p) => (
              <Txt key={p} style={s.p}>
                {p}
              </Txt>
            ))}
          </View>
        ))}
        <View style={s.links}>
          <Pressable onPress={() => router.push('/privacy')}>
            <Txt style={s.link}>Datenschutz</Txt>
          </Pressable>
          <Pressable onPress={() => router.push('/terms')}>
            <Txt style={s.link}>Nutzungsbedingungen</Txt>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  wrap: { padding: 20, alignItems: 'center' },
  col: { width: '100%', maxWidth: 720 },
  back: { color: C.accent, fontSize: 14, ...font(600), marginBottom: 18 },
  h1: { color: C.text, fontSize: 28, ...font(700), marginBottom: 8 },
  intro: { color: C.muted, fontSize: 13, lineHeight: 19, marginBottom: 18 },
  sec: { backgroundColor: C.panel, borderColor: C.line, borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 10 },
  h2: { color: C.accent, fontSize: 13, ...font(700), marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.6 },
  p: { color: C.text, fontSize: 14, lineHeight: 21 },
  links: { flexDirection: 'row', gap: 18, marginTop: 14, marginBottom: 30 },
  link: { color: C.accent, fontSize: 13, ...font(600) },
});
