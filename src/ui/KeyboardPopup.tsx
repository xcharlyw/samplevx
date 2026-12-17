import { useState } from 'react';
import { View } from 'react-native';
import { trackSynth } from '../lib/project';
import { useInstrument } from './synth/useInstrument';
import { KeyboardPanel } from './synth/skin';
import { Sheet } from './Sheet';
import { Txt } from './kit';
import { C } from '../constants/theme';

/** The Keyboard button of the bottom bar: a playable piano in a small window (closable), played through the selected track's sound. */
export function KeyboardPopup() {
  const { track, hear } = useInstrument();
  const [low, setLow] = useState(48);
  const synth = track ? trackSynth(track) : undefined;
  return (
    <Sheet title="Keyboard" scroll={false}>
      <View style={{ padding: 12, gap: 8 }}>
        {synth ? (
          <KeyboardPanel low={low} onLow={setLow} onKey={(p) => hear(synth, p)} />
        ) : (
          <Txt style={{ color: C.muted }}>Wähle eine Spur, dann spielt das Keyboard ihren Sound.</Txt>
        )}
      </View>
    </Sheet>
  );
}
