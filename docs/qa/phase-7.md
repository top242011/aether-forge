# Phases 2-7 QA

Machine: MacBook with Apple M3 (8 GB), Chrome, 1710×903 at 2× pixel ratio, 15 monsters in the field.

## Frame rate

Final production build, machine quiet (load 7):

| Case | FPS | Slowest frame |
|---|---|---|
| Standing still, 6 s | 60.2 | 24 ms |
| Casting without pause, 10 s | 59.9 | 54 ms |
| Walking across chunks, 15 s | 60.1 | 43 ms |
| Walking and casting, 10 s | 59.9 | 31 ms |

Heaviest spells with free mana (27 arrows, 27 raindrops, split nova, 9 beams) ran at 45.2-49.4 FPS on a development
build shortly before, with some background load. With a load of 10-28 from other programs the final build ran at
41-57 FPS, with frames up to 233 ms. The long frames noted in Phase 1 did not appear on the quiet machine.
Draw calls peaked at 160.

## Played

- All seven elements in `?gallery=<element>`: distinct shapes, no pure black, glow on cores only.
- Scripted 38 s fight: 32 casts, 6 kills, 2 broken parts, 4 reactions, loot, a level-up, a death and the respawn.
- Boss bar, Forge names, numbers and hints, Test Fire, `Tab` and `Esc`.
- Vision server replaying synthetic gestures: bow, beam, barrier and shatter all cast in the game.

## Found on a real GPU and fixed

- NaN pixels from the fog conversion, spread over the screen by bloom.
- The HDR composer ran at about 30 FPS. Glow is now a half-resolution pass of the effects alone.
- The first cast stalled for 192 ms while shaders compiled.
- Test Fire went off behind the Forge. The Forge now closes first.

## Open

- MediaPipe with a real camera has not been run on macOS, and gestures are not calibrated on a person.
- Mouse look with real pointer lock has not been tried by hand.
- Lost HP comes back only by levelling up (+10) or dying.
- Monsters have no body, so the player can walk through them.
- Walls do not block area hits.
- Balance numbers are untuned.
- A held webcam barrier was raised twice once, on an overloaded machine. Three of three were right on a quiet one.
- Ruins collapse whole, and the crater list per chunk has no limit.
