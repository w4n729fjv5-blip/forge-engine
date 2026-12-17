# Forge 0.38 review guide

## Try the editor

The first scene is Windward valley. To open it from a saved project, choose **File → New scene → Windward valley**. Undo restores the previous scene. Use **File → Export project** to keep a portable copy. The review site and the live site have separate browser storage.

- In **Scene**, type part of an object's name to filter the list. Tap the object to inspect it, or tap its row twice to frame it. Use the panel icons to free space in the viewport. In landscape, drag the inner edges of the panels to resize them.
- Use the viewport tools for selection, movement, rotation, scale, mesh editing, orbit, pan and snapping. Drag to orbit in Select. Pinch to zoom and move two fingers together to pan. With a mouse, use the wheel to zoom and Shift-drag to pan.
- Open **Scene settings** using the sliders icon. Try the Day, Dawn, Dusk and Mist presets. Sun angle, sunlight, ambient light, haze and the Play resolution setting are saved with the project.
- Use **Models** or **Characters** to work on a draft. **Save to project** stores a reusable asset. Open **Asset browser** to insert it. **Save & use as player** makes the character playable. Advanced rig, capture and timeline controls remain under **Asset browser → Rig tools**.
- In **Play**, drag to look, use WASD or arrows to move, hold Shift to run and press Space to jump. Touch controls are available alongside the keyboard. Stop or Escape returns to the previous camera and tool.

## Generate and refine a landscape

1. Select a ground in the scene list. Open **Terrain → Generate**. A scene without ground gains a 36 m tile. If several tiles exist, the selected one takes priority.
2. Choose Valley, Highlands, Meadow or Flat. Seed reproduces the layout for a given tile, relief and density. The dice button changes the seed. Generation replaces the tile's heights, painted material and features. Nearby grounded landmarks, trees and characters follow the changed surface.
3. Choose **Generate terrain**. Use the framing icon next to Generate for an overhead view. The compass restores perspective.
4. Drag a brush over the tile. Each stroke is one undo step. Forest, Grass and Rocks scatter details. Cliffs place rock outcrops. Roads smooth the grade. Rivers lower the bed and add a surface. Path radius controls half the width.
5. Use **Erase details** to remove vegetation, rocks or a section of a route. Terrain height changes persist. Undo the stroke to restore its original heights, or use Smooth and Flatten to reshape it. Paint and Erase paint control the material layer separately.

A tile holds up to 900 decorations, 100 paths and 2,500 path points. Its height field has 25 × 25 samples. For sculpting and walking, leave ground rotation at zero. Rivers follow the terrain, including uphill sections, and have no fluid simulation. The windmill and cottage are solid set pieces. Use **Create → House** for an editable building with a doorway.

## Keyboard

| Action | Shortcut |
| --- | --- |
| Find a command or brush | Command or Ctrl + K |
| Select, move, rotate, scale | Q, W, E, R |
| Terrain, asset browser | T, B |
| Orbit, pan, focus, reset view | O, P, F, H |
| Front, side, top | 1, 3, 7 |
| Toggle grid, toggle panels with viewport focus | G, Tab |
| Undo, redo | Command or Ctrl + Z, add Shift for redo |
| Open, export | Command or Ctrl + O or S |

## Performance on iPad

**Auto** targets 60 FPS by adjusting the Play buffer resolution. **Full** holds the renderer's normal resolution limit. Tap the FPS counter to see the median and 95th percentile for up to 120 consecutive rendered frame intervals, the actual buffer size and the triangle count. The horizontal line is 16.7 ms per frame. An idle editor stops drawing.

For a useful device check, load the valley, enter Play and wait for the player to appear. Run across the bridge, turn back towards the buildings and repeat after a few minutes. Watch for spikes, especially around direction changes, and check whether the resolution drops. Browser automation and offscreen timing cannot establish sustained performance on physical iPad hardware.

## Code layout

Serve the repository root over HTTP. The editor loads ordered classic scripts without a build step. Some scene state remains shared to preserve project and tool compatibility.

| Responsibility | Files under `src/` |
| --- | --- |
| Panels, commands, scene, history and project I/O | `workspace.js`, `scene.js`, `project.js`, `studio.js` |
| Viewport, input, picking and mesh tools | `viewport.js`, `input.js`, `geometry.js`, `mesh.js` |
| Generation, brush editing and materials | `landscape.js`, `brushes.js`, `biome.js` |
| Procedural models, sky and shared render batches | `scenery.js`, `sky.js`, `world-renderer.js` |
| Render backends, software rasterization and timing | `rendering.js`, `raster.js`, `frame-meter.js` |
| Player physics and frame loop | `physics.js`, `runtime.js` |
| Playable characters and their animation | `actors.js`, `actor-renderer.js`, `wayfarers.js` |
| Rig, motion capture, facial controls and other characters | `skeleton.js`, `rig.js`, `rig-inspector.js`, `animation.js`, `locomotion.js`, `motion-capture.js`, `face.js`, `head-lab.js`, `characters.js` |

The editor accepts version 1 projects. New scenes use optional landscape and environment fields plus landmark objects. Older builds may reject these objects, so keep an original copy of any project you import. The current engine uses WebGL 2 when available. Windmill rotation and water glints run in the native GPU Play shader. The software path uses static scenery and shared depth for characters.
