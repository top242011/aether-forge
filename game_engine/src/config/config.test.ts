import { expect, test } from 'vitest';
import { DELIVERIES, MODIFIERS } from './contracts';
import { ELEMENTS } from './elements';

test('palette never uses pure black', () => {
  const colors = Object.values(ELEMENTS).flatMap((e) => Object.values(e));
  expect(colors).toHaveLength(28);
  for (const c of colors) {
    expect(c).toMatch(/^#[0-9A-F]{6}$/);
    expect(c).not.toBe('#000000');
  }
});

test('spell grammar has at least 10,000 distinct spells', () => {
  // Slot order is irrelevant and repeats stack: multisets of up to 3 modifiers = C(n + 3, 3).
  const n = MODIFIERS.length;
  const loadouts = ((n + 3) * (n + 2) * (n + 1)) / 6;
  expect(Object.keys(ELEMENTS).length * DELIVERIES.length * loadouts).toBeGreaterThanOrEqual(10_000);
});
