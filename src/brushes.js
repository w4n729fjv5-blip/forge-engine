'use strict';

function brushReadout() {
  $('brushReadout').textContent = Number($('radius').value).toFixed(1) + ' m / ' + Number($('strength').value).toFixed(1);
  invalidate();
}
$('radius').oninput = $('strength').oninput = brushReadout;
$('brush').onchange = invalidate;
brushReadout();
function terrainPoint(o, p) {
  return Landscape.intersect(o, p);
}
function paintStamp(o, point, radius, color) {
  let colors = paintCells(o),
    changed = false;
  let cx = (point[0] - o.pos[0]) / o.scale[0] + .5,
    cz = (point[2] - o.pos[2]) / o.scale[2] + .5,
    rx = radius / o.scale[0],
    rz = radius / o.scale[2],
    target = colorRGB(color || o.color),
    base = colorRGB(o.color);
  for (let z = Math.max(0, Math.floor((cz - rz) * PN)); z <= Math.min(PN - 1, Math.floor((cz + rz) * PN)); z++) for (let x = Math.max(0, Math.floor((cx - rx) * PN)); x <= Math.min(PN - 1, Math.floor((cx + rx) * PN)); x++) {
    let dx = ((x + .5) / PN - cx) * o.scale[0],
      dz = ((z + .5) / PN - cz) * o.scale[2],
      d = Math.hypot(dx, dz);
    if (d >= radius) continue;
    let i = z * PN + x,
      alpha = clamp((1 - d / radius) / .18, 0, 1);
    alpha = alpha * alpha * (3 - 2 * alpha);
    let prev = colors[i] ? colorRGB(colors[i]) : base,
      hex = '#' + prev.map((v, j) => Math.round(v + (target[j] - v) * alpha).toString(16).padStart(2, '0')).join('');
    let next = color === null && hex.toLowerCase() === o.color.toLowerCase() ? null : hex;
    if (next !== colors[i]) {
      colors[i] = next;
      changed = true;
    }
  }
  if (changed) {
    paintCache.delete(o);
    Landscape.change(o);
  }
}
function paintStroke(o, a, b) {
  let radius = Number($('radius').value),
    color = $('brush').value === 'Erase paint' ? null : $('paintColor').value;
  let n = Math.min(256, Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)));
  for (let i = 1; i <= n; i++) {
    let t = i / n,
      p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
      q = terrainPoint(o, p);
    if (q) paintStamp(o, q, radius, color);
  }
}
function sculpt(o, p, flatten, dt = 1 / 30) {
  let point = terrainPoint(o, p);
  if (!point) return;
  let radius = Number($('radius').value),
    power = Number($('strength').value),
    kind = $('brush').value;
  if (Landscape.tools.includes(kind)) {
    Landscape.stroke(o, point, drag || {});
    return;
  }
  if (kind === 'Paint' || kind === 'Erase paint') {
    paintStamp(o, point, radius, kind === 'Paint' ? $('paintColor').value : null);
    return;
  }
  let h = heights(o),
    old = h.slice();
  for (let z = 0; z <= TN; z++) for (let x = 0; x <= TN; x++) {
    let i = z * (TN + 1) + x,
      wx = o.pos[0] + (x / TN - .5) * o.scale[0],
      wz = o.pos[2] + (z / TN - .5) * o.scale[2],
      d = Math.hypot(wx - point[0], wz - point[2]);
    if (d >= radius) continue;
    let f = (1 - d / radius) ** 2 * power * .22 * clamp(dt * 30, 0, 2),
      goal = old[i];
    if (kind === 'Raise') goal += f;else if (kind === 'Lower') goal -= f;else if (kind === 'Flatten') goal += (flatten - old[i]) * Math.min(1, f);else {
      let n = [i];
      if (x) n.push(i - 1);
      if (x < TN) n.push(i + 1);
      if (z) n.push(i - TN - 1);
      if (z < TN) n.push(i + TN + 1);
      goal += (n.reduce((a, j) => a + old[j], 0) / n.length - old[i]) * Math.min(1, f);
    }
    h[i] = clamp(goal, -o.scale[1] + .02, 20);
  }
  Landscape.change(o);
}
