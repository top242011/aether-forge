# Aether Forge

Read `docs/MASTER_PLAN.md` and `docs/ARCHITECTURE.md`, then the doc for your module, before writing code.

## Ownership

Work only on your branch and only in your paths.

| Agent | Branch | Paths |
|---|---|---|
| A vision | `feat/vision-server` | `vision_server/` |
| B world | `feat/world-physics` | `game_engine/src/world/`, `game_engine/src/input/` |
| C vfx | `feat/shaders-vfx` | `game_engine/src/vfx/`, `game_engine/src/config/elements.ts` |
| D spells | `feat/spell-system` | `game_engine/src/spells/` |
| E QA | `qa/visual-review` | `docs/qa/` |
| F monsters | `feat/procedural-monsters` | `game_engine/src/entities/` |
| G UI | `feat/ui-hud` | `game_engine/src/ui/`, `game_engine/src/store/` |
| Orchestrator | `main` | Everything else, including `contracts.ts`, `main.ts`, `package.json` and `docs/*.md` |

If you need a change outside your paths, describe it in the pull request instead of making it.

## Rules

- Start each phase from the latest `main`. Open a pull request to `main` and do not merge it yourself.
- Before pushing, run `npm run build` and `npm test` in `game_engine/`.
- Never use `#000000`, including in shadows, fog and outlines.
- Repeated geometry uses `InstancedMesh`. Short-lived objects are pooled. Dispose what you create.
- Non-trivial logic has a test next to it (`*.test.ts`).
- Report FPS only from a real GPU, and say which machine.
