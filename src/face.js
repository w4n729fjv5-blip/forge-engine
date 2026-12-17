'use strict';

// Anatomically localized expression targets in rest space, shared by CPU and Babylon skinning.
// Shared facial-action names for still references, video capture and animation blending.
const pairedFaceChannels = ['mouthSmile', 'mouthFrown', 'mouthDimple', 'mouthStretch', 'mouthPress', 'mouthUpperUp', 'mouthLowerDown', 'eyeBlink', 'eyeSquint', 'eyeWide', 'eyeLookUp', 'eyeLookDown', 'eyeLookIn', 'eyeLookOut', 'browDown', 'browOuterUp', 'cheekSquint', 'noseSneer'];
const faceChannels = ['jawOpen', 'jawForward', 'jawLeft', 'jawRight', 'mouthClose', 'mouthPucker', 'mouthFunnel', 'mouthRollUpper', 'mouthRollLower', 'mouthShrugUpper', 'mouthShrugLower', 'mouthLeft', 'mouthRight', 'browInnerUp', 'cheekPuff', ...pairedFaceChannels.flatMap(k => [k + 'Left', k + 'Right'])];
const facialWeight = (o, k) => clamp(Number(o.captureFacePreview?.[k]) || 0, 0, 1);
function facialChannelWeight(o, k) {
  let w = facialWeight(o, k);
  if (k === 'mouthClose') w *= facialWeight(o, 'jawOpen');
  if (k.startsWith('eyeWide')) w *= 1 - facialWeight(o, k.endsWith('Left') ? 'eyeBlinkLeft' : 'eyeBlinkRight');
  return w;
}
function jawPose(o, p, amount = 1) {
  let h = o.human.height,
    [, my, mz] = faceFit(o).lip,
    hy = my + .032 * h,
    hz = mz - .105,
    angle = .32 * amount,
    dy = p[1] - hy,
    dz = p[2] - hz;
  return [p[0], hy + dy * Math.cos(angle) - dz * Math.sin(angle), hz + dy * Math.sin(angle) + dz * Math.cos(angle)];
}
// Fit the expression rig to the actual neutral mesh's shared lip topology
// and per-sex eyelid markers. Facial offsets are in unskinned model space.
// Character topology adapters are deliberately separate from semantic animation controls.
// A future body or head mesh supplies its own landmarks, attachment bone and face region.
const characterRigProfiles = new Map();
function registerCharacterRigProfile(id, profile) {
  if (typeof id !== 'string' || !profile?.anchors || !profile.headBone || !Number.isInteger(profile.vertexCount)) throw Error('Invalid character rig profile');
  for (let k of ['upperLip', 'lowerLip', 'upperSeam', 'lowerSeam', 'upperLid', 'lowerLid']) if (!Number.isInteger(profile.anchors[k]) || profile.anchors[k] < 0 || profile.anchors[k] >= profile.vertexCount) throw Error('Invalid facial anchor ' + k);
  characterRigProfiles.set(id, Object.freeze({
    ...profile,
    anchors: Object.freeze({
      ...profile.anchors
    })
  }));
}
registerCharacterRigProfile('makehuman-v1', {
  vertexCount: 13380,
  headBone: 'head',
  anchors: {
    upperSeam: 521,
    upperLip: 398,
    lowerLip: 701,
    lowerSeam: 678,
    upperLid: 7833,
    lowerLid: 7864
  }
});
function characterRigProfile(o) {
  let p = characterRigProfiles.get(o.human?.rigProfile || 'makehuman-v1');
  return p && o.vertices?.length === p.vertexCount ? p : null;
}
function characterAnchor(o, key) {
  let p = characterRigProfile(o);
  return p ? o.vertices[p.anchors[key]] : null;
}
const faceFitCache = new WeakMap();
function faceFit(o) {
  if (faceFitCache.has(o.vertices)) return faceFitCache.get(o.vertices);
  let v = o.vertices,
    eye = o.human?.sex === 'Female' ? 1.55122 : 1.68149,
    h = o.human?.height || 1;
  let fit = {
    lip: characterAnchor(o, 'upperSeam') || [0, 1.613 * h, .160],
    upper: characterAnchor(o, 'upperLip') || [0, 1.621 * h, .168],
    lower: characterAnchor(o, 'lowerLip') || [0, 1.606 * h, .163],
    eyeY: eye * h,
    eyeX: o.human?.sex === 'Female' ? .03104 : .03289,
    eyeZ: o.human?.sex === 'Female' ? .1546 : .17065
  };
  if (typeof humanBases !== 'undefined' && humanBases?.[o.human?.sex]) {
    let p = humanShape(humanBases[o.human.sex].joints['l-eye-target'], o.human);
    [fit.eyeX, fit.eyeY, fit.eyeZ] = p;
  }
  // The eye-target marker is in front of the actual eyelids. Fit to mesh vertices instead.
  if (characterAnchor(o, 'upperLid') && characterAnchor(o, 'lowerLid')) {
    let a = characterAnchor(o, 'upperLid'),
      b = characterAnchor(o, 'lowerLid');
    fit.eyeX = (a[0] + b[0]) / 2;
    fit.eyeY = (a[1] + b[1]) / 2;
    fit.eyeZ = (a[2] + b[2]) / 2;
    fit.upperLid = a;
    fit.lowerLid = b;
  }
  fit.lowerSeam = characterAnchor(o, 'lowerSeam') || fit.lower;
  fit.lipMid = (fit.lip[1] + fit.lowerSeam[1]) * .5;
  faceFitCache.set(v, fit);
  return fit;
}
// A compact parametric model: identity mesh + topology-specific expression offsets + articulated parts.
// Imported MakeHuman CC0 units are independent of body/skeleton poses. Unsupported actions retain the legacy fallback.
let faceUnitPack = null,
  faceUnitLoading = null;
