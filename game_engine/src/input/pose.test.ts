import { Vector3 } from 'three';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { PoseMessage } from '../config/contracts';
import { aimToWorld, createPoseBridge } from './pose';

class FakeSocket {
  static all: FakeSocket[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;
  url: string;
  constructor(url: string) {
    this.url = url;
    FakeSocket.all.push(this);
  }
  close() {
    this.closed = true;
  }
}
const socket = () => FakeSocket.all.at(-1)!;
const raw = (data: unknown) => socket().onmessage!({ data });

const message = (patch: Partial<PoseMessage> = {}): PoseMessage => ({
  v: 1, type: 'pose', seq: 0, t_ms: 0, tracking: true, spell_pose: 'IDLE', charge: 0, aim_dir: [0, 0, -1],
  hand_pos: { left: [-0.35, 0.1, -1.2], right: null }, element: null, cast_trigger: false, ...patch,
});
const send = (patch: Partial<PoseMessage> = {}) => raw(JSON.stringify(message(patch)));

function start() {
  const handlers = { onCast: vi.fn(), onBarrier: vi.fn(), onCharge: vi.fn() };
  return { handlers, bridge: createPoseBridge(handlers) };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.spyOn(console, 'info').mockImplementation(() => {});
  FakeSocket.all = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Closes the current socket and checks that the next one opens after exactly `ms`. */
function expectRetryAfter(ms: number) {
  const count = FakeSocket.all.length;
  socket().onclose!();
  vi.advanceTimersByTime(ms - 1);
  expect(FakeSocket.all).toHaveLength(count);
  vi.advanceTimersByTime(1);
  expect(FakeSocket.all).toHaveLength(count + 1);
}

test('reconnects after 1, 2, 4, then every 8 s, resets after a good message and logs once', () => {
  start();
  expect(socket().url).toBe('ws://127.0.0.1:8765');
  for (const ms of [1000, 2000, 4000, 8000, 8000]) expectRetryAfter(ms);
  raw('nonsense'); // not a good message, so no reset
  expectRetryAfter(8000);
  send({ tracking: false });
  for (const ms of [1000, 2000]) expectRetryAfter(ms);
  expect(console.info).toHaveBeenCalledOnce();
});

test('a WebSocket constructor that throws is retried instead of thrown', () => {
  let tries = 0;
  vi.stubGlobal('WebSocket', class {
    constructor() {
      tries++;
      throw new Error('blocked');
    }
  });
  expect(start).not.toThrow();
  vi.advanceTimersByTime(3000);
  expect(tries).toBe(3);
});

const good = message({ spell_pose: 'ZOLTRAAK_BEAM', cast_trigger: true });
const json = (patch: object) => JSON.stringify({ ...good, ...patch });

test.each([
  ['unparsable text', '{'],
  ['a binary frame', new ArrayBuffer(4)],
  ['null', 'null'],
  ['another version', json({ v: 2 })],
  ['another type', json({ type: 'ping' })],
  ['a missing seq', json({ seq: undefined })],
  ['a text t_ms', json({ t_ms: '1' })],
  ['a non-boolean tracking', json({ tracking: 1 })],
  ['a non-boolean cast_trigger', json({ cast_trigger: 'true' })],
  ['an unknown spell_pose', json({ spell_pose: 'KICK' })],
  ['an unknown element', json({ element: 'plasma' })],
  ['an inherited key as element', json({ element: 'toString' })],
  ['an infinite charge', json({}).replace('"charge":0', '"charge":1e999')],
  ['a null charge', json({ charge: null })],
  ['a zero aim_dir', json({ aim_dir: [0, 0, 0] })],
  ['a short aim_dir', json({ aim_dir: [0, 1] })],
  ['a non-finite aim_dir', json({ aim_dir: [0, null, -1] })],
  ['an overflowing aim_dir', json({ aim_dir: [1.7e308, 1.7e308, 1.7e308] })],
  ['a missing hand_pos', json({ hand_pos: undefined })],
  ['a missing hand', json({ hand_pos: { left: null } })],
  ['a malformed hand', json({ hand_pos: { left: null, right: [1, 2, 'x'] } })],
])('ignores %s', (_name, data) => {
  const { bridge, handlers } = start();
  raw(data);
  expect(bridge.active).toBe(false);
  expect(handlers.onCast).not.toHaveBeenCalled();
});

test('clamps charge and normalises aim_dir', () => {
  const { bridge, handlers } = start();
  send({ spell_pose: 'ZOLTRAAK_BEAM', cast_trigger: true, charge: 3, aim_dir: [3, 0, -4] });
  expect(handlers.onCast).toHaveBeenCalledWith('BEAM', [0.6, 0, -0.8], 1);
  send({ charge: -1 });
  expect(bridge.latest!.charge).toBe(0);
});

test('a trigger in the middle of a burst is cast exactly once and only the newest values are kept', () => {
  const { bridge, handlers } = start();
  send({ seq: 1 });
  send({ seq: 2, spell_pose: 'EARTH_SHATTER', cast_trigger: true, charge: 0.4 });
  send({ seq: 3, spell_pose: 'EARTH_SHATTER' });
  send({ seq: 4, aim_dir: [1, 0, 0] });
  vi.advanceTimersByTime(499);
  expect(handlers.onCast.mock.calls).toEqual([['SHATTER', [0, 0, -1], 0.4]]);
  expect(bridge.latest).toMatchObject({ seq: 4, aim_dir: [1, 0, 0] });
});

test('reports the draw, and a release without charge uses the last drawn one', () => {
  const { handlers } = start();
  send({ spell_pose: 'BOW_DRAWING', charge: 0.3 });
  send({ spell_pose: 'BOW_DRAWING', charge: 0.72 });
  send({ spell_pose: 'BOW_RELEASE', cast_trigger: true });
  send({ spell_pose: 'BOW_RELEASE' });
  expect(handlers.onCharge.mock.calls).toEqual([[0.3], [0.72], [null]]);
  expect(handlers.onCast.mock.calls).toEqual([['ARROW', [0, 0, -1], 0.72]]);
  send({ spell_pose: 'BOW_DRAWING', charge: 0.5 });
  send({ spell_pose: 'BOW_RELEASE', cast_trigger: true, charge: 0.9 });
  expect(handlers.onCast).toHaveBeenLastCalledWith('ARROW', [0, 0, -1], 0.9);
});

test.each([
  ['500 ms of silence', () => vi.advanceTimersByTime(500)],
  ['tracking loss', () => send({ tracking: false })],
  ['disconnect', () => socket().onclose!()],
  ['dispose', null],
])('%s releases the barrier and the charge', (_name, lose) => {
  for (const spell_pose of ['BARRIER_SHIELD', 'BOW_DRAWING'] as const) {
    const { bridge, handlers } = start();
    send({ spell_pose, charge: 0.5, cast_trigger: spell_pose === 'BARRIER_SHIELD' });
    send({ spell_pose, charge: 0.5 });
    expect(bridge.active).toBe(true);
    if (lose) lose();
    else bridge.dispose();
    expect(bridge.active).toBe(false);
    expect(bridge.latest).toBeNull();
    if (spell_pose === 'BARRIER_SHIELD') expect(handlers.onBarrier.mock.calls).toEqual([[true], [false]]);
    else expect(handlers.onCharge.mock.calls.at(-1)).toEqual([null]);
    expect(handlers.onCast).not.toHaveBeenCalled();
    bridge.dispose();
  }
});

test('each message restarts the 500 ms timeout', () => {
  const { bridge } = start();
  send();
  vi.advanceTimersByTime(400);
  send();
  vi.advanceTimersByTime(400);
  expect(bridge.active).toBe(true);
  vi.advanceTimersByTime(100);
  expect(bridge.active).toBe(false);
});

test('dispose closes the socket and leaves no timers, also while waiting to reconnect', () => {
  const open = start();
  send();
  open.bridge.dispose();
  expect(socket().closed).toBe(true);
  expect(socket().onmessage).toBeNull();
  expect(vi.getTimerCount()).toBe(0);

  const waiting = start();
  socket().onclose!();
  waiting.bridge.dispose();
  vi.advanceTimersByTime(60_000);
  expect(FakeSocket.all).toHaveLength(2);
});

test('turns camera-space aim into world space by heading only', () => {
  const out = new Vector3();
  expect(aimToWorld([0, 0, -1], Math.PI / 2, out)).toBe(out); // looking towards -x
  expect(out.distanceTo(new Vector3(-1, 0, 0))).toBeLessThan(1e-9);
  expect(aimToWorld([1, 0, 0], Math.PI / 2, out).distanceTo(new Vector3(0, 0, -1))).toBeLessThan(1e-9);
  expect(aimToWorld([0, 1, 0], 1, out).y).toBeCloseTo(1);
});

test("the page's own camera replaces the server until it stops", () => {
  const { handlers, bridge } = start();
  const beam = message({ spell_pose: 'ZOLTRAAK_BEAM', cast_trigger: true });
  bridge.feed(beam);
  send({ spell_pose: 'ZOLTRAAK_BEAM', cast_trigger: true });
  expect(handlers.onCast).toHaveBeenCalledTimes(1);
  bridge.feed(message({ spell_pose: 'BARRIER_SHIELD' }));
  bridge.feed(null);
  expect(handlers.onBarrier).toHaveBeenLastCalledWith(false);
  expect(bridge.active).toBe(false);
  send();
  expect(bridge.active).toBe(true);
});
