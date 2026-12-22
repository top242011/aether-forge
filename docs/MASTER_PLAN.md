# Master Plan

Aether Forge is an infinite open-world magic action-RPG in WebGL with a cel-shaded, painterly anime look
(Frieren × Breath of the Wild × Genshin Impact). Players cast spells with arms and hands through a webcam,
or with mouse and keyboard.

## Phases

Phases run one at a time. The owner approves each one before the next begins.

| Phase | Scope | Branch | Done when |
|---|---|---|---|
| 0 | Repo, scaffold, contracts, docs | `main` | Build and tests pass, plan approved |
| 1 | Infinite chunks, 3 biomes, craters, destructible props, sky/fog/grass, mouse + keyboard | `feat/world-physics` | Walk 1 km with no visible seam or hole. Craters and destroyed props are still there after leaving and returning, and after a page reload |
| 2 | Element VFX, magic circles, beam, bow, barrier, hit-stop, shake | `feat/shaders-vfx` | All 7 elements readable at a glance in screenshots, no pure-black shadows |
| 3 | Spell grammar, matchups, 7 reactions | `feat/spell-system` | Matrix and all reactions covered by unit tests. Every modifier changes every delivery |
| 4 | Procedural monsters, breakable parts, AI, loot, boss | `feat/procedural-monsters` | Parts detach as physics debris, each AI state is reachable, 15 monsters active |
| 5 | HUD, Spell Forge, damage numbers | `feat/ui-hud` | A spell can be forged by drag-and-drop and by keyboard, and HUD updates do not re-render per frame |
| 6 | Webcam vision server | `feat/vision-server` | Every pose recognised on a real webcam. No cast during 2 minutes of idle movement |
| 7 | Integration, reconnect, pooling, final visual pass | all, one at a time | Meets the performance budget below |

`qa/visual-review` (Agent E) runs at the end of every phase and adds `docs/qa/phase-N.md` with
screenshots, findings and measured FPS.

## Phase gate

1. `npm run build` and `npm test` pass on the merged result.
2. Agent E looks at rendered screenshots, not just code.
3. The orchestrator merges, reports, lists next improvements and waits for approval.

## Performance budget (targets, not yet measured)

Scene: 5×5 chunks, 15 active monsters, 1080p, on the owner's Mac.

- 60 FPS target, 45 FPS floor.
- Under 300 draw calls. Grass, trees and rubble use `InstancedMesh`.
- No per-frame allocation in hot loops. Projectiles, particles, debris and damage numbers are pooled.
- At most 200 dynamic rigid bodies. The oldest debris is recycled first.

## Known risks

| Risk | Handling |
|---|---|
| Cloud sessions have no GPU, so their FPS numbers are meaningless | Measure FPS only on the owner's machine |
| Cloud sessions have no webcam | Agent A tests with recorded landmarks, then the owner calibrates locally once |
| Rebuilding a chunk collider on every crater can cause a hitch | Coalesce to one rebuild per chunk per frame, and measure it in Phase 1 |
| Rapier is embedded as WASM, so the bundle is about 1.8 MB gzipped | Accept for now, split the bundle in Phase 7 if load time matters |
| Lightning `#B565FF` and gravity `#6D3B9E` are both purple | Phase 2 separates them by shape and motion. If that fails, use the alternative `#FFD60A` for lightning |
