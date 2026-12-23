import RAPIER from '@dimforge/rapier3d-compat';
import { createStore } from 'zustand/vanilla';
import { EventDispatcher, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import type { DeliveryId, GameContext, GameEvents } from './config/contracts';
import { createEntities } from './entities';
import { createCamera } from './input/camera';
import { createInput } from './input/input';
import { aimToWorld, createPoseBridge } from './input/pose';
import { createWeave } from './input/weave';
import { NO_WEAVE, type WeaveState } from './input/weaveTypes';
import { createSpells } from './spells/spells';
import './style.css';
import { createUi, paused } from './ui';
import { createPost, createVfxSystem } from './vfx';
import { createGallery, galleryElement } from './vfx/gallery';
import { createWorldSystem } from './world';
import { DestructionDeltaStore, type DeltaStorage } from './world/delta';
import { createPlayer } from './world/player';
import { Terrain } from './world/terrain';

const STEP = 1 / 60;
/** A slower frame slows the game down instead of piling up physics steps. */
const MAX_STEPS = 3;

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
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  post.resize(innerWidth, innerHeight);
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
  cast: (charge) => void spells.cast(charge),
  camera: () => webcam.toggle(),
}, number('yaw', 0), number('pitch', 0.22));

const base: Omit<GameContext, 'vfx'> = {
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
const vfx = createVfxSystem(base);
const ctx: GameContext = Object.assign(base, { vfx });
const world = createWorldSystem(ctx, terrain, home);
world.chunks.flush(spawn.x, spawn.z);
const entities = createEntities(ctx);
const player = createPlayer(scene, physics, camera, terrain, input.state, spawn);
const element = galleryElement(location.search);
const gallery = element && createGallery(ctx, element, spawn);
let poseCharge: number | null = null;
const spells = createSpells(ctx, {
  charge: () => input.charge() ?? poseCharge, dummies: query.get('dummies') === '1',
});

// The element and modifiers woven by hand; see docs/MAGIC.md.
const weave = createWeave(() => ctx.player.modifiers);
const woven = createStore<WeaveState>(() => NO_WEAVE);
let seenAt = 0; // time of the newest camera frame
const unweave = (delivery: DeliveryId) => {
  const { element, modifiers } = weave.release(delivery, seenAt);
  if (element) input.state.element = element;
  return modifiers;
};

const aim = new Vector3();
const pose = createPoseBridge({
  onCast(delivery, aimDir, charge) {
    if (input.state.forgeOpen) return;
    // Only the bow has a draw distance; the other gestures cast at full power.
    spells.castPose(delivery, aimToWorld(aimDir, input.state.yaw, aim), delivery === 'ARROW' ? charge : 1, unweave(delivery));
  },
  onBarrier(on) {
    const up = on && !input.state.forgeOpen;
    spells.setPoseBarrier(up, up ? unweave('BARRIER') : []);
  },
  onCharge(charge) {
    poseCharge = input.state.forgeOpen ? null : charge;
  },
  // The vision server only accepts the game when it runs on the same computer.
}, { server: ['localhost', '127.0.0.1'].includes(location.hostname) });
// ?body=gpu runs the body model on the GPU instead, to compare the two on a real computer.
const webcam = createCamera((message, frame) => {
  if (frame && !input.state.forgeOpen) {
    seenAt = frame.t;
    woven.setState(weave.step(frame), true);
  } else {
    weave.reset();
    woven.setState(NO_WEAVE, true);
  }
  pose.feed(message);
}, query.get('body') === 'gpu' ? 'GPU' : 'CPU');
events.addEventListener('player:died', () => player.moveTo(home.x, home.z));

const crosshair = document.createElement('div');
crosshair.id = 'crosshair';
document.querySelector('#ui')!.append(crosshair);
const ui = createUi(ctx, { describe: spells.describe, testFire: spells.testFire, camActive: () => pose.active, webcam, woven });

post.warmUp();
let last = performance.now();
let accumulator = 0;
renderer.setAnimationLoop((now: number) => {
  const dt = Math.min(Math.max(0, (now - last) / 1000), MAX_STEPS * STEP);
  last = now;
  // Hit-stop freezes game time and the Forge slows it; input, camera and rendering carry on.
  const gameDt = vfx.advance(dt) * (paused.value ? 0.05 : 1);
  accumulator += gameDt;
  for (let i = 0; i < MAX_STEPS && accumulator >= STEP; i++) {
    player.step(STEP);
    spells.update(STEP);
    physics.step();
    world.debris.step(STEP);
    accumulator -= STEP;
  }
  accumulator %= STEP;
  world.alpha = accumulator / STEP;
  player.render(world.alpha, dt);
  world.focus.copy(player.view);
  Object.assign(ctx.player.position, { x: player.view.x, y: player.view.y, z: player.view.z });
  spells.render(world.alpha);
  world.update(gameDt);
  entities.update(gameDt);
  gallery?.update(gameDt);
  vfx.update(gameDt);
  post.render(vfx.shakeOffset, vfx.manager.active > 0);
  ui.update(dt);
});

// Read by the headless capture and verification script in development only.
if (import.meta.env.DEV) Object.assign(window, { aether: { renderer, ctx, world, player, terrain, input, entities, spells, vfx, post } });
