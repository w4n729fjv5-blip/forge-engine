'use strict';

function validate(a) {
  if (!Array.isArray(a) || a.length > 400) throw Error('Invalid scene or more than 400 objects');
  let ids = new Set();
  return a.map(o => {
    if (!o || !Number.isSafeInteger(o.id) || o.id < 1 || ids.has(o.id) || !['box', 'sphere', 'tree', 'ground', 'mesh', 'character', 'actor', 'landmark'].includes(o.type) || typeof o.name !== 'string' || !/^#[0-9a-f]{6}$/i.test(o.color)) throw Error('Invalid object');
    ids.add(o.id);
    let n = {
      id: o.id,
      type: o.type,
      name: o.name.slice(0, 80),
      color: o.color
    };
    for (let k of ['pos', 'rot', 'scale']) {
      if (!Array.isArray(o[k]) || o[k].length !== 3 || o[k].some(v => typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 10000 || k === 'scale' && (v < .05 || v > 100))) throw Error('Invalid transform');
      n[k] = o[k].slice();
    }
    if (o.type === 'landmark') {
      if (!Landscape.types.includes(o.blueprint)) throw Error('Invalid scenery');
      n.blueprint = o.blueprint;
    }
    if (o.type === 'ground' && o.world !== undefined) n.world = Landscape.validate(o.world);
    if (o.type === 'ground' && o.heights !== undefined) {
      if (!Array.isArray(o.heights) || o.heights.length !== (TN + 1) ** 2 || o.heights.some(v => !Number.isFinite(v) || v < -100 || v > 20)) throw Error('Invalid terrain');
      n.heights = o.heights.slice();
    }
    if (o.type === 'ground' && o.paint !== undefined) {
      if (!Array.isArray(o.paint) || ![TN * TN, 48 * 48, PN * PN].includes(o.paint.length) || o.paint.some(v => v !== null && (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)))) throw Error('Invalid terrain paint');
      n.paint = o.paint.slice();
    }
    if (o.type === 'mesh') {
      if (!Array.isArray(o.vertices) || o.vertices.length < 3 || o.vertices.length > 30000 || o.vertices.some(v => !Array.isArray(v) || v.length !== 3 || v.some(x => !Number.isFinite(x) || Math.abs(x) > 100)) || !Array.isArray(o.polygons) || o.polygons.length > 60000 || o.polygons.some(p => !Array.isArray(p) || p.length < 3 || p.length > 32 || p.some(i => !Number.isInteger(i) || i < 0 || i >= o.vertices.length))) throw Error('Invalid mesh');
      n.vertices = clone(o.vertices);
      n.polygons = clone(o.polygons);
      const vec = (v, k) => Array.isArray(v) && v.length === k && v.every(x => Number.isFinite(x) && Math.abs(x) <= 100000);
      if (o.faceColors) {
        if (!Array.isArray(o.faceColors) || o.faceColors.length !== n.polygons.length || o.faceColors.some(x => typeof x !== 'string' || !/^#[0-9a-f]{6}$/i.test(x))) throw Error('Invalid material');
        n.faceColors = clone(o.faceColors);
      }
      if (o.normals) {
        if (!Array.isArray(o.normals) || o.normals.length !== n.vertices.length || o.normals.some(v => v !== null && !vec(v, 3))) throw Error('Invalid normals');
        n.normals = clone(o.normals);
      }
      if (o.rig) {
        let r = o.rig;
        if (!Array.isArray(r.nodes) || r.nodes.length > 256 || r.nodes.some((x, i) => !x || !Number.isInteger(x.parent) || x.parent < -1 || x.parent >= r.nodes.length || x.parent === i || !vec(x.matrix, 16) || !vec(x.pose, 3)) || !Array.isArray(r.joints) || !r.joints.length || r.joints.length > 128 || r.joints.some(j => !Number.isInteger(j) || j < 0 || j >= r.nodes.length) || !Array.isArray(r.inverse) || r.inverse.length !== r.joints.length || r.inverse.some(v => !vec(v, 16)) || !Array.isArray(r.indices) || r.indices.length !== n.vertices.length || r.indices.some(v => !vec(v, 4) || v.some(j => !Number.isInteger(j) || j < 0 || j >= r.joints.length)) || !Array.isArray(r.weights) || r.weights.length !== n.vertices.length || r.weights.some(v => !vec(v, 4) || v.some(w => w < 0 || w > 1) || v.reduce((a, b) => a + b, 0) <= 0)) throw Error('Invalid skeleton');
        n.rig = clone(r);
        rigMatrices(n.rig);
      }
      if (o.human) {
        if (o.captureClip) n.captureClip = validateCapture(o.captureClip);
        if (o.animationLibrary) n.animationLibrary = validateAnimationLibrary(o.animationLibrary);
        if (o.animationSequence) n.animationSequence = validateAnimationSequence(o.animationSequence, n.animationLibrary || []);
        n.bodyLayers = Object.fromEntries(Object.entries(layerRanges).filter(([k]) => Number.isFinite(o.bodyLayers?.[k])).map(([k, max]) => [k, clamp(o.bodyLayers[k], k.startsWith('grip') ? 0 : -max, max)]));
        n.isPlayer = o.isPlayer === true;
        n.human = {
          ...humanDefaults
        };
        for (let k of Object.keys(humanDefaults)) {
          let v = o.human[k];
          if (k === 'sex') {
            if (['Male', 'Female'].includes(v)) n.human[k] = v;
          } else if (typeof humanDefaults[k] === 'number') {
            if (Number.isFinite(v)) n.human[k] = clamp(v, k === 'height' ? .8 : -1, k === 'height' ? 1.2 : 1);
          } else if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) n.human[k] = v;
        }
      }
    }
    if (o.type === 'actor') {
      n.actor = Wayfarers.preset(o.actor);
      n.isPlayer = o.isPlayer === true;
    }
    if (o.type === 'character') {
      let c = o.character || {};
      n.character = {
        ...characterDefaults
      };
      for (let [k, range] of Object.entries(characterRanges)) {
        if (Number.isFinite(c[k])) n.character[k] = clamp(c[k], ...range);
      }
      for (let k of ['skin', 'hair', 'shirt', 'pants', 'eye', 'brow', 'boots', 'belt']) if (typeof c[k] === 'string' && /^#[0-9a-f]{6}$/i.test(c[k])) n.character[k] = c[k];
      if (['Bald', 'Short', 'Long', 'Spiky'].includes(c.hairStyle)) n.character.hairStyle = c.hairStyle;
      if (['Tunic', 'Armor', 'Robe'].includes(c.outfit)) n.character.outfit = c.outfit;
      n.isPlayer = o.isPlayer === true;
      if (Array.isArray(o.keyframes)) n.keyframes = o.keyframes.slice(0, 100).filter(f => f && Number.isFinite(f.t) && f.t >= 0 && f.t <= 2 && f.pose && poseKeys.every(k => f.pose[k] === undefined || Number.isFinite(f.pose[k]))).map(f => ({
        t: f.t,
        pose: Object.fromEntries(poseKeys.map(k => [k, clamp(f.pose[k] || 0, k === 'lift' ? -.2 : -180, k === 'lift' ? 1 : 180)]))
      })).sort((a, b) => a.t - b.t);
    }
    return n;
  });
}
function download() {
  if (studio) return;
  let b = new Blob([JSON.stringify({
      format: 'forge',
      version: 1,
      environment: Workspace.environment(),
      objects: objs,
      assets: assets.map((a, i) => ({
        ...a,
        id: i + 1
      }))
    }, null, 2)], {
      type: 'application/json'
    }),
    u = URL.createObjectURL(b),
    a = document.createElement('a');
  a.href = u;
  a.download = 'scene.forge.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
  status('Project exported as JSON');
}
$('save').onclick = download;
$('load').onclick = () => {
  if (!playing) $('file').click();
};
$('file').onchange = async e => {
  try {
    let f = e.target.files[0];
    if (!f) return;
    if (f.size > 10000000) throw Error('File too large');
    let p = JSON.parse(await f.text());
    if (p.format !== 'forge' || p.version !== 1) throw Error('Unsupported format');
    let a = validate(p.objects),
      newAssets = Array.isArray(p.assets) ? validate(p.assets.slice(0, 40)).filter(o => o.type !== 'ground') : [];
    record('project');
    objs = a;
    assets = newAssets;
    Workspace.applyEnvironment(p.environment);
    persistAssets();
    assetUI();
    next = Math.max(0, ...objs.map(o => o.id)) + 1;
    selected = null;
    $('sceneFilter').value = '';
    Workspace.cameraView('home');
    setMode('select');
    refresh();
    status('Project opened');
  } catch (e) {
    status('Open failed: ' + e.message);
  } finally {
    $('file').value = '';
  }
};
$('new').onclick = () => $('newDialog').showModal();