const faceUnitIndexCache = new WeakMap();
function parseFaceUnits(data) {
  if (data?.format !== 'forge-face-units-1' || data.vertexCount !== 13380 || !data.targets) throw Error('Incompatible face unit data');
  let out = new Map();
  for (let [k, rows] of Object.entries(data.targets)) {
    if (!faceChannels.includes(k) || !Array.isArray(rows) || rows.length > data.vertexCount) throw Error('Invalid face unit');
    let m = new Map();
    for (let r of rows) {
      if (!Array.isArray(r) || r.length !== 4 || !Number.isInteger(r[0]) || r[0] < 0 || r[0] >= data.vertexCount || m.has(r[0]) || !r.slice(1).every(x => Number.isFinite(x) && Math.abs(x) < .12)) throw Error('Invalid vertex displacement');
      m.set(r[0], r.slice(1));
    }
    out.set(k, m);
  }
  return out;
}
async function loadFaceUnits() {
  if (!faceUnitLoading) faceUnitLoading = fetch('assets/face-units.json').then(r => {
    if (!r.ok) throw Error('Face units unavailable');
    return r.json();
  }).then(d => {
    faceUnitPack = parseFaceUnits(d);
  }).catch(e => {
    console.warn('Using procedural face fallback', e);
    faceUnitPack = null;
  });
  await faceUnitLoading;
}
loadFaceUnits().then(() => invalidate());
function faceUnitVertexIndex(o, p) {
  let map = faceUnitIndexCache.get(o.vertices),
    key = q => q.map(Math.fround).join(',');
  if (!map) {
    map = new Map();
    o.vertices.forEach((q, i) => {
      let k = key(q);
      if (!map.has(k)) map.set(k, i);
    });
    faceUnitIndexCache.set(o.vertices, map);
  }
  return map.get(key(p));
}
function modelFacialDelta(o, p, k, i) {
  let unit = faceUnitPack?.get(k);
  if (!unit || !characterRigProfile(o)) return facialDelta(o, p, k);
  if (i === undefined) i = faceUnitVertexIndex(o, p);
  if (i === undefined) return facialDelta(o, p, k);
  let d = unit.get(i);
  if (!d) return [0, 0, 0];
  let h = o.human.height,
    base = o.human.sex === 'Female' ? .93 : 1;
  return [d[0] * base * (1 + o.human.faceWidth * .13) * (1 + o.human.build * .14), d[1] * base * h, d[2] * base * (1 + o.human.build * .10)];
}
function facialDelta(o, p, k) {
  let h = o.human?.height || 1,
    [x, y, z] = p,
    fit = faceFit(o),
    [mx, my, mz] = fit.lip,
    side = k.endsWith('Left') ? 1 : -1;
  let gauss = (a, b, c, rx, ry, rz) => Math.exp(-(((x - a) / rx) ** 2 + ((y - b) / ry) ** 2 + ((z - c) / rz) ** 2)),
    smooth = v => {
      v = clamp(v, 0, 1);
      return v * v * (3 - 2 * v);
    },
    d = [0, 0, 0];
  if (k === 'jawOpen') {
    // Keep the upper lip and nose stable, open the lower lip and chin.
    let lower = smooth((fit.lipMid - y) / (.001 * h)),
      w = gauss(0, my - .027 * h, mz - .024, .083, .083 * h, .15) * lower;
    d = V(jawPose(o, p, w), p);
  } else if (k.startsWith('mouthSmile')) {
    let w = gauss(side * .027, my, mz - .008, .028, .021 * h, .045) * smooth((side * x + .006) / .018);
    let cheek = gauss(side * .044, my + .026 * h, mz - .025, .032, .023 * h, .050) * smooth(side * x / .022);
    d = [side * .008 * w, .009 * h * w + .004 * h * cheek, .002 * cheek];
  } else if (k.startsWith('eyeBlink')) {
    let w = gauss(side * fit.eyeX, fit.eyeY, fit.eyeZ, .024, .017 * h, .022) * smooth(side * x / .014) * smooth((z - fit.eyeZ + .012) / .009);
    let seam = fit.eyeY - .002 * h;
    d = [0, clamp((seam - y) * (y > seam ? 1.65 : .85), -.017 * h, .009 * h) * w, 0];
  } else if (k.startsWith('brow')) {
    let w = gauss(k === 'browInnerUp' ? 0 : side * fit.eyeX, fit.eyeY + .027 * h, fit.eyeZ - .024, .033, .017 * h, .049);
    d = [0, (k === 'browInnerUp' ? .011 : k.startsWith('browOuterUp') ? .010 : -.008) * h * w, 0];
  } else if (k === 'mouthPucker') {
    let w = gauss(0, my, mz, .043, .016 * h, .035);
    d = [-x * .30 * w, 0, .012 * w];
  } else {
    let lip = gauss(0, my, mz, .041, .021 * h, .039),
      corner = gauss(side * .024, my, mz - .008, .023, .021 * h, .041) * smooth((side * x + .004) / .018),
      cheek = gauss(side * .048, my + .034 * h, mz - .027, .035, .032 * h, .055) * smooth(side * x / .020),
      upper = smooth((y - fit.lipMid) / (.004 * h)),
      lower = smooth((fit.lipMid - y) / (.004 * h)),
      lid = gauss(side * fit.eyeX, fit.eyeY, fit.eyeZ, .023, .018 * h, .030) * smooth(side * x / .014);
    if (k === 'jawForward' || k === 'jawLeft' || k === 'jawRight') {
      let w = gauss(0, my - .035 * h, mz - .025, .085, .082 * h, .14) * lower;
      d = [k === 'jawLeft' ? .009 * w : k === 'jawRight' ? -.009 * w : 0, 0, k === 'jawForward' ? .010 * w : 0];
    } else if (k === 'mouthClose') d = [0, .023 * h * lip * lower, 0];else if (k === 'mouthFunnel') d = [-x * .23 * lip, (upper - lower) * .006 * h * lip, .010 * lip];else if (k === 'mouthLeft' || k === 'mouthRight') d = [(k === 'mouthLeft' ? .010 : -.010) * lip, 0, 0];else if (k.startsWith('mouthFrown')) d = [side * .003 * corner, -.010 * h * corner, 0];else if (k.startsWith('mouthDimple')) d = [side * .005 * corner, .003 * h * corner, -.005 * corner];else if (k.startsWith('mouthStretch')) d = [side * .010 * corner, 0, -.003 * corner];else if (k.startsWith('mouthPress')) d = [0, (lower - upper) * .003 * h * corner, -.003 * corner];else if (k.startsWith('mouthUpperUp')) d = [0, .011 * h * lip * upper * smooth((side * x + .008) / .016), .002 * lip * upper];else if (k.startsWith('mouthLowerDown')) d = [0, -.010 * h * lip * lower * smooth((side * x + .008) / .016), .001 * lip * lower];else if (k === 'mouthRollUpper' || k === 'mouthRollLower') {
      let w = lip * (k.endsWith('Upper') ? upper : lower);
      d = [0, 0, -.006 * w];
    } else if (k === 'mouthShrugUpper' || k === 'mouthShrugLower') {
      let w = lip * (k.endsWith('Upper') ? upper : lower);
      d = [0, .006 * h * w, .003 * w];
    } else if (k.startsWith('eyeSquint')) d = [0, (fit.eyeY - y) * .48 * lid, .001 * lid];else if (k.startsWith('eyeWide')) d = [0, (y - fit.eyeY) * .40 * lid, 0];else if (k.startsWith('cheekSquint')) d = [0, .009 * h * cheek, .004 * cheek];else if (k === 'cheekPuff') {
      let w = gauss(Math.sign(x) * .048, my + .022 * h, mz - .030, .033, .031 * h, .055);
      d = [Math.sign(x) * .005 * w, 0, .009 * w];
    } else if (k.startsWith('noseSneer')) {
      let w = gauss(side * .017, my + .035 * h, mz + .002, .021, .023 * h, .032) * smooth((side * x + .004) / .018);
      d = [side * .003 * w, .008 * h * w, .002 * w];
    }
  }
  return d;
}
function facialVertex(o, p) {
  let out = p.slice();
  if (!o.human || !characterRigProfile(o) || p[1] < faceFit(o).lip[1] - .13 * o.human.height) return out;
  for (let k of faceChannels) {
    let w = facialChannelWeight(o, k);
    if (w > .0001) {
      let d = modelFacialDelta(o, p, k);
      for (let j = 0; j < 3; j++) out[j] += d[j] * w;
    }
  }
  return out;
}
// Shared per-face tint adds contrast to the otherwise monochrome human mesh.
function humanFaceColor(o, poly) {
  let fit = faceFit(o),
    p = poly.map(i => o.vertices[i]),
    [x, y, z] = [0, 1, 2].map(k => p.reduce((a, v) => a + v[k], 0) / p.length),
    h = o.human.height,
    [, my, mz] = fit.lip;
  let dx = Math.abs(x),
    ey = fit.eyeY,
    ex = fit.eyeX,
    ez = fit.eyeZ;
  const tint = (color, u) => {
    let a = colorRGB(o.human.skin),
      b = colorRGB(color);
    return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * clamp(u, 0, 1)).toString(16).padStart(2, '0')).join('');
  };
  // Restrict cavity shading to recessed central geometry, not the visible mouth corners.
  if (dx < .018 && Math.abs(y - my) < .010 * h && z < mz - .009 && z > mz - .048) {
    let u = Math.exp(-((dx / .015) ** 2)) * clamp((mz - .009 - z) / .012, 0, 1);
    return tint('#452b2d', .8 * u);
  }
  if (dx < .034 && Math.abs(y - my) < .009 * h && z > mz - .006) {
    let u = Math.exp(-(((y - my) / (.0045 * h)) ** 2)) * Math.max(0, 1 - (dx / .036) ** 4);
    return tint('#9c6460', .48 * u);
  }
  // Only tint the recessed eye surface; the eyelid rims remain skin.
  if (Math.abs(dx - ex) < .015 && Math.abs(y - ey) < .0045 * h && z < ez - .001 && z > ez - .012) return tint('#92776f', .25);
  if (Math.abs(dx - ex) < .024 && Math.abs(y - ey - .022 * h) < .0035 * h && z > ez - .020) {
    let u = Math.exp(-(((dx - ex) / .020) ** 2 + ((y - ey - .022 * h) / (.003 * h)) ** 2));
    return tint('#655044', .42 * u);
  }
  return o.human.skin;
}
function facialTargets(g, e, o) {
  if (!o.human || !characterRigProfile(o)) return;
  let B = g.B,
    mesh = e.mesh;
  if (!e.faceBase || e.faceUnitPack !== faceUnitPack) {
    e.faceUnitPack = faceUnitPack;
    e.faceSignature = null;
    e.faceBase = new Float32Array(mesh.getVerticesData(B.VertexBuffer.PositionKind));
    e.faceNormalBase = new Float32Array(mesh.getVerticesData(B.VertexBuffer.NormalKind));
    e.faceDeltas = Object.fromEntries(faceChannels.map(k => {
      let arr = new Float32Array(e.faceBase.length);
      for (let j = 0; j < arr.length; j += 3) if (e.faceBase[j + 1] > faceFit(o).lip[1] - .13 * o.human.height && !k.startsWith('eyeLook')) arr.set(modelFacialDelta(o, [e.faceBase[j], e.faceBase[j + 1], e.faceBase[j + 2]], k), j);
      return [k, arr];
    }));
  }
  let weights = faceChannels.map(k => facialChannelWeight(o, k)),
    sig = weights.join(',');
  if (e.faceSignature === sig) return;
  let out = new Float32Array(e.faceBase);
  for (let k = 0; k < weights.length; k++) {
    if (weights[k] <= .0001) continue;
    let d = e.faceDeltas[faceChannels[k]];
    for (let j = 0; j < out.length; j++) out[j] += d[j] * weights[k];
  }
  mesh.updateVerticesData(B.VertexBuffer.PositionKind, out, true, false);
  // Update local face normals from the deformed triangles, retaining original body normals.
  let normals = new Float32Array(e.faceNormalBase);
  if (weights.some(v => v > .0001)) {
    let fresh = new Float32Array(out.length);
    B.VertexData.ComputeNormals(out, mesh.getIndices(), fresh);
    for (let j = 0; j < out.length; j += 3) if (Math.hypot(out[j] - e.faceBase[j], out[j + 1] - e.faceBase[j + 1], out[j + 2] - e.faceBase[j + 2]) > .0001) {
      let sign = dot(Array.from(fresh.subarray(j, j + 3)), Array.from(e.faceNormalBase.subarray(j, j + 3))) < 0 ? -1 : 1;
      for (let k = 0; k < 3; k++) normals[j + k] = fresh[j + k] * sign;
    }
  }
  mesh.updateVerticesData(B.VertexBuffer.NormalKind, normals, false, false);
  e.faceSignature = sig;
}

