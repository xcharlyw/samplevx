// Layout of the round Create menu (issue #192): n buttons on an upper half circle around the plus icon.

export interface Anchor {
  x: number;
  y: number;
}

export interface RadialLayout {
  size: number;
  radius: number;
  items: Anchor[];
}

/**
 * Centres of `n` buttons on an arc (180° over the anchor, from left to right) that stays inside `screen`
 * (`top` = the smallest y a button may reach). The radius and button size shrink on narrow screens;
 * neighbours never overlap.
 */
export function radialLayout(anchor: Anchor, n: number, screen: { width: number; height: number }, top = 8): RadialLayout {
  const margin = 6;
  const step = n > 1 ? Math.PI / (n - 1) : 0;
  let radius = 150;
  let size = 56;
  // Fit horizontally: the outermost buttons sit at anchor.x ± radius.
  const room = Math.min(anchor.x, screen.width - anchor.x) - margin;
  radius = Math.max(70, Math.min(radius, room - size / 2));
  // Neighbours need a chord >= size + 2.
  const chord = 2 * radius * Math.sin(step / 2);
  size = Math.max(36, Math.min(size, Math.floor(chord) - 2));
  // Fit vertically: the top button.
  radius = Math.max(60, Math.min(radius, anchor.y - top - size / 2));
  const items: Anchor[] = [];
  for (let i = 0; i < n; i++) {
    const ang = Math.PI - i * step;
    let x = anchor.x + radius * Math.cos(ang);
    const y = anchor.y - radius * Math.sin(ang);
    x = Math.max(margin + size / 2, Math.min(screen.width - margin - size / 2, x));
    items.push({ x, y: Math.max(top + size / 2, y) });
  }
  return { size, radius, items };
}
