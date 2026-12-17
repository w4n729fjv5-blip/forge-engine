'use strict';

let assets = [];
try {
  let a = JSON.parse(localStorage.getItem('forge-assets') || '[]');
  if (Array.isArray(a)) assets = validate(a.slice(0, 40)).filter(o => o.type === 'mesh' || o.type === 'box' || o.type === 'sphere' || o.type === 'tree' || o.type === 'character' || o.type === 'actor' || o.type === 'landmark');
} catch (e) {}
function persistAssets() {
  try {
    localStorage.setItem('forge-assets', JSON.stringify(assets.map((a, i) => ({
      ...a,
      id: i + 1
    }))));
  } catch (e) {
    status('Asset storage full; export project to preserve assets');
  }
}
function assetUI() {
  let q = $('assetList');
  q.replaceChildren(new Option('Saved models', ''));
  assets.forEach((a, i) => q.append(new Option(a.name, i)));
}
assetUI();
function openStudio(kind, source = null) {
  if (playing || studio) return;
  studio = {
    objs,
    selected,
    next,
    cam: clone(cam),
    mode,
    history,
    future,
    sourceId: source?.id ?? null
  };
  history = [];
  future = [];
  let o = source ? clone(source) : obj(kind, kind === 'character' ? 'New character' : 'New model', [0, 0, 0], [1, 1, 1], kind === 'character' ? '#477d9f' : '#d59b5f');
  if (!source) {
    if (kind === 'actor') {
      o.name = 'Rowan';
      o.actor = Wayfarers.preset({
        base: 'Rowan'
      });
    } else if (kind === 'character') o.character = {
      ...characterDefaults
    };else {
      o.vertices = clone(cube);
      o.polygons = clone(indices);
    }
  }
  if (kind === 'character') o.character = {
    ...characterDefaults,
    ...o.character
  };
  o.pos = [0, kind === 'character' || o.human || o.actor ? 0 : .5, 0];
  o.rot = [0, 0, 0];
  o.scale = [1, 1, 1];
  objs = [o];
  selected = o.id;
  vertexIndex = 0;
  animPreview = {
    id: null,
    time: 0,
    playing: false,
    clip: 'Idle'
  };
  cam = {
    yaw: .28,
    pitch: .18,
    dist: kind === 'character' ? 4.5 : 3.8,
    target: [0, kind === 'character' ? 1 : .5, 0]
  };
  document.body.classList.add('studio');
  document.body.classList.toggle('actorStudio', !!o.actor);
  $('studioNav').hidden = false;
  $('studioTitle').textContent = kind === 'character' || o.actor ? 'Character Studio' : 'Model Studio';
  setMode(kind === 'character' || o.actor ? 'orbit' : 'meshMode');
  status('Studio draft · Save to add to project');
  invalidate();
}
function closeStudio(save, asPlayer = false) {
  if (!studio) return;
  cancelCapture();
  humanIdle = false;
  let draft = objs.find(o => o.id === selected) || objs[0],
    old = studio;
  if (save && (!draft || !asPlayer && assets.length >= 40 && !(draft.actor && old.sourceId !== null) || asPlayer && (!isPlayable(draft) || old.sourceId === null && old.objs.length >= 400))) {
    status('No draft or asset library full');
    return;
  }
  let result = save ? clone(draft) : null;
  if (result?.human) delete result.captureFacePreview;
  if (result?.human && result.rig) result.rig.nodes.forEach(n => {
    n.pose = [0, 0, 0];
    delete n.motionRotation;
    delete n.motionOffset;
  });
  studio = null;
  objs = old.objs;
  selected = old.selected;
  next = old.next;
  cam = old.cam;
  history = old.history;
  future = old.future;
  animPreview = {
    id: null,
    time: 0,
    playing: false,
    clip: 'Idle'
  };
  document.body.classList.remove('studio', 'actorStudio');
  $('studioNav').hidden = true;
  if (result) {
    result.isPlayer = false;
    if (assets.length < 40 && !(result.actor && old.sourceId !== null)) {
      assets.push(clone(result));
      persistAssets();
      assetUI();
    }
    if (old.sourceId !== null) {
      let i = objs.findIndex(o => o.id === old.sourceId);
      if (i >= 0) {
        record();
        let original = objs[i];
        objs[i] = {
          ...result,
          id: original.id,
          pos: original.pos,
          rot: original.rot,
          scale: original.scale,
          isPlayer: original.isPlayer
        };
        selected = original.id;
      }
    }
    if (asPlayer) {
      let target = old.sourceId !== null ? objs.find(o => o.id === old.sourceId) : null;
      if (!target) {
        record();
        target = {
          ...result,
          id: next++,
          pos: [0, 0, 0],
          rot: [0, 0, 0],
          scale: [1, 1, 1]
        };
        let floor = topAt(0, 0, 100);
        target.pos[1] = Number.isFinite(floor) ? floor : 0;
        objs.push(target);
      }
      choosePlayer(target);
      selected = target.id;
      status(target.name + ' is now the playable character');
    } else if (result.actor && old.sourceId !== null) status('Character updated');else status('Saved to project asset library · Insert asset to place a copy');
  } else status('Studio closed without saving');
  refresh();
  setMode(old.mode);
}
$('importGLB').onclick = () => {
  if (!studio && !playing) $('glbFile').click();
};
$('glbFile').onchange = async e => {
  try {
    let f = e.target.files[0];
    if (!f) return;
    if (f.size > 20000000) throw Error('GLB exceeds 20 MB');
    let buf = await f.arrayBuffer(),
      preset = await Wayfarers.recognize(buf);
    if (studio || playing) return;
    if (preset) {
      Actors.open(null, preset);
      status('Wayfarer appearance imported · Save to keep it');
      return;
    }
    let o = glbImport(buf);
    openStudio('mesh');
    o.id = objs[0].id;
    objs = [o];
    selected = o.id;
    cam.target = [0, 1, 0];
    setMode('orbit');
    refresh();
    status('GLB imported · Save to project');
  } catch (err) {
    status('GLB import failed: ' + err.message);
  } finally {
    e.target.value = '';
  }
};
$('humanBase').onclick = () => openHuman();
$('studioModel').onclick = $('modelNew').onclick = () => openStudio('mesh');
$('studioCharacter').onclick = $('characterNew').onclick = () => Actors.open();
$('studioSave').onclick = () => closeStudio(true);
$('studioPlayer').onclick = () => closeStudio(true, true);
$('studioCancel').onclick = () => closeStudio(false);
$('assetSave').onclick = () => {
  let o = objs.find(o => o.id === selected);
  if (!o || o.type === 'ground' || assets.length >= 40) return;
  assets.push(clone(o));
  try {
    localStorage.setItem('forge-assets', JSON.stringify(assets.map((a, i) => ({
      ...a,
      id: i + 1
    }))));
    status('Reusable asset saved locally');
  } catch (e) {
    status('Asset storage full; session only');
  }
  assetUI();
};
$('assetAdd').onclick = () => {
  let k = $('assetList').value;
  if (k === '' || playing || objs.length >= 400) return;
  let a = assets[Number(k)];
  if (!a) return;
  record();
  let o = clone(a);
  o.id = next++;
  if (isPlayable(o)) o.isPlayer = false;
  o.pos = [0, o.type === 'character' || o.human || o.actor || o.type === 'landmark' || o.type === 'tree' ? 0 : .5, 0];
  objs.push(o);
  selected = o.id;
  refresh();
};
cv.addEventListener('dblclick', e => e.preventDefault());
