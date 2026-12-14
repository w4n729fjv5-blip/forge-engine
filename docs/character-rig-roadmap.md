# Forge character rig architecture

## Compatibility contract
Keep semantic animation data (body joint roles, facial action names, animation clips and timelines) independent of the render mesh. Existing MakeHuman assets are the default adapter, not the permanent character format. The current implementation introduces a topology adapter for the face anchors and attachment bone; replacement body or head assets are not yet supported in the editor.

## Planned modules
- Mesh and topology: separately versioned body/head assets, authored skin weights, UVs and material slots; seam compatibility and neutral pose checks.
- Skeleton: stable semantic joint roles, per-character bind matrices, retarget maps and scale compensation.
- Face: authored expression shapes, corrective combinations, eye/jaw attachments, phoneme/viseme shapes, separate expression and speech tracks.
- Body: future shoulder/hip/spine/hand/foot topology and deformation improvements, twist joints, IK, foot contact and muscle correctives.
- Animation: keep clips as semantic motion/face tracks, not baked vertex coordinates; map tracks through a versioned adapter.
- Materials: skin, eye, teeth and clothing separately; future dynamic wrinkle maps and detail normals.
- Rendering: head and body LOD budgets, shared GPU skinning, CPU fallback and iPad performance checks.

## Upgrade sequence
1. Improve face fit and anatomy; retain the existing body and animation controls.
2. Build authored facial target assets and image-to-landmark fitting with visual comparison, neutral/expressive matched references and side-view validation. Do not infer verified appearance from numeric tests.
3. Introduce versioned character asset manifests, named attachment slots and saved adapter identities; test old project loading and round trips before exposing custom topology.
4. Replace body assets and weights independently. Retarget existing animation clips and verify planted feet, shoulders, elbows, knees, hips, hands and head attachment across body proportions.
5. Introduce hero-specific rigs and LOD; measure actual iPad frame time and memory before raising mesh budgets.

## Verification
Require automated Chromium/WebKit regression tests, neutral/expression renders from front and three-quarter views, blink closure, lip/teeth occlusion, no face/body seam cracking, and regression checks for existing body animation. A passing code test does not certify natural-looking anatomy. Current eye surfaces are lid-clipped spherical caps, dental crowns are procedural, and full authored mesh/shape replacement and visual comparison remain future work.
