import { COLAB_OUT_STEMS, filledStems, jobBody, jobLine, parseJob, placeholderNames } from './colabJob';
import { colabStemOf, colabTuneName } from './colabStems';

describe('colab job', () => {
  it('names one placeholder per stem the notebook writes, readable by the import', () => {
    const names = placeholderNames('Kirk - The Clock');
    expect(names).toHaveLength(10);
    expect(names[0]).toBe('Kirk - The Clock - Drums.wav');
    expect(names.map((n) => colabStemOf(n))).toEqual(COLAB_OUT_STEMS);
    expect(colabTuneName(names, '')).toBe('Kirk - The Clock');
  });
  it('writes a waiting job and reads every state back', () => {
    expect(parseJob(jobBody('T', 'T.mp3', 5))).toEqual({ status: 'waiting', tune: 'T', source: 'T.mp3' });
    expect(parseJob('{"status":"running","step":"Stems trennen","pct":41.6}')).toEqual({ status: 'running', step: 'Stems trennen', pct: 42 });
    expect(parseJob('{"status":"done","stems":["Drums",3,"Kick"]}').stems).toEqual(['Drums', 'Kick']);
    expect(parseJob('{"status":"error","message":"kein GPU"}').message).toBe('kein GPU');
    expect(parseJob('').status).toBe('waiting');
    expect(parseJob('{"status":"weird"}').status).toBe('waiting');
    expect(parseJob('{"status":"running","pct":250}').pct).toBe(100);
  });
  it('says in German what happens', () => {
    expect(jobLine({ status: 'waiting' })).toContain('Strg+F9');
    expect(jobLine({ status: 'running', step: 'Drum-Teile', pct: 70 })).toBe('Colab: Drum-Teile 70 %');
    expect(jobLine({ status: 'error', message: 'x' })).toContain('Fehler: x');
  });
  it('takes only placeholders Colab filled', () => {
    const files = [
      { name: 'T - Drums.wav', size: '1000' },
      { name: 'T - Bass.wav', size: '0' },
      { name: 'T - Kick.wav', size: 44 },
      { name: 'T - Snare.wav', size: '50000' },
      { name: 'other.wav', size: '9999' },
    ];
    expect(filledStems(files, 'T')).toEqual([
      { name: 'T - Drums.wav', stem: 'Drums' },
      { name: 'T - Snare.wav', stem: 'Snare' },
    ]);
  });
});
