# Architecture

```
webcam ─► vision_server (Python) ──WebSocket──► input ─┐
                              mouse / keyboard ────────┤
                                                       ▼
          world ◄──────── typed event bus ────────► spells
            ▲                    ▲                     ▲
            └── entities ────────┼──────── vfx ────────┘
                                 ▼
                         store (Zustand) ─► ui (React)
```

## Module rules

- Shared types live in `game_engine/src/config/contracts.ts`. Only the orchestrator edits it.
- Each module exports a factory `(ctx: GameContext) => GameSystem`. `main.ts` composes them in this order:
  input, spells, entities, physics step, world, vfx, render.
- Modules talk through `ctx.events` (Three.js `EventDispatcher` typed by `GameEvents`) and `ctx.world`.
  They do not import each other's internals.
- Physics runs at a fixed 1/60 s step with an accumulator capped at 5 steps. Rendering interpolates.
- Hit-stop scales game time to 0 for about 0.05 s. Input and UI keep running.

## World

- Seeded 2D simplex noise. The same seed and chunk always give the same terrain and props.
- Chunk: 32×32 units, 64×64 segments (0.5 unit cells). Chunk ID is `"cx,cz"`.
- Active radius 2, so 5×5 chunks. Unloading disposes meshes, geometries and Rapier bodies.
- Fog must be opaque by 64 units, the nearest possible edge of the loaded area.
- Heights are sampled in world coordinates, and normals sample past the edge, so neighbours share identical borders.

### Destruction

`DestructionDeltaStore` keeps operations per chunk, not vertices:

```ts
interface ChunkDelta {
  craters: { x: number; z: number; radius: number; depth: number }[]; // world coordinates
  destroyedProps: number[]; // deterministic prop index within the chunk
}
```

- A crater is written to every chunk it overlaps. Otherwise borders tear.
- Loading a chunk is: generate from seed, apply craters, skip destroyed props, build the collider.
- Deltas are saved to `localStorage` under the world seed. Debris is not saved.
- Crater depth is clamped to 6 units below the generated height.

## Rendering

- Toon ramp with 3 bands, rim light, distance fog. The scene is drawn straight to the screen.
- Glow is a second, half-resolution pass of the effect meshes alone (`src/vfx/post.ts`), hidden by whatever is on
  the `occluder` layer. Do not send the whole frame through an HDR composer: it halved the frame rate on an M3.
- Shadows are tinted (cool in daylight, warm near fire). `#000000` is never used, including fog and outlines.

## UI

- React renders only on discrete changes. Per-frame values (damage number positions, minimap) are written
  through refs, never through React state.
- Tokens: glass `rgba(24, 30, 44, 0.55)` with `blur(12px)`, hairline `#E6D5B8`, text `#F8F5EE`,
  Cinzel / Cormorant Garamond headers, Inter numbers.
- `#ui` ignores pointer events. Interactive panels opt back in.

## Input

Mouse and keyboard always work, and webcam input only adds to them.

The page can read the camera itself: `input/camera.ts` draws every camera frame and sends frames to two copies of
`camera.worker.ts`, one running MediaPipe's body model and one its hand model, each at its own pace and on the CPU
(`?body=gpu` moves the body model to the GPU, for comparison). `hands.ts` gives each body the newest hands, and
`gestures.ts` (it began as `vision_server/aether_vision/gestures.py`, which lacks the five newer releases) turns them into `PoseMessage`s. The workers
stay loaded when the camera closes. `fingers.ts` tells which fingers are straight and whether thumb and index pinch; the
camera view shows it (green straight, orange bent, blue ring for a pinch). `weave.ts` turns hand shapes into the element and
modifiers of the next gesture cast; see [MAGIC.md](MAGIC.md). While the camera runs, the Python server is ignored. The Content-Security-Policy in `vite.config.ts` limits what the page may contact, which also
blocks the usage statistics MediaPipe would send to Google. The worker is inlined so that it inherits that policy.

| Action | Binding |
|---|---|
| Move / jump | `WASD` / `Space` |
| Aim | Mouse |
| Cast forged spell (hold to charge) | Left mouse |
| Barrier | Right mouse |
| Element | `1`–`7` |
| Spell Forge | `Tab`, `Esc` also closes it |
| Camera / hand signs guide | `C` / `H` |
