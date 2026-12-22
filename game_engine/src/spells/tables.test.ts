import { expect, test } from 'vitest';
import doc from '../../../docs/SPELL_GRAMMAR.md?raw';
import { DELIVERIES, MODIFIERS, type SpellSpec } from '../config/contracts';
import { ELEMENTS, type ElementId } from '../config/elements';
import { build, describeSpell, matchup, MAX_SPLIT, reactionFor, REACTION_PAIRS } from './tables';

const elements = Object.keys(ELEMENTS) as ElementId[];
const rows = doc.split('\n').filter((line) => line.startsWith('|')).map((line) => line.split('|').slice(1, -1)
  .map((cell) => cell.replace(/[*`]/g, '').trim()));

test('all 49 matchups agree with the table in SPELL_GRAMMAR.md', () => {
  const header = rows.find((r) => r[0] === '' && r[1] === 'earth')!.slice(1) as ElementId[];
  const table = rows.filter((r) => elements.includes(r[0] as ElementId) && r.length === 8);
  expect(table).toHaveLength(7);
  for (const [attack, ...values] of table) {
    values.forEach((value, i) => expect([attack, header[i], matchup(attack as ElementId, header[i])])
      .toEqual([attack, header[i], Number(value)]));
  }
});

test('reaction pairs agree with the doc, in either order', () => {
  const table = rows.filter((r) => r[1] in REACTION_PAIRS);
  expect(table).toHaveLength(7);
  for (const [pair, reaction] of table) {
    const [a, b] = pair.split(' + ') as ElementId[];
    expect(reactionFor(a, b)).toBe(reaction);
    expect(reactionFor(b, a)).toBe(reaction);
  }
  expect(reactionFor('fire', 'fire')).toBeNull();
});

/** Multisets of 0 to 3 modifiers. */
function loadouts(): SpellSpec['modifiers'][] {
  const items = [null, ...MODIFIERS];
  const out: SpellSpec['modifiers'][] = [];
  for (let a = 0; a < items.length; a++) {
    for (let b = a; b < items.length; b++) {
      for (let c = b; c < items.length; c++) out.push([items[a], items[b], items[c]]);
    }
  }
  return out;
}

test('all 10,395 spells describe, with unique names and positive numbers', () => {
  const names = new Set<string>();
  const all = loadouts();
  expect(all).toHaveLength(165);
  for (const element of elements) {
    for (const delivery of DELIVERIES) {
      for (const modifiers of all) {
        const info = describeSpell({ element, delivery, modifiers });
        expect(info.name.trim().length).toBeGreaterThan(0);
        expect(info.name).not.toContain('undefined');
        names.add(info.name);
        for (const value of [info.damage, info.manaCost]) {
          expect(Number.isFinite(value) && value > 0).toBe(true);
        }
        expect(info.manaCost).toBeLessThanOrEqual(100); // castable with the starting pool
        expect(build({ element, delivery, modifiers }).count).toBeLessThanOrEqual(MAX_SPLIT);
      }
    }
  }
  expect(names.size).toBe(10395);
});

test('slot order does not matter and modifiers cost mana', () => {
  const spec: SpellSpec = { element: 'fire', delivery: 'ORB', modifiers: ['GIGANTIFY', 'SPLIT_3', null] };
  const swapped: SpellSpec = { ...spec, modifiers: [null, 'SPLIT_3', 'GIGANTIFY'] };
  expect(describeSpell(spec)).toEqual(describeSpell(swapped));
  for (const modifier of MODIFIERS) {
    const one = build({ ...spec, modifiers: [modifier, null, null] });
    const two = build({ ...spec, modifiers: [modifier, modifier, null] });
    expect(one.manaCost).toBeGreaterThan(build({ ...spec, modifiers: [null, null, null] }).manaCost);
    expect(two.manaCost).toBeGreaterThan(one.manaCost);
  }
});

test('SPLIT_3 multiplies 3, 9, 27 and never passes 27', () => {
  const count = (delivery: SpellSpec['delivery'], copies: number) => build({
    element: 'fire', delivery, modifiers: [0, 1, 2].map((i) => (i < copies ? 'SPLIT_3' : null)) as SpellSpec['modifiers'],
  }).count;
  expect([1, 2, 3].map((n) => count('ARROW', n))).toEqual([3, 9, 27]);
  expect([0, 1, 2, 3].map((n) => count('RAIN', n))).toEqual([5, 15, 27, 27]);
});

test('reaction hints name the partner element', () => {
  const info = describeSpell({ element: 'fire', delivery: 'ARROW', modifiers: [null, null, null] });
  expect(info.reactionHints).toEqual(['+ wind: Fire Tornado', '+ ice: Thermal Shock']);
});
