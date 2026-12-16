import { folderImportText, planFolderImport, splitPath } from './folderImport';

const f = (path: string, size = 1000, mime = '') => ({ path, size, mime });

describe('folder import', () => {
  it('keeps the folder structure of every level', () => {
    expect(splitPath('Pack/Kicks/Rumble/Kick 1.wav')).toEqual({ name: 'Kick 1.wav', folder: 'Pack/Kicks/Rumble' });
    expect(splitPath('Kick.wav')).toEqual({ name: 'Kick.wav', folder: 'Uploads' });
    expect(splitPath('A\\B\\x.wav').folder).toBe('A/B');
    expect(splitPath('../A/./x.wav').folder).toBe('A');
  });

  it('imports audio from all sub-folders, skips other files and hidden ones', () => {
    const plan = planFolderImport([f('P/a.wav'), f('P/Sub/Deep/b.flac', 5), f('P/Sub/c.mid'), f('P/.DS_Store'), f('P/._a.wav'), f('P/readme.txt')], []);
    expect(plan.items.map((i) => [i.name, i.folder])).toEqual([['a.wav', 'P'], ['b.flac', 'P/Sub/Deep']]);
    expect(plan.skipped).toBe(2);
    expect(plan.dupes).toHaveLength(0);
  });

  it('finds duplicates in the library and inside the folder', () => {
    const plan = planFolderImport([f('P/Kick.wav', 10), f('P/Other/kick.WAV', 10), f('P/Snare.wav', 20), f('P/Hat.wav', 0), f('P/Hat2/Hat.wav', 0)], [{ name: 'Snare.wav', size: 20 }]);
    expect(plan.items.map((i) => i.name)).toEqual(['Kick.wav', 'Hat.wav', 'Hat.wav']); // size 0 = unknown, never a duplicate
    expect(plan.dupes.map((d) => d.path)).toEqual(['P/Other/kick.WAV', 'P/Snare.wav']);
  });

  it('same name with another size is another file', () => {
    expect(planFolderImport([f('A/k.wav', 5), f('B/k.wav', 6)], []).items).toHaveLength(2);
  });

  it('words the result', () => {
    expect(folderImportText(3, 0, 0)).toBe('3 Sample(s) importiert');
    expect(folderImportText(3, 2, 1)).toBe('3 Sample(s) importiert · 2 Duplikat(e) übersprungen · 1 andere Datei(en) ignoriert');
  });
});