// Head-attached anatomical parts. Build in neutral head coordinates, then pose with the same head bone.
function facialAnatomy(o, emit) {
  if (!o.human || !o.rig || !characterRigProfile(o)) return;
  let f = faceFit(o),
    h = o.human.height,
    [, my, mz] = f.lip,
    head = o.rig.nodes.findIndex(n => n.name === characterRigProfile(o).headBone),
    bind = o.rig.joints.indexOf(head);
  if (bind < 0) return;
  let matrix = mMul(rigMatrices(o.rig)[head], o.rig.inverse[bind]),
    w = k => facialWeight(o, k);
  let jaw = w('jawOpen'),
    shift = [.009 * (w('jawLeft') - w('jawRight')), 0, .010 * w('jawForward')];
  let posed = (p, lower) => lower ? jawPose(o, p, jaw).map((x, i) => x + shift[i]) : p;
  function tri(p, col, lower = false) {
    emit(p.map(q => mPoint(matrix, posed(q, lower))), col);
  }
  function ellipsoid(center, r, col, lower = false, seg = 14, rows = 8) {
    let point = (i, j) => {
      let a = i * Math.PI / rows,
        b = j * 2 * Math.PI / seg;
      return [center[0] + r[0] * Math.sin(a) * Math.cos(b), center[1] + r[1] * Math.cos(a), center[2] + r[2] * Math.sin(a) * Math.sin(b)];
    };
    for (let i = 0; i < rows; i++) for (let j = 0; j < seg; j++) {
      let a = point(i, j),
        b = point(i, j + 1),
        c = point(i + 1, j + 1),
        d = point(i + 1, j);
      if (i > 0) tri([a, b, d], col, lower);
      if (i < rows - 1) tri([b, c, d], col, lower);
    }
  }
  // Spherical anterior globe, with a separate iris/cornea relief and lid-limited aperture.
  for (let sign of [-1, 1]) {
    let side = sign > 0 ? 'Left' : 'Right',
      blink = w('eyeBlink' + side),
      squint = w('eyeSquint' + side),
      wide = w('eyeWide' + side) * (1 - blink);
    let cx = sign * f.eyeX,
      cy = f.eyeY,
      r = .0145,
      cz = f.eyeZ - r + .0016,
      rx = .0132;
    let upper = Math.max(.00012, (f.upperLid[1] - cy) * (1 - blink) * (1 - .32 * squint + .30 * wide));
    let lower = Math.max(.00012, (cy - f.lowerLid[1]) * (1 - blink) * (1 - .45 * squint + .25 * wide));
    let gx = sign * .005 * (w('eyeLookOut' + side) - w('eyeLookIn' + side)),
      gy = .0038 * h * (w('eyeLookUp' + side) - w('eyeLookDown' + side));
    function irisDistance(x, y) {
      return Math.hypot(x - gx, (y - gy) / h);
    }
    function surface(x, y) {
      let d = irisDistance(x, y),
        cornea = .00065 * Math.max(0, 1 - (d / .0062) ** 2);
      return [cx + x, cy + y, cz + Math.sqrt(Math.max(0, r * r - x * x - y * y)) + cornea];
    }
    function irisColor(x, y) {
      let d = irisDistance(x, y),
        a = Math.atan2(y - gy, x - gx);
      if (d < .0026) return '#202026';
      if (d < .0049) return Math.sin(a * 17 + d * 3700) > .25 ? '#796850' : '#655c49';
      if (d < .0058) return '#494437';
      return Math.abs(x) > .010 ? '#cbbdb5' : '#dedbd4';
    }
    if (blink < .96) for (let i = 0; i < 32; i++) for (let j = 0; j < 14; j++) {
      let x0 = -rx + 2 * rx * i / 32,
        x1 = -rx + 2 * rx * (i + 1) / 32;
      let y = (x, t) => {
        let a = Math.sqrt(Math.max(0, 1 - (x / rx) ** 2));
        return a * (t < 0 ? lower : upper) * t - .0007 * h * sign * x / rx;
      };
      let t0 = -1 + 2 * j / 14,
        t1 = -1 + 2 * (j + 1) / 14,
        y0 = y(x0, t0),
        y1 = y(x1, t0),
        y2 = y(x1, t1),
        y3 = y(x0, t1),
        p = [surface(x0, y0), surface(x1, y1), surface(x1, y2), surface(x0, y3)],
        col = irisColor((x0 + x1) / 2, (y0 + y1 + y2 + y3) / 4);
      tri([p[0], p[1], p[2]], col);
      tri([p[0], p[2], p[3]], col);
    }
  }
  // Teeth are rounded crowns along mirrored upper/lower dental arches, not a row of beads.
  // Their bases follow the gums; mandibular crowns and tongue share the jaw transform.
  let showMouth = jaw > .015 || w('mouthUpperUpLeft') + w('mouthUpperUpRight') + w('mouthLowerDownLeft') + w('mouthLowerDownRight') > .05;
  if (showMouth) {
    ellipsoid([0, my - .013 * h, mz - .033], [.026, .030 * h, .026], '#45282b', false, 16, 10);
    function crown(center, r, col, lower, yaw) {
      let power = (v, n) => Math.sign(v) * Math.abs(v) ** n,
        seg = 12,
        rows = 8;
      function point(i, j) {
        let a = i * Math.PI / rows,
          b = j * 2 * Math.PI / seg,
          x = r[0] * power(Math.sin(a), .55) * power(Math.cos(b), .48),
          y = r[1] * power(Math.cos(a), .60),
          z = r[2] * power(Math.sin(a), .55) * power(Math.sin(b), .48);
        return [center[0] + x * Math.cos(yaw) + z * Math.sin(yaw), center[1] + y, center[2] - x * Math.sin(yaw) + z * Math.cos(yaw)];
      }
      for (let i = 0; i < rows; i++) for (let j = 0; j < seg; j++) {
        let a = point(i, j),
          b = point(i, j + 1),
          c = point(i + 1, j + 1),
          d = point(i + 1, j);
        if (i > 0) tri([a, b, d], col, lower);
        if (i < rows - 1) tri([b, c, d], col, lower);
      }
    }
    for (let lower of [false, true]) {
      let y = my + (lower ? -.005 : .0048) * h;
      ellipsoid([0, y + (lower ? -.006 : .006) * h, mz - .018], [.024, .006 * h, .015], '#986461', lower, 16, 7);
      for (let sign of [-1, 1]) for (let i = 0; i < 6; i++) {
        let widths = lower ? [.0051, .0054, .006, .0065, .007, .007] : [.0072, .0058, .0064, .0067, .0072, .0076],
          width = widths[i],
          offset = widths.slice(0, i).reduce((a, b) => a + b, 0) + width / 2;
        let x = sign * .026 * Math.sin(offset / .026),
          z = mz - .008 - .026 * (1 - Math.cos(offset / .026)),
          height = (i === 2 ? .0053 : i < 2 ? .0046 : .0037) * (lower ? .83 : 1) * h;
        crown([x, y + (lower ? -.001 : .001) * h, z], [width * .47, height, .0038], i % 2 ? '#e5d9bd' : '#eee3ca', lower, sign * offset / .026);
      }
    }
    ellipsoid([0, my - .014 * h, mz - .023], [.016, .0055 * h, .020], '#a56c68', true, 14, 7);
  }
}
