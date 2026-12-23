import { Vector3 } from 'three';
import { SPELL_POSES, type DeliveryId, type PoseMessage, type SpellPose } from '../config/contracts';
import { ELEMENTS } from '../config/elements';

const URL = 'ws://127.0.0.1:8765';
const STALE_MS = 500;
const MAX_RETRY_MS = 8000;

// BARRIER_SHIELD is held rather than cast, so it goes through onBarrier.
const DELIVERY: Partial<Record<SpellPose, DeliveryId>> = {
  BOW_RELEASE: 'ARROW', ZOLTRAAK_BEAM: 'BEAM', EARTH_SHATTER: 'SHATTER',
  LANCE_THRUST: 'LANCE', ORB_THROW: 'ORB', RAIN_CALL: 'RAIN', NOVA_BURST: 'NOVA', MINE_PLANT: 'MINE',
};

export interface PoseHandlers {
  /** `aimDir` is a unit vector in camera space; see `aimToWorld`. */
  onCast(delivery: DeliveryId, aimDir: PoseMessage['aim_dir'], charge: number): void;
  onBarrier(on: boolean): void;
  /** The bow being drawn; null when it no longer is. */
  onCharge(charge: number | null): void;
}

const isVector = (value: unknown): value is [number, number, number] =>
  Array.isArray(value) && value.length === 3 && value.every((n) => Number.isFinite(n));

/** Returns a cleaned message, or null for anything that breaks docs/WS_CONTRACT.md. */
function parse(data: unknown): PoseMessage | null {
  if (typeof data !== 'string') return null;
  let m: PoseMessage;
  try {
    m = JSON.parse(data);
  } catch {
    return null;
  }
  if (
    m?.v !== 1 || m.type !== 'pose' || !Number.isFinite(m.seq) || !Number.isFinite(m.t_ms)
    || typeof m.tracking !== 'boolean' || typeof m.cast_trigger !== 'boolean'
    || !SPELL_POSES.includes(m.spell_pose) || !Number.isFinite(m.charge)
    || !(m.element === null || Object.hasOwn(ELEMENTS, m.element))
    || !(m.hand_pos?.left === null || isVector(m.hand_pos?.left))
    || !(m.hand_pos.right === null || isVector(m.hand_pos.right))
    || !isVector(m.aim_dir)
  ) return null;
  const [x, y, z] = m.aim_dir;
  const length = Math.hypot(x, y, z);
  if (!(length > 1e-6 && length < Infinity)) return null;
  m.aim_dir = [x / length, y / length, z / length];
  m.charge = Math.min(1, Math.max(0, m.charge));
  return m;
}

/** Webcam input from this page or the vision server. It only adds to mouse and keyboard. */
export function createPoseBridge(handlers: PoseHandlers, options: { url?: string; server?: boolean } = {}) {
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stale: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  let warned = false;
  let latest: PoseMessage | null = null;
  let barrier = false;
  let drawing = false;
  let draw = 0; // last charge seen while drawing
  let local = false; // the page's own camera is on, so the server is ignored

  const setBarrier = (on: boolean) => {
    if (barrier === on) return;
    barrier = on;
    handlers.onBarrier(on);
  };
  const setCharge = (charge: number | null) => {
    if (charge === null && !drawing) return;
    drawing = charge !== null;
    handlers.onCharge(charge);
  };
  const deactivate = () => {
    clearTimeout(stale);
    latest = null;
    draw = 0;
    setBarrier(false);
    setCharge(null);
  };

  const receive = (data: unknown) => {
    const message = parse(data);
    if (!message) return;
    attempt = 0;
    if (!local) apply(message);
  };
  const apply = (message: PoseMessage) => {
    if (!message.tracking) return deactivate();
    clearTimeout(stale);
    stale = setTimeout(deactivate, STALE_MS);
    latest = message;
    const { spell_pose: pose, charge } = message;
    if (pose === 'BOW_DRAWING') draw = charge;
    setBarrier(pose === 'BARRIER_SHIELD');
    setCharge(pose === 'BOW_DRAWING' ? charge : null);
    const delivery = DELIVERY[pose];
    if (message.cast_trigger && delivery) {
      handlers.onCast(delivery, message.aim_dir, pose === 'BOW_RELEASE' && charge === 0 ? draw : charge);
    }
  };

  const reconnect = () => {
    if (!warned) console.info('Webcam server not reachable; mouse and keyboard still work.');
    warned = true;
    retry = setTimeout(connect, Math.min(1000 * 2 ** attempt++, MAX_RETRY_MS));
  };
  function connect() {
    try {
      socket = new WebSocket(options.url ?? URL);
    } catch {
      reconnect();
      return;
    }
    socket.onmessage = (event) => receive(event.data);
    socket.onclose = () => {
      if (!local) deactivate();
      reconnect();
    };
  }
  if (options.server !== false) connect();

  return {
    /** A message from the page's own camera; null when it stops. */
    feed(message: PoseMessage | null) {
      local = message !== null;
      if (message) apply(message);
      else deactivate();
    },
    /** True while a tracked player is being received: the CAM ON indicator. */
    get active() {
      return latest !== null;
    },
    /** Newest message, for aiming; null while inactive. */
    get latest() {
      return latest;
    },
    dispose() {
      clearTimeout(retry);
      if (socket) {
        socket.onmessage = socket.onclose = null;
        socket.close();
        socket = null;
      }
      deactivate();
    },
  };
}

const UP = new Vector3(0, 1, 0);

/**
 * Writes the world direction of a camera-space `aim_dir` into `out` and returns it. Only the heading of the
 * camera counts: it looks down at the player, and pointing straight ahead must not hit the ground.
 */
export function aimToWorld(aimDir: PoseMessage['aim_dir'], yaw: number, out: Vector3): Vector3 {
  return out.set(...aimDir).applyAxisAngle(UP, yaw);
}
