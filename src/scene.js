'use strict';

const $ = id => document.getElementById(id),
  cv = $('view'),
  ctx = cv.getContext('2d');
let objs = [],
  selected = null,
  mode = 'select',
  touch = false,
  playing = false,
  history = [],
  future = [],
  next = 1,
  cam = {
    yaw: .115,
    pitch: .255,
    dist: 15.3,
    target: [0, 2.14, -1.2]
  },
  keys = new Set(),
  player = null;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
  clone = x => JSON.parse(JSON.stringify(x));
const palette = {
  box: '#d59b5f',
  sphere: '#73b4e7',
  tree: '#599969',
  ground: '#6b9469'
};
function obj(type, name, p, s, c) {
  return {
    id: next++,
    type,
    name,
    pos: p,
    rot: [0, 0, 0],
    scale: s,
    color: c || palette[type]
  };
}
function defaults() {
  return Landscape.starter();
}
function snap() {
  return JSON.stringify(objs);
}
// Snapshot the asset library only across project loads. Ordinary brush and
// transform operations should not duplicate imported character data.
function historyEntry(kind='scene') {
  const entry = {kind,objects:snap(),selected};
  if(kind==='project'){
    entry.environment=Workspace.environment();
    entry.assets=clone(assets);
  }
  return entry;
}
function record(kind='scene') {
  $('undo').disabled = false;
  $('redo').disabled = true;
  history.push(historyEntry(kind));
  if (history.length > 60) history.shift();
  future = [];
}
function status(s) {
  $('status').textContent = s;
}
let studio = null;
let protectAutosave = false;
function persist() {
  if (studio) return;
  if (protectAutosave) {
    status('Prior autosave unreadable · Export this scene to save your work');
    return;
  }
  try {
    localStorage.setItem('forge-v1', snap());
  } catch (e) {
    status('Autosave unavailable · Use File → Export project');
  }
}
function refresh() {
  invalidate();
  if (selected !== null && !objs.some(o => o.id === selected)) selected = null;
  renderUI();
  persist();
}
function restore(s) {
  if (s.kind==='project'){
    Workspace.applyEnvironment(s.environment);
    assets=s.assets;
    persistAssets();assetUI();
  }
  if(typeof s==='string')objs=JSON.parse(s);
  else{objs=JSON.parse(s.objects);selected=s.selected}
  next = Math.max(0, ...objs.map(o => o.id)) + 1;
  refresh();
}
function select(id) {
  selected = id;
  renderUI();
  invalidate();
}
function add(type) {
  if (playing || studio || objs.length >= 400) return;
  record();
  let o = obj(type, type[0].toUpperCase() + type.slice(1), [0, type === 'ground' ? -.25 : type === 'tree' ? 0 : .5, 0], type === 'ground' ? [10, .5, 10] : [1, 1, 1]);
  objs.push(o);
  selected = o.id;
  refresh();
}
function addAssembly(kind) {
  if (playing) return;
  let base = objs.find(o => o.id === selected),
    x = base?.pos[0] || 0,
    z = base?.pos[2] || 0,
    y = topAt(x, z, 10000);
  if (!Number.isFinite(y)) y = 0;
  let parts = [];
  const part = (name, p, scale, color, type = 'box') => parts.push({
    name,
    p,
    scale,
    color,
    type
  });
  if (kind === 'house') {
    part('House floor', [0, .1, 0], [4, .2, 4], '#a98d6b');
    part('House back', [0, 1.5, -1.9], [4, 3, .2], '#c8b18c');
    for (let side of [-1, 1]) {
      part('House side', [side * 1.9, 1.5, 0], [.2, 3, 4], '#c8b18c');
      part('Doorway wall', [side * 1.35, 1.5, 1.9], [1.3, 3, .2], '#c8b18c');
    }
    part('Doorway lintel', [0, 2.6, 1.9], [1.4, .8, .2], '#c8b18c');
    part('House roof', [0, 3.15, 0], [4.3, .3, 4.3], '#794d43');
  } else if (kind === 'vase') {
    part('Vase body', [0, .55, 0], [.75, 1.1, .75], '#c57852', 'sphere');
    part('Vase neck', [0, 1.05, 0], [.35, .4, .35], '#c57852', 'sphere');
  } else {
    for (let i = 0; i < 12; i++) {
      let a = i * 2.399963,
        r = 1.5 + Math.sqrt(i + 1) * 1.4,
        dx = Math.cos(a) * r,
        dz = Math.sin(a) * r,
        gy = topAt(x + dx, z + dz, 10000);
      if (Number.isFinite(gy)) part('Forest tree', [dx, gy - y, dz], [.8 + i % 3 * .15, .8 + i % 3 * .15, .8 + i % 3 * .15], '#599969', 'tree');
    }
  }
  if (!parts.length || objs.length + parts.length > 400) {
    status('Not enough space or object capacity');
    return;
  }
  record();
  for (const p of parts) {
    let o = obj(p.type, p.name, [x + p.p[0], y + p.p[1], z + p.p[2]], p.scale, p.color);
    objs.push(o);
    selected = o.id;
  }
  refresh();
  status(kind + ' added as editable parts');
}
for (const id of ['house', 'vase', 'forest']) $(id).onclick = () => addAssembly(id);
let vertexIndex = 0;
function isPlayable(o) {
  return !!o && (!!o.actor || o.type === 'character' || o.human && o.rig);
}
function choosePlayer(o) {
  for (let c of objs) if (isPlayable(c)) c.isPlayer = c === o;
}
function resolvePlayer() {
  let candidates = objs.filter(isPlayable),
    marked = candidates.find(c => c.isPlayer);
  return marked || candidates.find(c => c.id === selected && (c.human || c.actor)) || candidates.find(c => c.actor) || candidates.find(c => c.human) || candidates.find(c => c.id === selected) || candidates[0] || null;
}
function refreshPlayerChoice() {
  let q = $('playerChoice');
  q.replaceChildren(new Option('Player: Auto', 'auto'));
  for (let o of objs.filter(isPlayable)) q.append(new Option('Player: ' + o.name, String(o.id)));
  q.value = String(objs.find(o => isPlayable(o) && o.isPlayer)?.id ?? 'auto');
  q.disabled = playing || !!studio;
  q.hidden = !!studio;
}
function renderUI() {
  refreshPlayerChoice();
  Workspace.sync();
  let h = $('hierarchy'),
    q = $('quick');
  h.replaceChildren();
  q.replaceChildren(new Option('Select object', ''));
  for (const o of objs) {
    let b = document.createElement('button');
    b.className = 'item' + (selected === o.id ? ' active' : '');
    Workspace.item(b, o);
    h.append(b);
    q.append(new Option(o.name, o.id));
  }
  h.classList.toggle('empty', ![...h.children].some(b=>!b.hidden));
  q.value = selected ?? '';
  let panel = $('inspector');
  panel.replaceChildren();
  let o = objs.find(o => o.id === selected);
  if (!o) {
    panel.replaceChildren();
    return;
  }
  let name = document.createElement('input');
  name.className = 'full';
  name.value = o.name;
  name.maxLength = 80;
  name.onchange = () => {
    record();
    o.name = name.value || 'Object';
    refresh();
  };
  name.setAttribute('aria-label', 'Object name');
  panel.append(name);
  $('studioPlayer').hidden = !(studio && isPlayable(o));
  $('studioSave').classList.toggle('primary',!!studio&&!isPlayable(o));
  if (studio && o.actor) {
    Actors.inspect(panel, o);
    return;
  }
  if (studio && o.human) {
    humanInspector(panel, o);
    return;
  }
  for (const [label, prop] of [['Position', 'pos'], ['Rotation (°)', 'rot'], ['Scale', 'scale']]) {
    let l = document.createElement('div');
    l.className = 'label';
    l.textContent = label + '  X / Y / Z';
    panel.append(l);
    let r = document.createElement('div');
    r.className = 'field';
    o[prop].forEach((v, i) => {
      let n = document.createElement('input');
      n.type = 'number';
      n.step = prop === 'rot' ? 5 : .1;
      n.value = +v.toFixed(3);
      n.setAttribute('aria-label', label + ' ' + 'XYZ'[i]);
      n.title = 'XYZ'[i] + ' axis';
      n.onchange = () => {
        let x = Number(n.value);
        if (!Number.isFinite(x)) return;
        record();
        o[prop][i] = prop === 'scale' ? clamp(x, .05, 100) : clamp(x, -10000, 10000);
        refresh();
      };
      r.append(n);
    });
    panel.append(r);
  }
  let c = document.createElement('input');
  c.type = 'color';
  c.value = o.color;
  c.className = 'full';
  c.onchange = () => {
    record();
    o.color = c.value;
    refresh();
  };
  if (o.actor) Actors.editor(panel, o);else {
    let row = document.createElement('label');
    row.className = 'row objectColor';
    row.append('Color', c);
    panel.append(row);
  }
  if (o.type === 'character') {
    if (studio) {
      characterInspector(panel, o);
      animationInspector(panel, o);
    } else {
      let b = document.createElement('button');
      b.className = 'full';
      b.textContent = 'Edit in Character Studio';
      b.onclick = () => openStudio('character', o);
      panel.append(b);
      let p = document.createElement('button');
      p.className = 'full';
      p.textContent = o.isPlayer ? 'Active player' : 'Use as player';
      p.onclick = () => {
        record();
        choosePlayer(o);
        refresh();
      };
      panel.append(p);
    }
  }
  if (!studio && o.human) {
    let p = document.createElement('button');
    p.className = 'full';
    p.textContent = o.isPlayer ? 'Active player' : 'Use as player';
    p.onclick = () => {
      record();
      choosePlayer(o);
      refresh();
    };
    panel.append(p);
  }
  if (!studio && o.type === 'mesh') {
    let b = document.createElement('button');
    b.className = 'full';
    b.textContent = 'Edit in Model Studio';
    b.onclick = () => o.human ? openHuman(o) : o.name === 'MakeHuman base' ? upgradeHuman(o) : openStudio('mesh', o);
    if (o.human || o.name === 'MakeHuman base') b.textContent = 'Edit in Character Studio';
    panel.append(b);
  }
  if (!o.actor && (studio && o.type === 'mesh' || mode === 'meshMode')) {
    let btn = document.createElement('button');
    btn.className = 'full';
    btn.textContent = o.type === 'mesh' ? 'Edit vertices' : 'Convert box to mesh';
    btn.disabled = o.type !== 'mesh' && o.type !== 'box';
    btn.onclick = () => {
      if (o.type === 'box') {
        record();
        o.type = 'mesh';
        o.vertices = clone(cube);
        o.polygons = clone(indices);
        vertexIndex = 0;
        refresh();
      }
      setMode('meshMode');
    };
    panel.append(btn);
    if (o.type === 'mesh') {
      if (o.rig) rigInspector(panel, o);else if (!o.faceColors) meshInspector(panel, o);else panel.append(document.createTextNode(o.vertices.length + ' imported vertices'));
    }
  }
  for (const [label, fn] of [['Duplicate', () => {
    record();
    if (objs.length >= 400) return;
    let n = clone(o);
    n.id = next++;
    if (isPlayable(n)) n.isPlayer = false;
    n.name += ' copy';
    n.pos[0] += 1;
    objs.push(n);
    selected = n.id;
    refresh();
  }], ['Delete', () => {
    record();
    objs = objs.filter(x => x.id !== o.id);
    selected = null;
    refresh();
  }]]) {
    let b = document.createElement('button');
    b.className = 'full';
    b.textContent = label;
    b.classList.add('objectAction');
    b.onclick = fn;
    panel.append(b);
  }
}
