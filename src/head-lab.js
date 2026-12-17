'use strict';

// Experimental head asset lab: independent, non-destructive preview of authored topology and morphs.
// Vertices are head-relative meters, +Y up, +Z forward, origin between outer eye corners.
const headLabStates = new WeakMap();
function headLabState(o) {
  let x = headLabStates.get(o);
  if (!x) {
    x = {
      asset: null,
      active: false,
      reference: null,
      fit: null
    };
    headLabStates.set(o, x);
  }
  return x;
}
function validateHeadAsset(a) {
  if (!a || a.format !== 'forge-head-1' || !Array.isArray(a.vertices) || a.vertices.length < 3 || a.vertices.length > 20000 || !Array.isArray(a.triangles) || a.triangles.length < 1 || a.triangles.length > 40000) throw Error('Invalid head asset or mesh budget exceeded');
  let n = a.vertices.length,
    vec = (v, limit) => Array.isArray(v) && v.length === 3 && v.every(x => Number.isFinite(x) && Math.abs(x) <= limit);
  if (!a.vertices.every(v => vec(v, .5))) throw Error('Head vertices must be in meters, centered at the eyes');
  if (!a.triangles.every(t => Array.isArray(t) && t.length === 3 && new Set(t).size === 3 && t.every(i => Number.isInteger(i) && i >= 0 && i < n))) throw Error('Invalid head triangles');
  let targets = {};
  for (let [k, d] of Object.entries(a.targets || {})) {
    if (!faceChannels.includes(k)) throw Error('Unsupported facial action: ' + k);
    if (!Array.isArray(d) || d.length !== n || !d.every(v => vec(v, .12))) throw Error('Invalid morph target ' + k);
    targets[k] = d;
  }
  let landmarks = {};
  for (let [k, i] of Object.entries(a.landmarks || {})) {
    if (!/^\d{1,3}$/.test(k) || +k > 477 || !Number.isInteger(i) || i < 0 || i >= n) throw Error('Invalid landmark mapping');
    landmarks[k] = i;
  }
  let colors = null;
  if (a.colors !== undefined) {
    if (!Array.isArray(a.colors) || a.colors.length !== a.triangles.length || !a.colors.every(c => /^#[0-9a-f]{6}$/i.test(c))) throw Error('Invalid head materials');
    colors = a.colors;
  }
  if (landmarks[33] !== undefined && landmarks[263] !== undefined) {
    let left = a.vertices[landmarks[33]],
      right = a.vertices[landmarks[263]];
    if (right[0] - left[0] < .03 || right[0] - left[0] > .15) throw Error('Eye anchors must face +Z and be in meters');
  }
  return {
    format: 'forge-head-1',
    name: String(a.name || 'Imported head').slice(0, 80),
    source: String(a.source || '').slice(0, 400),
    vertices: a.vertices,
    triangles: a.triangles,
    targets,
    landmarks,
    ...(colors ? {
      colors
    } : {})
  };
}
// Extract the locally bundled MakeHuman CC0 head without touching the body or requiring another download.
function bakeBundledHead(o) {
  if (!characterRigProfile(o) || !o.rig) throw Error('Bundled head requires a compatible human rig');
  let f = faceFit(o),
    h = o.human.height,
    origin = [0, f.eyeY, f.eyeZ],
    cut = f.lipMid - .078 * h;
  let polys = o.polygons.filter(t => t.length === 3 && t.every(i => o.vertices[i][1] >= cut && Math.abs(o.vertices[i][0]) < .15));
  let ids = [...new Set(polys.flat())],
    map = new Map(ids.map((i, j) => [i, j]));
  let vertices = ids.map(i => o.vertices[i].map((x, k) => (x - origin[k]) / h));
  function mirror(i) {
    let p = o.vertices[i],
      best = -1,
      d = Infinity;
    for (let j of ids) {
      let q = o.vertices[j],
        e = (q[0] + p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2;
      if (e < d) {
        d = e;
        best = j;
      }
    }
    return best;
  }
  // Approximate manually selected MakeHuman correspondences, stable on both bundled sexes.
  let pairs = {
    33: mirror(6808),
    263: 6808,
    133: mirror(6897),
    362: 6897,
    159: mirror(7833),
    386: 7833,
    145: mirror(7864),
    374: 7864,
    61: mirror(10624),
    291: 10624,
    13: 521,
    14: 678,
    1: 282,
    152: 1127,
    105: mirror(8005),
    334: 8005
  };
  let landmarks = Object.fromEntries(Object.entries(pairs).filter(([, i]) => map.has(i)).map(([k, i]) => [k, map.get(i)]));
  let targets = {};
  for (let k of faceChannels) {
    if (k.startsWith('eyeLook')) continue;
    let delta = ids.map(i => modelFacialDelta(o, o.vertices[i], k, i).map(x => x / h));
    if (delta.some(v => v.some(x => Math.abs(x) > 1e-6))) targets[k] = delta;
  }
  let colors = polys.map(t => humanFaceColor(o, t));
  return validateHeadAsset({
    format: 'forge-head-1',
    name: 'Bundled MakeHuman · baked rig',
    source: 'MakeHuman CC0 base mesh and faceunits01 where available; other Forge procedural targets baked to vertex deltas. Landmark correspondence is approximate.',
    vertices,
    triangles: polys.map(t => t.map(i => map.get(i))),
    targets,
    landmarks,
    colors
  });
}
function headReferenceTarget(a, reference, neutral) {
  if (!neutral) return reference;
  let l = a.vertices[a.landmarks[33]],
    r = a.vertices[a.landmarks[263]],
    cx = (l[0] + r[0]) / 2,
    cy = (l[1] + r[1]) / 2,
    scale = r[0] - l[0],
    out = [];
  for (let [key, i] of Object.entries(a.landmarks)) {
    let id = +key,
      p = a.vertices[i],
      q = reference[id],
      n = neutral[id];
    if (q && n && q.every(Number.isFinite) && n.every(Number.isFinite)) out[id] = [(p[0] - cx) / scale + q[0] - n[0], (p[1] - cy) / scale + q[1] - n[1]];
  }
  return out;
}
function fitHeadLabState(state) {
  return fitHeadReference(state.asset, headReferenceTarget(state.asset, state.reference.landmarks, state.neutral?.landmarks), state.reference.weights);
}
function headAssetVertex(a, i, weights) {
  let p = a.vertices[i].slice();
  for (let [k, ds] of Object.entries(a.targets)) {
    let w = clamp(Number(weights?.[k]) || 0, 0, 1);
    if (k === 'mouthClose') w *= clamp(Number(weights?.jawOpen) || 0, 0, 1);
    if (k.startsWith('eyeWide')) w *= 1 - clamp(Number(weights?.[k.endsWith('Left') ? 'eyeBlinkLeft' : 'eyeBlinkRight']) || 0, 0, 1);
    if (w > .00001) for (let j = 0; j < 3; j++) p[j] += ds[i][j] * w;
  }
  return p;
}
function headAssetPositions(a, weights) {
  return a.vertices.map((_, i) => headAssetVertex(a, i, weights));
}
function referenceLandmarks(points, width, height) {
  if (!Array.isArray(points) || points.length < 468 || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) throw Error('Invalid photo landmarks');
  let l = points[33],
    r = points[263],
    x = (l.x + r.x) * width / 2,
    y = (l.y + r.y) * height / 2,
    dx = (r.x - l.x) * width,
    dy = (r.y - l.y) * height,
    d = Math.hypot(dx, dy);
  if (d < width * .05 || dx <= 0 || Math.abs(dy) > dx * .45) throw Error('Use a clear, approximately front-facing and level reference');
  return points.map(p => {
    let u = p.x * width - x,
      v = p.y * height - y;
    return [(u * dx + v * dy) / (d * d), (u * dy - v * dx) / (d * d)];
  });
}
// Bounded coordinate descent fits authored morph coefficients, never changes neutral identity.
function fitHeadReference(a, ref, initial = {}) {
  let ids = Object.keys(a.landmarks).map(Number).filter(i => Array.isArray(ref[i]) && ref[i].length === 2 && ref[i].every(Number.isFinite));
  if (ids.length < 8 || a.landmarks[33] === undefined || a.landmarks[263] === undefined || !ids.includes(33) || !ids.includes(263)) throw Error('Head requires at least 8 mapped landmarks including outer eye corners');
  let l = a.vertices[a.landmarks[33]],
    r = a.vertices[a.landmarks[263]],
    cx = (l[0] + r[0]) / 2,
    cy = (l[1] + r[1]) / 2,
    scale = r[0] - l[0];
  if (scale < .03 || scale > .15) throw Error('Invalid neutral eye spacing');
  let keys = Object.keys(a.targets);
  if (!keys.length) throw Error('Head has no authored expression targets');
  let weights = Object.fromEntries(keys.map(k => [k, clamp(Number(initial[k]) || 0, 0, 1)])),
    prior = {
      ...weights
    };
  function error(w, regularize = false) {
    let sum = 0;
    for (let id of ids) {
      let p = headAssetVertex(a, a.landmarks[id], w),
        t = ref[id];
      sum += ((p[0] - cx) / scale - t[0]) ** 2 + ((p[1] - cy) / scale - t[1]) ** 2;
    }
    return sum / ids.length + (regularize ? .00008 * keys.reduce((n, k) => n + (w[k] - prior[k]) ** 2, 0) / keys.length : 0);
  }
  let before = Math.sqrt(error(weights));
  for (let step of [.25, .125, .0625, .03125, .015625]) for (let pass = 0; pass < 2; pass++) for (let k of keys) {
    let old = weights[k],
      best = old,
      e = error(weights, true);
    for (let sign of [-1, 1]) {
      weights[k] = clamp(old + sign * step, 0, 1);
      let candidate = error(weights, true);
      if (candidate < e) {
        e = candidate;
        best = weights[k];
      }
    }
    weights[k] = best;
  }
  return {
    weights,
    before,
    after: Math.sqrt(error(weights)),
    count: ids.length
  };
}
function drawHeadLab(o, state) {
  let a = state.asset,
    p = headAssetPositions(a, o.captureFacePreview),
    f = faceFit(o),
    h = o.human.height,
    origin = [0, f.eyeY, f.eyeZ];
  let verts = p.map(v => v.map((x, i) => x * h + origin[i]));
  for (let j = 0; j < a.triangles.length; j++) {
    let t = a.triangles[j];
    face(t.map(i => verts[i]), o, a.colors?.[j] || o.human.skin);
  }
  if (state.builtin) facialAnatomy(o, (p, col) => face(p, o, col));
}
function headLabInspector(panel, o) {
  let state = headLabState(o),
    title = document.createElement('h3');
  title.textContent = 'Head Asset Lab · experimental';
  panel.append(title);
  let source = document.createElement('p');
  source.className = 'label';
  source.textContent = faceUnitPack ? faceUnitPack.size + ' topology-specific face units loaded · other actions use procedural fallback' : 'Procedural face units · optional asset pack unavailable';
  panel.append(source);
  let note = document.createElement('p');
  note.className = 'label';
  note.textContent = state.asset ? state.asset.name + ' · ' + state.asset.vertices.length + ' vertices · ' + Object.keys(state.asset.targets).length + ' authored targets. Preview only; the original body and saved character are unchanged.' : 'Import a prepared forge-head-1 mesh with authored expression targets. The original head remains intact.';
  panel.append(note);
  let bake = document.createElement('button');
  bake.className = 'full';
  bake.textContent = 'Use bundled head · bake rig';
  bake.onclick = () => {
    try {
      state.asset = bakeBundledHead(o);
      state.builtin = true;
      state.active = true;
      state.fit = null;
      humanIdle = false;
      renderUI();
      invalidate();
      status('Bundled head ready · existing expressions baked as reusable targets');
    } catch (e) {
      status('Head bake: ' + e.message);
    }
  };
  panel.append(bake);
  let file = document.createElement('input');
  file.type = 'file';
  file.accept = '.json';
  file.hidden = true;
  let load = document.createElement('button');
  load.className = 'full';
  load.textContent = 'Import experimental head';
  load.onclick = () => file.click();
  file.onchange = async () => {
    try {
      let f = file.files[0];
      if (!f) return;
      if (f.size > 35 * 1024 * 1024) throw Error('Head asset exceeds 35 MB');
      let asset = validateHeadAsset(JSON.parse(await f.text()));
      if (!studio || objs[0] !== o) return;
      state.asset = asset;
      state.builtin = false;
      state.active = true;
      state.fit = null;
      humanIdle = false;
      renderUI();
      invalidate();
      status('Experimental head loaded · preview only');
    } catch (e) {
      status('Head import: ' + e.message);
    } finally {
      file.value = '';
    }
  };
  panel.append(load, file);
  if (!state.asset) return;
  let save = document.createElement('button');
  save.className = 'full';
  save.textContent = 'Export head mesh and targets';
  save.onclick = () => {
    let url = URL.createObjectURL(new Blob([JSON.stringify(state.asset)], {
        type: 'application/json'
      })),
      a = document.createElement('a');
    a.href = url;
    a.download = 'head.forge.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  panel.append(save);
  let neutral = document.createElement('button');
  neutral.className = 'full';
  neutral.textContent = state.neutral ? 'Clear neutral reference' : 'Use current photo as neutral';
  neutral.disabled = !state.reference && !state.neutral;
  neutral.onclick = () => {
    state.neutral = state.neutral ? null : state.reference;
    state.fit = null;
    renderUI();
    invalidate();
    status(state.neutral ? 'Neutral saved · now import expression photo of same person' : 'Neutral reference cleared');
  };
  panel.append(neutral);
  let toggle = document.createElement('button');
  toggle.className = 'full';
  toggle.textContent = state.active ? 'Compare original head' : 'Preview imported head';
  toggle.onclick = () => {
    state.active = !state.active;
    humanIdle = false;
    renderUI();
    invalidate();
  };
  panel.append(toggle);
  let fit = document.createElement('button');
  fit.className = 'full';
  fit.textContent = 'Fit imported head to reference';
  fit.disabled = !state.reference;
  fit.onclick = () => {
    try {
      state.fit = fitHeadLabState(state);
      o.captureFacePreview = {
        ...state.reference.weights,
        ...state.fit.weights
      };
      state.active = true;
      humanIdle = false;
      renderUI();
      invalidate();
      status('Landmark fit complete · inspect appearance manually');
    } catch (e) {
      status('Reference fit: ' + e.message);
    }
  };
  panel.append(fit);
  if (state.fit) {
    let m = document.createElement('p');
    m.className = 'label';
    m.textContent = 'Landmark error (fraction of eye spacing): ' + state.fit.before.toFixed(4) + ' → ' + state.fit.after.toFixed(4) + ' · ' + state.fit.count + ' points. Not a visual quality score.';
    panel.append(m);
  }
}
async function expressionFromPhoto(file) {
  if (!file || file.size > 15 * 1024 * 1024) throw Error('Choose an image under 15 MB');
  const root = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
  if (!captureModels) {
    let m = await import(root + '/vision_bundle.mjs'),
      wasm = await m.FilesetResolver.forVisionTasks(root + '/wasm');
    captureModels = {
      m,
      wasm
    };
  }
  let {
      m,
      wasm
    } = captureModels,
    tracker,
    url = URL.createObjectURL(file);
  try {
    let im = new Image();
    await new Promise((resolve, reject) => {
      im.onload = resolve;
      im.onerror = () => reject(Error('Image cannot be decoded'));
      im.src = url;
    });
    tracker = await m.FaceLandmarker.createFromOptions(wasm, {
      baseOptions: {
        modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
        delegate: 'CPU'
      },
      runningMode: 'IMAGE',
      numFaces: 1,
      outputFaceBlendshapes: true
    });
    let result = tracker.detect(im),
      categories = result.faceBlendshapes?.[0]?.categories;
    if (!categories?.length) throw Error('No face detected; choose a clear front-facing reference');
    return {
      weights: Object.fromEntries(categories.filter(c => faceChannels.includes(c.categoryName)).map(c => [c.categoryName, clamp(c.score, 0, 1)])),
      landmarks: referenceLandmarks(result.faceLandmarks?.[0], im.naturalWidth, im.naturalHeight)
    };
  } finally {
    tracker?.close();
    URL.revokeObjectURL(url);
  }
}
