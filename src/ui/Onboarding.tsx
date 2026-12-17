import { useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { C, font } from '../constants/theme';
import { finishOnboarding, nextStep, ONBOARDING_STEPS } from '../lib/onboarding';
import { setState, useStore } from '../lib/store';
import { Btn, Txt } from './kit';

/** First-run introduction (three cards). Shown once after the first start; Einstellungen can bring it back. */
export function Onboarding() {
  const open = useStore((st) => st.onboarding);
  const [i, setI] = useState(0);
  if (!open) return null;
  const step = ONBOARDING_STEPS[i];
  const close = () => {
    void finishOnboarding();
    setState({ onboarding: false });
    setI(0);
  };
  const next = nextStep(i);
  return (
    <Modal transparent animationType="fade" onRequestClose={close}>
      <View style={s.backdrop}>
        <View style={s.card}>
          <Txt style={s.count}>
            {i + 1} / {ONBOARDING_STEPS.length}
          </Txt>
          <Txt style={s.title}>{step.title}</Txt>
          <Txt style={s.text}>{step.text}</Txt>
          <View style={s.row}>
            <Btn small onPress={close}>
              Überspringen
            </Btn>
            <Btn small kind="primary" onPress={() => (next == null ? close() : setI(next))}>
              {next == null ? 'Los geht’s' : 'Weiter'}
            </Btn>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  card: { width: '100%', maxWidth: 420, backgroundColor: C.bg2, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 20, gap: 10 },
  count: { color: C.muted, fontSize: 12 },
  title: { ...font(700), fontSize: 20, color: C.accent },
  text: { color: C.text, fontSize: 15, lineHeight: 21 },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
});
