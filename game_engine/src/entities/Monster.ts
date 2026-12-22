/** One living monster: AI state machine, movement and the CombatTarget that spells hit. */
import RAPIER, { type Collider } from '@dimforge/rapier3d-compat';
import { type BufferGeometry, Color, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BossState, CombatTarget, GameContext, PartHit, SpellHit, Vec3 } from '../config/contracts';
import { ELEMENTS, type ElementId } from '../config/elements';
import type { PartDebris, Rings, Shots } from './effects';
import { hurtPlayer, type Loot } from './loot';
import { type Attack, type MonsterBlueprint, random, type Species, SPECIES, type SpeciesId } from './MonsterAnatomy';
import { buildMonster, type Rig, type RigPart } from './MonsterFactory';
import { animate, type Pose } from './motion';
import { rayCapsule } from './raycast';

export type State = 'PATROL' | 'AGGRO' | 'TELEGRAPH' | 'ATTACK' | 'STAGGER' | 'DEAD';

export const NOTICE_RANGE = 18;
export const LOSE_RANGE = 30;
export const WINDUP = 0.8;
export const BOSS_WINDUP = 1.2;
export const ATTACK_TIME = 0.55;
const MELEE_IMPACT = 0.2;
const STAGGER_TIME = 1.5;
const BOSS_STAGGER_TIME = 4;
/** Impulse per unit of mass that staggers outright. */
const STRONG_KNOCKBACK = 6;
const DEATH_TIME = 0.9;

export interface Env {
  ctx: GameContext;
  rings: Rings;
  shots: Shots;
  debris: PartDebris;
  loot: Loot;
}

const isStatic = (c: Collider) => c.parent() === null;
const isProp = (c: Collider) => c.parent() === null && c.shapeType() !== RAPIER.ShapeType.HeightField;

const BALL = new RAPIER.Ball(1);
const AT = { x: 0, y: 0, z: 0 };
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };
const TURNS = [0, 0.7, 1.4, 2.1];

/** True if a body of `radius` standing at (x, z) would be inside a solid prop. */
export function blocked(ctx: GameContext, x: number, z: number, radius: number): boolean {
  BALL.radius = radius;
  AT.x = x;
  AT.y = ctx.world.heightAt(x, z) + radius + 0.35;
  AT.z = z;
  return ctx.physics.intersectionWithShape(AT, UPRIGHT, BALL, undefined, undefined, undefined, undefined, isProp) !== null;
}

export class Monster implements CombatTarget {
  readonly id: string;
  readonly element: ElementId;
  readonly position = new Vector3();
  readonly radius: number;
  readonly blueprint: MonsterBlueprint;
  readonly species: Species;
  readonly rig: Rig;
  alive = true;
  state: State = 'PATROL';
  /** Seconds spent in the current state. */
  timer = 0;
  hp: number;
  maxHp: number;
  breakValue = 0;
  x: number;
  z: number;
  yaw = 0;
  /** Never thinks or moves; for screenshots. */
  still = false;
  /** Set once it has faded out and may be disposed. */
  gone = false;
  brokenParts = 0;
  readonly status = { frozen: 0, lifted: 0, blinded: 0 };
  /** Fixed when the telegraph starts, so leaving the ring always avoids the attack. */
  readonly area = { x: 0, z: 0, radius: 0 };
  attack: Attack | null = null;
  readonly bossState: BossState | null;

