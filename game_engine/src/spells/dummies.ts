// Stationary practice targets (?dummies=1), used until the monsters exist.
import {
  CapsuleGeometry, Color, InstancedMesh, Matrix4, MeshBasicMaterial, SphereGeometry, Vector3,
} from 'three';
import type { CombatTarget, GameContext, PartHit, SpellHit, Vec3 } from '../config/contracts';
import { ELEMENTS, type ElementId } from '../config/elements';

const BODY = 0.7;
const HEAD = 0.32;
const HEAD_UP = 1.2;
const HEIGHT = 1.1;
const HP = 400;
/** Right of and ahead of the player, in that order. */
const LAYOUT: [number, number, ElementId][] = [
  [0, 10, 'earth'], [3, 11, 'water'], [-3, 11, 'ice'], [1.5, 15, 'fire'], [-6, 13, 'wind'], [7, 14, 'lightning'],
];

/** Distance along the unit `direction` at which a swept point first touches the sphere. */
export function raySphere(origin: Vec3, direction: Vec3, center: Vec3, radius: number): number | null {
  const x = center.x - origin.x;
  const y = center.y - origin.y;
  const z = center.z - origin.z;
  const along = x * direction.x + y * direction.y + z * direction.z;
  const miss = x * x + y * y + z * z - along * along;
  if (miss > radius * radius) return null;
  const half = Math.sqrt(radius * radius - miss);
  if (along + half < 0) return null;
  return Math.max(0, along - half);
}

export class Dummy implements CombatTarget {
  readonly position = new Vector3();
  readonly radius = BODY;
  alive = true;
  hp = HP;
  frozen = 0;
  lifted = 0;
  blinded = 0;
  flash = 0;
  downFor = 0;
  readonly home = new Vector3();
  readonly id: string;
  readonly element: ElementId;

  constructor(id: string, element: ElementId, at: Vec3) {
    this.id = id;
    this.element = element;
    this.home.copy(at);
    this.position.copy(at);
  }

  raycast(origin: Vec3, direction: Vec3, maxDistance: number, thickness: number): PartHit | null {
    let best: PartHit | null = null;
    const head = { x: this.position.x, y: this.position.y + HEAD_UP, z: this.position.z };
    for (const [partId, center, radius] of [['head', head, HEAD], ['body', this.position, BODY]] as const) {
      const distance = raySphere(origin, direction, center, radius + thickness);
      if (distance === null || distance > maxDistance || (best && best.distance <= distance)) continue;
      const position = new Vector3().copy(direction).multiplyScalar(distance).add(origin);
      best = { partId, position, distance, isWeakPoint: partId === 'head' };
    }
    return best;
  }

  applyHit(hit: SpellHit): void {
    this.hp -= hit.amount;
    this.flash = 0.12;
    if (this.hp <= 0) this.alive = false;
  }

  applyStatus(status: 'frozen' | 'lifted' | 'blinded', seconds: number): void {
    this[status] = seconds;
  }

  pull(towards: Vec3, strength: number, dt: number): void {
    const x = towards.x - this.position.x;
    const z = towards.z - this.position.z;
    const away = Math.hypot(x, z);
    if (away < 0.1) return;
    const step = Math.min(away, strength * dt) / away;
    this.position.x += x * step;
    this.position.z += z * step;
  }
}

export function createDummies(ctx: GameContext) {
  const { x: px, z: pz } = ctx.player.position;
  const sin = Math.sin(ctx.input.yaw);
  const cos = Math.cos(ctx.input.yaw);
  const ground = (x: number, z: number) => ctx.world.heightAt(x, z) + HEIGHT;
  const dummies = LAYOUT.map(([right, ahead, element], i) => {
    const x = px + cos * right - sin * ahead;
    const z = pz - sin * right - cos * ahead;
    return new Dummy(`dummy-${i}`, element, { x, y: ground(x, z), z });
  });
  for (const dummy of dummies) ctx.targets.add(dummy);

  const material = new MeshBasicMaterial();
  const bodies = new InstancedMesh(new CapsuleGeometry(BODY * 0.8, 0.6, 6, 14), material, dummies.length);
  const heads = new InstancedMesh(new SphereGeometry(HEAD, 14, 10), material, dummies.length);
  for (const mesh of [bodies, heads]) {
    mesh.frustumCulled = false;
    ctx.scene.add(mesh);
  }
  const matrix = new Matrix4();
  const color = new Color();
  const ICE = new Color('#FFFFFF');

  return {
    all: dummies,
    update(dt: number): void {
      dummies.forEach((d, i) => {
        if (!d.alive) {
          ctx.targets.delete(d);
          if ((d.downFor += dt) > 3) {
            d.alive = true;
            d.hp = HP;
            d.downFor = d.frozen = d.lifted = d.blinded = 0;
            d.position.copy(d.home);
            ctx.targets.add(d);
          }
        }
        d.frozen = Math.max(0, d.frozen - dt);
        d.lifted = Math.max(0, d.lifted - dt);
        d.blinded = Math.max(0, d.blinded - dt);
        d.flash = Math.max(0, d.flash - dt);
        const floor = ground(d.position.x, d.position.z) + (d.lifted > 0 ? 2 : 0);
        d.position.y += (floor - d.position.y) * Math.min(1, dt * 6);

        const s = d.alive ? 1 : 0;
        matrix.makeScale(s, s, s).setPosition(d.position);
        bodies.setMatrixAt(i, matrix);
        matrix.setPosition(d.position.x, d.position.y + HEAD_UP, d.position.z);
        heads.setMatrixAt(i, matrix);
        color.set(ELEMENTS[d.element].primary);
        if (d.frozen > 0) color.lerp(ICE, 0.7);
        if (d.blinded > 0) color.multiplyScalar(0.55);
        if (d.flash > 0) color.lerp(ICE, 0.9);
        bodies.setColorAt(i, color);
        heads.setColorAt(i, color.set(ELEMENTS[d.element].circle)); // the weak point
      });
      for (const mesh of [bodies, heads]) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
      }
    },
    dispose(): void {
      for (const d of dummies) ctx.targets.delete(d);
      for (const mesh of [bodies, heads]) {
        ctx.scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.dispose();
      }
      material.dispose();
    },
  };
}
