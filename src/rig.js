'use strict';

function skinnedVertices(o) {
  let r = o.rig;
  if (!r) return o.vertices;
  let world = rigMatrices(r),
    mat = r.joints.map((j, i) => mMul(world[j], r.inverse[i]));
  return o.vertices.map((p, i) => {
    p = facialVertex(o, p);
    let v = [0, 0, 0],
      sum = 0;
    for (let k = 0; k < 4; k++) {
      let w = r.weights[i][k],
        m = mat[r.indices[i][k]];
      if (w <= 0 || !m) continue;
      let q = mPoint(m, p);
      for (let j = 0; j < 3; j++) v[j] += w * q[j];
      sum += w;
    }
    return sum ? v.map(x => x / sum) : p;
  });
}
function glbImport(buf) {
  let d = new DataView(buf);
  if (buf.byteLength < 20 || d.getUint32(0, true) !== 0x46546c67 || d.getUint32(4, true) !== 2 || d.getUint32(8, true) !== buf.byteLength) throw Error('Invalid GLB v2');
  let doc, bin;
  for (let i = 12; i + 8 <= buf.byteLength;) {
    let len = d.getUint32(i, true),
      type = d.getUint32(i + 4, true);
    i += 8;
    if (i + len > buf.byteLength) throw Error('Truncated GLB');
    if (type === 0x4e4f534a) doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, i, len)));
    if (type === 0x004e4942) bin = new DataView(buf, i, len);
    i += len;
  }
  if (!doc || !bin || doc.asset?.version !== '2.0') throw Error('Missing GLB data');
  if (doc.extensionsRequired?.length) throw Error('Required GLB extensions unsupported');
  if (doc.buffers?.length !== 1 || doc.buffers[0].uri) throw Error('External buffers unsupported');
  function acc(i) {
    let a = doc.accessors?.[i],
      v = doc.bufferViews?.[a?.bufferView],
      n = {
        SCALAR: 1,
        VEC2: 2,
        VEC3: 3,
        VEC4: 4,
        MAT4: 16
      }[a?.type],
      size = {
        5121: 1,
        5123: 2,
        5125: 4,
        5126: 4
      }[a?.componentType];
    if (!a || !v || !n || !size || a.sparse || v.buffer !== 0 || !Number.isInteger(a.count) || a.count < 0 || a.count > 180000) throw Error('Unsupported accessor');
    let start = (v.byteOffset || 0) + (a.byteOffset || 0),
      stride = v.byteStride || n * size;
    if (start < 0 || stride < n * size || start + (a.count - 1) * stride + n * size > bin.byteLength || start + (a.count - 1) * stride + n * size > (v.byteOffset || 0) + v.byteLength) throw Error('Invalid buffer bounds');
    let out = [];
    for (let j = 0; j < a.count; j++) {
      let row = [];
      for (let k = 0; k < n; k++) {
        let p = start + j * stride + k * size,
          val = a.componentType === 5126 ? bin.getFloat32(p, true) : a.componentType === 5125 ? bin.getUint32(p, true) : a.componentType === 5123 ? bin.getUint16(p, true) : bin.getUint8(p);
        if (a.normalized && a.componentType !== 5126) val /= a.componentType === 5121 ? 255 : a.componentType === 5123 ? 65535 : 4294967295;
        if (!Number.isFinite(val)) throw Error('Invalid vertex data');
        row.push(val);
      }
      out.push(row);
    }
    return out;
  }
  let nodes = doc.nodes || [];
  if (nodes.length > 256) throw Error('Maximum 256 nodes');
  let parents = nodes.map(() => -1);
  nodes.forEach((n, i) => (n.children || []).forEach(j => {
    if (!Number.isInteger(j) || j < 0 || j >= nodes.length || parents[j] !== -1) throw Error('Invalid node tree');
    parents[j] = i;
  }));
  let rigNodes = nodes.map((n, i) => ({
    name: String(n.name || 'Bone ' + i).slice(0, 80),
    parent: parents[i],
    matrix: mTRS(n),
    pose: [0, 0, 0]
  }));
  let world = rigMatrices({
      nodes: rigNodes
    }),
    meshNodes = nodes.map((n, i) => ({
      n,
      i
    })).filter(x => x.n.mesh !== undefined);
  if (meshNodes.length !== 1) throw Error('Import one mesh node per GLB for now');
  let {
      n,
      i
    } = meshNodes[0],
    mesh = doc.meshes?.[n.mesh];
  if (!mesh?.primitives?.length) throw Error('Missing mesh');
  let vertices = [],
    polygons = [],
    colors = [],
    normals = [],
    indices = [],
    weights = [],
    skin = n.skin === undefined ? null : doc.skins?.[n.skin];
  if (n.skin !== undefined && !skin) throw Error('Missing skin');
  for (let p of mesh.primitives) {
    if ((p.mode ?? 4) !== 4) throw Error('Only triangle meshes supported');
    let vs = acc(p.attributes?.POSITION),
      ns = p.attributes?.NORMAL !== undefined ? acc(p.attributes.NORMAL) : null,
      ix = p.indices !== undefined ? acc(p.indices).map(v => v[0]) : vs.map((_, j) => j);
    if (vs.some(v => v.length !== 3) || ix.length % 3 || ix.some(j => !Number.isInteger(j) || j < 0 || j >= vs.length)) throw Error('Invalid triangles');
    let offset = vertices.length;
    if (offset + vs.length > 30000 || polygons.length + ix.length / 3 > 60000) throw Error('Mesh exceeds 30k vertices or 60k triangles');
    let color = doc.materials?.[p.material]?.pbrMetallicRoughness?.baseColorFactor || [.7, .7, .7, 1],
      hex = '#' + color.slice(0, 3).map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
    vertices.push(...vs.map(v => skin ? v : mPoint(world[i], v)));
    normals.push(...vs.map((_, j) => ns ? skin ? ns[j] : norm(mPoint(world[i], ns[j], 0)) : null));
    for (let j = 0; j < ix.length; j += 3) {
      polygons.push(ix.slice(j, j + 3).map(k => k + offset));
      colors.push(hex);
    }
    if (skin) {
      let js = acc(p.attributes.JOINTS_0),
        ws = acc(p.attributes.WEIGHTS_0);
      if (js.length !== vs.length || ws.length !== vs.length) throw Error('Missing vertex weights');
      indices.push(...js);
      weights.push(...ws);
    }
  }
  let o = {
    type: 'mesh',
    name: String(mesh.name || nodes[i].name || 'Imported model').slice(0, 80),
    id: 1,
    pos: [0, 0, 0],
    rot: [0, 0, 0],
    scale: [1, 1, 1],
    color: '#b4b4b4',
    vertices,
    polygons,
    faceColors: colors,
    normals
  };
  if (skin) {
    if (!Array.isArray(skin.joints) || skin.joints.length > 128) throw Error('Maximum 128 joints');
    o.rig = {
      nodes: rigNodes,
      joints: skin.joints,
      inverse: skin.inverseBindMatrices === undefined ? skin.joints.map(mIdentity) : acc(skin.inverseBindMatrices),
      indices,
      weights
    };
  }
  return validate([o])[0];
}
let humanTemplate = null,
  humanMarkers = null,
  humanBases = {},
  humanTab = 'Body',
  humanIdle = false,
  humanIdleTime = 0,
  humanClip = 'Idle',
  humanFootIK = true,
  walkMocap = null;
