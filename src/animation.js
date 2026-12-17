'use strict';

// Full BVH forward kinematics, direction retargeting and native Babylon clip playback.
let fullWalk = null,
  nativeClipCache = new WeakMap();
async function loadFullWalk() {
  try {
    let r = await fetch('assets/walk-full.json');
    if (!r.ok) throw Error('Full clip unavailable');
    let d = await r.json();
    if (d.format !== 'forge-bvh-1' || d.nodes.length !== 38 || d.frames.length < 260 || d.frames.some(f => f.length !== 96 || !f.every(Number.isFinite))) throw Error('Invalid clip');
    fullWalk = d;
    invalidate();
  } catch (e) {
    console.warn('Native walk unavailable', e);
  }
}
loadFullWalk();
function bvhWorld(d, frame) {
  let matrices = [];
  for (let n of d.nodes) {
    let t = n.offset.slice(),
      q = mIdentity();
    for (let k = 0; k < n.channels.length; k++) {
      let c = n.channels[k],
        axis = 'XYZ'.indexOf(c[0]),
        v = frame[n.start + k];
      if (c.endsWith('position')) t[axis] += v;else {
        let r = [0, 0, 0, Math.cos(v * Math.PI / 360)];
        r[axis] = Math.sin(v * Math.PI / 360);
        q = mMul(q, mTRS({
          rotation: r
        }));
      }
    }
    let m = mMul(mTRS({
      translation: t
    }), q);
    matrices.push(n.parent < 0 ? m : mMul(matrices[n.parent], m));
  }
  return matrices;
}
const extraNativeClips = {},
  extraNativeCaches = {
    run: new WeakMap(),
    idle: new WeakMap()
  };
