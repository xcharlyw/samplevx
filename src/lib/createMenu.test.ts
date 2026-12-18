import { CREATE_MENU } from './createMenu';
import { radialLayout } from './radialMenu';

describe('create menu', () => {
  it('has exactly five buttons', () => {
    expect([...CREATE_MENU]).toEqual(['Projekte', 'Import', 'Vocals', 'Songtext', 'Rec']);
  });
  it('fans them evenly on a phone without overlap or leaving the screen', () => {
    const screen = { width: 390, height: 800 };
    const lay = radialLayout({ x: 195, y: 760 }, CREATE_MENU.length, screen, 50);
    expect(lay.items).toHaveLength(5);
    for (const p of lay.items) {
      expect(p.x - lay.size / 2).toBeGreaterThanOrEqual(0);
      expect(p.x + lay.size / 2).toBeLessThanOrEqual(screen.width);
      expect(p.y - lay.size / 2).toBeGreaterThanOrEqual(50);
    }
    for (let i = 1; i < lay.items.length; i++) {
      const d = Math.hypot(lay.items[i].x - lay.items[i - 1].x, lay.items[i].y - lay.items[i - 1].y);
      expect(d).toBeGreaterThanOrEqual(lay.size);
    }
  });
  it.each([[320, 568], [375, 667], [430, 932], [844, 390]])('keeps five buttons on screen and apart at %i x %i', (width, height) => {
    const lay = radialLayout({ x: width / 2, y: height - 50 }, CREATE_MENU.length, { width, height }, 60);
    for (const p of lay.items) {
      expect(p.x - lay.size / 2).toBeGreaterThanOrEqual(0);
      expect(p.x + lay.size / 2).toBeLessThanOrEqual(width);
      expect(p.y - lay.size / 2).toBeGreaterThanOrEqual(60);
    }
    for (let i = 1; i < lay.items.length; i++) {
      expect(Math.hypot(lay.items[i].x - lay.items[i - 1].x, lay.items[i].y - lay.items[i - 1].y)).toBeGreaterThanOrEqual(lay.size);
    }
  });
});
