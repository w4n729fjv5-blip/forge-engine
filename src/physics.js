'use strict';

function topAt(x, z, maxY) {
  let y = -Infinity;
  for (let o of objs) {
    if (o.blueprint === 'bridge') {
      let h = Landscape.bridgeHeight(o, x, z);
      if (h <= maxY) y = Math.max(y, h);
    }
    if (!['box', 'ground'].includes(o.type) || o.rot.some(v => Math.abs(v % 360) > .001)) continue;
    if (Math.abs(x - o.pos[0]) <= o.scale[0] / 2 + .22 && Math.abs(z - o.pos[2]) <= o.scale[2] / 2 + .22) {
      let t = o.pos[1] + o.scale[1] / 2;
      if (o.type === 'ground' && o.heights) {
        let u = clamp((x - o.pos[0]) / o.scale[0] + .5, 0, 1) * TN,
          v = clamp((z - o.pos[2]) / o.scale[2] + .5, 0, 1) * TN,
          i = Math.min(TN - 1, Math.floor(u)),
          j = Math.min(TN - 1, Math.floor(v)),
          f = u - i,
          g = v - j,
          h = o.heights,
          k = j * (TN + 1) + i;
        t += f <= g ? h[k] * (1 - g) + h[k + TN + 1] * (g - f) + h[k + TN + 2] * f : h[k] * (1 - f) + h[k + 1] * (f - g) + h[k + TN + 2] * g;
      }
      if (t <= maxY) y = Math.max(y, t);
    }
  }
  return y;
}
function blocked(x, z, y) {
  return objs.some(o => Landscape.blockedBy(o, x, z, y) || o.type === 'box' && o.rot.every(v => Math.abs(v % 360) < .001) && Math.abs(x - o.pos[0]) < o.scale[0] / 2 + .3 && Math.abs(z - o.pos[2]) < o.scale[2] / 2 + .3 && y < o.pos[1] + o.scale[1] / 2 - .04 && y + 1.8 > o.pos[1] - o.scale[1] / 2);
}
function advancePlayer(dt) {
  let p = player;
  p.animDt = dt;
  let f = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0),
    r = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  let dx = -Math.sin(cam.yaw) * f + Math.cos(cam.yaw) * r,
    dz = -Math.cos(cam.yaw) * f - Math.sin(cam.yaw) * r,
    l = Math.hypot(dx, dz);
  p.moving = l > 0;
  playAnimTime += dt;
  p.speed += ((l ? playerModel?.actor ? Wayfarers.speed(playerModel, keys.has('shift')) : playerModel?.human ? keys.has('shift') ? 3.6 : 1.45 : 4 : 0) - p.speed) * Math.min(1, dt * 7);
  let oldX = p.x,
    oldZ = p.z;
  if (l) {
    p.dir = [dx / l, dz / l];
  }
  if (p.dir && p.speed > .005) {
    dx = p.dir[0] * p.speed * dt;
    dz = p.dir[1] * p.speed * dt;
    p.yaw = Math.atan2(dx, dz) * 180 / Math.PI;
    if (!blocked(p.x + dx, p.z, p.y)) p.x += dx;
    if (!blocked(p.x, p.z + dz, p.y)) p.z += dz;
  }
  p.actualSpeed = Math.hypot(p.x - oldX, p.z - oldZ) / Math.max(dt, .001);
  if (keys.has(' ') && p.grounded) {
    p.vy = 5.5;
    p.grounded = false;
  }
  let prev = p.y;
  p.vy -= 14 * dt;
  p.y += p.vy * dt;
  let floor = topAt(p.x, p.z, prev + (p.grounded ? .35 : .08));
  if (p.vy <= 0 && p.y <= floor) {
    p.y = floor;
    p.vy = 0;
    p.grounded = true;
  } else p.grounded = false;
  if (p.y < -12) {
    p.x = 0;
    p.z = 0;
    p.y = Math.max(0, topAt(0, 0, 100));
    p.vy = 0;
  }
  cam.target = [p.x, p.y + 1, p.z];
}
