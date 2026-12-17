'use strict';

const V = (a, b) => a.map((x, i) => x - b[i]),
  dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0),
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm = a => {
    let l = Math.hypot(...a) || 1;
    return a.map(x => x / l);
  };
let W,
  H,
  eye,
  right,
  up,
  forward,
  focal,
  faces = [];
function project(p) {
  let v = V(p, eye),
    z = dot(v, forward);
  return z > .12 ? [W / 2 + dot(v, right) * focal / z, H / 2 - dot(v, up) * focal / z, z] : null;
}
function camera() {
  let t = cam.target,
    d = cam.dist;
  eye = [t[0] + d * Math.cos(cam.pitch) * Math.sin(cam.yaw), t[1] + d * Math.sin(cam.pitch), t[2] + d * Math.cos(cam.pitch) * Math.cos(cam.yaw)];
  forward = norm(V(t, eye));
  right = norm(cross(forward, [0, 1, 0]));
  up = cross(right, forward);
  focal = Math.min(W, H) * .95;
}
function transform(p, o) {
  let [x, y, z] = p.map((v, i) => v * o.scale[i]);
  let [a, b, c] = o.rot.map(v => v * Math.PI / 180);
  [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
  [x, z] = [x * Math.cos(b) + z * Math.sin(b), -x * Math.sin(b) + z * Math.cos(b)];
  [x, y] = [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c)];
  return [x + o.pos[0], y + o.pos[1], z + o.pos[2]];
}
function face(p, o, col, terrainTexture = null, localNormals = null) {
  let pts = p.map(x => transform(x, o)),
    n = norm(cross(V(pts[1], pts[0]), V(pts[2], pts[0])));
  if (gpuCollect) {
    gpuFaces.push({
      pts,
      n,
      normals: localNormals?.map(v => norm(V(transform(v.map((x, i) => x / (o.scale[i] * o.scale[i])), o), o.pos))),
      col,
      id: o.id,
      texture: terrainTexture,
      uv: terrainTexture ? p.map(v => [v[0] + .5, v[2] + .5]) : null
    });
    return;
  }
  if (dot(n, V(eye, pts[0])) <= 0) return;
  let pr = pts.map(project);
  if (pr.some(x => !x)) return;
  let light = clamp(lighting.ambient + lighting.power * Math.max(0, dot(n, lighting.dir)), 0, 1.5);
  let rgb = col.slice(1).match(/../g).map(x => Math.min(255, Math.round(parseInt(x, 16) * light)));
  faces.push({
    p: pr,
    z: pr.reduce((s, x) => s + x[2], 0) / pr.length,
    color: `rgb(${rgb.join(',')})`,
    id: o.id,
    texture: terrainTexture,
    uv: terrainTexture ? p.map(v => [v[0] + .5, v[2] + .5]) : null,
    light
  });
}
const cube = [[-.5, -.5, -.5], [.5, -.5, -.5], [.5, .5, -.5], [-.5, .5, -.5], [-.5, -.5, .5], [.5, -.5, .5], [.5, .5, .5], [-.5, .5, .5]],
  indices = [[3, 2, 1, 0], [4, 5, 6, 7], [0, 4, 7, 3], [1, 2, 6, 5], [3, 7, 6, 2], [0, 1, 5, 4]];
