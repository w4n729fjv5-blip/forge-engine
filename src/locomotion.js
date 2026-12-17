'use strict';

function humanoidProfile(o) {
  let cached = humanoidProfiles.get(o.rig.inverse);
  if (cached) return cached;
  let nodes = o.rig?.nodes || [],
    by = Object.fromEntries(nodes.map((n, i) => [n.name, i]));
  if (hRoles.some(k => by[k] === undefined)) return null;
  let rest = rigMatrices({
    nodes: nodes.map(n => ({
      ...n,
      pose: [0, 0, 0],
      motionOffset: null,
      motionRotation: null
    }))
  });
  let profile = {
    by,
    rest,
    points: rest.map(m => mPoint(m, [0, 0, 0]))
  };
  humanoidProfiles.set(o.rig.inverse, profile);
  return profile;
}
const hAdd = (a, b) => a.map((v, i) => v + b[i]),
  hScale = (a, s) => a.map(v => v * s),
  hMix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t),
  hUnit = a => hScale(a, 1 / (Math.hypot(...a) || 1)),
  hInvDir = (m, v) => [0, 1, 2].map(i => m[i * 4] * v[0] + m[i * 4 + 1] * v[1] + m[i * 4 + 2] * v[2]);
function hFromTo(a, b) {
  a = hUnit(a);
  b = hUnit(b);
  let d = clamp(dot(a, b), -1, 1),
    v = cross(a, b);
  if (d < -.9999) {
    v = hUnit(cross(a, Math.abs(a[0]) < .8 ? [1, 0, 0] : [0, 1, 0]));
    return [...v, 0];
  }
  let q = [...v, 1 + d],
    l = Math.hypot(...q) || 1;
  return q.map(x => x / l);
}
function hAim(r, i, j, target) {
  let n = r.nodes[i],
    w = rigMatrices(r),
    parent = n.parent < 0 ? mIdentity() : w[n.parent],
    base = mMul(parent, n.matrix),
    a = hInvDir(base, V(target, mPoint(w[i], [0, 0, 0]))),
    b = r.nodes[j].matrix.slice(12, 15);
  n.pose = [0, 0, 0];
  n.motionRotation = hFromTo(b, a);
}
function hLocal(o, p) {
  let a = o.rot[1] * Math.PI / 180,
    x = p[0] - o.pos[0],
    z = p[2] - o.pos[2];
  return [(x * Math.cos(a) - z * Math.sin(a)) / o.scale[0], (p[1] - o.pos[1]) / o.scale[1], (x * Math.sin(a) + z * Math.cos(a)) / o.scale[2]];
}
function hGround(o, p) {
  if (studio) return 0;
  let y = topAt(p[0], p[2], o.pos[1] + .35);
  return Number.isFinite(y) ? y : o.pos[1];
}
function hSolveLeg(o, p, side, target, roll = 0) {
  let r = o.rig,
    b = p.by,
    hi = b[side + '-upper-leg'],
    ki = b[side + '-knee'],
    ai = b[side + '-ankle'],
    fi = b[side + '-foot-1'],
    w = rigMatrices(r),
    h = mPoint(w[hi], [0, 0, 0]),
    d = V(target, h),
    l1 = Math.hypot(...V(p.points[ki], p.points[hi])),
    l2 = Math.hypot(...V(p.points[ai], p.points[ki])),
    len = clamp(Math.hypot(...d), Math.abs(l1 - l2) + .002, l1 + l2 - .004),
    axis = hUnit(d),
    pole = [0, 0, 1],
    perp = hUnit(V(pole, hScale(axis, dot(pole, axis)))),
    along = (l1 * l1 - l2 * l2 + len * len) / (2 * len),
    bend = Math.sqrt(Math.max(0, l1 * l1 - along * along)),
    k = hAdd(h, hAdd(hScale(axis, along), hScale(perp, bend))),
    a = hAdd(h, hScale(axis, len));
  hAim(r, hi, ki, k);
  hAim(r, ki, ai, a);
  let actual = mPoint(rigMatrices(r)[ai], [0, 0, 0]),
    toe = V(p.points[fi], p.points[ai]),
    footWorld = transform(actual, o),
    toeWorld = transform(hAdd(actual, toe), o),
    heelWorld = transform(hAdd(actual, [0, 0, -.05]), o),
    dy = clamp((hGround(o, toeWorld) - hGround(o, heelWorld)) / o.scale[1], -.10, .10);
  hAim(r, ai, fi, hAdd(actual, [toe[0], toe[1] + dy + Math.sin(roll) * toe[2], Math.cos(roll) * toe[2]]));
}
// Additive controls are separate from locomotion so gestures survive clip changes.
const layerRanges = {
  lookYaw: 65,
  lookPitch: 30,
  spineLean: 25,
  armL: 80,
  armR: 80,
  gripL: 1,
  gripR: 1
};
function bodyLayers(o) {
  return o.bodyLayers || (o.bodyLayers = {});
}
function hasBodyLayers(o) {
  return Object.values(o.bodyLayers || {}).some(v => Math.abs(v) > .0001);
} // Stabilize gaze in character space, independently of spine and neck motion.
function hLevelHead(r, pitch, yaw) {
  let i = r.nodes.findIndex(n => n.name === 'head');
  if (i < 0) return;
  let n = r.nodes[i],
    w = rigMatrices(r),
    base = mMul(n.parent < 0 ? mIdentity() : w[n.parent], n.matrix),
    a = pitch * Math.PI / 180,
    b = yaw * Math.PI / 180,
    forward = [Math.sin(b) * Math.cos(a), -Math.sin(a), Math.cos(b) * Math.cos(a)],
    up = [Math.sin(b) * Math.sin(a), Math.cos(a), Math.cos(b) * Math.sin(a)],
    f = hUnit(hInvDir(base, forward)),
    u = hUnit(hInvDir(base, up)),
    q = hFromTo([0, 0, 1], f),
    current = mPoint(mTRS({
      rotation: q
    }), [0, 1, 0], 0),
    twist = hFromTo(current, u),
    [x, y, z, k] = twist,
    [X, Y, Z, K] = q;
  n.motionRotation = hUnit([k * X + x * K + y * Z - z * Y, k * Y - x * Z + y * K + z * X, k * Z + x * Y - y * X + z * K, k * K - x * X - y * Y - z * Z]);
  n.pose = [0, 0, 0];
}
function applyBodyLayers(o, life = null) {
  let v = o.bodyLayers || {},
    n = o.rig.nodes,
    by = Object.fromEntries(n.map((x, i) => [x.name, i])),
    head = n[by.head],
    w = rigMatrices(o.rig),
    forward = mPoint(w[by.head], [0, 0, 1], 0),
    pitch = -Math.asin(clamp(forward[1], -1, 1)) * 180 / Math.PI,
    yaw = Math.atan2(forward[0], forward[2]) * 180 / Math.PI;
  for (let [name, pitch, yaw, roll] of [['neck', (v.lookPitch || 0) * .35, (v.lookYaw || 0) * .35, 0], ['spine-2', v.spineLean || 0, 0, 0], ['l-shoulder', v.armL || 0, 0, 0], ['r-shoulder', v.armR || 0, 0, 0]]) {
    let b = n[by[name]];
    if (b) b.pose = hAdd(b.pose || [0, 0, 0], [pitch, yaw, roll]);
  }
  hLevelHead(o.rig, clamp(pitch, 1, 5) + (v.lookPitch || 0), clamp(yaw, life?.idle ? -9 : -5, life?.idle ? 9 : 5) + (v.lookYaw || 0));
  for (let side of ['l', 'r']) {
    let userGrip = v[side === 'l' ? 'gripL' : 'gripR'] || 0,
      grip = clamp(userGrip + (1 - userGrip) * (life?.grip || 0), 0, 1);
    for (let f = 1; f <= 5; f++) for (let j = 1; j <= 3; j++) {
      let idx = by[side + '-finger-' + f + '-' + j],
        bone = n[idx];
      if (!bone) continue;
      let child = n[by[side + '-finger-' + f + '-' + (j + 1)]],
        dir = child?.matrix.slice(12, 15) || bone.matrix.slice(12, 15),
        axis = hUnit(cross(dir, [side === 'l' ? -1 : 1, 0, 0])),
        angle = grip * (f === 1 ? 25 : [0, 0, 48, 55, 61, 65][f]) * (j === 1 ? .85 : j === 2 ? 1 : .65) * Math.PI / 180 / 2;
      bone.motionRotation = [...axis.map(x => x * Math.sin(angle)), Math.cos(angle)];
      bone.pose = [0, 0, 0];
    }
    let wrist = n[by[side + '-hand']];
    if (wrist && life) {
      let a = life.phase * 2 * Math.PI + (side === 'r' ? Math.PI : 0);
      wrist.pose = hAdd(wrist.pose || [0, 0, 0], [Math.sin(a - .5) * 2.5 * life.moving, 0, Math.cos(a) * 1.5 * life.moving]);
    }
  }
}
// Preserve the recorded stride, knee bend, foot roll and swing timing.
// Only correct ground penetration, using the recorded ankle as the IK target.
function nativeFootContact(o, t, period) {
  const p = humanoidProfile(o),
    r = o.rig,
    b = p.by,
    w = rigMatrices(r);
  for (const side of ['l', 'r']) {
    const hi = b[side + '-upper-leg'],
      ki = b[side + '-knee'],
      ai = b[side + '-ankle'],
      fi = b[side + '-foot-1'];
    const ankle = mPoint(w[ai], [0, 0, 0]),
      toe = mPoint(w[fi], [0, 0, 0]),
      restAnkle = p.points[ai],
      restToe = p.points[fi];
    const heelOffset = Math.max(0, restAnkle[1] - restToe[1]),
      heel = hAdd(ankle, mPoint(w[ai], [0, -heelOffset, -.045], 0));
    const samples = [[toe, restToe[1]], [heel, restToe[1]]];
    let lift = 0;
    for (const [point, clearance] of samples) {
      const world = transform(point, o);
      lift = Math.max(lift, (hGround(o, world) + clearance * o.scale[1] - world[1]) / o.scale[1]);
    }
    if (lift <= .002) continue;
    const old = [hi, ki, ai].map(i => ({
      q: r.nodes[i].motionRotation || [0, 0, 0, 1],
      pose: r.nodes[i].pose.slice()
    }));
    hSolveLeg(o, p, side, hAdd(ankle, [0, Math.min(lift, .07), 0]));
    // Retain the captured ankle rotation, limit correction of the leg to avoid replacing gait.
    for (const [j, i] of [hi, ki, ai].entries()) {
      const node = r.nodes[i],
        q = node.motionRotation || [0, 0, 0, 1],
        prev = old[j].q,
        sign = prev.reduce((sum, x, k) => sum + x * q[k], 0) < 0 ? -1 : 1;
      node.motionRotation = j === 2 ? prev : hUnit(hMix(prev, q.map(x => x * sign), .45));
      node.pose = old[j].pose;
    }
  }
}
function hSample(t) {
  if (!walkMocap) return null;
  let d = walkMocap,
    count = d.count,
    f = (t * d.fps % count + count) % count,
    i = Math.floor(f),
    stride = d.joints.length * 3;
  return Object.fromEntries(d.joints.map((n, j) => [n, [0, 1, 2].map(k => {
    let a = d.packed[i * stride + j * 3 + k],
      b = d.packed[(i + 1) % count * stride + j * 3 + k];
    return (a + (b - a) * (f - i)) / 100;
  })]));
}
function walkPose(o, t, grounded = true, speed = 1.45, dt = 1 / 60, stateKey = o) {
  let r = o.rig,
    p = humanoidProfile(o);
  if (!p) return false;
  let b = p.by,
    n = r.nodes;
  for (let v of n) {
    v.pose = [0, 0, 0];
    v.motionOffset = null;
    v.motionRotation = null;
  }
  let state = locomotionStates.get(stateKey);
  if (!state || t < state.t || t - state.t > .3) {
    state = {
      t,
      phase: 0,
      blend: 0,
      locks: {},
      pelvis: 0
    };
    locomotionStates.set(stateKey, state);
  }
  state.t = t;
  state.blend += ((speed > .05 && grounded ? 1 : 0) - state.blend) * Math.min(1, dt * 9);
  let run = clamp((speed - 1.45) / 2.15, 0, 1);
  state.run = (state.run || 0) + (run - (state.run || 0)) * Math.min(1, dt * 7);
  run = state.run;
  let period = 1.1167 - .34 * run;
  state.phase += dt * clamp(speed / 1.45, 0, 1.35) * (1 + .25 * run);
  let cycle = state.phase / period % 1,
    clip = hSample(state.phase),
    blend = state.blend,
    ang = cycle * Math.PI * 2;
  n[b['spine-2']].pose = clip ? clip.Spine.map(v => clamp(v * .38 * blend, -8, 8)) : [0, Math.sin(ang) * 2 * blend, 0];
  n[b.head].pose = clip ? clip.Head.map(v => clamp(v * .22 * blend, -7, 7)) : [0, 0, 0];
  // Retarget arm directions from a relaxed A pose, not raw T-pose Euler angles.
  for (let [side, src, sign] of [['l', 'Left', 1], ['r', 'Right', -1]]) {
    let phase = (cycle + (side === 'r' ? .5 : 0)) % 1,
      a = phase * 2 * Math.PI,
      si = b[side + '-shoulder'],
      ei = b[side + '-elbow'],
      wi = b[side + '-hand'],
      w = rigMatrices(r),
      shoulder = mPoint(w[si], [0, 0, 0]),
      upper = Math.hypot(...V(p.points[ei], p.points[si])),
      fore = Math.hypot(...V(p.points[wi], p.points[ei])),
      swing = clip ? clamp((clip[src + 'Arm'][0] + (side === 'l' ? 8 : -8)) * .45, -24, 24) * Math.PI / 180 : Math.cos(a) * .28,
      clearance = .10 + Math.max(0, o.human?.build || 0) * .04;
    let elbow = hAdd(shoulder, hScale(hUnit([sign * clearance, -.96, Math.sin(swing) * blend]), upper));
    hAim(r, si, ei, elbow);
    let actual = mPoint(rigMatrices(r)[ei], [0, 0, 0]),
      flex = clip ? clamp(Math.abs(clip[src + 'ForeArm'][0]) * .8 + 20, 20, 65) * Math.PI / 180 : .22;
    hAim(r, ei, wi, hAdd(actual, hScale(hUnit([sign * .055, -Math.cos(flex), Math.sin(flex) + Math.sin(swing) * .45 * blend]), fore)));
  }
  let detailedIK = studio || o.id === -1 || Math.hypot(...V(o.pos, eye)) < 18;
  let targets = [];
  for (let side of ['l', 'r']) {
    let phase = (cycle + (side === 'r' ? .5 : 0)) % 1,
      ai = b[side + '-ankle'],
      rest = p.points[ai],
      stance = phase < .60,
      q = stance ? phase / .60 : (phase - .60) / .40,
      stride = clamp(speed * period * .60 / 2, .015, .62) / o.scale[2],
      swing = q * q * (3 - 2 * q),
      z = rest[2] + (stance ? stride * (1 - 2 * q) : stride * (-1 + 2 * swing)) * blend,
      lift = stance ? 0 : (.16 + .12 * run) * Math.sin(Math.PI * q) * blend,
      roll = (stance ? q < .18 ? .23 * (1 - q / .18) : q > .7 ? -.37 * (q - .7) / .3 : 0 : -.37 * Math.cos(Math.PI * q)) * blend;
    let desired = transform([rest[0], 0, z], o),
      lock = state.locks[side];
    if (stance && grounded && !studio && humanFootIK) {
      if (!lock || !lock.stance || Math.hypot(lock.p[0] - desired[0], lock.p[2] - desired[2]) > .65) {
        lock = {
          stance: true,
          p: desired.slice()
        };
        state.locks[side] = lock;
      }
      desired = lock.p.slice();
    } else state.locks[side] = {
      stance: false,
      p: desired.slice()
    };
    let ground = hGround(o, desired),
      target = hLocal(o, [desired[0], ground + (rest[1] + lift + Math.max(0, -Math.sin(roll)) * .10) * o.scale[1], desired[2]]);
    if (!grounded || !humanFootIK || !detailedIK) {
      let phaseAngle = phase * Math.PI * 2;
      n[b[side + '-upper-leg']].pose = [clip ? clamp(-clip[(side === 'l' ? 'Left' : 'Right') + 'UpLeg'][0], -40, 40) * blend : Math.cos(phaseAngle) * 23 * blend, 0, 0];
      n[b[side + '-knee']].pose = [clip ? clamp(-clip[(side === 'l' ? 'Left' : 'Right') + 'Leg'][0], 0, 65) * blend : Math.max(0, -Math.sin(phaseAngle)) * 40 * blend, 0, 0];
      continue;
    }
    targets.push({
      side,
      target,
      roll,
      stance
    });
  }
  if (fullWalk && o.human && grounded && blend > .001) {
    let native = nativeWalkFrames(o);
    if (native) {
      let f = state.phase % native.duration * native.fps,
        i = Math.floor(f),
        a = native.frames[i],
        c = native.frames[Math.min(i + 1, native.frames.length - 1)];
      for (let side of ['l', 'r']) for (let role of ['shoulder', 'elbow']) {
        let idx = b[side + '-' + role],
          node = n[idx],
          qa = a[idx].q,
          qb = c[idx].q,
          sign = qa.reduce((s, v, k) => s + v * qb[k], 0) < 0 ? -1 : 1,
          recorded = hUnit(hMix(qa, qb.map(v => v * sign), f - i)),
          current = node.motionRotation || [0, 0, 0, 1],
          sgn = current.reduce((s, v, k) => s + v * recorded[k], 0) < 0 ? -1 : 1;
        node.motionRotation = hUnit(hMix(current, recorded.map(v => v * sgn), .75 * blend));
        node.pose = [0, 0, 0];
      }
    }
  }
  if (targets.length) {
    let desired = (-.045 - .018 * Math.cos(ang * 2)) * blend;
    for (let {
      side,
      target
    } of targets) {
      let h = p.points[b[side + '-upper-leg']],
        k = p.points[b[side + '-knee']],
        a = p.points[b[side + '-ankle']],
        reach = Math.hypot(...V(k, h)) + Math.hypot(...V(a, k)) - .01,
        dx = target[0] - h[0],
        dz = target[2] - h[2],
        vertical = Math.sqrt(Math.max(.04, reach * reach - dx * dx - dz * dz));
      desired = Math.min(desired, target[1] + vertical - h[1]);
    }
    state.pelvis += (clamp(desired, -.18, .10) - state.pelvis) * Math.min(1, dt * 12);
    n[b.pelvis].motionOffset = [.035 * Math.sin(ang) * blend, state.pelvis, .012 * Math.cos(ang * 2) * blend];
    for (let {
      side,
      target,
      roll
    } of targets) hSolveLeg(o, p, side, target, roll);
  }
  n[b.head].pose[0] += 2 * blend;
  n[b['spine-2']].pose[0] += 8 * run * blend;
  applyBodyLayers(o);
  return true;
}
function bendTest(o, t) {
  let p = humanoidProfile(o);
  if (!p) return;
  let r = o.rig,
    b = p.by;
  for (let n of r.nodes) {
    n.pose = [0, 0, 0];
    n.motionRotation = null;
    n.motionOffset = null;
  }
  let flex = (1 - Math.cos(t * Math.PI)) / 2;
  for (let side of ['l', 'r']) {
    let sign = side === 'l' ? 1 : -1,
      si = b[side + '-shoulder'],
      ei = b[side + '-elbow'],
      wi = b[side + '-hand'],
      hi = b[side + '-upper-leg'],
      ki = b[side + '-knee'],
      ai = b[side + '-ankle'];
    let w = rigMatrices(r),
      s = mPoint(w[si], [0, 0, 0]),
      upper = Math.hypot(...V(p.points[ei], p.points[si])),
      fore = Math.hypot(...V(p.points[wi], p.points[ei]));
    hAim(r, si, ei, hAdd(s, hScale(hUnit([sign * .38, -1, 0]), upper)));
    let elbow = mPoint(rigMatrices(r)[ei], [0, 0, 0]),
      a = flex * 1.7;
    hAim(r, ei, wi, hAdd(elbow, hScale(hUnit([sign * .12, -Math.cos(a), Math.sin(a)]), fore)));
    let rest = p.points[ai];
    hSolveLeg(o, p, side, hAdd(rest, [0, .22 * flex, -.18 * flex]));
  }
}