  private env: Env;
  private ring = -1;
  private struck = false;
  private cooldown = 1;
  private attacks = 0;
  private lift: number;
  private flash = 0;
  private knock = { x: 0, z: 0 };
  private home = { x: 0, z: 0 };
  private goal = { x: 0, z: 0 };
  private wait = 0;
  private turnSide = 1;
  private pose: Pose = { time: 0, walk: 0, stride: 0, wind: 0, strike: 0, recoil: 0 };
  private rand: () => number;
  private color: Color;
  private body: number;
  private legs: number;
  private lostLegs = 0;
  private lostWing = false;
  private usable: Attack[] = [];
  private a = new Vector3();
  private b = new Vector3();
  private c = new Vector3();
  private q = new Quaternion();
  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });

  constructor(env: Env, id: string, blueprint: MonsterBlueprint, x: number, z: number) {
    this.env = env;
    this.id = id;
    this.blueprint = blueprint;
    this.species = SPECIES[blueprint.torso as SpeciesId];
    this.element = blueprint.element;
    this.rig = buildMonster(blueprint);
    this.radius = this.rig.radius;
    this.body = Math.min(1.5, Math.max(0.45, this.radius * 0.4));
    this.x = this.home.x = this.goal.x = x;
    this.z = this.home.z = this.goal.z = z;
    this.rand = random(blueprint.seed ^ 0xbeef);
    this.pose.time = this.rand() * 10;
    this.yaw = this.rand() * Math.PI * 2;
    this.hp = this.maxHp = Math.round(this.species.hp * (1 + 0.25 * (blueprint.level - 1)));
    this.lift = this.species.fly;
    this.color = new Color(ELEMENTS[this.element].circle);
    this.legs = this.rig.parts.filter((p) => p.spec.kind.includes('leg')).length;
    this.assess();
    this.bossState = blueprint.isBoss ? {
      name: this.species.name, element: this.element, hp: this.hp, maxHp: this.hp, break: 0, maxBreak: this.species.maxBreak,
    } : null;
    env.ctx.scene.add(this.rig.mesh);
    env.ctx.targets.add(this);
    this.place(0);
  }

  get windup(): number {
    return this.blueprint.isBoss ? BOSS_WINDUP : WINDUP;
  }

  get staggerTime(): number {
    return this.blueprint.isBoss ? BOSS_STAGGER_TIME : STAGGER_TIME;
  }

  /** Broken legs slow it down; a grounded flyer crawls. */
  get speed(): number {
    const legs = this.legs ? 1 - 0.7 * (this.lostLegs / this.legs) : 1;
    return this.species.speed * legs * (this.lostWing && this.species.fly ? 0.55 : 1);
  }

  get grounded(): boolean {
    return this.lostWing;
  }

  /** Attacks whose body part is still attached. */
  usableAttacks(): readonly Attack[] {
    return this.usable;
  }

  /** What is left after the latest break. */
  private assess(): void {
    const { parts } = this.rig;
    this.lostLegs = parts.filter((p) => p.broken && p.spec.kind.includes('leg')).length;
    this.lostWing = parts.some((p) => p.broken && p.spec.kind === 'wing');
    const usable = this.species.attacks.filter((a) => !a.part || !parts.some((p) => p.id === a.part && p.broken));
    const proper = usable.filter((a) => !a.fallback);
    this.usable = proper.length ? proper : usable;
  }

  private enter(state: State): void {
    if (state !== 'ATTACK') this.clearRing();
    this.state = state;
    this.timer = 0;
    this.struck = false;
  }

  private clearRing(): void {
    this.env.rings.hide(this.ring);
    this.ring = -1;
  }

  loseTarget(): void {
    if (!this.alive || this.state === 'PATROL') return;
    this.home.x = this.goal.x = this.x;
    this.home.z = this.goal.z = this.z;
    this.enter('PATROL');
  }

  private sees(distance: number): boolean {
    if (distance > NOTICE_RANGE) return false;
    const { player, physics } = this.env.ctx;
    const { origin, dir } = this.ray;
    origin.x = this.x;
    origin.y = this.position.y + 0.3;
    origin.z = this.z;
    dir.x = player.position.x - origin.x;
    dir.y = player.position.y + 1.3 - origin.y;
    dir.z = player.position.z - origin.z;
    // The direction is not normalised, so 1 reaches exactly the player.
    return physics.castRay(this.ray, 1, true, undefined, undefined, undefined, undefined, isStatic) === null;
  }

  private tryMove(dx: number, dz: number): boolean {
    const { ctx } = this.env;
    // If a prop streamed in on top of it, let it walk out instead of staying stuck.
    if (blocked(ctx, this.x + dx, this.z + dz, this.body) && !blocked(ctx, this.x, this.z, this.body)) return false;
    this.x += dx;
    this.z += dz;
    return true;
  }

  private face(x: number, z: number, dt: number): void {
    const want = Math.atan2(x - this.x, z - this.z);
    this.yaw += Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * Math.min(1, dt * 8);
  }

  /** Walks towards a point, sliding round whatever is in the way. */
  private walk(x: number, z: number, speed: number, dt: number): void {
    const distance = Math.hypot(x - this.x, z - this.z);
    if (distance < 0.05) return;
    const heading = Math.atan2(x - this.x, z - this.z);
    const step = Math.min(distance, speed * dt);
    for (const turn of TURNS) {
      // Straight ahead once, then each way round, last successful side first.
      for (let option = 0; option < (turn ? 2 : 1); option++) {
        const side = option ? -this.turnSide : this.turnSide;
        const angle = heading + turn * side;
        if (!this.tryMove(Math.sin(angle) * step, Math.cos(angle) * step)) continue;
        if (turn) this.turnSide = side;
        this.face(this.x + Math.sin(angle), this.z + Math.cos(angle), dt);
        this.pose.walk += (step / Math.max(0.6, this.rig.height)) * 3;
        this.pose.stride = Math.min(1, this.pose.stride + dt * 8);
        return;
      }
    }
  }

  private think(dt: number): void {
    const { player } = this.env.ctx;
    const px = player.position.x;
    const pz = player.position.z;
    const distance = Math.hypot(px - this.x, pz - this.z);
    this.timer += dt;
    this.cooldown -= dt;

    switch (this.state) {
      case 'PATROL': {
        if (!this.status.blinded && this.sees(distance)) {
          this.enter('AGGRO');
          break;
        }
        this.wait -= dt;
        if (Math.hypot(this.goal.x - this.x, this.goal.z - this.z) < 0.5 || this.wait < -6) {
          this.goal.x = this.home.x + (this.rand() - 0.5) * 9;
          this.goal.z = this.home.z + (this.rand() - 0.5) * 9;
          this.wait = 1 + this.rand() * 3;
        }
        if (this.wait <= 0) this.walk(this.goal.x, this.goal.z, this.speed * 0.35, dt);
        break;
      }
      case 'AGGRO': {
        if (distance > LOSE_RANGE) {
          this.loseTarget();
          break;
        }
        this.face(px, pz, dt);
        const { usable } = this;
        if (!usable.length) break;
        // Take the next attack in turn that reaches. Melee closes in; a pure shooter keeps its distance.
        let attack: Attack | null = null;
        let melee = 0;
        let far = 0;
        for (let i = 0; i < usable.length; i++) {
          const a = usable[(this.attacks + i) % usable.length];
          if (a.kind === 'melee') melee ||= a.range;
          else far = Math.max(far, a.range * 0.7);
          if (!attack && distance <= (a.kind === 'melee' ? a.range + a.radius * 0.6 : a.range)) attack = a;
        }
        const stop = melee || far;
        if (distance > stop) this.walk(px, pz, this.speed, dt);
        if (attack && this.cooldown <= 0 && (attack.kind === 'melee' || this.sees(Math.min(distance, NOTICE_RANGE)))) {
          this.begin(attack, distance);
        }
        break;
      }
      case 'TELEGRAPH':
        this.face(this.area.x, this.area.z, dt);
        if (this.timer >= this.windup - 1e-6) this.enter('ATTACK');
        break;
      case 'ATTACK': {
        const impact = this.attack!.kind === 'melee' ? MELEE_IMPACT : ATTACK_TIME;
        if (!this.struck && this.timer >= impact - 1e-6) this.strike();
        if (this.state === 'ATTACK' && this.timer >= ATTACK_TIME - 1e-6) {
          this.cooldown = this.blueprint.isBoss ? 2.2 : 1.8;
          this.enter('AGGRO');
        }
        break;
      }
      case 'STAGGER':
        if (this.timer >= this.staggerTime - 1e-6) {
          this.cooldown = 0.6;
          this.enter('AGGRO');
        }
        break;
    }
  }

  private begin(attack: Attack, distance: number): void {
    const { player } = this.env.ctx;
    this.attack = attack;
    this.attacks++;
    // Melee lands ahead of the body, ranged where the player stands now.
    const reach = attack.kind === 'melee' ? Math.min(1, attack.range / Math.max(distance, 1e-3)) : 1;
    this.area.x = this.x + (player.position.x - this.x) * reach;
    this.area.z = this.z + (player.position.z - this.z) * reach;
    this.area.radius = attack.radius;
    this.enter('TELEGRAPH');
    this.ring = this.env.rings.show(this.area.x, this.area.z, this.area.radius);
  }

  private strike(): void {
    this.struck = true;
    this.clearRing();
    const { ctx } = this.env;
    if (Math.hypot(ctx.player.position.x - this.area.x, ctx.player.position.z - this.area.z) > this.area.radius) return;
    hurtPlayer(ctx, Math.round(this.attack!.damage * (1 + 0.15 * (this.blueprint.level - 1))), this.element, this.x, this.z);
  }

  update(dt: number): void {
    if (!this.alive) {
      this.timer += dt;
      const k = Math.min(1, this.timer / DEATH_TIME);
      this.rig.mesh.scale.setScalar(Math.max(0.01, 1 - k * k));
      this.rig.mesh.rotation.z = k * 0.9;
      this.gone = k >= 1;
      return;
    }
    const { status, pose } = this;
    status.frozen = Math.max(0, status.frozen - dt);
    status.lifted = Math.max(0, status.lifted - dt);
    status.blinded = Math.max(0, status.blinded - dt);
    this.flash = Math.max(0, this.flash - dt * 7);
    this.rig.uniforms.uFlash.value = this.flash;
    this.rig.uniforms.uFrost.value = status.frozen ? 1 : 0;

    if (this.knock.x || this.knock.z) {
      this.tryMove(this.knock.x * dt, this.knock.z * dt);
      const decay = Math.exp(-6 * dt);
      this.knock.x = Math.abs(this.knock.x) < 0.05 ? 0 : this.knock.x * decay;
      this.knock.z = Math.abs(this.knock.z) < 0.05 ? 0 : this.knock.z * decay;
    }

    pose.stride = Math.max(0, pose.stride - dt * 4);
    if (!status.frozen && !status.lifted && !this.still) this.think(dt);
    this.place(dt);
  }

  /** Poses the body and moves it onto the ground. */
  private place(dt: number): void {
    const { pose, status, state } = this;
    if (!status.frozen) pose.time += dt;
    // With legs gone the body sags, so it does not hover where they were.
    const sag = this.legs ? -0.45 * this.rig.height * (this.lostLegs / this.legs) : 0;
    const height = status.lifted ? 2.5 : (this.grounded ? 0 : this.species.fly) + sag;
    this.lift += (height - this.lift) * Math.min(1, dt * 4);
    pose.wind = state === 'TELEGRAPH' ? Math.min(1, this.timer / (this.windup * 0.7)) : 0;
    pose.strike = state === 'ATTACK' ? Math.sin(Math.min(1, this.timer / ATTACK_TIME) * Math.PI) : 0;
    pose.recoil = state === 'STAGGER' ? Math.max(0, 1 - this.timer / this.staggerTime) ** 0.5 : 0;

    const mesh = this.rig.mesh;
    mesh.position.set(this.x, this.env.ctx.world.heightAt(this.x, this.z) + this.lift, this.z);
    mesh.rotation.y = this.yaw;
    if (status.lifted) mesh.rotation.y += pose.time * 3;
    if (!status.frozen) animate(this.rig, pose);
    mesh.updateMatrixWorld(true);
    this.rig.body.bone.getWorldPosition(this.position);

    if (state !== 'ATTACK' || this.struck || this.attack!.kind !== 'ranged') return;
    // The projectile arcs from the body to the centre of the ring, arriving on impact.
    const k = this.timer / ATTACK_TIME;
    const to = this.b.set(this.area.x, this.env.ctx.world.heightAt(this.area.x, this.area.z) + 0.3, this.area.z);
    const at = this.a.lerpVectors(this.position, to, k);
    at.y += Math.sin(k * Math.PI) * 1.6;
    const direction = this.c.subVectors(to, this.position);
    direction.y += Math.cos(k * Math.PI) * Math.PI * 1.6;
    this.env.shots.add(at, direction.normalize(), this.blueprint.isBoss ? 1.8 : 1, this.color);
  }

  raycast(origin: Vec3, direction: Vec3, maxDistance: number, thickness: number): PartHit | null {
    if (!this.alive) return null;
    let best = maxDistance;
    let found: RigPart | null = null;
    for (const part of this.rig.parts) {
      if (part.broken) continue;
      for (const hit of part.hits) {
        const a = this.a.copy(hit.a).applyMatrix4(hit.bone.matrixWorld);
        const b = this.b.copy(hit.b).applyMatrix4(hit.bone.matrixWorld);
        const t = rayCapsule(origin, direction, a, b, hit.r + thickness);
        if (t <= best) {
          best = t;
          found = part;
        }
      }
    }
    if (!found) return null;
    return {
      partId: found.id,
      position: { x: origin.x + direction.x * best, y: origin.y + direction.y * best, z: origin.z + direction.z * best },
      distance: best,
      isWeakPoint: found.spec.isWeakPoint,
    };
  }

  applyHit(hit: SpellHit): void {
    if (!this.alive) return;
    const part = hit.partId ? this.rig.parts.find((p) => p.id === hit.partId && !p.broken) ?? null : null;
    // Weak points are soft; everywhere else the hide takes its share.
    const amount = hit.amount * (hit.ignoresArmor || part?.spec.isWeakPoint ? 1 : 1 - this.species.armor);
    this.hp = Math.max(0, this.hp - amount);
    this.flash = 0.7;

    // Damage to a fixed detail (a knuckle, a crest) wears down the part it grows from.
    let breakable = part;
    while (breakable && breakable.hp === null) breakable = breakable.parent;
    let stagger = false;
    if (breakable) {
      breakable.hp! -= amount;
      if (breakable.hp! <= 0) {
        this.breakPart(breakable, hit.impulse);
        stagger = true;
      }
    }
    if (this.state !== 'STAGGER') {
      this.breakValue += hit.breakDamage;
      if (this.breakValue >= this.species.maxBreak) {
        this.breakValue = 0;
        stagger = true;
      }
    }
    const push = Math.hypot(hit.impulse.x, hit.impulse.z) / this.species.mass;
    this.knock.x += hit.impulse.x / this.species.mass;
    this.knock.z += hit.impulse.z / this.species.mass;
    if (push >= STRONG_KNOCKBACK) stagger = true;
    this.syncBoss();

    if (this.hp <= 0) this.die();
    else if (stagger && this.state !== 'STAGGER') this.enter('STAGGER');
    else if (this.state === 'PATROL' && !this.status.blinded) this.enter('AGGRO');
  }

  private breakPart(part: RigPart, impulse: Vec3): void {
    const root = part.bones[0].bone;
    this.rig.mesh.updateMatrixWorld(true);
    const inverse = root.matrixWorld.clone().invert();
    const pieces: BufferGeometry[] = [];
    const gather = (p: RigPart) => {
      if (p.broken) return;
      p.broken = true;
      for (const b of p.bones) {
        if (b.geometry) pieces.push(b.geometry.clone().applyMatrix4(inverse.clone().multiply(b.bone.matrixWorld)));
      }
      p.children.forEach(gather);
    };
    gather(part);
    this.brokenParts++;
    this.assess();

    const at = new Vector3();
    const scale = new Vector3();
    root.matrixWorld.decompose(at, this.q, scale);
    const geometry = mergeGeometries(pieces)!;
    for (const piece of pieces) piece.dispose();
    geometry.scale(scale.x, scale.y, scale.z);
    const away = Math.atan2(at.x - this.x, at.z - this.z);
    this.env.debris.spawn(geometry, at, this.q, {
      x: Math.sin(away) * 2 + impulse.x * 0.5, y: 3.5 + Math.max(0, impulse.y), z: Math.cos(away) * 2 + impulse.z * 0.5,
    });
    // Collapsing the root bone hides the part and everything hanging from it.
    root.scale.setScalar(0);
    this.env.ctx.events.dispatchEvent({
      type: 'monster:partBroken', monsterId: this.id, partId: part.id, position: { x: at.x, y: at.y, z: at.z },
    });
  }

  private die(): void {
    this.alive = false;
    this.enter('DEAD');
    const { ctx, loot } = this.env;
    ctx.targets.delete(this);
    if (ctx.boss === this.bossState) ctx.boss = null;
    const position = { x: this.position.x, y: this.position.y, z: this.position.z };
    ctx.events.dispatchEvent({
      type: 'monster:died', monsterId: this.id, position, level: this.blueprint.level, isBoss: this.blueprint.isBoss,
    });
    loot.drop(position, this.blueprint.level, this.blueprint.isBoss, this.brokenParts);
  }

  private syncBoss(): void {
    if (!this.bossState) return;
    this.bossState.hp = this.hp;
    this.bossState.break = this.breakValue;
  }

  applyStatus(status: 'frozen' | 'lifted' | 'blinded', seconds: number): void {
    if (!this.alive) return;
    // Zero ends the status early: spells do this when they shatter a frozen target.
    this.status[status] = seconds === 0 ? 0 : Math.max(this.status[status], seconds);
    if (status === 'blinded') this.loseTarget();
    // Swept off its feet, it drops the attack. Freezing only pauses it.
    if (status === 'lifted' && (this.state === 'TELEGRAPH' || this.state === 'ATTACK')) this.enter('AGGRO');
  }

  pull(towards: Vec3, strength: number, dt: number): void {
    if (!this.alive) return;
    const dx = towards.x - this.x;
    const dz = towards.z - this.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.1) return;
    const step = Math.min(distance, strength * dt * (this.blueprint.isBoss ? 0.4 : 1));
    this.tryMove((dx / distance) * step, (dz / distance) * step);
  }

  /** Removes it from the world. Safe for both the dead and the despawned. */
  dispose(): void {
    this.clearRing();
    const { ctx } = this.env;
    ctx.targets.delete(this);
    if (ctx.boss && ctx.boss === this.bossState) ctx.boss = null;
    ctx.scene.remove(this.rig.mesh);
    this.rig.dispose();
  }
}
