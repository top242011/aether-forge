/** XP orbs, modifier drops, levelling up and damage to the player. */
import {
  Color, InstancedMesh, Matrix4, MeshBasicMaterial, OctahedronGeometry, Quaternion, type Scene, TorusGeometry, Vector3,
} from 'three';
import { type GameContext, type ModifierId, MODIFIERS, type PlayerState, type Vec3 } from '../config/contracts';
import type { ElementId } from '../config/elements';

export const PULL_RANGE = 5;
const MAX_ORBS = 160;
const MAX_ITEMS = 12;
const ORB_VALUE = 6;

export const xpForLevel = (level: number) => Math.round(100 * level ** 1.5);

export function grantXp(player: PlayerState, xp: number): void {
  player.xp += xp;
  while (player.xp >= player.xpToNext) {
    player.xp -= player.xpToNext;
    player.level++;
    player.maxHp += 10;
    player.hp += 10;
    player.maxMana += 5;
    player.mana += 5;
    player.damageMultiplier += 0.04;
    player.xpToNext = xpForLevel(player.level);
  }
}

/** The barrier takes hits from the front; what it cannot absorb reaches the player. */
export function hurtPlayer(ctx: GameContext, amount: number, element: ElementId, fromX: number, fromZ: number): void {
  const { player, input, events } = ctx;
  let left = amount;
  const front = -Math.sin(input.yaw) * (fromX - player.position.x) - Math.cos(input.yaw) * (fromZ - player.position.z) > 0;
  if (player.barrier > 0 && front) {
    const absorbed = Math.min(player.barrier, left);
    player.barrier -= absorbed;
    left -= absorbed;
  }
  player.hp = Math.max(0, player.hp - left);
  events.dispatchEvent({ type: 'player:hit', amount, element });
  if (player.hp > 0) return;
  events.dispatchEvent({ type: 'player:died', position: { ...player.position } });
  player.hp = player.maxHp;
  player.mana = player.maxMana;
}

const MODIFIER_COLORS: Record<ModifierId, string> = {
  SPLIT_3: '#FFD166', BOUNCE_2: '#8CE99A', PIERCE_ARMOR: '#FF8787', DELAY_NOVA: '#FFA94D',
  HOMING_ARC: '#74C0FC', GRAVITY_VORTEX: '#B197FC', CHAIN_CATALYST: '#F783AC', GIGANTIFY: '#63E6BE',
};

interface Drop {
  live: boolean;
  position: Vector3;
  velocity: Vector3;
  age: number;
  magnet: boolean;
  xp: number;
  modifier: ModifierId | null;
}
const slot = (): Drop => ({
  live: false, position: new Vector3(), velocity: new Vector3(), age: 0, magnet: false, xp: 0, modifier: null,
});

export class Loot {
  readonly orbs = Array.from({ length: MAX_ORBS }, slot);
  readonly items = Array.from({ length: MAX_ITEMS }, slot);
  private orbMesh = new InstancedMesh(new OctahedronGeometry(0.13), new MeshBasicMaterial({ color: '#8FF5FF' }), MAX_ORBS);
  private gemMesh = new InstancedMesh(new OctahedronGeometry(0.28), new MeshBasicMaterial(), MAX_ITEMS);
  private haloMesh = new InstancedMesh(new TorusGeometry(0.45, 0.04, 5, 20), new MeshBasicMaterial({ color: '#FFF1B8' }), MAX_ITEMS);
  private colors = new Map(MODIFIERS.map((m) => [m, new Color(MODIFIER_COLORS[m])]));
  private matrix = new Matrix4();
  private rotation = new Quaternion();
  private scale = new Vector3();
  private aim = new Vector3();
  private up = new Vector3(0, 1, 0);
  private time = 0;
  private ctx: GameContext;
  private scene: Scene;
  private rand: () => number;

  constructor(ctx: GameContext, rand: () => number = Math.random) {
    this.ctx = ctx;
    this.scene = ctx.scene;
    this.rand = rand;
    this.gemMesh.setColorAt(0, this.colors.get('SPLIT_3')!);
    for (const mesh of [this.orbMesh, this.gemMesh, this.haloMesh]) {
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
    }
  }

