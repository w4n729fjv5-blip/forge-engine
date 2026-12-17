# Character Studio in Forge 0.37

Choose **Character Studio** or **+ Character**. Switch between Rowan and Mara, preview a clip and drag the time slider to pose it. Choose **Portrait** to zoom in. Use **Save & use as player** to put the character in the scene, then press **Play**. WASD moves, Shift runs and Space jumps. Touch controls appear in Play.

**Save to project** adds a new draft to Saved models. Select it and press **Insert asset** to place a copy. Editing a placed character updates that instance. Save the project to export your scene. Character settings refer to built-in models, so keep the assets directory alongside the editor when hosting. An empty scene uses Rowan in Play without adding a scene object. Explicit player assignments and existing rigs are preserved. **Rig tools** opens the previous rig and capture editor. Its capture and sequence formats are separate from these four clips.

**Import GLB** recognizes the supplied detailed Wayfarers and custom files from Wayfarers.html. It reads the appearance preset and uses the matching bundled geometry. Rebuild the packs to ship changes to geometry or animation. Other GLBs still use the general importer.

## Runtime

| Model | Gameplay triangles | Close-up triangles | Compressed gameplay data | Extra geometry |
| --- | ---: | ---: | ---: | ---: |
| Rowan | 39,571 | 93,828 | 471 KB | 825 KB |
| Mara | 41,561 | 100,116 | 486 KB | 870 KB |

The models share a 98 KB array of five normal maps. The initial editor requests no character packs. Gameplay data includes skin weights, bind matrices, sparse facial offsets and four in-place clips. A visible character requests the detailed mesh within 3.1 model-scaled metres, then keeps it until 3.7 metres to avoid popping back and forth. Character Studio requests both levels. If the detailed mesh is unavailable, the gameplay mesh stays visible. Assets are fetched from the same origin, decoded with DecompressionStream and cached for this page. Serve the site over HTTP or HTTPS.

The renderer uses Forge's native WebGL 2 pipeline for scenes with Wayfarers. Both levels use a shared 54-joint palette layout and 16-bit indexed geometry. The renderer draws the character in one call and writes color, pick ID and depth. The packed layout groups all face targets together. Animating a face updates 65–66 KB of positions on the gameplay mesh and 120–123 KB on the detailed mesh. Facial positions update on the CPU and shading uses bind normals transformed by the bones. From 0.37.1, the software renderer uses the gameplay mesh with smooth vertex lighting. Screen positions and colors are reused between frames. The renderer writes directly into the world's depth and pick buffers. Other scenes keep the existing Babylon path.

Both movement cycles begin on the same foot. Travel distance advances a shared phase, and the blend uses collision-resolved speed. Pace changes both speed and cadence. Airborne motion eases toward idle. There is no separate jump clip or terrain foot IK for this rig. Frame rates depend on scene complexity and device.

## Rebuilding

Run `python tools/pack_actors.py /path/to/Wayfarers` with NumPy, SciPy and Pillow installed. The input folder contains Rowan.glb, Mara.glb and Compatibility with both reduced rig exports. The converter targets this Blender export layout. Commit the rebuilt files and run the browser suite. No conversion runs on the player's device.

The regression suite exercises editing, undo, project persistence, both levels of detail, loops, picking and gameplay. Check on an iPad by opening Character Studio, scrubbing the four clips, pinching between a portrait and a full view, saving a player, then walking and running. Watch FPS during movement and verify that picking still works after returning to the editor.
