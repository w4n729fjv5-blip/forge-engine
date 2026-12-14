# Forge development roadmap

## Working agreement
- Keep the existing hosted editor and saved scenes compatible. Never reset user projects without consent.
- Use small reviewable commits; run regression tests before describing a feature as tested. Record failures and browser/device limitations.
- Keep credentials, personal projects and private data out of this public repository. AI integration requires a separately secured backend.
- Prefer keyboard/mouse and touch parity, local-first saves, and performance on iPad Safari/Chrome.
- Batch related improvements rather than asking for approval for each minor fix.

## Milestones
1. Editor foundation: scene hierarchy, inspector, transforms, snapping, undo/redo, local export/import, play mode.
2. Terrain and rendering: brush consistency, terrain collision, depth correctness, brush cursor, performance profiling; migrate to GPU rendering when justified.
3. World building: reusable assets, simple mesh tools, enterable buildings, procedural trees/villages, linked areas.
4. Character creator: simple presets and advanced editing, rigging, animation library and keyframes.
5. Gameplay: third-person controller, camera, combat, dialogue, inventory, quests, visual scripting.
6. AI authoring: validated scene commands, preview/diff and undo, authenticated server-side API, no browser secrets.
7. Publishing: standalone web export; optional authenticated cloud sync.

## Release gate
Browser smoke test, no uncaught errors, depth and terrain regression checks, save/import compatibility, manual iPad touch and keyboard/mouse check. Report any unverified items.
