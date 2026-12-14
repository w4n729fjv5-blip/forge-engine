# Forge Head Asset Lab (0.34)

The experimental preview is separate from the saved character, body skeleton, motion library and player rig. It does not replace the existing head. Import a prepared JSON file in Character Studio > Face > Import experimental head. Use the same facial-action sliders and presets for both models; toggle Compare original head. Upload a clear frontal reference with AI expression from photo; for an imported rig with landmark anchors, Fit imported head to reference refines the authored morph weights against normalized image landmarks.

## Asset contract (forge-head-1)
- format: "forge-head-1"
- name: descriptive asset name
- source: provenance and attribution
- vertices: array of [x,y,z] in meters, +Y up, +Z forward, origin at outer-eye midpoint.
- triangles: consistently outward-wound index triples.
- targets: object keyed by supported semantic facial action names (jawOpen, mouthSmileLeft, eyeBlinkRight, etc.). Each value is a full array of [dx,dy,dz] from neutral, one per vertex.
- landmarks: object mapping MediaPipe landmark ID strings to corresponding neutral mesh vertex indices. At least 8 mapped points including 33 and 263 (outer eye corners ordered image-left to image-right) for fitting; 13/14 inner lips, 61/291 mouth corners, 159/386 upper eyelids are useful additional anchors.
- colors: optional hex RGB color per triangle.
- Maximum 20k vertices, 40k triangles, 35 MB JSON input. Keep preview meshes lightweight.
- The landmark optimizer fits bounded expression coefficients with a prior from MediaPipe; it does not reconstruct identity, depth, textures, or unseen surfaces. Front-facing reference images only. Lower landmark error is not proof of realistic appearance.
- Imported preview assets are not written to the saved project; keep the source JSON.

## Candidate asset
Official FLAME 2023 Open: https://flame.is.tuebingen.mpg.de/
License: https://flame.is.tuebingen.mpg.de/modellicense.html
Use the specifically CC-BY-4.0 Open release, not the research-only older releases. Official access requires registration and license acceptance. No FLAME asset is bundled. A model must be prepared with consistent semantic expression shapes, landmark correspondence, orientation, scale, and attribution before import. FLAME expression PCA directions are not directly equivalent to MediaPipe/ARKit coefficients: fitting and calibration are required.

## Remaining integration milestones
1. Obtain the authorized model and prepare its authored shapes, eyes, mouth, dental geometry and landmark mapping.
2. Validate expressions from front and three-quarter views using matching identity references; test eyelid/lip contact and occlusion.
3. Implement neutral identity and multiview fitting separately from expression fitting.
4. Add a head-neck seam, attachment skin weights, material slots and versioned saved head assets; only then enable actual replacement in gameplay.
5. Retarget existing facial/body animation clips and measure iPad performance. Preserve the legacy head as a fallback.


## Bundled model path (0.35)
The already bundled MakeHuman CC0 model is now supported directly. In Character Studio > Face > Head Asset Lab choose **Use bundled head · bake rig**. This extracts existing head triangles, bakes the procedural skin displacement into reusable morph targets, assigns approximate corresponding landmarks, and previews the head with the existing procedural eye and mouth anatomy. Export the head mesh and targets for reuse. The exported file contains skin geometry and morphs, not the procedural eye/teeth geometry. The original full body and saved character remain unchanged.

For improved expression fitting, upload a neutral frontal reference, select **Use current photo as neutral**, then upload an expressive photograph of the same person at similar angle and lighting. The solver fits the normalized 2D difference between photos to the neutral mesh, reducing identity mismatch. This is still approximate; there is no multiview reconstruction, independent eye/teeth asset export, authored high-detail replacement head, or validated photorealism. The current preview is head-only and not a replacement for the gameplay character.
