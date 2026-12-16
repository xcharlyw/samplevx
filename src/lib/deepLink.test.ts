import { patchForTarget, targetFromSearch, targetFromUrl, withoutOpen } from './deepLink';

describe('deep links', () => {
  it('reads the tool to open', () => {
    expect(targetFromSearch('?open=songtext')).toBe('songtext');
    expect(targetFromSearch('?open=Vocals&x=1')).toBe('vocals');
    expect(targetFromSearch('?open=notes')).toBe('notes');
    expect(targetFromSearch('?open=mixer')).toBeNull();
    expect(targetFromSearch('')).toBeNull();
  });
  it('drops only the open parameter', () => {
    expect(withoutOpen('?open=songtext')).toBe('');
    expect(withoutOpen('?room=1&open=songtext')).toBe('?room=1');
  });
  it('reads the widget links', () => {
    expect(targetFromUrl('samplevxnative://?open=record')).toBe('record');
    expect(targetFromUrl('samplevxnative:///?open=idea#x')).toBe('idea');
    expect(targetFromUrl('samplevxnative://?open=project')).toBe('project');
    expect(targetFromUrl('samplevxnative://?open=packs')).toBe('packs');
    expect(targetFromUrl('samplevxnative://')).toBeNull();
    expect(targetFromUrl('samplevxnative://?open=nope')).toBeNull();
  });
  it('maps a link to what the app shows', () => {
    expect(patchForTarget('record')).toEqual({ panel: 'library', browserCat: 'record' });
    expect(patchForTarget('idea')).toEqual({ panel: 'create' });
    expect(patchForTarget('packs')).toEqual({ panel: 'packs' });
    expect(patchForTarget('project')).toEqual({ panel: 'none' });
    expect(patchForTarget('vocals')).toEqual({ vocalsOpen: true });
  });
});
