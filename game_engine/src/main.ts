import RAPIER from '@dimforge/rapier3d-compat';
import { EventDispatcher, PCFShadowMap, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { GameContext, GameEvents } from './config/contracts';
import { createInput } from './input/input';
import './style.css';
import { createPost, createVfxSystem } from './vfx';
import { createDemo } from './vfx/demo';
import { createGallery, galleryElement } from './vfx/gallery';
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

const post = createPost(renderer, scene, camera);

function resize() {
  const pixelRatio = Math.min(devicePixelRatio, 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight);
  post.resize(innerWidth, innerHeight, pixelRatio);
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
const input = createInput(canvas, { cast: (charge) => demo.cast(charge) }, number('yaw', 0), number('pitch', 0.22));

const base = { scene, camera, physics, events, world: terrain, input: input.state };
const vfx = createVfxSystem(base);
const ctx: GameContext = { ...base, vfx };
const world = createWorldSystem(ctx, terrain, home);
world.chunks.flush(spawn.x, spawn.z);
const player = createPlayer(scene, physics, camera, terrain, input.state, spawn);
const demo = createDemo(ctx, canvas, player.view);
const element = galleryElement(location.search);
const gallery = element ? createGallery(ctx, element, spawn) : null;

const crosshair = document.createElement('div');
crosshair.id = 'crosshair';
document.querySelector('#ui')!.append(crosshair);

let last = performance.now();
let accumulator = 0;
function frame(dt: number) {
  // Hit-stop freezes game time; input, camera and rendering carry on.
  const gameDt = vfx.advance(dt);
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
  demo.update(gameDt);
  gallery?.update(gameDt);
  world.update(dt);
  vfx.update(gameDt);
  post.render(vfx.shakeOffset);
}
renderer.setAnimationLoop((now: number) => {
  const dt = Math.min(Math.max(0, (now - last) / 1000), MAX_STEPS * STEP);
  last = now;
  frame(dt);
});

// Read by the headless capture and verification script in development only.
if (import.meta.env.DEV) {
  Object.assign(window, { aether: { renderer, ctx, world, player, terrain, input, vfx, post, demo, frame } });
}
