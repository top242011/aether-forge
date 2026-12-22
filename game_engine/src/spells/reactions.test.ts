import { expect, test } from 'vitest';
import { REACTIONS } from '../config/contracts';
import { AURA_SECONDS, createCombat } from './combat';
import { setup } from './harness';
import { matchup, REACTION_PAIRS } from './tables';

function arena() {
  const world = setup();
  const combat = createCombat(world.ctx);
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) combat.update(1 / 60);
  };
  const hit = (target: Parameters<typeof combat.hit>[0], element: keyof typeof import('../config/elements').ELEMENTS,
    extra: object = {}) => combat.hit(target, { element, amount: 10, breakFactor: 1, ...extra });
  return { ...world, combat, run, hit };
}

test.each(REACTIONS)('%s triggers in both orders and clears both elements', (reaction) => {
  const [a, b] = REACTION_PAIRS[reaction];
  for (const [first, second] of [[a, b], [b, a]]) {
    const { dummy, hit, log, run } = arena();
    const target = dummy(0, -5);
    hit(target, first);
    hit(target, second);
    expect(log.reactions.map((r) => r.reaction)).toEqual([reaction]);
    run(1.1); // immunity over; both elements are gone, so one element does nothing
    const before = log.reactions.length;
    hit(target, first);
    expect(log.reactions).toHaveLength(before);
  }
});

test('the same target cannot react again for 1 s', () => {
  const { dummy, hit, log, run } = arena();
  const target = dummy(0, -5);
  hit(target, 'fire');
  hit(target, 'ice');
  run(0.5);
  hit(target, 'fire');
  hit(target, 'ice');
  expect(log.reactions).toHaveLength(1);
  run(0.6);
  hit(target, 'fire');
  expect(log.reactions).toHaveLength(2);
});

test('an element on a target expires after 4 s', () => {
  const { dummy, hit, log, run } = arena();
  const target = dummy(0, -5);
  hit(target, 'fire');
  run(AURA_SECONDS + 0.1);
  hit(target, 'ice');
  expect(log.reactions).toHaveLength(0);
});

test('damage is base x matchup x weak point, and thermal shock bursts 1.8x', () => {
  const { dummy, hit } = arena();
  const target = dummy(0, -5, 'wind');
  expect(hit(target, 'fire', { weak: true })).toBeCloseTo(10 * matchup('fire', 'wind') * 2);
  expect(hit(target, 'ice')).toBeCloseTo(10 * matchup('ice', 'wind') * 1.8);
  expect(target.seen.hits[1].breakDamage).toBeGreaterThan(target.seen.hits[1].amount * 3);
});

test.each([['earth', {}], ['fire', { lance: true }]] as const)('frozen targets shatter for 2.2x (%s)', (element, extra) => {
  const { dummy, hit, run } = arena();
  const target = dummy(0, -5, 'lightning');
  hit(target, 'water');
  hit(target, 'ice');
  expect(target.seen.status).toContain('frozen:2.5');
  run(0.2); // shattering works inside the immunity window
  expect(hit(target, element, extra)).toBeCloseTo(10 * matchup(element, 'lightning') * 2.2);
  expect(hit(target, element, extra)).toBeCloseTo(10 * matchup(element, 'lightning'));
});

test('freeze runs out after 2.5 s', () => {
  const { dummy, hit, run } = arena();
  const target = dummy(0, -5, 'lightning');
  hit(target, 'water');
  hit(target, 'ice');
  run(2.6);
  expect(hit(target, 'earth')).toBeCloseTo(10 * matchup('earth', 'lightning'));
});

test('electro chain reaches 4 targets at most, further when they are wet', () => {
  const { dummy, hit } = arena();
  const source = dummy(0, -5);
  const near = [1, 2, 3, 4, 5, 6].map((i) => dummy(i * 2, -5));
  hit(source, 'water');
  hit(source, 'lightning');
  expect(near.filter((t) => t.seen.hits.length).length).toBe(4);

  const second = arena();
  const start = second.dummy(0, 0);
  const dry = second.dummy(11, 0);
  second.hit(start, 'water');
  second.hit(start, 'lightning');
  expect(dry.seen.hits).toHaveLength(0);
  const third = arena();
  const from = third.dummy(0, 0);
  const wet = third.dummy(11, 0);
  third.hit(wet, 'water');
  third.hit(from, 'water');
  third.hit(from, 'lightning');
  expect(wet.seen.hits).toHaveLength(2);
});

test('reaction damage leaves no element, so chains and reactions end', () => {
  const { dummy, hit, log, run, combat } = arena();
  const crowd = [0, 1, 2, 3, 4, 5].map((i) => dummy(i, -5));
  for (const t of crowd) hit(t, 'water');
  hit(crowd[0], 'lightning');
  expect(log.reactions).toHaveLength(1);
  combat.chain(crowd[0].position, 6, { element: 'ice', amount: 10, breakFactor: 1 }, new Set([crowd[0]]));
  run(8);
  expect(log.reactions.length).toBeLessThanOrEqual(6);
  expect(combat.active).toBe(0);
  expect(combat.tracked).toBe(0);
});

test('tornado lifts, pulls and burns; mist blinds; crystals pulse 3 times', () => {
  const tornado = arena();
  const a = tornado.dummy(0, -5);
  tornado.hit(a, 'fire');
  tornado.hit(a, 'wind');
  tornado.run(3.2);
  expect(a.seen.status).toContain('lifted:0.6');
  expect(a.seen.pulled).toBeGreaterThan(0);
  expect(a.seen.hits.length).toBeGreaterThan(4);
  expect(tornado.combat.active).toBe(0);

  const mist = arena();
  const b = mist.dummy(0, -5);
  mist.hit(b, 'water');
  mist.hit(b, 'wind');
  mist.run(5.2);
  expect(b.seen.status.filter((s) => s.startsWith('blinded')).length).toBeGreaterThanOrEqual(19);

  const crystal = arena();
  const c = crystal.dummy(0, -5);
  crystal.hit(c, 'earth');
  crystal.hit(c, 'lightning');
  crystal.run(2);
  expect(c.seen.hits).toHaveLength(2 + 3);
});

test('meteor pulls, then lands with a large crater', () => {
  const { dummy, hit, log, run } = arena();
  const target = dummy(0, -5);
  hit(target, 'gravity');
  hit(target, 'earth');
  run(1.7);
  expect(target.seen.pulled).toBeGreaterThan(0);
  expect(target.seen.hits).toHaveLength(3);
  expect(log.impacts.at(-1)!.radius).toBeGreaterThan(6);
  expect(log.impulses).toBeGreaterThan(0);
});

test.each([...REACTIONS])('%s survives its target dying or despawning', (reaction) => {
  const [a, b] = REACTION_PAIRS[reaction];
  const { ctx, dummy, hit, run, combat } = arena();
  const target = dummy(0, -5);
  const other = dummy(1, -5);
  target.applyHit = () => void (target.alive = false, ctx.targets.delete(target));
  target.alive = true;
  hit(target, a);
  target.applyHit = () => {};
  hit(target, b);
  target.alive = false;
  ctx.targets.delete(target);
  other.alive = false;
  ctx.targets.delete(other);
  run(8);
  expect(combat.active).toBe(0);
  expect(combat.tracked).toBe(0);
});
