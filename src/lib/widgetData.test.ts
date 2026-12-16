import { sameSnapshot, widgetValues } from './widgetData';

describe('widget data', () => {
  it('builds the values the widgets read', () => {
    expect(widgetValues({ name: ' Afterglow ', bpm: 154.6, key: 'F minor', packs: 3 })).toEqual({
      'widget.project.name': 'Afterglow',
      'widget.project.bpm': 155,
      'widget.project.key': 'F minor',
      'widget.packs.count': 3,
    });
  });
  it('survives odd input', () => {
    const v = widgetValues({ name: 'x'.repeat(100), bpm: NaN, key: '', packs: -2 });
    expect((v['widget.project.name'] as string).length).toBe(60);
    expect(v['widget.project.bpm']).toBe(0);
    expect(v['widget.packs.count']).toBe(0);
  });
  it('knows an unchanged snapshot', () => {
    const a = { name: 'A', bpm: 150, key: 'C', packs: 0 };
    expect(sameSnapshot(null, a)).toBe(false);
    expect(sameSnapshot(a, { ...a })).toBe(true);
    expect(sameSnapshot(a, { ...a, bpm: 151 })).toBe(false);
  });
});