let previewSpeed = 0;
const previewBlendStates = new WeakMap();
async function loadExtraNative(kind) {
  try {
    let response = await fetch('assets/' + kind + '-full.json');
    if (!response.ok) throw Error('Clip unavailable');
    let d = await response.json();
    if (d.format !== 'forge-bvh-1' || d.nodes.length !== 38 || d.frames.some(f => f.length !== 96 || !f.every(Number.isFinite)) || !d.loop || d.loop.first < d.loop.overlap || d.loop.first + d.loop.count + d.loop.overlap >= d.frames.length) throw Error('Invalid clip');
    extraNativeClips[kind] = d;
    invalidate();
  } catch (e) {
    console.warn('Native ' + kind + ' unavailable', e);
  }
}
loadExtraNative('run');
loadExtraNative('idle');
// Recover the complete anatomical orientation, including axial twist.
function hQuatMul(a, b) {
  let [x, y, z, w] = a,
    [X, Y, Z, W] = b;
  return hUnit([w * X + x * W + y * Z - z * Y, w * Y - x * Z + y * W + z * X, w * Z + x * Y - y * X + z * W, w * W - x * X - y * Y - z * Z]);
}
function hQuatBasis(x, y, z) {
  let q = hFromTo([0, 1, 0], hUnit(y)),
    forward = mPoint(mTRS({
      rotation: q
    }), [0, 0, 1], 0);
  return hQuatMul(hFromTo(forward, hUnit(z)), q);
}
function hWorldOrientation(r, i, q) {
  let n = r.nodes[i],
    world = rigMatrices(r),
    parent = n.parent < 0 ? mIdentity() : world[n.parent],
    base = mMul(parent, n.matrix),
    m = mTRS({
      rotation: q
    });
  n.motionRotation = hQuatBasis(...[[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(v => hInvDir(base, mPoint(m, v, 0))));
  n.pose = [0, 0, 0];
}
function nativeWalkFrames(o, kind = 'walk') {
  let d = kind === 'walk' ? fullWalk : extraNativeClips[kind],
    cache = kind === 'walk' ? nativeClipCache : extraNativeCaches[kind];
  if (!d || !cache || !o.human) return null;
  let cached = cache.get(o.rig.inverse);
  if (cached) return cached;
  let p = humanoidProfile(o);
  if (!p) return null;
  let source = Object.fromEntries(d.nodes.map((n, i) => [n.name, i])),
    r = {
      ...o.rig,
      nodes: o.rig.nodes.map(n => ({
        ...n,
        pose: [0, 0, 0],
        motionRotation: null,
        motionOffset: null
      }))
    },
    frames = [],
    {
      first,
      count,
      overlap
    } = d.loop || {
      first: 102,
      count: 134,
      overlap: 12
    };
  let base = bvhWorld(d, d.reference),
    refHip = mPoint(base[source.Hips], [0, 0, 0]),
    height = Math.hypot(...V(p.points[p.by.head], p.points[p.by.pelvis])),
    sourceHeight = Math.hypot(...V(mPoint(base[source.Head], [0, 0, 0]), refHip)),
    scale = height / sourceHeight;
  let rootYs = d.frames.slice(first, first + count).map(f => f[1]),
    avgY = rootYs.reduce((a, b) => a + b, 0) / rootYs.length;
  let headings = d.frames.slice(first, first + count).filter((_, i) => i % 4 === 0).map(f => {
      let root = bvhWorld(d, f)[source.Hips];
      return Math.atan2(root[8], root[10]);
    }),
    neutralHeading = Math.atan2(headings.reduce((a, x) => a + Math.sin(x), 0), headings.reduce((a, x) => a + Math.cos(x), 0));
  function poseAt(index) {
    let f = d.frames[index],
      w = bvhWorld(d, f),
      pos = k => mPoint(w[source[k]], [0, 0, 0]);
    let root = w[source.Hips],
      heading = neutralHeading,
      cs = Math.cos(heading),
      sn = Math.sin(heading),
      unhead = v => [cs * v[0] - sn * v[2], v[1], sn * v[0] + cs * v[2]],
      dir = (a, b) => unhead(V(pos(b), pos(a)));
    for (let n of r.nodes) {
      n.pose = [0, 0, 0];
      n.motionOffset = null;
      n.motionRotation = null;
    }
    r.nodes[p.by.pelvis].motionOffset = [0, (f[1] - avgY) * scale - .035, 0];
    // Absolute captured orientations relative to the source calibration pose.
    // A single heading for the whole loop retains real pelvic/shoulder counter-rotation.
    const orientation = name => {
      let m = w[source[name]],
        ref = base[source[name]];
      return hQuatBasis(...[[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(v => unhead(mPoint(m, hInvDir(ref, v), 0))));
    };
    const pelvisQ = orientation('Hips'),
      lumbarQ = orientation('LowerBack'),
      midQ = orientation('Spine'),
      chestQ = orientation('Spine1');
    const blendQ = (a, b, u) => mixNativePose([{
      q: a,
      t: [0, 0, 0]
    }], [{
      q: b,
      t: [0, 0, 0]
    }], u)[0].q;
    for (let [name, q] of [['pelvis', pelvisQ], ['spine-4', blendQ(pelvisQ, lumbarQ, .5)], ['spine-3', lumbarQ], ['spine-2', midQ], ['spine-1', chestQ], ['neck', orientation('Neck1')]]) hWorldOrientation(r, p.by[name], q);
    // The CMU walking trial has zero clavicle rotation channels. Infer small
    // scapular excursions from the recorded humerus direction in chest space.
    // Retain actual clavicle offsets where another capture provides them.
    for (let side of ['l', 'r']) {
      let z = side === 'l' ? 'Left' : 'Right',
        sign = side === 'l' ? 1 : -1,
        chest = w[source.Spine1],
        refChest = base[source.Spine1],
        local = hInvDir(chest, V(pos(z + 'Arm'), pos('Spine1'))),
        refLocal = hInvDir(refChest, V(mPoint(base[source[z + 'Arm']], [0, 0, 0]), mPoint(refChest, [0, 0, 0]))),
        delta = hScale(V(local, refLocal), scale),
        arm = hUnit(hInvDir(chest, V(pos(z + 'ForeArm'), pos(z + 'Arm')))),
        // Shoulder protraction follows the arm swing; elevation follows lateral arm lift.
        inferred = [sign * .003 * Math.abs(arm[2]), .009 * clamp(sign * arm[0], 0, 1), .014 * arm[2]],
        n = r.nodes[p.by[side + '-shoulder']];
      n.motionOffset = hAdd(delta, inferred).map(v => clamp(v, -.035, .035));
    }
    for (let [a, b, c, e] of [...['l', 'r'].flatMap(side => {
      let z = side === 'l' ? 'Left' : 'Right';
      return [['shoulder', 'elbow', 'Arm', 'ForeArm'], ['elbow', 'hand', 'ForeArm', 'Hand'], ['upper-leg', 'knee', 'UpLeg', 'Leg'], ['knee', 'ankle', 'Leg', 'Foot'], ['ankle', 'foot-1', 'Foot', 'ToeBase']].map(([a, b, c, e]) => [side + '-' + a, side + '-' + b, z + c, z + e]);
    })]) {
      let ai = p.by[a],
        bi = p.by[b];
      if (r.nodes[bi].parent !== ai) continue;
      let world = rigMatrices(r),
        origin = mPoint(world[ai], [0, 0, 0]);
      hAim(r, ai, bi, hAdd(origin, dir(c, e)));
    }
    let headForward = mPoint(mTRS({
      rotation: orientation('Head')
    }), [0, 0, 1], 0);
    hLevelHead(r, clamp(-Math.asin(clamp(headForward[1], -1, 1)) * 180 / Math.PI, 1, 5), clamp(Math.atan2(headForward[0], headForward[2]) * 180 / Math.PI, kind === 'idle' ? -9 : -5, kind === 'idle' ? 9 : 5));
    return r.nodes.map(n => ({
      q: n.motionRotation || [0, 0, 0, 1],
      t: n.motionOffset || [0, 0, 0]
    }));
  }
  for (let j = 0; j < count; j += 2) {
    let seam = j < overlap ? j : j >= count - overlap ? j - count : null;
    if (seam === null) {
      frames.push(poseAt(first + j));
      continue;
    }
    let a = poseAt(first + count + seam),
      b = poseAt(first + seam),
      u = (seam + overlap) / (2 * overlap),
      w = u * u * (3 - 2 * u);
    frames.push(a.map((v, i) => {
      let q = b[i].q,
        sign = v.q.reduce((sum, x, k) => sum + x * q[k], 0) < 0 ? -1 : 1;
      return {
        q: hUnit(hMix(v.q, q.map(x => x * sign), w)),
        t: hMix(v.t, b[i].t, w)
      };
    }));
  }
  if (kind === 'idle') for (let frame of frames) {
    /* Stable standing base: keep the captured torso's relative motion, but remove the moving lower-body tracks and crouch offset. */let root = frame[p.by.pelvis],
      pelvisQ = root.q;
    let lumbar = frame[p.by['spine-4']];
    lumbar.q = hQuatMul(pelvisQ, lumbar.q);
    root.q = [0, 0, 0, 1];
    root.t = [0, 0, 0];
    for (let side of ['l', 'r']) for (let name of ['upper-leg', 'knee', 'ankle', 'foot-1']) frame[p.by[side + '-' + name]] = {
      q: [0, 0, 0, 1],
      t: [0, 0, 0]
    };
  }
  frames.push(frames[0]);
  cached = {
    frames,
    fps: 60,
    duration: count / 120
  };
  cache.set(o.rig.inverse, cached);
  return cached;
}
function mixNativePose(a, b, u) {
  return a.map((v, j) => {
    let q = b[j].q,
      sign = v.q.reduce((sum, x, k) => sum + x * q[k], 0) < 0 ? -1 : 1;
    return {
      q: hUnit(hMix(v.q, q.map(x => x * sign), u)),
      t: hMix(v.t, b[j].t, u)
    };
  });
}
function sampleNative(clip, t) {
  let f = (t % clip.duration + clip.duration) % clip.duration * clip.fps,
    i = Math.min(clip.frames.length - 2, Math.floor(f));
  return mixNativePose(clip.frames[i], clip.frames[i + 1], f - i);
}
function applyNativePose(o, pose, t, period, life = {
  idle: 0,
  moving: 1,
  run: 0,
  time: t,
  phase: t / period
}) {
  for (let j = 0; j < o.rig.nodes.length; j++) {
    let n = o.rig.nodes[j];
    n.pose = [0, 0, 0];
    n.motionRotation = pose[j].q.slice();
    n.motionOffset = pose[j].t.slice();
  } /* At rest the idle clip has a planted standing base; never run gait correction on stationary legs. */
  if (humanFootIK && life.moving > .001) nativeFootContact(o, t, period);
  applyBodyLayers(o, {
    ...life,
    grip: clamp(.16 + .09 * life.moving + .30 * life.run + .025 * Math.sin(life.time * 2.1), 0, 1)
  });
  return true;
}
function nativePreviewPose(o, t, kind = 'walk') {
  o.captureFacePreview = {};
  let clip = nativeWalkFrames(o, kind);
  if (!clip) return false;
  return applyNativePose(o, sampleNative(clip, t), t, clip.duration, {
    idle: kind === 'idle' ? 1 : 0,
    moving: kind === 'idle' ? 0 : 1,
    run: kind === 'run' ? 1 : 0,
    time: t,
    phase: t / clip.duration
  });
}
// Reference-inspired contrapposto, distinct from the neutral recorded idle.
const relaxedIdleCache = new WeakMap();
function relaxedIdleFrames(o) {
  let cached = relaxedIdleCache.get(o.rig.inverse);
  if (cached) return cached;
  let clip = nativeWalkFrames(o, 'idle'),
    p = humanoidProfile(o);
  if (!clip || !p) return null;
  let b = p.by,
    h = o.human.height,
    r = {
      ...o.rig,
      nodes: o.rig.nodes.map(n => ({
        ...n,
        pose: [0, 0, 0],
        motionRotation: null,
        motionOffset: null
      }))
    };
  // Weight over the right leg, left foot angled outward. Solve a fixed lower body once.
  let q = [0, 0, Math.sin(3 * Math.PI / 180), Math.cos(3 * Math.PI / 180)];
  r.nodes[b.pelvis].motionRotation = q;
  r.nodes[b.pelvis].motionOffset = [-.065 * h, -.018 * h, 0];
  let dummy = {
    ...o,
    rig: r
  };
  for (let side of ['l', 'r']) {
    let ai = b[side + '-ankle'],
      target = p.points[ai].slice();
    target[0] += (side === 'l' ? .075 : .075) * h;
    target[2] += (side === 'l' ? .035 : 0) * h;
    hSolveLeg(dummy, p, side, target);
    let yaw = (side === 'l' ? 18 : -4) * Math.PI / 360;
    hWorldOrientation(r, ai, [0, Math.sin(yaw), 0, Math.cos(yaw)]);
  }
  let lower = r.nodes.map(n => ({
    q: n.motionRotation || [0, 0, 0, 1],
    t: n.motionOffset || [0, 0, 0]
  }));
  let frames = clip.frames.slice(0, -1).map((f, i) => {
    for (let j = 0; j < r.nodes.length; j++) {
      let n = r.nodes[j];
      n.pose = [0, 0, 0];
      n.motionRotation = f[j].q.slice();
      n.motionOffset = f[j].t.slice();
    }
    for (let name of ['pelvis', ...['l', 'r'].flatMap(side => ['upper-leg', 'knee', 'ankle', 'foot-1'].map(k => side + '-' + k))]) {
      let j = b[name];
      r.nodes[j].motionRotation = lower[j].q.slice();
      r.nodes[j].motionOffset = lower[j].t.slice();
    }
    // Keep subtle recorded torso motion, counterbalance the hips, and fold forearms.
    let lumbar = r.nodes[b['spine-4']];
    lumbar.motionRotation = hQuatMul([0, 0, -Math.sin(4 * Math.PI / 180), Math.cos(4 * Math.PI / 180)], mixNativePose([{
      q: [0, 0, 0, 1],
      t: [0, 0, 0]
    }], [f[b['spine-4']]], .35)[0].q);
    let chest = mPoint(rigMatrices(r)[b['spine-1']], [0, 0, 0]);
    for (let side of ['l', 'r']) {
      let sign = side === 'l' ? 1 : -1,
        si = b[side + '-shoulder'],
        ei = b[side + '-elbow'],
        wi = b[side + '-hand'],
        shoulder = mPoint(rigMatrices(r)[si], [0, 0, 0]);
      let elbow = hAdd(shoulder, [sign * .025 * h, -.24 * h, .13 * h]);
      hAim(r, si, ei, elbow);
      let wrist = hAdd(chest, [-sign * .145 * h, (side === 'l' ? -.035 : -.085) * h, .205 * h]);
      hAim(r, ei, wi, wrist);
    }
    hLevelHead(r, 2, Math.sin(i / clip.frames.length * 2 * Math.PI) * 1.5);
    return r.nodes.map(n => ({
      q: n.motionRotation || [0, 0, 0, 1],
      t: n.motionOffset || [0, 0, 0]
    }));
  });
  frames.push(frames[0]);
  cached = {
    ...clip,
    frames
  };
  relaxedIdleCache.set(o.rig.inverse, cached);
  return cached;
}
function nativeBlendPreview(o, t, dt, speed = previewSpeed, stateKey = o) {
  o.captureFacePreview = {};
  const idle = relaxedIdleFrames(o),
    walk = nativeWalkFrames(o),
    run = nativeWalkFrames(o, 'run');
  if (!idle || !walk || !run) return false;
  let state = previewBlendStates.get(stateKey);
  if (!state || t < state.t || t - state.t > .3) {
    state = {
      t,
      speed: 0,
      phase: 0,
      idleTime: 0
    };
    previewBlendStates.set(stateKey, state);
  }
  state.t = t;
  state.speed += (clamp(speed, 0, 3.6) - state.speed) * (1 - Math.exp(-dt * 5));
  if (speed < .001 && state.speed < .015) state.speed = 0;
  let iw = clamp(state.speed / 1.45, 0, 1),
    wr = clamp((state.speed - 1.45) / 2.15, 0, 1),
    period = walk.duration + (run.duration - walk.duration) * wr;
  state.phase = (state.phase + dt * iw / period) % 1;
  state.idleTime += dt;
  let a = sampleNative(idle, state.idleTime),
    b = sampleNative(walk, state.phase * walk.duration),
    c = sampleNative(run, state.phase * run.duration),
    pose = mixNativePose(mixNativePose(a, b, iw), c, wr);
  return applyNativePose(o, pose, state.phase * period, period, {
    idle: 1 - iw,
    moving: iw,
    run: wr,
    time: state.idleTime,
    phase: state.phase
  });
}
