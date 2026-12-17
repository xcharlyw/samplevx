import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { C, font } from '../constants/theme';
import { uploadFromDevice } from '../lib/deviceUpload';
import { STEPS, isLast, markOnboardingDone, nextStep, onboardingPending } from '../lib/onboarding';
import { errorText, toast } from '../lib/store';
import { newProject } from './commands';
import { Btn, Txt } from './kit';

/** First-run onboarding (issue #220): 3 short screens, Skip always visible, shown once. Only mounted inside the signed-in Shell. */
export function Onboarding() {
  const router = useRouter();
  const [show, setShow] = useState(false);
  const [i, setI] = useState(0);

  useEffect(() => {
    let alive = true;
    void onboardingPending().then((p) => alive && setShow(p));
    return () => {
      alive = false;
    };
  }, []);

  if (!show) return null;
  const step = STEPS[i];
  const done = () => {
    setShow(false);
    void markOnboardingDone();
  };
  const legal = (path: '/privacy' | '/terms') => {
    done();
    router.push(path);
  };

  return (
    <View style={s.root}>
      <View style={s.card} accessibilityViewIsModal>
        <View style={s.top}>
          <Txt style={s.count}>
            {i + 1} / {STEPS.length}
          </Txt>
          <Pressable accessibilityRole="button" accessibilityLabel="Überspringen" onPress={done} hitSlop={12}>
            <Txt style={s.skip}>Überspringen</Txt>
          </Pressable>
        </View>
        <Txt style={s.icon}>{step.icon}</Txt>
        <Txt style={s.title}>{step.title}</Txt>
        <Txt style={s.text}>{step.text}</Txt>
        <View style={s.dots}>
          {STEPS.map((_, k) => (
            <View key={k} style={[s.dot, k === i && s.dotOn]} />
          ))}
        </View>
        {isLast(i) ? (
          <View style={s.actions}>
            <Btn
              kind="primary"
              onPress={() => {
                done();
                void newProject().catch((e) => toast(errorText(e), 'error'));
              }}
            >
              Projekt erstellen
            </Btn>
            <Btn
              onPress={() => {
                done();
                void uploadFromDevice().catch((e) => toast(errorText(e), 'error'));
              }}
            >
              Audio importieren
            </Btn>
          </View>
        ) : (
          <View style={s.actions}>
            <Btn kind="primary" onPress={() => setI(nextStep(i))}>
              Weiter
            </Btn>
          </View>
        )}
        <View style={s.legal}>
          <Pressable accessibilityRole="link" onPress={() => legal('/privacy')} hitSlop={8}>
            <Txt style={s.link}>Datenschutz</Txt>
          </Pressable>
          <Txt style={s.link}> · </Txt>
          <Pressable accessibilityRole="link" onPress={() => legal('/terms')} hitSlop={8}>
            <Txt style={s.link}>Nutzungsbedingungen</Txt>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, zIndex: 60, backgroundColor: 'rgba(0,0,0,0.85)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  card: { width: '100%', maxWidth: 380, backgroundColor: C.panel, borderWidth: 1, borderColor: C.line, borderRadius: 18, padding: 20, gap: 12 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  count: { ...font(600), fontSize: 12, color: C.dim },
  skip: { ...font(600), fontSize: 14, color: C.text },
  icon: { ...font(700), fontSize: 44, color: C.accent, textAlign: 'center', marginTop: 8 },
  title: { ...font(700), fontSize: 22, color: C.text, textAlign: 'center' },
  text: { fontSize: 15, lineHeight: 21, color: C.dim, textAlign: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.line },
  dotOn: { backgroundColor: C.accent },
  actions: { gap: 8 },
  legal: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  link: { fontSize: 12, color: C.dim, textDecorationLine: 'underline' },
});
