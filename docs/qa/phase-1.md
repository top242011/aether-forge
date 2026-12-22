# Phase 1 QA

Machine: MacBook with Apple M3, Chrome, 1710×903 at 2× pixel ratio, seed 1.

| Check | Result |
|---|---|
| Standing still, 6 s | 60.1 FPS |
| Walking across chunks, 18 s, final build | 60.1 FPS |
| Chunk build (Node, same machine) | 3.4 ms median, 4.8 ms worst of 35 |
| Crater by mouse, then page reload | Crater still there |
| Meadow, ruins, frost and the blend between them | Good. No visible seams, holes or pure-black shadows |

One earlier 30 s walk had long tasks up to 376 ms, while a repeat run had only two frames over 33 ms.
Chunk building is too cheap to explain them and the machine was busy. Measure again in Phase 7 on an idle machine.

Fixed during review: clicks did nothing when the browser refused pointer lock, and tree canopies blocked the camera.

Open for later:

- Ruins collapse whole. They cannot be partly broken.
- The crater list per chunk has no limit.
- Prop instance buffers upload at full capacity when a chunk loads.
- Mouse look with real pointer lock has not been tried by hand.
