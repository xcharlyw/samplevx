import { readFileSync } from 'node:fs';

describe('legal pages', () => {
  it.each(['privacy', 'terms'])('%s.html exists, is German and links the other page', (name) => {
    const html = readFileSync(`public/${name}.html`, 'utf8');
    expect(html).toContain('lang="de"');
    expect(html).toContain(name === 'privacy' ? 'href="/terms"' : 'href="/privacy"');
  });
  it('the privacy page names account deletion and Google limited use', () => {
    const html = readFileSync('public/privacy.html', 'utf8');
    expect(html).toContain('Konto löschen');
    expect(html).toContain('Limited-Use');
  });
});
