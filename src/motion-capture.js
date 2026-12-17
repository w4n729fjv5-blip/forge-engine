'use strict';

/* Motion Capture Studio — local video analysis, canonical skeletal tracks, and editable interpretation.
   Facial coefficients are retained for a future expression rig; never pretend to animate unsupported morphs. */
const captureFps = 24,
  captureMaxFrames = 480,
  captureStyles = ['Natural', 'Creature', 'Heavy', 'Agile'];
let captureJob = null,
  captureModels = null;
function validateCapture(c) {
  if (!c || c.format !== 'forge-capture-1' || !Array.isArray(c.frames) || c.frames.length < 2 || c.frames.length > captureMaxFrames || c.fps !== captureFps) throw Error('Invalid capture clip');
  const finiteVec = (v, n) => Array.isArray(v) && v.length === n && v.every(x => Number.isFinite(x) && Math.abs(x) <= 10);
  return {
    format: 'forge-capture-1',
    name: String(c.name || 'Captured motion').slice(0, 80),
    fps: captureFps,
    style: captureStyles.includes(c.style) ? c.style : 'Natural',
    strength: clamp(Number.isFinite(c.strength) ? c.strength : 1, 0, 1.5),
    smoothing: clamp(Number.isFinite(c.smoothing) ? c.smoothing : .35, 0, .9),
    loop: c.loop !== false,
    autoLoop: c.autoLoop !== false,
    feet: ['Free', 'Planted'].includes(c.feet) ? c.feet : 'Free',
    frames: c.frames.map(f => {
      if (!f || !Array.isArray(f.body) || f.body.length !== 33 || !f.body.every(v => finiteVec(v, 4) && v[3] >= 0 && v[3] <= 1)) throw Error('Invalid body landmarks');
      let face = {};
      for (let [k, v] of Object.entries(f.face || {}).slice(0, 52)) if (/^[a-zA-Z0-9_]{1,48}$/.test(k) && Number.isFinite(v)) face[k] = clamp(v, 0, 1);
      let hands = {};
      for (let side of ['l', 'r']) if (Array.isArray(f.hands?.[side]) && f.hands[side].length === 21 && f.hands[side].every(v => finiteVec(v, 3))) hands[side] = clone(f.hands[side]);
      return {
        body: f.body.map(v => v.slice()),
        face,
        hands
      };
    })
  };
}
function cancelCapture() {
  if (captureJob) {
    captureJob.cancelled = true;
    captureJob = null;
  }
}
async function loadCaptureModels(withFace) {
  const root = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
  if (!captureModels) {
    const m = await import(root + '/vision_bundle.mjs'),
      wasm = await m.FilesetResolver.forVisionTasks(root + '/wasm');
    captureModels = {
      m,
      wasm
    };
  }
  const {
    m,
    wasm
  } = captureModels;
  // Each recording gets fresh VIDEO-mode trackers and monotonic timestamps.
  let pose = await m.PoseLandmarker.createFromOptions(wasm, {
    baseOptions: {
      modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
      delegate: 'CPU'
    },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: .5,
    minPosePresenceConfidence: .5,
    minTrackingConfidence: .5
  });
  let face = null,
    hand = null;
  try {
    hand = await m.HandLandmarker.createFromOptions(wasm, {
      baseOptions: {
        modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
        delegate: 'CPU'
      },
      runningMode: 'VIDEO',
      numHands: 2
    });
    if (withFace) face = await m.FaceLandmarker.createFromOptions(wasm, {
      baseOptions: {
        modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
        delegate: 'CPU'
      },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true
    });
    return {
      pose,
      face,
      hand
    };
  } catch (e) {
    pose.close();
    hand?.close();
    face?.close();
    throw e;
  }
}
function captureEvent(el, event, action, timeout = 15000) {
  return new Promise((resolve, reject) => {
    let timer;
    const done = err => {
      clearTimeout(timer);
      el.removeEventListener(event, ok);
      el.removeEventListener('error', bad);
      err ? reject(err) : resolve();
    };
    const ok = () => done(),
      bad = () => done(Error('Video cannot be decoded'));
    el.addEventListener(event, ok, {
      once: true
    });
    el.addEventListener('error', bad, {
      once: true
    });
    timer = setTimeout(() => done(Error('Video decoding timed out')), timeout);
    try {
      action();
    } catch (e) {
      done(e);
    }
  });
}
async function analyzeCapture(file, o, withFace, onProgress) {
  if (captureJob) throw Error('A capture is already running');
  if (!file || file.size > 100 * 1024 * 1024) throw Error('Choose a video under 100 MB');
  let job = {
    cancelled: false
  };
  captureJob = job;
  let url = URL.createObjectURL(file),
    video = document.createElement('video'),
    models = null;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    onProgress('Loading video…');
    await captureEvent(video, 'loadeddata', () => {
      video.src = url;
      video.load();
    });
    if (!Number.isFinite(video.duration) || video.duration < .15 || video.duration > 20) throw Error('Use a video between 0.15 and 20 seconds');
    if (job.cancelled) return;
    onProgress('Loading local tracking models…');
    models = await loadCaptureModels(withFace);
    let frames = [],
      missing = 0,
      prev = null,
      count = Math.min(captureMaxFrames, Math.floor(video.duration * captureFps));
    for (let i = 0; i < count; i++) {
      if (job.cancelled || !studio || !objs.includes(o)) return;
      let t = i / captureFps;
      if (Math.abs(video.currentTime - t) > .001) await captureEvent(video, 'seeked', () => video.currentTime = t);
      const p = models.pose.detectForVideo(video, i * 1000 / captureFps),
        land = p.worldLandmarks?.[0];
      let body = land?.length === 33 ? land.map(v => [v.x, -v.y, -v.z, clamp(v.visibility ?? 1, 0, 1)]) : null;
      if (!body || !body.every(v => v.every(Number.isFinite)) || [11, 12, 23, 24].some(k => body[k][3] < .4)) {
        missing++;
        body = prev ? prev.map(v => v.slice()) : null;
      }
      let face = {};
      if (models.face) {
        let f = models.face.detectForVideo(video, i * 1000 / captureFps);
        for (let v of f.faceBlendshapes?.[0]?.categories || []) face[v.categoryName] = v.score;
        if (!Object.keys(face).length && frames.length && Object.keys(frames.at(-1).face).length) face = {
          ...frames.at(-1).face
        };
      }
      let hands = {},
        hr = models.hand.detectForVideo(video, i * 1000 / captureFps);
      for (let j = 0; j < (hr.worldLandmarks || []).length; j++) {
        let label = hr.handedness?.[j]?.[0]?.categoryName,
          side = label === 'Left' ? 'l' : label === 'Right' ? 'r' : null;
        let wrist = hr.landmarks?.[j]?.[0],
          pose2 = p.landmarks?.[0];
        if (wrist && pose2) {
          let dist = k => Math.hypot(wrist.x - pose2[k].x, wrist.y - pose2[k].y);
          if (Math.min(dist(15), dist(16)) < .15) side = dist(15) < dist(16) ? 'l' : 'r';
        }
        if (side) hands[side] = hr.worldLandmarks[j].map(v => [v.x, -v.y, -v.z]);
      }
      frames.push({
        body,
        face,
        hands
      });
      if (body) prev = body;
      onProgress('Analyzing ' + (i + 1) + ' / ' + count + ' frames');
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (job.cancelled) return;
    let first = frames.find(f => f.body);
    if (!first || missing > count * .35) throw Error('Body tracking was unreliable. Keep the whole body visible and use good lighting.');
    for (let f of frames) if (!f.body) f.body = first.body.map(v => v.slice());
    o.captureClip = validateCapture({
      format: 'forge-capture-1',
      name: file.name.replace(/\\.[^.]+$/, ''),
      fps: captureFps,
      style: 'Natural',
      strength: 1,
      smoothing: .35,
      loop: true,
      frames
    });
    humanClip = 'Captured animation';
    humanIdleTime = 0;
    humanIdle = false;
    capturePreview(o, 0);
    invalidate();
    captureJob = null;
    onProgress('Capture ready · ' + frames.length + ' frames · ' + missing + ' low-confidence frames held');
    if (humanTab === 'Motion Capture') renderUI();
  } finally {
    models?.pose.close();
    models?.face?.close();
    models?.hand?.close();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
    if (captureJob === job) captureJob = null;
  }
}
// Choose a repeat interval by matching both pose and motion direction.
// Left and right limbs are compared independently to avoid half-stride flips.
const captureLoopCache = new WeakMap();
function captureLoop(c) {
  let n = c.frames.length,
    fallback = {
      start: 0,
      end: n - 1,
      seam: Math.min(4, Math.floor((n - 1) / 4)),
      matched: false
    };
  if (!c.loop || c.autoLoop === false || n < 18) return fallback;
  if (captureLoopCache.has(c)) return captureLoopCache.get(c);
  const ids = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32],
    f = c.frames;
  let features = f.map(frame => {
    let p = frame.body,
      center = hMix(p[23], p[24], .5),
      size = Math.max(.15, Math.hypot(...V(p[11].slice(0, 3), p[23].slice(0, 3))));
    return ids.flatMap(k => p[k].slice(0, 3).map((x, i) => (x - center[i]) / size));
  });
  const dist = (a, b) => a.reduce((v, x, k) => v + (x - b[k]) ** 2 * (k >= 30 ? 2 : 1), 0) / a.length;
  let best = null,
    base = Infinity,
    motion = 0;
  for (let i = 1; i < n; i++) motion += dist(features[i], features[i - 1]);
  motion /= n - 1;
  // Ignore nearly static clips, and prefer using as much of the performance as possible.
  if (motion > 1e-7) for (let a = 1; a < Math.min(n - 12, Math.ceil(n * .35)); a++) for (let b = Math.max(a + 12, Math.floor(n * .45)); b < n - 1; b++) {
    let pose = dist(features[a], features[b]),
      va = features[a + 1].map((x, k) => x - features[a - 1][k]),
      vb = features[b + 1].map((x, k) => x - features[b - 1][k]),
      velocity = dist(va, vb);
    let score = pose + 1.5 * velocity + .002 * (1 - (b - a) / (n - 1));
    if (score < base) {
      base = score;
      best = {
        start: a,
        end: b,
        seam: Math.min(5, Math.floor((b - a) / 5)),
        matched: pose < .025 && velocity < .025
      };
    }
  }
  let result = best?.matched ? best : fallback;
  captureLoopCache.set(c, result);
  return result;
}
function captureDuration(c) {
  let l = captureLoop(c);
  return (l.end - l.start) / c.fps;
}
function capturePosition(o, t) {
  let c = o.captureClip;
  if (!c) return 0;
  let d = captureDuration(c);
  return c.loop ? (t % d + d) % d : clamp(t, 0, d);
}
function captureTracks(c, t) {
  let l = captureLoop(c),
    d = (l.end - l.start) / c.fps,
    f = (c.loop ? (t % d + d) % d : clamp(t, 0, d)) * c.fps + l.start;
  let i = Math.min(l.end - 1, Math.floor(f)),
    u = f - i;
  const sample = k => {
    let a = c.frames[Math.max(l.start, k - 1)].body,
      b = c.frames[k].body,
      e = c.frames[Math.min(l.end, k + 1)].body;
    return b.map((v, j) => v.map((x, n) => n === 3 ? x : x * (1 - c.smoothing) + c.smoothing * (a[j][n] + e[j][n]) / 2));
  };
  let body = sample(i).map((v, j) => hMix(v, sample(i + 1)[j], u)),
    a = c.frames[i],
    b = c.frames[i + 1],
    face = blendFace(a.face, b.face, u),
    hands = {};
  for (let side of ['l', 'r']) {
    let h = a.hands?.[side],
      j = b.hands?.[side];
    if (h || j) {
      h = h || j;
      j = j || h;
      hands[side] = h.map((v, k) => hMix(v, j[k], u));
    }
  }
  // Crossfade every captured channel across the same boundary, including fingers and face.
  let remaining = l.end - f;
  if (c.loop && l.seam > 0 && remaining < l.seam) {
    let w = 1 - remaining / l.seam;
    w = w * w * (3 - 2 * w);
    let first = c.frames[l.start],
      s = sample(l.start);
    body = body.map((v, j) => hMix(v, s[j], w));
    face = blendFace(face, first.face, w);
    for (let side of ['l', 'r']) {
      let h = hands[side],
        j = first.hands?.[side];
      if (h && j) hands[side] = h.map((v, k) => hMix(v, j[k], w));else if (j) hands[side] = j.map(v => v.slice());else if (w > .999) delete hands[side];
    }
  }
  return {
    body,
    face,
    hands
  };
}
function captureFrame(c, t) {
  return captureTracks(c, t).body;
}
function capturePreview(o, t) {
  let c = o.captureClip,
    p = humanoidProfile(o);
  if (!c || !p) return false;
  let r = o.rig,
    b = p.by,
    tracks = captureTracks(c, t),
    land = tracks.body,
    pt = i => land[i].slice(0, 3),
    mid = (a, b) => hMix(pt(a), pt(b), .5),
    hips = mid(23, 24),
    shoulders = mid(11, 12),
    up = hUnit(V(shoulders, hips)),
    right = hUnit(V(pt(11), pt(12))),
    forward = hUnit(cross(right, up));
  right = hUnit(cross(up, forward));
  // Map the actor's camera-space movement to the character's local forward axis.
  const dir = (a, b) => {
    let v = V(pt(b), pt(a));
    return [dot(v, right), v[1], dot(v, forward)];
  };
  const strength = c.strength,
    style = c.style,
    creature = style === 'Creature' ? strength : 0,
    heavy = style === 'Heavy' ? strength : 0,
    agile = style === 'Agile' ? strength : 0;
  for (let n of r.nodes) {
    n.pose = [0, 0, 0];
    n.motionRotation = null;
    n.motionOffset = null;
  }
  let root = r.nodes[b.pelvis];
  root.motionOffset = [0, -.075 * creature - .025 * heavy, 0];
  let spine = r.nodes[b['spine-3']];
  spine.pose = [clamp(Math.atan2(up[2], up[1]) * 180 / Math.PI * .4 * strength + 12 * creature + 4 * heavy, -35, 35), 0, clamp(-up[0] * 18 * strength, -12, 12)];
  for (let [side, indices] of [['l', [11, 13, 15, 23, 25, 27, 31]], ['r', [12, 14, 16, 24, 26, 28, 32]]]) {
    let sign = side === 'l' ? 1 : -1,
      [s, e, w, h, k, a, toe] = indices;
    for (let [from, to, i, j] of [['shoulder', 'elbow', s, e], ['elbow', 'hand', e, w], ['upper-leg', 'knee', h, k], ['knee', 'ankle', k, a], ['ankle', 'foot-1', a, toe]]) {
      let ai = b[side + '-' + from],
        bi = b[side + '-' + to],
        rest = V(p.points[bi], p.points[ai]),
        v = dir(i, j);
      if (Math.hypot(...v) < .0001 || Math.min(land[i][3], land[j][3]) < .3) continue;
      v = hUnit(v);
      if (from === 'shoulder') v = hUnit(hAdd(v, [sign * .13 * creature, -.05 * heavy, .12 * creature]));
      if (from === 'upper-leg') v = hUnit(hAdd(v, [sign * .12 * creature, 0, .08 * creature]));
      if (from === 'elbow' && agile) v = hUnit(hAdd(v, [0, .04 * agile, .07 * agile]));
      v = hUnit(hMix(hUnit(rest), v, clamp(strength, 0, 1)));
      let origin = mPoint(rigMatrices(r)[ai], [0, 0, 0]);
      hAim(r, ai, bi, hAdd(origin, v));
    }
  }
  // Preserve head direction from face landmarks without assuming a facial morph rig.
  let ears = mid(7, 8),
    nose = pt(0),
    look = V(nose, ears),
    yaw = clamp(Math.atan2(dot(look, right), Math.max(.001, dot(look, forward))) * 180 / Math.PI, -55, 55);
  hLevelHead(r, clamp(-look[1] * 80 + creature * 5, -25, 30), yaw * clamp(strength, 0, 1));
  applyCapturedFingers(o, tracks, tracks, 0);
  if (c.feet === 'Planted') {
    r.nodes[b.pelvis].motionOffset = [0, 0, 0];
    for (let side of ['l', 'r']) for (let k of ['upper-leg', 'knee', 'ankle', 'foot-1']) {
      let n = r.nodes[b[side + '-' + k]];
      n.pose = [0, 0, 0];
      n.motionRotation = null;
      n.motionOffset = null;
    }
  } else if (humanFootIK) nativeFootContact(o, t, 1);
  o.captureFacePreview = tracks.face;
  return true;
}
function blendFace(a = {}, b = {}, u) {
  return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map(k => [k, (a[k] || 0) * (1 - u) + (b[k] || 0) * u]));
}
function applyCapturedFingers(o, a, b, u) {
  const p = humanoidProfile(o),
    r = o.rig;
  for (let side of ['l', 'r']) {
    let h = a.hands?.[side],
      j = b.hands?.[side];
    if (!h && !j) continue;
    h = h || j;
    j = j || h;
    let pts = h.map((v, k) => hMix(v, j[k], u));
    // Joint angles measured locally, independent of camera rotation and actor hand size.
    let palm = hUnit(V(pts[9], pts[0])),
      across = hUnit(V(pts[5], pts[17])),
      normal = hUnit(cross(across, palm));
    for (let finger = 1; finger <= 5; finger++) {
      let start = 1 + (finger - 1) * 4;
      for (let k = 0; k < 3; k++) {
        let node = r.nodes[p.by[side + '-finger-' + finger + '-' + (k + 1)]];
        if (!node) continue;
        let incoming = k === 0 ? palm : hUnit(V(pts[start + k], pts[start + k - 1])),
          out = hUnit(V(pts[start + k + 1], pts[start + k])),
          bend = Math.acos(clamp(dot(incoming, out), -1, 1));
        let child = r.nodes[p.by[side + '-finger-' + finger + '-' + (k + 2)]],
          rest = child?.matrix.slice(12, 15) || node.matrix.slice(12, 15),
          axis = hUnit(cross(rest, [side === 'l' ? -1 : 1, 0, 0]));
        if (Math.hypot(...axis) < .01) axis = [0, 0, side === 'l' ? 1 : -1];
        let angle = clamp(bend, 0, Math.PI * .58) / 2;
        node.motionRotation = [...axis.map(v => v * Math.sin(angle)), Math.cos(angle)];
        if (k === 0) {
          let spread = clamp(Math.atan2(dot(out, across), Math.max(.01, dot(out, palm))), -.45, .45);
          node.pose = [0, spread * 180 / Math.PI, 0];
        }
      }
    }
  }
}
function validateAnimationLibrary(a) {
  if (!Array.isArray(a) || a.length > 12) throw Error('Maximum 12 saved animation clips');
  let ids = new Set();
  return a.map(e => {
    if (!e || typeof e.id !== 'string' || !/^[a-zA-Z0-9_-]{1,60}$/.test(e.id) || ids.has(e.id)) throw Error('Invalid animation ID');
    ids.add(e.id);
    return {
      id: e.id,
      clip: validateCapture(e.clip)
    };
  });
}
function validateAnimationSequence(a, library) {
  if (!Array.isArray(a) || a.length > 24) throw Error('Invalid animation sequence');
  let ids = new Set(library.map(e => e.id));
  return a.map(e => {
    if (!ids.has(e.id) && !['native-idle', 'native-walk', 'native-run'].includes(e.id)) throw Error('Missing sequence clip');
    return {
      id: e.id,
      length: clamp(Number.isFinite(e.length) ? e.length : 2, .1, 20),
      blend: clamp(Number.isFinite(e.blend) ? e.blend : .3, 0, 5)
    };
  });
}
function saveCaptureToLibrary(o) {
  let lib = o.animationLibrary || (o.animationLibrary = []);
  if (lib.length >= 12) throw Error('Animation library full');
  let id = 'clip-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  lib.push({
    id,
    clip: validateCapture(o.captureClip)
  });
  return id;
}
function sequenceLayout(o) {
  let end = 0;
  return (o.animationSequence || []).map((e, i, a) => {
    let overlap = i ? Math.min(e.blend, e.length * .5, a[i - 1].length * .5) : 0,
      start = end - overlap;
    end = start + e.length;
    return {
      ...e,
      start,
      end,
      overlap
    };
  });
}
function sequenceDuration(o) {
  return sequenceLayout(o).at(-1)?.end || 0;
}
function sequenceSample(o, id, t) {
  let old = o.captureClip,
    face = {};
  if (id.startsWith('native-')) {
    let kind = id.slice(7);
    if (!nativePreviewPose(o, t, kind)) return null;
  } else {
    let entry = o.animationLibrary?.find(e => e.id === id);
    if (!entry) return null;
    o.captureClip = entry.clip;
    try {
      capturePreview(o, t);
      face = o.captureFacePreview || {};
    } finally {
      o.captureClip = old;
    }
  }
  let pose = o.rig.nodes.map(n => {
    let q = n.motionRotation || [0, 0, 0, 1];
    for (let i = 0; i < 3; i++) {
      let a = (n.pose?.[i] || 0) * Math.PI / 360,
        v = [0, 0, 0, Math.cos(a)];
      v[i] = Math.sin(a);
      q = hQuatMul(q, v);
    }
    return {
      q,
      t: n.motionOffset || [0, 0, 0]
    };
  });
  return {
    pose,
    face
  };
}
function sequencePreview(o, t) {
  let layout = sequenceLayout(o);
  if (!layout.length) return false;
  t = clamp(t, 0, sequenceDuration(o));
  let i = layout.findLastIndex(e => t >= e.start);
  let e = layout[Math.max(0, i)],
    a = sequenceSample(o, e.id, t - e.start);
  if (!a) return false;
  if (i > 0 && e.overlap > 0 && t < e.start + e.overlap) {
    let prev = layout[i - 1],
      b = sequenceSample(o, prev.id, t - prev.start),
      u = clamp((t - e.start) / e.overlap, 0, 1);
    u = u * u * (3 - 2 * u);
    if (b) a = {
      pose: mixNativePose(b.pose, a.pose, u),
      face: blendFace(b.face, a.face, u)
    };
  }
  o.rig.nodes.forEach((n, k) => {
    n.pose = [0, 0, 0];
    n.motionRotation = a.pose[k].q.slice();
    n.motionOffset = a.pose[k].t.slice();
  });
  o.captureFacePreview = a.face;
  return true;
}
function animationLibraryInspector(panel, o) {
  let lib = o.animationLibrary || (o.animationLibrary = []),
    seq = o.animationSequence || (o.animationSequence = []);
  const button = (label, fn) => {
    let b = document.createElement('button');
    b.className = 'full';
    b.textContent = label;
    b.onclick = fn;
    panel.append(b);
    return b;
  };
  const note = text => {
    let p = document.createElement('p');
    p.className = 'label';
    p.textContent = text;
    panel.append(p);
  };
  note('Saved animations · ' + lib.length + ' / 12. Save the character to keep your library and timeline.');
  if (o.captureClip) button('Save current capture', () => {
    try {
      saveCaptureToLibrary(o);
      renderUI();
    } catch (e) {
      status(e.message);
    }
  });
  let options = [{
    id: 'native-idle',
    name: 'Native idle'
  }, {
    id: 'native-walk',
    name: 'Native walk'
  }, {
    id: 'native-run',
    name: 'Native run'
  }, ...lib.map(e => ({
    id: e.id,
    name: e.clip.name
  }))];
  let pick = document.createElement('select');
  pick.className = 'full';
  pick.setAttribute('aria-label', 'Animation library');
  for (let e of options) pick.append(new Option(e.name, e.id));
  panel.append(pick);
  button('Edit saved capture', () => {
    let e = lib.find(v => v.id === pick.value);
    if (!e) {
      status('Choose a saved capture');
      return;
    }
    o.captureClip = validateCapture(e.clip);
    humanTab = 'Motion Capture';
    humanIdle = false;
    humanIdleTime = 0;
    capturePreview(o, 0);
    renderUI();
    invalidate();
  });
  button('Add to timeline', () => {
    if (seq.length >= 24) return;
    let e = lib.find(v => v.id === pick.value),
      length = e ? captureDuration(e.clip) : 2;
    seq.push({
      id: pick.value,
      length,
      blend: .3
    });
    humanIdle = false;
    renderUI();
    invalidate();
  });
  note('Sequence · ' + sequenceDuration(o).toFixed(2) + ' s');
  let layout = sequenceLayout(o),
    total = sequenceDuration(o);
  let track = document.createElement('div');
  track.style.cssText = 'position:relative;height:48px;background:#252a35;border-radius:6px;overflow:hidden;margin:8px 0';
  for (let [i, e] of layout.entries()) {
    let bar = document.createElement('div');
    bar.textContent = options.find(v => v.id === e.id)?.name || e.id;
    bar.style.cssText = 'position:absolute;overflow:hidden;white-space:nowrap;font-size:10px;padding:3px;background:' + (i % 2 ? '#805cc1' : '#357ab5') + ';left:' + e.start / total * 100 + '%;width:' + (e.end - e.start) / total * 100 + '%;top:' + i % 2 * 23 + 'px;height:21px';
    track.append(bar);
  }
  panel.append(track);
  function range(label, min, max, step, value, change, id) {
    let l = document.createElement('label');
    l.className = 'label';
    let s = document.createElement('input');
    s.type = 'range';
    s.className = 'full';
    if (id) s.id = id;
    s.min = min;
    s.max = max;
    s.step = step;
    s.value = value;
    s.setAttribute('aria-label', label);
    let t = document.createElement('span');
    t.textContent = label + ' ' + Number(value).toFixed(2);
    s.oninput = () => {
      t.textContent = label + ' ' + Number(s.value).toFixed(2);
      change(Number(s.value));
    };
    l.append(t, s);
    panel.append(l);
  }
  for (let [i, e] of seq.entries()) {
    note(i + 1 + '. ' + (options.find(v => v.id === e.id)?.name || e.id));
    range('Clip ' + (i + 1) + ' duration', .1, 20, .1, e.length, v => e.length = v);
    if (i) range('Transition ' + i + ' seconds', 0, 5, .05, e.blend, v => e.blend = v);
    button('Remove clip ' + (i + 1), () => {
      seq.splice(i, 1);
      humanIdle = false;
      renderUI();
    });
  }
  if (seq.length) {
    button('Refresh timeline', () => {
      humanIdle = false;
      renderUI();
    });
    range('Sequence time', 0, total, .02, clamp(humanIdleTime, 0, total), v => {
      humanIdle = false;
      humanIdleTime = v;
      sequencePreview(o, v);
      invalidate();
    }, 'sequenceTime');
    button(humanIdle && humanClip === 'Animation sequence' ? 'Pause sequence' : 'Play sequence', () => {
      humanIdle = !(humanIdle && humanClip === 'Animation sequence');
      humanClip = 'Animation sequence';
      if (humanIdleTime >= sequenceDuration(o)) humanIdleTime = 0;
      renderUI();
      invalidate();
    });
  }
}
function motionCaptureInspector(panel, o) {
  let heading = document.createElement('h3');
  heading.textContent = 'Motion Capture Studio';
  panel.append(heading);
  let note = document.createElement('p');
  note.className = 'label';
  note.textContent = 'Import a full-body video (up to 20 seconds). Tracking runs on this device after downloading the models. Face and individual finger tracking are included. Facial deformation uses the initial nine expression targets.';
  panel.append(note);
  const button = (text, fn) => {
    let b = document.createElement('button');
    b.className = 'full';
    b.textContent = text;
    b.onclick = fn;
    panel.append(b);
    return b;
  };
  let file = document.createElement('input');
  file.type = 'file';
  file.accept = 'video/*';
  file.className = 'full';
  file.setAttribute('aria-label', 'Capture video');
  panel.append(file);
  let face = document.createElement('input');
  face.type = 'checkbox';
  face.checked = true;
  let fl = document.createElement('label');
  fl.append(face, document.createTextNode(' Capture facial expressions'));
  panel.append(fl);
  let msg = document.createElement('p');
  msg.className = 'label';
  msg.setAttribute('role', 'status');
  msg.textContent = captureJob ? 'Capture in progress' : o.captureClip ? o.captureClip.frames.length + ' frames captured' : 'No recording imported';
  panel.append(msg);
  let analyze = button('Analyze video', async () => {
    if (!file.files[0]) {
      msg.textContent = 'Choose a video first';
      return;
    }
    humanIdle = false;
    analyze.disabled = true;
    try {
      await analyzeCapture(file.files[0], o, face.checked, text => msg.textContent = text);
    } catch (e) {
      msg.textContent = 'Capture failed: ' + e.message;
    } finally {
      analyze.disabled = false;
    }
  });
  analyze.disabled = !!captureJob;
  button('Cancel analysis', () => {
    cancelCapture();
    msg.textContent = 'Analysis cancelled';
    analyze.disabled = false;
  });
  let input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.hidden = true;
  panel.append(input);
  button('Import animation JSON', () => input.click());
  input.onchange = async () => {
    try {
      let f = input.files[0];
      if (!f || f.size > 4000000) throw Error('Clip exceeds 4 MB');
      o.captureClip = validateCapture(JSON.parse(await f.text()));
      humanIdle = false;
      humanClip = 'Captured animation';
      humanIdleTime = 0;
      capturePreview(o, 0);
      renderUI();
      invalidate();
    } catch (e) {
      msg.textContent = e.message;
    }
  };
  let c = o.captureClip;
  if (!c) return;
  button('Save to animation library', () => {
    try {
      saveCaptureToLibrary(o);
      msg.textContent = 'Saved ' + c.name;
      renderUI();
    } catch (e) {
      msg.textContent = e.message;
    }
  });
  let feet = document.createElement('select');
  feet.className = 'full';
  feet.setAttribute('aria-label', 'Foot movement');
  for (let v of ['Free', 'Planted']) feet.append(new Option(v === 'Free' ? 'Free foot movement' : 'Feet planted', v));
  feet.value = c.feet || 'Free';
  feet.onchange = () => {
    c.feet = feet.value;
    capturePreview(o, humanIdleTime);
    invalidate();
  };
  panel.append(feet);
  let name = document.createElement('input');
  name.className = 'full';
  name.value = c.name;
  name.maxLength = 80;
  name.setAttribute('aria-label', 'Animation name');
  name.onchange = () => c.name = name.value;
  panel.append(name);
  let style = document.createElement('select');
  style.className = 'full';
  style.setAttribute('aria-label', 'Movement interpretation');
  for (let v of captureStyles) style.append(new Option(v, v));
  style.value = c.style;
  style.onchange = () => {
    c.style = style.value;
    capturePreview(o, humanIdleTime);
    invalidate();
  };
  panel.append(style);
  function range(label, min, max, step, val, fn, id) {
    let l = document.createElement('label');
    l.className = 'label';
    l.style.display = 'block';
    let out = document.createElement('span'),
      s = document.createElement('input');
    s.type = 'range';
    s.className = 'full';
    if (id) s.id = id;
    s.min = min;
    s.max = max;
    s.step = step;
    s.value = val;
    s.setAttribute('aria-label', label);
    out.textContent = label + ' · ' + Number(val).toFixed(2);
    s.oninput = () => {
      out.textContent = label + ' · ' + Number(s.value).toFixed(2);
      fn(Number(s.value));
    };
    l.append(out, s);
    panel.append(l);
    return s;
  }
  range('Interpretation strength', 0, 1.5, .05, c.strength, v => {
    c.strength = v;
    capturePreview(o, humanIdleTime);
    invalidate();
  });
  range('Motion smoothing', 0, .9, .05, c.smoothing, v => {
    c.smoothing = v;
    capturePreview(o, humanIdleTime);
    invalidate();
  });
  let loop = document.createElement('input');
  loop.type = 'checkbox';
  loop.checked = c.loop;
  loop.onchange = () => {
    c.loop = loop.checked;
    humanIdle = false;
    humanIdleTime = 0;
    renderUI();
    invalidate();
  };
  let ll = document.createElement('label');
  ll.append(loop, document.createTextNode(' Loop animation'));
  panel.append(ll);
  let auto = document.createElement('input');
  auto.type = 'checkbox';
  auto.checked = c.autoLoop !== false;
  auto.onchange = () => {
    c.autoLoop = auto.checked;
    humanIdle = false;
    humanIdleTime = 0;
    renderUI();
    invalidate();
  };
  let al = document.createElement('label');
  al.append(auto, document.createTextNode(' Automatic seamless loop'));
  panel.append(al);
  let fit = captureLoop(c),
    fitNote = document.createElement('p');
  fitNote.className = 'label';
  fitNote.textContent = fit.matched ? 'Matching motion cycle found' : 'Full clip · smoothed seam';
  panel.append(fitNote);
  let d = captureDuration(c);
  range('Timeline seconds', 0, d, 1 / c.fps, capturePosition(o, humanIdleTime), v => {
    humanIdle = false;
    humanIdleTime = v;
    capturePreview(o, v);
    invalidate();
  }, 'captureTime');
  button(humanIdle && humanClip === 'Captured animation' ? 'Pause capture preview' : 'Play capture preview', () => {
    humanIdle = !(humanIdle && humanClip === 'Captured animation');
    humanClip = 'Captured animation';
    if (humanIdleTime >= d) humanIdleTime = 0;
    renderUI();
    invalidate();
  });
  button('Export animation JSON', () => {
    let u = URL.createObjectURL(new Blob([JSON.stringify(validateCapture(c))], {
        type: 'application/json'
      })),
      a = document.createElement('a');
    a.href = u;
    a.download = 'capture.forge-animation.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  });
  let faceCount = c.frames.filter(f => Object.keys(f.face).length).length,
    info = document.createElement('p');
  info.className = 'label';
  info.textContent = 'Face data: ' + faceCount + ' / ' + c.frames.length + ' frames. Save to project to retain the clip with this character.';
  panel.append(info);
}
