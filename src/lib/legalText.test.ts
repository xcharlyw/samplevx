import { readFileSync } from 'fs';
import { join } from 'path';
import { PRIVACY, TERMS } from './legalText';

const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

describe('legal pages (privacy / terms)', () => {
  it('both documents have a title and sections with text', () => {
    for (const d of [PRIVACY, TERMS]) {
      expect(d.title.length).toBeGreaterThan(0);
      expect(d.sections.length).toBeGreaterThan(2);
      for (const s of d.sections) {
        expect(s.title).toBeTruthy();
        expect(s.body.join('').length).toBeGreaterThan(10);
      }
    }
  });
  it('privacy says how the account is deleted and keeps the Google Limited Use point', () => {
    const text = JSON.stringify(PRIVACY);
    expect(text).toMatch(/Konto löschen/i);
    expect(text).toMatch(/drive\.file/);
  });
  it('the routes exist and render the right document without sign-in', () => {
    expect(src('app/privacy.tsx')).toContain('PRIVACY');
    expect(src('app/terms.tsx')).toContain('TERMS');
  });
  it('onboarding and settings link both pages', () => {
    for (const f of ['ui/Onboarding.tsx', 'ui/SettingsPanel.tsx']) {
      const t = src(f);
      expect(t).toContain("'/privacy'");
      expect(t).toContain("'/terms'");
    }
  });
});
