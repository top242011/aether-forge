/** Keeps up to 15 monsters around the player, with a boss now and then. */
import { type GameContext, WORLD } from '../config/contracts';
import { blocked, type Env, Monster } from './Monster';
import { ARCHETYPES, BOSSES, createBlueprint, random, SPECIES, type SpeciesId } from './MonsterAnatomy';

export const MAX_ACTIVE = 15;
export const MIN_DISTANCE = 20;
export const DESPAWN_DISTANCE = 60;
/** Nothing appears this close to where the game began. */
export const SAFE_RADIUS = 30;
const INTERVAL = 0.5;
const BOSS_DELAY = 90;
const BOSS_AWAY = 70;

const chunk = (v: number) => Math.floor(v / WORLD.chunkSize);

export class Spawner {
  readonly monsters: Monster[] = [];
  private env: Env;
  private rand: () => number;
  private home: { x: number; z: number };
  private timer = 0;
  private bossTimer = 0;
  private count = 0;

  constructor(env: Env, seed = 1) {
    this.env = env;
    this.rand = random(seed);
    this.home = { x: env.ctx.player.position.x, z: env.ctx.player.position.z };
  }

  add(species: SpeciesId, x: number, z: number, level = this.levelAt(x, z), seed = Math.floor(this.rand() * 1e9)): Monster {
    const monster = new Monster(this.env, `monster-${++this.count}`, createBlueprint(species, seed, level), x, z);
    this.monsters.push(monster);
    return monster;
  }

  /** 1 + one level per 150 units from the start, give or take one. */
  private levelAt(x: number, z: number): number {
    const base = 1 + Math.floor(Math.hypot(x - this.home.x, z - this.home.z) / 150);
    return Math.max(1, base + Math.floor(this.rand() * 3) - 1);
  }

  /** Terrain and colliders exist only for chunks around the player. */
  private loaded(x: number, z: number): boolean {
    const p = this.env.ctx.player.position;
    return Math.abs(chunk(x) - chunk(p.x)) <= WORLD.activeRadius && Math.abs(chunk(z) - chunk(p.z)) <= WORLD.activeRadius;
  }

  private trySpawn(ctx: GameContext, boss: boolean): boolean {
    const p = ctx.player.position;
    for (let attempt = 0; attempt < 6; attempt++) {
      const angle = this.rand() * Math.PI * 2;
      const distance = MIN_DISTANCE + 2 + this.rand() * (boss ? 14 : 24);
      const x = p.x + Math.cos(angle) * distance;
      const z = p.z + Math.sin(angle) * distance;
      if (!this.loaded(x, z) || Math.hypot(x - this.home.x, z - this.home.z) < SAFE_RADIUS) continue;
      if (blocked(ctx, x, z, boss ? 2.5 : 1.2)) continue;
      const biome = ctx.world.biomeAt(x, z);
      const choices = (boss ? BOSSES : ARCHETYPES).filter((id) => SPECIES[id].biome === biome);
      this.add(choices[Math.floor(this.rand() * choices.length)], x, z);
      return true;
    }
    return false;
  }

  /** Clears away the dead and the left behind; with `populate`, also brings in new ones. */
  update(dt: number, populate = true): void {
    const { ctx } = this.env;
    const p = ctx.player.position;
    for (let i = this.monsters.length - 1; i >= 0; i--) {
      const m = this.monsters[i];
      if (!m.gone && Math.hypot(m.x - p.x, m.z - p.z) <= DESPAWN_DISTANCE && this.loaded(m.x, m.z)) continue;
      m.dispose();
      this.monsters.splice(i, 1);
    }

    if (!populate) return;
    const boss = this.monsters.some((m) => m.blueprint.isBoss);
    if (!boss) this.bossTimer += dt;
    this.timer += dt;
    if (this.timer < INTERVAL) return;
    this.timer = 0;
    const due = !boss && this.bossTimer >= BOSS_DELAY && Math.hypot(p.x - this.home.x, p.z - this.home.z) >= BOSS_AWAY;
    if (due && this.makeRoom() && this.trySpawn(ctx, true)) this.bossTimer = 0;
    else if (this.monsters.length < MAX_ACTIVE) this.trySpawn(ctx, false);
  }

  /** A full field gives up its farthest idle monster, out of sight in the fog, so a boss can come. */
  private makeRoom(): boolean {
    if (this.monsters.length < MAX_ACTIVE) return true;
    const p = this.env.ctx.player.position;
    let farthest = -1;
    let distance = MIN_DISTANCE;
    for (let i = 0; i < this.monsters.length; i++) {
      const m = this.monsters[i];
      const d = Math.hypot(m.x - p.x, m.z - p.z);
      if (m.state === 'PATROL' && d > distance) [farthest, distance] = [i, d];
    }
    if (farthest < 0) return false;
    this.monsters.splice(farthest, 1)[0].dispose();
    return true;
  }

  dispose(): void {
    for (const m of this.monsters) m.dispose();
    this.monsters.length = 0;
  }
}
