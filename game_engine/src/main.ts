import RAPIER from '@dimforge/rapier3d-compat';
import { EventDispatcher, PCFShadowMap, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { GameContext, GameEvents } from './config/contracts';
import { createEntities } from './entities';
import { createInput } from './input/input';
import './style.css';
import { createUi, paused } from './ui';
import { createWorldSystem } from './world';
import { DestructionDeltaStore, type DeltaStorage } from './world/delta';
import { createPlayer } from './world/player';
import { Terrain } from './world/terrain';

const STEP = 1 / 60;
const MAX_STEPS = 5;

await RAPIER.init();
const physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
physics.timestep = STEP;

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
const scene = new Scene();
const camera = new PerspectiveCamera(60, 1, 0.1, 200);

function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// Capture parameters: ?seed=1&x=0&z=0&yaw=0&pitch=0.22
const query = new URLSearchParams(location.search);
const number = (key: string, fallback: number) => {
  const value = Number(query.get(key) ?? NaN);
  return Number.isFinite(value) ? value : fallback;
};
const seed = Math.trunc(number('seed', 1));

let storage: DeltaStorage | null = null;
try {
  storage = localStorage;
} catch {
  console.warn('Storage is unavailable; destruction will not survive a reload.');
}
const terrain = new Terrain(seed, new DestructionDeltaStore(seed, storage));
const home = terrain.findSpawn();
const spawn = { x: number('x', home.x), z: number('z', home.z) };

const events = new EventDispatcher<GameEvents>();
const input = createInput(canvas, {
  cast(charge) {
    const position = player.aim();
    if (!position) return;
    events.dispatchEvent({
      type: 'terrain:impact', position, radius: 3 + 2 * charge, depth: 1.4 + 1.4 * charge, element: input.state.element,
    });
  },
}, number('yaw', 0), number('pitch', 0.22));

const ctx: GameContext = {
  scene, camera, physics, events, world: terrain, input: input.state,
  player: {
    position: { x: spawn.x, y: terrain.heightAt(spawn.x, spawn.z), z: spawn.z },
    hp: 100, maxHp: 100, mana: 100, maxMana: 100, level: 1, xp: 0, xpToNext: 100, damageMultiplier: 1, barrier: 0,
    modifiers: {
      SPLIT_3: 1, BOUNCE_2: 1, GIGANTIFY: 1,
      PIERCE_ARMOR: 0, DELAY_NOVA: 0, HOMING_ARC: 0, GRAVITY_VORTEX: 0, CHAIN_CATALYST: 0,
    },
  },
  forge: { delivery: 'ARROW', modifiers: [null, null, null] },
  targets: new Set(),
  boss: null,
};
const world = createWorldSystem(ctx, terrain, home);
world.chunks.flush(spawn.x, spawn.z);
const entities = createEntities(ctx);
const player = createPlayer(scene, physics, camera, terrain, input.state, spawn);

const crosshair = document.createElement('div');
crosshair.id = 'crosshair';
document.querySelector('#ui')!.append(crosshair);
// Stub until the spells module provides describe and testFire.
const ui = createUi(ctx, { testFire() {}, camActive: () => false, describe: ({ element, delivery, modifiers }) => ({
  name: `${element} ${delivery.toLowerCase()}`, damage: 20, manaCost: 10 + 5 * modifiers.filter(Boolean).length, reactionHints: [] }) });

let last = performance.now();
let accumulator = 0;
renderer.setAnimationLoop((now: number) => {
  const dt = Math.min(Math.max(0, (now - last) / 1000), MAX_STEPS * STEP);
  last = now;
  const gameDt = paused.value ? dt * 0.05 : dt;
  accumulator += gameDt;
  for (let i = 0; i < MAX_STEPS && accumulator >= STEP; i++) {
    player.step(STEP);
    physics.step();
    world.debris.step(STEP);
    accumulator -= STEP;
  }
  accumulator %= STEP;
  world.alpha = accumulator / STEP;
  player.render(world.alpha, dt);
  world.focus.copy(player.view);
  Object.assign(ctx.player.position, { x: player.view.x, y: player.view.y, z: player.view.z });
  world.update(gameDt);
  entities.update(gameDt);
  renderer.render(scene, camera);
  ui.update(dt);
});

// Read by the headless capture and verification script in development only.
if (import.meta.env.DEV) Object.assign(window, { aether: { renderer, ctx, world, player, terrain, input, entities } });
