'use strict';

let editorCam;
function togglePlay() {
  if (studio) return;
  if (drag?.terrain || drag?.editing) refresh();
  drag = null;
  pointers.clear();
  playing = !playing;
  invalidate();
  document.body.classList.toggle('playing', playing);
  Workspace.playButton();
  FrameMeter.reset();
  for (let x of ['new', 'load', 'playerChoice']) $(x).disabled = playing;
  keys.clear();
  if (playing) {
    animPreview.playing = false;
    playerModel = resolvePlayer() || {
      type: 'actor',
      actor: Wayfarers.preset({
        base: 'Rowan'
      }),
      pos: [0, 0, 0],
      rot: [0, 0, 0],
      scale: [1, 1, 1],
      id: -1,
      color: '#476878'
    };
    playAnimTime = 0;
    editorCam = clone(cam);
    let x = playerModel?.pos[0] || 0,
      z = playerModel?.pos[2] || 0,
      floor = topAt(x, z, 100);
    player = {
      x,
      z,
      y: Number.isFinite(floor) ? floor : 0,
      vy: 0,
      yaw: playerModel.actor ? 180 + cam.yaw * 180 / Math.PI : playerModel.rot[1] || 0,
      grounded: true,
      speed: 0
    };
    cam.dist = playerModel?.actor ? 4.5 : 7;
    cam.pitch = playerModel?.actor ? .21 : .38;
    cam.target = [0, 1, 0];
    $('hint').textContent = 'WASD / arrows · Shift to run · Space to jump · Drag to look';
  } else {
    cam = editorCam;
    player = null;
    playerModel = null;
    setMode(mode);
  }
}
$('play').onclick = togglePlay;
$('playerChoice').onchange = () => {
  record();
  choosePlayer(objs.find(o => String(o.id) === $('playerChoice').value && isPlayable(o)));
  refresh();
};
window.addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]') || (!playing && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName))) return;
  let k = e.key.toLowerCase();
  if (playing && ['w', 'a', 's', 'd', ' ', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
    e.preventDefault();
    keys.add(k);
  }
  if (k === 'escape' && playing) togglePlay();
  if (!playing && !studio && e.key === 'Delete') {
    let o = objs.find(o => o.id === selected);
    if (o) {
      record();
      objs = objs.filter(x => x !== o);
      selected = null;
      refresh();
    }
  }
  if (!playing && !e.defaultPrevented && (e.ctrlKey || e.metaKey) && k === 'z') {
    e.preventDefault();
    $(e.shiftKey ? 'redo' : 'undo').click();
  }
});
window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());
document.querySelectorAll('[data-key]').forEach(b => {
  b.onpointerdown = e => {
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    keys.add(b.dataset.key);
  };
  b.onpointerup = b.onpointercancel = b.onlostpointercapture = () => keys.delete(b.dataset.key);
});
let last = performance.now(),
  fpsStart = last,
  fpsFrames = 0,
  lastRenderAt = 0;
function tick(now) {
  let dt = Math.max(0, Math.min(.05, (now - last) / 1000));
  last = now;
  WorldRenderer.budget(now);
  if (studio && objs[0]?.actor) Actors.advance(dt, now);
  if (studio && humanIdle) {
    let o = objs.find(o => o.id === selected && o.human);
    if (o?.rig) {
      humanIdleTime += dt;
      let t = humanIdleTime;
      if (humanClip === 'Walk') walkPose(o, t, true, 1.45, dt);else if (humanClip === 'Native walk') {
        if (!nativePreviewPose(o, t)) walkPose(o, t, true, 1.45, dt);
      } else if (humanClip === 'Native idle') {
        nativePreviewPose(o, t, 'idle');
      } else if (humanClip === 'Native run') {
        if (!nativePreviewPose(o, t, 'run')) walkPose(o, t, true, 3.6, dt);
      } else if (humanClip === 'Locomotion blend') {
        if (!nativeBlendPreview(o, t, dt)) walkPose(o, t, true, previewSpeed, dt);
      } else if (humanClip === 'Run') walkPose(o, t, true, 3.6, dt);else if (humanClip === 'Captured animation') {
        if (capturePreview(o, t)) {
          let slider = $('captureTime');
          if (slider) slider.value = capturePosition(o, t);
          if (!o.captureClip.loop && t >= captureDuration(o.captureClip)) {
            humanIdle = false;
            renderUI();
          }
        } else humanIdle = false;
      } else if (humanClip === 'Animation sequence') {
        let d = sequenceDuration(o);
        if (!sequencePreview(o, t)) {
          humanIdle = false;
        } else {
          let slider = $('sequenceTime');
          if (slider) slider.value = Math.min(t, d);
          if (t >= d) {
            humanIdle = false;
            renderUI();
          }
        }
      } else if (humanClip === 'Bend test') bendTest(o, t);else for (let n of o.rig.nodes) {
        n.motionRotation = null;
        n.motionOffset = null;
        let v = [0, 0, 0];
        if (n.name === 'spine-2') v = [Math.sin(t * 1.8) * 1.1, 0, Math.sin(t * .8) * .7];
        if (n.name === 'head') v = [Math.sin(t * .9) * 1.2, Math.sin(t * .6) * 2, 0];
        if (/shoulder/.test(n.name)) v = [Math.sin(t * 1.8) * .6, 0, (n.name[0] === 'l' ? 1 : -1) * Math.sin(t * 1.8) * .8];
        n.pose = v;
      }
      if (humanClip === 'Idle') applyBodyLayers(o);
      invalidate();
    }
  }
  if (!playing && animPreview.playing) {
    let o = objs.find(o => o.id === animPreview.id && o.id === selected);
    if (!o) animPreview.playing = false;else {
      animPreview.time = (animPreview.time + dt) % duration(animPreview.clip);
      let slider = $('animationTime'),
        label = $('animationTimeLabel');
      if (slider) slider.value = animPreview.time;
      if (label) label.textContent = animPreview.time.toFixed(2) + ' s';
      invalidate();
    }
  }
  if (playing && player) advancePlayer(dt);
  if (drag?.pending && pointers.size === 1 && now - drag.started > 130) beginTerrainStroke();
  if (drag?.terrain && !drag.pending && pointers.size === 1 && !playing && !['Paint', 'Erase paint', ...Landscape.tools].includes($('brush').value)) sculpt(drag.terrain, drag.p, drag.flatten, dt);
  let wasDirty = sceneDirty,
    oldKey = lastFrameKey;
  draw();
  const rendered = wasDirty || playing || oldKey !== lastFrameKey;
  FrameMeter.sample(now, rendered);
  if (rendered) {
    fpsFrames++;
    lastRenderAt = now;
  }
  if (now - fpsStart >= 500) {
    let idle = now - lastRenderAt > 500;
    $('fps').textContent = idle ? 'FPS: idle' : 'FPS: ' + Math.round(fpsFrames * 1000 / (now - fpsStart));
    $('fps').title = frameStats.triangles.toLocaleString() + ' triangles · ' + frameStats.culled + ' culled · ' + frameStats.cached + ' cached · ' + (frameStats.skinned || 0) + ' GPU skinned';
    fpsStart = now;
    fpsFrames = 0;
  }
  requestAnimationFrame(tick);
}
try {
  let s = localStorage.getItem('forge-v1');
  objs = s ? validate(JSON.parse(s)) : defaults();
  next = Math.max(0, ...objs.map(o => o.id)) + 1;
} catch (e) {
  protectAutosave = true;
  objs = defaults();
}
Workspace.init();
refresh();
setMode('select');
requestAnimationFrame(tick);
