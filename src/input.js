'use strict';

let pointers = new Map(),
  drag = null,
  pinch = 0,
  pinchMid;
function xy(e) {
  let r = cv.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}
cv.onpointerdown = e => {
  e.preventDefault();
  cv.focus({preventScroll:true});
  cv.setPointerCapture(e.pointerId);
  let p = xy(e);
  pointers.set(e.pointerId, p);
  if (pointers.size === 2) {
    let [a, b] = pointers.values();
    pinch = Math.hypot(...V(a, b));
    pinchMid = a.map((v, i) => (v + b[i]) * .5);
    if (drag?.terrain && !drag.pending || drag?.editing && drag.moved) refresh();
    hoverPoint = null;
    drag = null;
    return;
  }
  if (pointers.size > 2) return;
  let id = playing ? null : mode === 'terrain' ? Landscape.surface(p)?.g.id : hit(...p),
    o = objs.find(o => o.id === id),
    current = objs.find(o => o.id === selected);
  if (!playing && mode === 'meshMode' && e.button === 0) {
    if (current?.type === 'mesh' && !current.faceColors) {
      let best = -1,
        d = 15;
      current.vertices.forEach((v, i) => {
        let q = project(transform(v, current));
        if (q) {
          let n = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (n < d) {
            d = n;
            best = i;
          }
        }
      });
      if (best >= 0) {
        vertexIndex = best;
        renderUI();
        invalidate();
        return;
      }
    }
    if (o) select(o.id);
    return;
  }
  if (mode === 'terrain' && !playing && $('generator').hidden && e.button === 0 && !e.shiftKey) {
    if (o?.type === 'ground' && o.rot.every(v => Math.abs(v % 360) < .001)) {
      let point = terrainPoint(o, p);
      if (!point) return;
      drag = {
        pending: true,
        started: performance.now(),
        terrain: o,
        p,
        flatten: (point?.[1] ?? o.pos[1] + o.scale[1] / 2) - o.pos[1] - o.scale[1] / 2,
        moved: true
      };
      if (e.pointerType !== 'touch') beginTerrainStroke();
    }
    return;
  }
  let axis = e.button === 0 ? pickAxis(current, p) : null;
  let editing = e.button === 0 && !playing && !['orbit', 'select', 'pan', 'terrain'].includes(mode) && current && (axis || id === selected || e.shiftKey);
  drag = {
    axis,
    p,
    start: p,
    id: axis ? selected : id,
    orbit: playing || mode === 'orbit' || e.button === 2 || id === null || !editing,
    editing: !!editing,
    o: current,
    orig: current ? clone(current) : null,
    moved: false,
    pan: e.shiftKey || e.button === 1 || mode === 'pan'
  };
  // Select on release so orbit and two-finger navigation leave selection alone.
};
cv.onpointermove = e => {
  let p = xy(e);
  if (mode === 'terrain' && !playing && $('generator').hidden) hoverPoint = p;
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, p);
  if (pointers.size === 2) {
    let [a, b] = pointers.values(),
      d = Math.hypot(...V(a, b));
    if (pinch > 0) cam.dist = clamp(cam.dist * pinch / Math.max(d, 1), studio && (objs[0]?.actor || objs[0]?.human) ? .32 : 2, 124);
    if (!playing && pinchMid) {
      const mid = a.map((v, i) => (v + b[i]) * .5);
      cam.target = cam.target.map((v, i) => v + cam.dist / focal * (-right[i] * (mid[0] - pinchMid[0]) + up[i] * (mid[1] - pinchMid[1])));
      pinchMid = mid;
    }
    pinch = d;
    invalidate();
    return;
  }
  if (!drag) return;
  if (drag.terrain) {
    if (drag.pending && Math.hypot(...V(p,drag.p))<4) return;
    if (drag.pending) beginTerrainStroke();
    if (['Paint', 'Erase paint'].includes($('brush').value)) paintStroke(drag.terrain, drag.p, p);else if (Landscape.tools.includes($('brush').value)) sculpt(drag.terrain, p, drag.flatten);
    drag.p = p;
    return;
  }
  let dx = p[0] - drag.p[0],
    dy = p[1] - drag.p[1];
  if (Math.hypot(...V(p, drag.start)) > 4 && !drag.moved) {
    drag.moved = true;
    if (drag.editing) record();
  }
  if (drag.moved) {
    invalidate();
    if (drag.editing) {
      let o = drag.o,
        k = cam.dist / focal;
      if (mode === 'move') {
        const totalX = p[0] - drag.start[0],
          totalY = p[1] - drag.start[1];
        if (drag.axis) {
          const g = drag.axis;
          const along = (totalX * g.dx + totalY * g.dy) / (g.l * g.l) * g.length;
          o.pos = drag.orig.pos.slice();
          o.pos[g.i] = snapPosition(drag.orig.pos[g.i] + along);
        } else {
          let depth = dot(V(drag.orig.pos, eye), forward),
            pixel = Math.max(.12, depth) / focal;
          o.pos = drag.orig.pos.map((v, i) => snapPosition(v + (right[i] * totalX + up[i] * totalY) * pixel));
        }
      } else if (mode === 'rotate') {
        o.rot[1] += dx * .7;
        o.rot[0] += dy * .5;
      } else if (mode === 'scale') {
        let f = Math.exp((dx - dy) * .008);
        o.scale = o.scale.map(x => clamp(x * f, .05, 100));
      }
    } else if (drag.pan && !playing) {
      let k = cam.dist / focal;
      cam.target = cam.target.map((v, i) => v - right[i] * dx * k + up[i] * dy * k);
    } else {
      cam.yaw -= dx * .008;
      cam.pitch = clamp(cam.pitch + dy * .008, -.15, 1.565);
      $('viewName').textContent = 'Perspective';
    }
  }
  drag.p = p;
};
function beginTerrainStroke() {
  if (!drag?.pending) return;
  drag.pending = false;
  if (selected !== drag.terrain.id) select(drag.terrain.id);
  record();
  sculpt(drag.terrain,drag.p,drag.flatten);
}
function end(e) {
  pointers.delete(e.pointerId);
  if (drag) {
    if (drag.pending && e.type === 'pointercancel') { drag = null; return; }
    if (drag.pending) beginTerrainStroke();
    if (drag.terrain || drag.editing && drag.moved) refresh();else if (!drag.moved && !playing && !['orbit', 'pan', 'terrain'].includes(mode) && e.button === 0) select(drag.id);
  }
  drag = null;
  pinch = 0;
}
cv.onpointerleave = () => {
  hoverPoint = null;
  invalidate();
};
cv.onpointerup = end;
cv.onpointercancel = end;
cv.oncontextmenu = e => e.preventDefault();
cv.onwheel = e => {
  e.preventDefault();
  cam.dist = clamp(cam.dist * Math.exp(e.deltaY * .001), studio && (objs[0]?.actor || objs[0]?.human) ? .32 : 2, 124);
};
cv.addEventListener('wheel', e => e.preventDefault(), {
  passive: false
});
function setMode(m) {
  mode = m;
  hoverPoint = null;
  renderUI();
  invalidate();
  $('brushPanel').hidden = m !== 'terrain';
  for (let x of ['select', 'move', 'rotate', 'scale', 'orbit', 'terrain', 'meshMode', 'pan']) $(x).classList.toggle('active', x === m);
  $('hint').textContent = {
    select: 'Tap object to select · Drag to orbit · Pinch to zoom',
    move: 'Drag arrows for X/Y/Z · Drag object freely · Snap optional',
    rotate: 'Drag selected object to rotate',
    scale: 'Drag selected object to resize',
    orbit: 'Drag to orbit · Shift-drag to pan',
    pan: 'Drag to pan · Pinch to zoom',
    terrain: 'Drag on level ground to sculpt · Pinch to zoom · Undo supported',
    meshMode: 'Tap a vertex · Edit its XYZ in Inspector · Orbit mode to change view'
  }[m];
}
for (let m of ['select', 'move', 'rotate', 'scale', 'orbit', 'terrain', 'meshMode', 'pan']) $(m).onclick = () => setMode(m);
$('quick').onchange = e => select(e.target.value ? Number(e.target.value) : null);
$('focus').onclick = () => {
  if (studio && objs[0]?.actor) return Actors.focus();
  let o = objs.find(o => o.id === selected);
  if (o?.actor) {
    cam.target = transform([0, .91, 0], o);
    cam.dist = 2.5 * Math.max(...o.scale);
    return;
  }
  if (!o || o.type === 'ground') return Workspace.cameraView('home');
  const bounds = boundsFor(o);
  cam.target = transform(bounds.center, o);
  cam.dist = Math.max(2.5, bounds.radius * Math.max(...o.scale) * 2.06);
};
$('zoomIn').onclick = () => cam.dist = clamp(cam.dist * .8, studio && (objs[0]?.actor || objs[0]?.human) ? .32 : 2, 124);
$('zoomOut').onclick = () => cam.dist = clamp(cam.dist * 1.25, studio && (objs[0]?.actor || objs[0]?.human) ? .32 : 2, 124);
for (let t of ['Cube', 'Sphere', 'Tree', 'Ground']) $('add' + t).onclick = () => add(t === 'Cube' ? 'box' : t.toLowerCase());
$('quickAdd').onclick = () => add('box');
$('layout').onclick = () => {
  touch = !touch;
  document.body.classList.toggle('touch', touch);
  $('layout').textContent = touch ? 'Desktop mode' : 'Touch mode';
};
$('undo').onclick = () => {
  if (history.length && !playing) {
    future.push(historyEntry(history.at(-1).kind));
    restore(history.pop());
  }
};
$('redo').onclick = () => {
  if (future.length && !playing) {
    history.push(historyEntry(future.at(-1).kind));
    restore(future.pop());
  }
};
