'use strict';

function draw() {
  let rect = cv.getBoundingClientRect(),
    dpr = Math.min(devicePixelRatio || 1, playing ? 1 : 2);
  W = rect.width;
  H = rect.height;
  if (W < 1 || H < 1) return;
  const key = JSON.stringify([W, H, dpr, cam, selected, mode, playing, hoverPoint]);
  if (!sceneDirty && !playing && key === lastFrameKey && gpuWanted === gpuActive && (!gpuWanted || !window.BABYLON || babFailed || babActive || Actors.present())) return;
  sceneDirty = false;
  lastFrameKey = key;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  let bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#617e99');
  bg.addColorStop(1, '#b4c3ce');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  camera();
  if (studio && objs[0]?.actor) Actors.background();else if (!studio) Sky.draw();
  if (!playing && (studio && !objs[0]?.actor || Workspace.gridVisible())) for (let i = -20; i <= 20; i++) {
    line([i, 0, -20], [i, 0, 20], i === 0 ? '#8bb9df' : '#667b8c77');
    line([-20, 0, i], [20, 0, i], i === 0 ? '#c78d8d' : '#667b8c77');
  }
  faces = [];
  rigOverlay = [];
  prepareRenderer();
  WorldRenderer.begin();
  for (const o of objs) {
    if (WorldRenderer.handles(o)) continue;
    if (playing && o.id === playerModel?.id) continue;
    if (!visibleObject(o)) {
      frameStats.culled++;
      continue;
    }
    if (o.actor) Actors.enqueue(o);else if (o.type === 'sphere') sphere(o);else if (o.type === 'tree') tree(o);else if (o.type === 'mesh') drawMesh(o);else if (o.type === 'character') {
      if (!(playing && playerModel?.id === o.id)) drawCharacter(o, !playing && animPreview.id === o.id ? animationPose(animPreview.clip, animPreview.time, o.keyframes) : zeroPose());
    } else box(o);
  }
  if (playing && player) {
    let clip = !player.grounded ? 'Jump' : player.moving ? 'Run' : 'Idle';
    let t = clip === 'Jump' ? clamp((5.5 - player.vy) / 11, 0, 1) * duration(clip) : playAnimTime % duration(clip);
    if (playerModel?.actor) Actors.enqueue({
      ...playerModel,
      id: -1,
      pos: [player.x, player.y, player.z],
      rot: [0, player.yaw, 0]
    }, player);else if (playerModel?.human) {
      let o = {
        ...playerModel,
        id: -1,
        pos: [player.x, player.y, player.z],
        rot: [0, player.yaw, 0],
        rig: {
          ...playerModel.rig,
          nodes: playerModel.rig.nodes.map(n => ({
            ...n,
            pose: [0, 0, 0]
          }))
        }
      };
      if (!player.grounded || !nativeBlendPreview(o, playAnimTime, player.animDt || 1 / 60, player.actualSpeed || 0, player)) walkPose(o, playAnimTime, player.grounded, player.actualSpeed || 0, player.animDt || 1 / 60, player);
      drawMesh(o);
    } else drawCharacter({
      id: -1,
      pos: [player.x, player.y, player.z],
      rot: [0, player.yaw, 0],
      scale: [1, 1, 1],
      character: playerModel?.character || characterDefaults
    }, animationPose(clip, t));
  }
  depthDraw();
  Workspace.compass();
  if (rigOverlay.length) {
    for (let [a, b] of rigOverlay) {
      line(a, b, '#ffd37e');
      let q = project(b);
      if (q) {
        ctx.beginPath();
        ctx.arc(q[0], q[1], 4, 0, Math.PI * 2);
        ctx.fillStyle = '#ffcf72';
        ctx.fill();
      }
    }
  }
  let o = objs.find(o => o.id === selected);
  if (o && !playing && mode === 'move') drawGizmo(o);
  if (o?.type === 'mesh' && !o.faceColors && !playing && mode === 'meshMode') {
    o.vertices.forEach((v, i) => {
      let p = project(transform(v, o));
      if (!p) return;
      ctx.beginPath();
      ctx.arc(p[0], p[1], i === vertexIndex ? 6 : 3, 0, Math.PI * 2);
      ctx.fillStyle = i === vertexIndex ? '#ffd179' : '#f4f7ff';
      ctx.fill();
    });
  }
  if (!playing && mode === 'terrain' && hoverPoint) {
    const hover = Landscape.surface(hoverPoint),
      g = hover?.g,
      p = hover?.point;
    if (g?.type === 'ground' && p) {
      const rad = Number($('radius').value);
      ctx.save();
      ctx.strokeStyle = '#fff4a1';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      let started = false;
      for (let j = 0; j <= 48; j++) {
        const a = j * Math.PI / 24,
          x = p[0] + rad * Math.cos(a),
          z = p[2] + rad * Math.sin(a),
          u = (x - g.pos[0]) / g.scale[0] + .5,
          v = (z - g.pos[2]) / g.scale[2] + .5,
          y = g.pos[1] + g.scale[1] / 2 + terrainHeight(g, u, v),
          q = u >= 0 && u <= 1 && v >= 0 && v <= 1 ? project([x, y + .03, z]) : null;
        if (q) {
          if (started) ctx.lineTo(q[0], q[1]);else ctx.moveTo(q[0], q[1]);
          started = true;
        } else started = false;
      }
      ctx.stroke();
      ctx.restore();
    }
  }
}
function hit(x, y) {
  return gpuActive ? gpuPick(x, y)?.id || null : pickBuffer?.[depthIndex(x, y)] || null;
}