const humanDefaults = {
  sex: 'Male',
  height: 1,
  build: 0,
  waist: 0,
  hips: 0,
  shoulders: 0,
  faceWidth: 0,
  jaw: 0,
  nose: 0,
  chin: 0,
  skin: '#b88e75',
  shirt: '#485b68',
  pants: '#504a43'
};
function humanShape(p, c) {
  let [x, y, z] = p;
  y *= 1.75 / (c.sex === 'Male' ? 1.8 : 1.66);
  let gauss = (m, s) => Math.exp(-((y - m) * (y - m)) / (s * s)),
    torso = Math.abs(x) < .27 ? 1 : Math.max(0, 1 - (Math.abs(x) - .27) * 8),
    female = c.sex === 'Female';
  let width = 1 + c.build * .14 + (c.waist * .18 + 0) * gauss(1.05, .15) * torso + (c.hips * .16 + 0) * gauss(.89, .13) * torso + (c.shoulders * .16 + 0) * gauss(1.40, .13);
  if (y > 1.48) width *= 1 + c.faceWidth * .13 + (c.jaw * .12 + 0) * gauss(1.56, .055);
  x *= width;
  z *= 1 + c.build * .10;
  if (y > 1.48 && z > .04) {
    z += c.nose * .018 * gauss(1.625, .035) * Math.exp(-x * x / .0005);
    z += c.chin * .018 * gauss(1.535, .035) * Math.exp(-x * x / .002);
  }
  return [x, y * c.height * (c.sex === 'Male' ? 1.8 : 1.66) / 1.75, z];
}
function humanRig(o, markers) {
  let c = o.human,
    defs = [['pelvis', null], ['spine-4', 'pelvis'], ['spine-3', 'spine-4'], ['spine-2', 'spine-3'], ['spine-1', 'spine-2'], ['neck', 'spine-1'], ['head', 'neck'], ['head-2', 'head']];
  for (let side of ['l', 'r']) defs.push([side + '-shoulder', 'spine-1'], [side + '-elbow', side + '-shoulder'], [side + '-hand', side + '-elbow'], [side + '-upper-leg', 'pelvis'], [side + '-knee', side + '-upper-leg'], [side + '-ankle', side + '-knee'], [side + '-foot-1', side + '-ankle']);
  for (let side of ['l', 'r']) for (let finger = 1; finger <= 5; finger++) for (let joint = 1; joint <= 3; joint++) {
    let name = side + '-finger-' + finger + '-' + joint;
    defs.push([name, joint === 1 ? side + '-hand' : side + '-finger-' + finger + '-' + (joint - 1)]);
  }
  let names = defs.map(x => x[0]),
    points = names.map(n => humanShape(markers[n], c)),
    nodes = defs.map(([name, parent], i) => {
      let j = names.indexOf(parent),
        p = points[i].map((v, k) => v - (j < 0 ? 0 : points[j][k]));
      return {
        name,
        parent: j,
        matrix: mTRS({
          translation: p
        }),
        pose: [0, 0, 0]
      };
    }),
    inverse = points.map(p => mTRS({
      translation: p.map(x => -x)
    })),
    indices = [],
    weights = [],
    children = nodes.map((_, i) => nodes.map((v, j) => v.parent === i ? j : -1).filter(j => j >= 0));
  function distance(p, a, b) {
    let d = V(b, a),
      q = V(p, a),
      t = clamp(dot(q, d) / Math.max(1e-9, dot(d, d)), 0, 1);
    return Math.hypot(...q.map((v, k) => v - t * d[k]));
  }
  for (let p of o.vertices) {
    let side = p[0] >= 0 ? 'l' : 'r',
      rank = nodes.map((n, i) => {
        let d = children[i].length ? Math.min(...children[i].map(j => distance(p, points[i], points[j]))) : Math.hypot(...V(p, points[i]));
        if (n.name.startsWith(side === 'l' ? 'r-' : 'l-')) d += .6;
        if (Math.abs(p[0]) > .28 && p[1] > .93 * c.height && p[1] < 1.5 * c.height && !/shoulder|elbow|hand|finger/.test(n.name)) d += .5;
        if (p[1] < .85 * c.height && !n.name.includes('leg') && !/knee|ankle|foot/.test(n.name)) d += .25;
        if (p[1] > 1.48 * c.height && !/head|neck/.test(n.name)) d += .2;
        return [i, d];
      }).sort((a, b) => a[1] - b[1]).slice(0, 4);
    let w = rank.map(x => 1 / Math.max(.015, x[1]) ** 4),
      sum = w.reduce((a, b) => a + b, 0);
    let chosen = rank.map(x => x[0]),
      ww = w.map(x => x / sum);
    let sidePrefix = side + '-',
      chains = [['shoulder', 'elbow', 'hand'], ['upper-leg', 'knee', 'ankle']];
    for (let chain of chains) {
      let [a, b, d] = chain.map(k => names.indexOf(sidePrefix + k)),
        pa = points[a],
        pb = points[b],
        pd = points[d],
        ab = V(pb, pa),
        bd = V(pd, pb),
        da = distance(p, pa, pb),
        db = distance(p, pb, pd),
        radius = chain[0] === 'shoulder' ? .105 : .14;
      let t1 = dot(V(p, pa), ab) / dot(ab, ab),
        t2 = dot(V(p, pb), bd) / dot(bd, bd);
      if (Math.min(da, db) > radius || t1 < .30 || t2 > 1.15) continue;
      let along = t2 > 0 ? t2 * Math.hypot(...bd) : (t1 - 1) * Math.hypot(...ab),
        u = clamp(.5 + along / (chain[0] === 'shoulder' ? .12 : .16), 0, 1);
      u = u * u * (3 - 2 * u);
      let hand = clamp((t2 - .78) / .30, 0, 1);
      hand = hand * hand * (3 - 2 * hand);
      chosen = [a, b, d, a];
      ww = [1 - u, u * (1 - hand), u * hand, 0];
      break;
    }
    let wrist = points[names.indexOf(sidePrefix + 'hand')];
    if (Math.hypot(...V(p, wrist)) < .24) {
      let candidates = [];
      for (let finger = 1; finger <= 5; finger++) for (let joint = 1; joint <= 3; joint++) {
        let k = names.indexOf(sidePrefix + 'finger-' + finger + '-' + joint),
          tip = humanShape(markers[sidePrefix + 'finger-' + finger + '-' + (joint + 1)], c),
          a = points[k],
          d = distance(p, a, tip);
        candidates.push({
          k,
          d
        });
      }
      candidates.sort((a, b) => a.d - b.d);
      let best = candidates[0],
        hand = names.indexOf(sidePrefix + 'hand');
      if (best.d < .035) {
        let pair = candidates.filter(v => Math.floor((v.k - 22) % 15 / 3) === Math.floor((best.k - 22) % 15 / 3)).slice(0, 2),
          w = pair.map(v => 1 / Math.max(.004, v.d) ** 3),
          sum = w.reduce((a, b) => a + b, 0),
          amount = clamp((.035 - best.d) / .015, 0, 1);
        chosen = [pair[0].k, pair[1].k, hand, hand];
        ww = [amount * w[0] / sum, amount * w[1] / sum, 1 - amount, 0];
      }
    }
    indices.push(chosen);
    weights.push(ww);
  }
  o.rig = {
    nodes,
    joints: nodes.map((_, i) => i),
    inverse,
    indices,
    weights
  };
}
function humanRebuild(o, withRig = true) {
  let c = o.human,
    base = humanBases[c.sex];
  o.vertices = base.vertices.map(p => humanShape(p, c));
  o.polygons = humanTemplate.polygons;
  o.normals = base.normals;
  o.faceColors = o.polygons.map(poly => {
    let p = poly.map(i => o.vertices[i]),
      y = p.reduce((a, v) => a + v[1], 0) / p.length / c.height,
      x = Math.abs(p.reduce((a, v) => a + v[0], 0) / p.length);
    return y < .96 ? c.pants : y < 1.46 && x < .38 ? c.shirt : y > 1.45 ? humanFaceColor(o, poly) : c.skin;
  });
  if (withRig) humanRig(o, base.joints);
}
function humanRigOverlay(o) {
  let w = rigMatrices(o.rig);
  rigOverlay = o.rig.nodes.map((n, i) => n.parent < 0 ? null : [transform(mPoint(w[n.parent], [0, 0, 0]), o), transform(mPoint(w[i], [0, 0, 0]), o)]).filter(Boolean);
}
async function loadWalkMocap() {
  try {
    let response = await fetch('assets/walk-mocap.json');
    if (!response.ok) throw Error('Walk clip unavailable');
    let d = await response.json();
    if (d.frames?.length < 260 || d.joints?.length !== 15) throw Error('Invalid walk clip');
    let frames = d.frames.slice(120, 250).filter((_, i) => i % 4 === 0),
      packed = Int16Array.from(frames.flat(2).map(v => Math.round(v * 100)));
    walkMocap = {
      joints: d.joints,
      packed,
      count: frames.length,
      fps: 30
    };
  } catch (e) {
    console.warn('Using procedural walk', e);
  }
}
loadWalkMocap();
async function loadHuman() {
  await loadFaceUnits();
  if (!humanTemplate) {
    let [a, b, c] = await Promise.all([fetch('assets/human-base.json'), fetch('assets/human-male.json'), fetch('assets/human-female.json')]);
    if (!a.ok || !b.ok || !c.ok) throw Error('Human assets unavailable');
    let [top, male, female] = await Promise.all([a.json(), b.json(), c.json()]);
    humanBases = {
      Male: male,
      Female: female
    };
    humanTemplate = top;
  }
}
async function upgradeHuman(source) {
  try {
    await loadHuman();
    let draft = {
      ...source,
      human: {
        ...humanDefaults
      }
    };
    humanRebuild(draft);
    await openHuman(draft);
  } catch (e) {
    status('Human upgrade failed: ' + e.message);
  }
}
async function openHuman(source = null) {
  if (studio || playing) return;
  try {
    await loadHuman();
    if (studio || playing) return;
    openStudio('mesh', source);
    let o = objs[0];
    if (!source) {
      o.name = 'Human character';
      o.human = {
        ...humanDefaults
      };
      o.pos = [0, 0, 0];
    }
    humanRebuild(o);
    humanIdle = false;
    humanTab = 'Body';
    $('studioTitle').textContent = 'Character Studio';
    cam.target = [0, .9, 0];
    cam.dist = 3.1;
    setMode('orbit');
    refresh();
    status('Character Studio · MakeHuman base');
  } catch (e) {
    status('Human editor failed: ' + e.message);
  }
}
// Humanoid motion layer: anatomical bone directions, contact constraints and pose blending.
let locomotionStates = new WeakMap();
const hRoles = ['pelvis', 'spine-2', 'head', ...['l', 'r'].flatMap(s => ['shoulder', 'elbow', 'hand', 'upper-leg', 'knee', 'ankle', 'foot-1'].map(n => s + '-' + n))];
let humanoidProfiles = new WeakMap();
