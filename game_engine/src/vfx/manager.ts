// ElementFXManager: a fixed pool of effect records, redrawn into the shared batches every frame.
import { Vector3 } from 'three';
import type { ReactionId, Vec3, VfxHandle, VfxKind } from '../config/contracts';
import type { ElementId } from '../config/elements';
import type { Draw } from './draw';
import { BURST_LIFE, type BurstKind, burst, type Ground, KINDS, type Look, TRAIL_POINTS } from './effects';
import { reaction, REACTION_LOOK } from './reactions';

export const POOL_SIZE = 96;
const RELEASE_SECONDS = 0.22;
/** Kinds that leave a trail while they move. */
const MOVING: ReadonlySet<string> = new Set<VfxKind>(['arrow', 'orb', 'lance', 'rain_drop']);

export type EffectName = VfxKind | BurstKind | ReactionId;

export interface Effect extends Look {
  name: EffectName;
  alive: boolean;
  /** Attached through a handle and not yet released; never evicted. */
  held: boolean;
  releasing: boolean;
  /** Bumped on every reuse, so an old handle cannot touch the new effect. */
  generation: number;
  serial: number;
}

const DEAD_HANDLE: VfxHandle = { set() {}, setCharge() {}, release() {} };

function createEffect(): Effect {
  return {
    name: 'circle', element: 'fire', position: new Vector3(), direction: new Vector3(0, 0, -1), scale: 1,
    charge: 0, age: 0, life: 0, fade: 1, seed: 0,
    trail: Array.from({ length: TRAIL_POINTS }, () => new Vector3()), trailLength: 0,
    alive: false, held: false, releasing: false, generation: 0, serial: 0,
  };
}

function aim(target: Vector3, v: Vec3) {
  target.set(v.x, v.y, v.z);
  if (target.lengthSq() < 1e-8) target.set(0, 0, -1);
  target.normalize();
}

export class ElementFXManager {
  readonly pool: Effect[] = Array.from({ length: POOL_SIZE }, createEffect);
  private serial = 0;

  get active(): number {
    let n = 0;
    for (const e of this.pool) if (e.alive) n++;
    return n;
  }

  /** A free record, or else the oldest one nobody holds. */
  private take(name: EffectName, element: ElementId, position: Vec3, scale: number, life: number): Effect | null {
    let chosen: Effect | null = null;
    for (const e of this.pool) {
      if (!e.alive) {
        chosen = e;
        break;
      }
      if (!e.held && (!chosen || e.serial < chosen.serial)) chosen = e;
    }
    if (!chosen) return null;
    chosen.name = name;
    chosen.element = element;
    chosen.position.set(position.x, position.y, position.z);
    chosen.direction.set(0, 0, -1);
    chosen.scale = scale;
    chosen.life = life;
    chosen.charge = chosen.age = chosen.trailLength = 0;
    chosen.fade = 1;
    chosen.alive = true;
    chosen.held = chosen.releasing = false;
    chosen.generation++;
    chosen.serial = ++this.serial;
    chosen.seed = (this.serial * 0.618034 % 1) * 10;
    return chosen;
  }

  attach(kind: VfxKind, element: ElementId, position: Vec3, direction: Vec3, scale: number): VfxHandle {
    const effect = this.take(kind, element, position, scale, Infinity);
    if (!effect) return DEAD_HANDLE;
    aim(effect.direction, direction);
    effect.held = true;
    const { generation } = effect;
    const live = () => effect.generation === generation && effect.held;
    return {
      set(p, d, s) {
        if (!live()) return;
        effect.position.set(p.x, p.y, p.z);
        aim(effect.direction, d);
        effect.scale = s;
      },
      setCharge(charge) {
        if (live()) effect.charge = Math.min(1, Math.max(0, charge));
      },
      release() {
        if (!live()) return;
        effect.held = false;
        effect.releasing = true;
      },
    };
  }

  burst(kind: BurstKind, element: ElementId, position: Vec3, radius: number): void {
    this.take(kind, element, position, radius, BURST_LIFE[kind]);
  }

  react(id: ReactionId, position: Vec3): void {
    const { element, life } = REACTION_LOOK[id];
    this.take(id, element, position, 1, life);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (const e of this.pool) {
      if (!e.alive) continue;
      e.age += dt;
      if (e.releasing) e.fade = Math.max(0, e.fade - dt / RELEASE_SECONDS);
      if (e.fade <= 0 || e.age >= e.life) {
        e.alive = e.held = false;
        continue;
      }
      if (MOVING.has(e.name)) record(e);
    }
  }

  draw(draw: Draw, time: number, ground: Ground): void {
    for (const e of this.pool) {
      if (!e.alive) continue;
      if (e.name in KINDS) KINDS[e.name as VfxKind](draw, e, time, ground);
      else if (e.name in BURST_LIFE) burst(draw, e.name as BurstKind, e, time, ground);
      else reaction(draw, e.name as ReactionId, e, time, ground);
    }
  }

  clear(): void {
    for (const e of this.pool) {
      e.alive = e.held = false;
      e.generation++;
    }
  }
}

/** Shifts the newest position into the trail; a jump or a turn-back starts a new one. */
function record(e: Effect) {
  const head = e.trail[0];
  if (e.trailLength > 0) {
    const along = (e.position.x - head.x) * e.direction.x + (e.position.y - head.y) * e.direction.y
      + (e.position.z - head.z) * e.direction.z;
    if (along < -0.5 || head.distanceToSquared(e.position) > 16) e.trailLength = 0;
  }
  const last = e.trail.pop()!;
  e.trail.unshift(last.copy(e.position));
  e.trailLength = Math.min(TRAIL_POINTS, e.trailLength + 1);
}
