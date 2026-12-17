'use strict';

let rigOverlay = [];
function mIdentity() {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}
function mMul(a, b) {
  return Array.from({
    length: 16
  }, (_, i) => {
    let c = i >> 2,
      r = i % 4;
    return a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  });
}
function mPoint(m, p, w = 1) {
  return [0, 1, 2].map(i => m[i] * p[0] + m[i + 4] * p[1] + m[i + 8] * p[2] + m[i + 12] * w);
}
function mTRS(n) {
  if (n.matrix) return n.matrix;
  let [x, y, z, w] = n.rotation || [0, 0, 0, 1],
    s = n.scale || [1, 1, 1],
    t = n.translation || [0, 0, 0];
  return [(1 - 2 * y * y - 2 * z * z) * s[0], (2 * x * y + 2 * w * z) * s[0], (2 * x * z - 2 * w * y) * s[0], 0, (2 * x * y - 2 * w * z) * s[1], (1 - 2 * x * x - 2 * z * z) * s[1], (2 * y * z + 2 * w * x) * s[1], 0, (2 * x * z + 2 * w * y) * s[2], (2 * y * z - 2 * w * x) * s[2], (1 - 2 * x * x - 2 * y * y) * s[2], 0, ...t, 1];
}
function rigMatrices(r) {
  let result = [],
    visiting = new Set();
  function world(i) {
    if (result[i]) return result[i];
    if (visiting.has(i)) throw Error('Cyclic skeleton');
    visiting.add(i);
    let n = r.nodes[i],
      m = n.matrix,
      angles = n.pose || [0, 0, 0];
    if (n.motionOffset) m = mMul(m, mTRS({
      translation: n.motionOffset
    }));
    if (n.motionRotation) m = mMul(m, mTRS({
      rotation: n.motionRotation
    }));
    for (let a = 0; a < 3; a++) {
      let q = [0, 0, 0, Math.cos(angles[a] * Math.PI / 360)];
      q[a] = Math.sin(angles[a] * Math.PI / 360);
      m = mMul(m, mTRS({
        rotation: q
      }));
    }
    result[i] = n.parent < 0 ? m : mMul(world(n.parent), m);
    visiting.delete(i);
    return result[i];
  }
  r.nodes.forEach((_, i) => world(i));
  return result;
}
