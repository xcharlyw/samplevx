import { colabCategory, colabImportText, colabStemOf, colabTuneName, planColabImport } from './colabStems';
import { drumPartLabel, stemKindOf } from './referenceArrange';

// Names as Karl's Colab notebook writes them: Demucs htdemucs, then audio-separator with MDX23C-DrumSep-aufr33-jarredou.
const MODEL = 'MDX23C-DrumSep-aufr33-jarredou';
const ZIP = [
  'main_stems/drums.wav',
  'main_stems/bass.wav',
  'main_stems/other.wav',
  'main_stems/vocals.wav',
  `granular_drums/drums_(Kick)_${MODEL}.wav`,
  `granular_drums/drums_(Snare)_${MODEL}.wav`,
  `granular_drums/drums_(Toms)_${MODEL}.wav`,
  `granular_drums/drums_(HH)_${MODEL}.wav`,
  `granular_drums/drums_(Ride)_${MODEL}.wav`,
  `granular_drums/drums_(Crash)_${MODEL}.wav`,
];

describe('colabStemOf', () => {
  it('reads the Demucs stems and the DrumSep parts', () => {
    expect(ZIP.map(colabStemOf)).toEqual(['Drums', 'Bass', 'Synth + FX', 'Vocal', 'Kick', 'Snare', 'Toms', 'HiHats', 'Ride', 'Crash']);
  });
  it('takes any case and other spellings', () => {
    expect(colabStemOf('drums_(kick)_x.wav')).toBe('Kick');
    expect(colabStemOf('drums_(hihat)_x.flac')).toBe('HiHats');
    expect(colabStemOf('Drums.WAV')).toBe('Drums');
    expect(colabStemOf('My Tune - Kick.wav')).toBe('Kick');
  });
  it('ignores what is no stem', () => {
    expect(colabStemOf('notes.txt')).toBeUndefined();
    expect(colabStemOf('drums.zip')).toBeUndefined();
    expect(colabStemOf('my song.wav')).toBeUndefined();
  });
});

describe('colabTuneName', () => {
  const now = new Date(2026, 11, 18, 9, 5);
  it('takes the typed name first', () => {
    expect(colabTuneName(['Kirk_all_stems.zip'], '  Dark Desire ')).toBe('Dark Desire');
  });
  it('takes the tune from files the notebook already named', () => {
    expect(colabTuneName(['Kirk - The Clock - Kick.wav', 'Kirk - The Clock - Bass.wav'], '', now)).toBe('Kirk - The Clock');
    expect(colabTuneName(['A - Kick.wav', 'B - Bass.wav'], '', now)).toBe('Colab-Import 18.12. 09:05');
  });
  it('reads the ZIP or folder name, but not the generic uploaded_mix', () => {
    expect(colabTuneName(['Kirk - The Clock_all_stems.zip'], '', now)).toBe('Kirk - The Clock');
    expect(colabTuneName(['Kirk + seperation'], '', now)).toBe('Kirk');
    expect(colabTuneName(['uploaded_mix_all_stems.zip'], '', now)).toBe('Colab-Import 18.12. 09:05');
    expect(colabTuneName(['drums.wav', 'bass.wav'], '', now)).toBe('Colab-Import 18.12. 09:05');
  });
});

describe('planColabImport', () => {
  it('names every stem after the tune so the rebuild knows them', () => {
    const plan = planColabImport(ZIP.map((path) => ({ path })), 'Kirk');
    expect(plan.files.map((f) => f.name)).toEqual([
      'Kirk - Drums.wav',
      'Kirk - Kick.wav',
      'Kirk - Snare.wav',
      'Kirk - Toms.wav',
      'Kirk - HiHats.wav',
      'Kirk - Ride.wav',
      'Kirk - Crash.wav',
      'Kirk - Bass.wav',
      'Kirk - Synth + FX.wav',
      'Kirk - Vocal.wav',
    ]);
    const kinds = plan.files.map((f) => stemKindOf(f.name)).filter(Boolean);
    expect(kinds).toEqual(['drums', 'bass', 'synth', 'vocal']);
    const parts = plan.files.map((f) => drumPartLabel(f.name)).filter(Boolean);
    // every part its own label: one track each in "Aufbau nachbauen"
    expect(parts).toEqual(['Kick', 'Snare', 'Toms', 'HiHats', 'Ride', 'Crash']);
  });
  it('skips doubles, folders, hidden files and non-stems', () => {
    const plan = planColabImport(
      [{ path: 'main_stems/' }, { path: 'drums.wav' }, { path: 'x/drums.wav' }, { path: '__MACOSX/._drums.wav' }, { path: 'readme.txt' }],
      'T',
    );
    expect(plan.files.map((f) => f.name)).toEqual(['T - Drums.wav']);
    expect(plan.doubles).toEqual(['drums.wav']);
    expect(plan.skipped).toEqual(['readme.txt']);
  });
});

describe('colabCategory and text', () => {
  it('files the stems', () => {
    expect(['Drums', 'Kick', 'HiHats', 'Ride', 'Bass', 'Synth + FX', 'Vocal'].map(colabCategory)).toEqual(['kick', 'kick', 'top', 'top', 'kick', 'synth', 'vocal']);
  });
  it('says what happened', () => {
    expect(colabImportText('Kirk', 10, 155, 6, { doubles: [], skipped: [] })).toBe(
      '10 Stems von „Kirk“ importiert (155 BPM). Arrangement → „Aufbau nachbauen“ nimmt jetzt die Drum-Teile aus Colab.',
    );
    expect(colabImportText('Kirk', 4, undefined, 0, { doubles: ['drums.wav'], skipped: [] })).toContain('Tempo nicht erkannt');
  });
});
