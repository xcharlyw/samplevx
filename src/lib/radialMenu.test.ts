import { radialLayout } from './radialMenu';

describe('radialLayout', () => {
  it('fans nine buttons over the plus on a phone without overlap or leaving the screen', () => {
    const screen = { width: 390, height: 800 };
    const lay = radialLayout({ x: 195, y: 760 }, 9, screen, 50);
    expect(lay.items).toHaveLength(9);
    for (const p of lay.items) {
      expect(p.x - lay.size / 2).toBeGreaterThanOrEqual(0);
      expect(p.x + lay.size / 2).toBeLessThanOrEqual(screen.width);
      expect(p.y - lay.size / 2).toBeGreaterThanOrEqual(50);
      expect(p.y).toBeLessThanOrEqual(760 + 0.001);
    }
    for (let i = 1; i < lay.items.length; i++) {
      const d = Math.hypot(lay.items[i].x - lay.items[i - 1].x, lay.items[i].y - lay.items[i - 1].y);
      expect(d).toBeGreaterThanOrEqual(lay.size);
    }
  });
  it('shrinks on a very narrow screen and when the anchor is off centre', () => {
    const lay = radialLayout({ x: 120, y: 600 }, 9, { width: 320, height: 640 }, 40);
    expect(lay.size).toBeGreaterThanOrEqual(36);
    for (const p of lay.items) expect(p.x - lay.size / 2).toBeGreaterThanOrEqual(0);
  });
});