const TN = 24;
const lighting = {
  ambient: .47,
  power: .53,
  dir: norm([-.5, 1, .6])
};
function updateLighting() {
  let a = Number($('sunAngle').value) * Math.PI / 180;
  lighting.dir = norm([Math.sin(a), 1, Math.cos(a)]);
  lighting.power = Number($('sunPower').value);
  lighting.ambient = Number($('ambient').value);
  invalidate();
}
for (const id of ['sunAngle', 'sunPower', 'ambient']) $(id).oninput = updateLighting;
function heights(o) {
  return o.heights || (o.heights = Array((TN + 1) ** 2).fill(0));
}
function terrainHeight(o, u, v) {
  let x = clamp(u, 0, 1) * TN,
    z = clamp(v, 0, 1) * TN,
    i = Math.min(TN - 1, Math.floor(x)),
    j = Math.min(TN - 1, Math.floor(z)),
    f = x - i,
    g = z - j,
    k = j * (TN + 1) + i,
    h = o.heights;
  if (!h) return 0;
  return f <= g ? h[k] * (1 - g) + h[k + TN + 1] * (g - f) + h[k + TN + 2] * f : h[k] * (1 - f) + h[k + 1] * (f - g) + h[k + TN + 2] * g;
}
function terrainMesh(o) {
  const p = (x, z) => [x / TN - .5, .5 + terrainHeight(o, x / TN, z / TN) / o.scale[1], z / TN - .5];
  let n = TN,
    texture = terrainTexture(o);
  const q = (x, z) => p(x * TN / n, z * TN / n);
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    let a = q(x, z),
      b = q(x, z + 1),
      c = q(x + 1, z + 1),
      d = q(x + 1, z);
    face([a, b, c], o, o.color, texture);
    face([a, c, d], o, o.color, texture);
  }
  for (let i = 0; i < TN; i++) {
    for (const [a, b] of [[p(i + 1, 0), p(i, 0)], [p(i, TN), p(i + 1, TN)], [p(0, i), p(0, i + 1)], [p(TN, i + 1), p(TN, i)]]) face([a, b, [b[0], -.5, b[2]], [a[0], -.5, a[2]]], o, o.color);
  }
}
function box(o) {
  if (o.type === 'ground') {
    terrainMesh(o);
    return;
  }
  for (const i of indices) {
    if (o.type === 'ground' && i === indices[4]) {
      let n = Math.min(24, Math.max(2, Math.ceil(Math.max(o.scale[0], o.scale[2]))));
      for (let x = 0; x < n; x++) for (let z = 0; z < n; z++) {
        let a = x / n - .5,
          b = (x + 1) / n - .5,
          c = z / n - .5,
          d = (z + 1) / n - .5;
        face([[a, .5, c], [a, .5, d], [b, .5, d], [b, .5, c]], o, o.color);
      }
    } else face(i.map(j => cube[j]), o, o.color);
  }
}
function sphere(o) {
  let seg = 12,
    lat = 8;
  function p(a, b) {
    return [.5 * Math.sin(a) * Math.cos(b), .5 * Math.cos(a), .5 * Math.sin(a) * Math.sin(b)];
  }
  for (let i = 0; i < lat; i++) for (let j = 0; j < seg; j++) {
    let a = i * Math.PI / lat,
      b = j * 2 * Math.PI / seg,
      c = (i + 1) * Math.PI / lat,
      d = (j + 1) * 2 * Math.PI / seg;
    let v = [p(a, b), p(a, d), p(c, d), p(c, b)];
    if (i === 0) v.splice(1, 1);
    if (i === lat - 1) v.pop();
    face(v, o, o.color);
  }
}
function tree(o) {
  let trunk = {
    ...o,
    pos: transform([0, .65, 0], o),
    scale: o.scale.map((v, i) => v * [.25, 1.3, .25][i]),
    color: '#846244'
  };
  box(trunk);
  for (let layer = 0; layer < 2; layer++) {
    let y = .8 + layer * .65,
      r = .85 - layer * .18;
    for (let j = 0; j < 7; j++) {
      let a = j * 2 * Math.PI / 7,
        b = (j + 1) * 2 * Math.PI / 7;
      face([[r * Math.cos(a), y, r * Math.sin(a)], [0, y + 1.35, 0], [r * Math.cos(b), y, r * Math.sin(b)]], o, o.color);
    }
  }
}
function line(a, b, color, width = 1) {
  a = project(a);
  b = project(b);
  if (!a || !b) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();
}
let gridSnap = false;
function snapPosition(v) {
  const step = Number($('snapStep').value) || .5;
  return clamp(gridSnap ? Math.round(v / step) * step : v, -10000, 10000);
}
$('snapGrid').onclick = () => {
  gridSnap = !gridSnap;
  $('snapGrid').title = gridSnap ? 'Disable snapping' : 'Snap to grid';
  $('snapGrid').classList.toggle('active', gridSnap);
  $('snapGrid').setAttribute('aria-pressed', String(gridSnap));
};
const axisColors = ['#ff6868', '#79ec94', '#72b7ff'];
function gizmoAxes(o) {
  if (!eye || !o) return [];
  const a = project(o.pos);
  if (!a) return [];
  const length = clamp(a[2] / focal * 85, .05, 100);
  return [0, 1, 2].map(i => {
    const q = o.pos.slice();
    q[i] += length;
    const b = project(q);
    if (!b) return null;
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      l = Math.hypot(dx, dy);
    return l > 12 ? {
      i,
      a,
      b,
      dx,
      dy,
      l,
      length
    } : null;
  }).filter(Boolean);
}
function drawGizmo(o) {
  for (const g of gizmoAxes(o)) {
    const {
        i,
        a,
        b,
        dx,
        dy,
        l
      } = g,
      ux = dx / l,
      uy = dy / l;
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = axisColors[i];
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(b[0], b[1]);
    ctx.lineTo(b[0] - ux * 13 - uy * 6, b[1] - uy * 13 + ux * 6);
    ctx.lineTo(b[0] - ux * 13 + uy * 6, b[1] - uy * 13 - ux * 6);
    ctx.closePath();
    ctx.fill();
    ctx.font = 'bold 13px system-ui';
    ctx.fillText('XYZ'[i], b[0] + ux * 12 - 4, b[1] + uy * 12 + 4);
    ctx.restore();
  }
  const p = project(o.pos);
  if (p) {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(p[0], p[1], 5, 0, Math.PI * 2);
    ctx.fill();
  }
}
function pickAxis(o, p) {
  if (playing || mode !== 'move') return null;
  let best = null,
    dist = touch ? 18 : 12;
  for (const g of gizmoAxes(o)) {
    const x = p[0] - g.a[0],
      y = p[1] - g.a[1],
      t = (x * g.dx + y * g.dy) / (g.l * g.l);
    if (t < .25 || t > 1.23) continue;
    const u = clamp(t, 0, 1),
      d = Math.hypot(x - g.dx * u, y - g.dy * u);
    if (d < dist) {
      dist = d;
      best = g;
    }
  }
  return best;
}
const PN = 128;
const paintCache = new WeakMap();
function paintCells(o) {
  if (o.paint?.length === PN * PN) return o.paint;
  const old = o.paint,
    n = old ? Math.round(Math.sqrt(old.length)) : 0;
  o.paint = Array.from({
    length: PN * PN
  }, (_, i) => n ? old[Math.min(n - 1, Math.floor(Math.floor(i / PN) * n / PN)) * n + Math.min(n - 1, Math.floor(i % PN * n / PN))] || null : null);
  paintCache.delete(o);
  return o.paint;
}
function colorRGB(c) {
  return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
}
function terrainTexture(o) {
  if (!o.paint) return null;
  let cached = paintCache.get(o);
  if (cached && cached.base === o.color && cached.source === o.paint) return cached;
  let n = Math.round(Math.sqrt(o.paint.length)),
    rgb = new Uint8Array(n * n * 3),
    base = colorRGB(o.color);
  for (let i = 0; i < o.paint.length; i++) {
    let c = o.paint[i] ? colorRGB(o.paint[i]) : base;
    rgb.set(c, i * 3);
  }
  cached = {
    n,
    rgb,
    base: o.color,
    source: o.paint
  };
  paintCache.set(o, cached);
  return cached;
}
function sampleTerrain(tex, u, v, data, k, light) {
  let n = tex.n,
    x = clamp(u * n - .5, 0, n - 1),
    y = clamp(v * n - .5, 0, n - 1),
    i = Math.floor(x),
    j = Math.floor(y),
    f = x - i,
    g = y - j,
    a = (j * n + i) * 3,
    b = (j * n + Math.min(i + 1, n - 1)) * 3,
    c = (Math.min(j + 1, n - 1) * n + i) * 3,
    d = (Math.min(j + 1, n - 1) * n + Math.min(i + 1, n - 1)) * 3;
  for (let t = 0; t < 3; t++) data[k + t] = Math.min(255, ((tex.rgb[a + t] * (1 - f) + tex.rgb[b + t] * f) * (1 - g) + (tex.rgb[c + t] * (1 - f) + tex.rgb[d + t] * f) * g) * light);
}