  /** Orbs for the kill, and perhaps a modifier: 8% (bosses always), plus 4% per broken part. */
  drop(at: Vec3, level: number, isBoss: boolean, brokenParts: number): void {
    let xp = (20 + 10 * level) * (isBoss ? 10 : 1);
    const value = Math.max(ORB_VALUE, Math.ceil(xp / 24));
    while (xp > 0) {
      const share = Math.min(value, xp);
      xp -= share;
      const orb = this.orbs.find((o) => !o.live);
      if (!orb) {
        this.collect(share, null);
        continue;
      }
      this.launch(orb, at);
      orb.xp = share;
    }
    if (this.rand() >= (isBoss ? 1 : 0.08 + 0.04 * brokenParts)) return;
    const modifier = MODIFIERS[Math.floor(this.rand() * MODIFIERS.length)];
    // With every slot taken, the longest-lying drop is handed over rather than lost.
    let item = this.items.find((o) => !o.live);
    if (!item) {
      item = this.items.reduce((a, b) => (b.age > a.age ? b : a));
      this.collect(0, item.modifier);
    }
    this.launch(item, at);
    item.modifier = modifier;
  }

  /** Gravity spells draw in loot from any range. */
  magnetize(): void {
    for (const d of this.orbs) d.magnet ||= d.live;
    for (const d of this.items) d.magnet ||= d.live;
  }

  private launch(drop: Drop, at: Vec3): void {
    drop.live = true;
    drop.magnet = false;
    drop.age = 0;
    drop.position.set(at.x, at.y, at.z);
    const angle = this.rand() * Math.PI * 2;
    const speed = 1 + this.rand() * 2.5;
    drop.velocity.set(Math.cos(angle) * speed, 3 + this.rand() * 3, Math.sin(angle) * speed);
  }

  private collect(xp: number, modifier: ModifierId | null): void {
    if (xp) grantXp(this.ctx.player, xp);
    if (modifier) this.ctx.player.modifiers[modifier]++;
    this.ctx.events.dispatchEvent({ type: 'loot:collected', xp, modifier });
  }

  private move(drop: Drop, dt: number, hover: number): void {
    const { player, world } = this.ctx;
    drop.age += dt;
    const p = drop.position;
    this.aim.set(player.position.x, player.position.y + 0.9, player.position.z).sub(p);
    const distance = this.aim.length();
    if (drop.age > 0.5 && (drop.magnet || distance <= PULL_RANGE)) {
      drop.magnet = true;
      const step = (8 + drop.age * 12) * dt;
      if (distance <= Math.max(0.7, step)) {
        drop.live = false;
        this.collect(drop.xp, drop.modifier);
        drop.xp = 0;
        drop.modifier = null;
      } else p.addScaledVector(this.aim, step / distance);
      return;
    }
    drop.velocity.y -= 12 * dt;
    p.addScaledVector(drop.velocity, dt);
    const floor = world.heightAt(p.x, p.z) + hover;
    if (p.y < floor) {
      p.y = floor;
      drop.velocity.set(0, 0, 0);
    }
    // Orbs fade after a minute; modifiers wait to be picked up.
    if (drop.age > 60 && !drop.modifier) drop.live = false;
  }

  private publish(mesh: InstancedMesh): void {
    mesh.visible = mesh.count > 0;
    mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    this.time += dt;
    this.orbMesh.count = this.gemMesh.count = this.haloMesh.count = 0;
    for (const orb of this.orbs) {
      if (!orb.live) continue;
      this.move(orb, dt, 0.55);
      this.rotation.setFromAxisAngle(this.up, this.time * 3 + orb.age);
      this.orbMesh.setMatrixAt(this.orbMesh.count++, this.matrix.compose(orb.position, this.rotation, this.scale.set(1, 1.4, 1)));
    }
    for (const item of this.items) {
      if (!item.live) continue;
      const color = this.colors.get(item.modifier!)!;
      this.move(item, dt, 0.95);
      this.rotation.setFromAxisAngle(this.up, this.time * 2);
      this.matrix.compose(item.position, this.rotation, this.scale.set(1, 1.5, 1));
      this.gemMesh.setMatrixAt(this.gemMesh.count, this.matrix);
      this.gemMesh.setColorAt(this.gemMesh.count++, color);
      this.haloMesh.setMatrixAt(this.haloMesh.count++, this.matrix.compose(item.position, this.rotation, this.scale.set(1, 1, 1)));
    }
    this.publish(this.orbMesh);
    this.publish(this.gemMesh);
    this.publish(this.haloMesh);
    this.gemMesh.instanceColor!.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [this.orbMesh, this.gemMesh, this.haloMesh]) {
      this.scene.remove(mesh);
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
