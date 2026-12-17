'use strict';

function humanInspector(panel, o) {
  let title = document.createElement('h3');
  title.textContent = 'Human character';
  panel.append(title);
  let tabs = document.createElement('div');
  tabs.className = 'toolbar';
  for (let t of ['Body', 'Face', 'Appearance', 'Skeleton', 'Controls', 'Motion Capture', 'Animations']) {
    let b = document.createElement('button');
    b.textContent = t;
    b.className = t === humanTab ? 'active' : '';
    b.onclick = () => {
      humanTab = t;
      if (t === 'Face') {
        humanIdle = false;
        cam.target = [0, faceFit(o).eyeY - .035 * o.human.height, .095];
        cam.dist = .38;
        cam.yaw = 0;
        cam.pitch = 0;
      } else {
        cam.target = [0, .9 * o.human.height, 0];
        cam.dist = 3.1;
      }
      renderUI();
      invalidate();
    };
    tabs.append(b);
  }
  panel.append(tabs);
  if (humanTab === 'Motion Capture') {
    motionCaptureInspector(panel, o);
    return;
  }
  if (humanTab === 'Animations') {
    animationLibraryInspector(panel, o);
    return;
  }
  let clip = document.createElement('select');
  clip.className = 'full';
  for (let v of ['Idle', 'Walk', 'Native walk', 'Run', 'Native idle', 'Native run', 'Locomotion blend', 'Captured animation', 'Animation sequence', 'Bend test']) clip.append(new Option(v === 'Walk' ? 'Walk · legacy blend' : v === 'Native idle' ? 'Native idle · recorded' : v, v));
  clip.value = humanClip;
  clip.onchange = () => {
    humanClip = clip.value;
    o.captureFacePreview = {};
    humanIdleTime = 0;
    locomotionStates.delete(o);
    previewBlendStates.delete(o);
    renderUI();
    invalidate();
  };
  panel.append(clip);
  if (humanClip === 'Locomotion blend') {
    let label = document.createElement('label');
    label.className = 'label';
    label.style.display = 'block';
    let value = document.createElement('span'),
      slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'full';
    slider.min = 0;
    slider.max = 3.6;
    slider.step = .05;
    slider.value = previewSpeed;
    slider.setAttribute('aria-label', 'Locomotion speed');
    let update = () => {
      value.textContent = 'Speed ' + previewSpeed.toFixed(2) + ' m/s · ' + (previewSpeed < .05 ? 'Idle' : previewSpeed <= 1.45 ? 'Idle / Walk' : 'Walk / Run');
    };
    update();
    slider.oninput = () => {
      previewSpeed = Number(slider.value);
      update();
      invalidate();
    };
    label.append(value, slider);
    panel.append(label);
    let buttons = document.createElement('div');
    buttons.className = 'toolbar';
    for (let [name, speed] of [['Idle', 0], ['Walk', 1.45], ['Run', 3.6]]) {
      let button = document.createElement('button');
      button.textContent = name;
      button.onclick = () => {
        previewSpeed = speed;
        slider.value = speed;
        update();
        if (!humanIdle) {
          humanIdle = true;
          humanIdleTime = 0;
          renderUI();
        }
        invalidate();
      };
      buttons.append(button);
    }
    panel.append(buttons);
  }
  let ik = document.createElement('label');
  ik.className = 'label';
  let check = document.createElement('input');
  check.type = 'checkbox';
  check.checked = humanFootIK;
  check.onchange = () => {
    humanFootIK = check.checked;
    invalidate();
  };
  ik.append(check, document.createTextNode(' Ground-aware foot IK'));
  panel.append(ik);
  let idle = document.createElement('button');
  idle.className = 'full';
  idle.textContent = humanIdle ? 'Stop preview' : 'Play ' + humanClip.toLowerCase() + ' preview';
  idle.onclick = () => {
    humanIdle = !humanIdle;
    humanIdleTime = 0;
    if (!humanIdle) {
      locomotionStates.delete(o);
      o.rig.nodes.forEach(n => {
        n.pose = [0, 0, 0];
        n.motionRotation = null;
        n.motionOffset = null;
      });
    }
    ;
    renderUI();
    invalidate();
  };
  panel.append(idle);
  if (humanTab === 'Controls') {
    for (let [key, label] of [['lookYaw', 'Head turn'], ['lookPitch', 'Head tilt'], ['spineLean', 'Spine lean'], ['armL', 'Left arm reach'], ['armR', 'Right arm reach'], ['gripL', 'Left grip'], ['gripR', 'Right grip']]) {
      let l = document.createElement('label');
      l.className = 'label';
      l.textContent = label;
      let input = document.createElement('input');
      input.type = 'range';
      input.className = 'full';
      input.min = key.startsWith('grip') ? 0 : -layerRanges[key];
      input.max = layerRanges[key];
      input.step = key.startsWith('grip') ? .05 : 1;
      input.value = bodyLayers(o)[key] || 0;
      input.setAttribute('aria-label', label);
      input.oninput = () => {
        bodyLayers(o)[key] = Number(input.value);
        if (!humanIdle) {
          for (let n of o.rig.nodes) {
            n.pose = [0, 0, 0];
            n.motionRotation = null;
          }
          applyBodyLayers(o);
        }
        invalidate();
      };
      l.append(input);
      panel.append(l);
    }
    return;
  }
  if (humanTab === 'Skeleton') {
    let b = document.createElement('button');
    b.className = 'full';
    b.textContent = showRig ? 'Hide skeleton' : 'Show skeleton';
    b.onclick = () => {
      showRig = !showRig;
      renderUI();
      invalidate();
    };
    panel.append(b);
    rigInspector(panel, o);
    return;
  }
  function control(label, key, type, min, max) {
    let l = document.createElement('label');
    l.className = 'label';
    l.style.display = 'block';
    l.textContent = label;
    let n = document.createElement(type === 'select' ? 'select' : 'input');
    n.className = 'full';
    if (type === 'select') {
      for (let v of ['Male', 'Female']) n.append(new Option(v, v));
    } else {
      n.type = type;
      if (type === 'range') {
        n.min = min;
        n.max = max;
        n.step = .05;
      }
    }
    n.value = o.human[key];
    n.setAttribute('aria-label', label);
    n.onchange = () => {
      record();
      o.human[key] = type === 'range' ? Number(n.value) : n.value;
      humanRebuild(o);
      refresh();
    };
    l.append(n);
    panel.append(l);
  }
  if (humanTab === 'Body') {
    control('Body preset', 'sex', 'select');
    for (let [label, k] of [['Height', 'height'], ['Build', 'build'], ['Waist', 'waist'], ['Hips', 'hips'], ['Shoulders', 'shoulders']]) control(label, k, 'range', k === 'height' ? .8 : -1, k === 'height' ? 1.2 : 1);
  }
  if (humanTab === 'Face') {
    let faceTitle = document.createElement('h3');
    faceTitle.textContent = 'Expression rig';
    panel.append(faceTitle);
    let demo = document.createElement('div');
    demo.className = 'toolbar';
    for (let [name, values] of [['Neutral', {}], ['Open mouth', {
      jawOpen: 1
    }], ['Smile', {
      mouthSmileLeft: 1,
      mouthSmileRight: 1
    }], ['Blink', {
      eyeBlinkLeft: 1,
      eyeBlinkRight: 1
    }], ['Surprise', {
      jawOpen: .65,
      browInnerUp: .8,
      eyeWideLeft: .65,
      eyeWideRight: .65
    }], ['Natural smile', {
      mouthSmileLeft: .75,
      mouthSmileRight: .85,
      cheekSquintLeft: .45,
      cheekSquintRight: .5,
      eyeSquintLeft: .15,
      eyeSquintRight: .2,
      mouthUpperUpLeft: .22,
      mouthUpperUpRight: .26,
      jawOpen: .18
    }], ['Concern', {
      browInnerUp: .7,
      mouthFrownLeft: .35,
      mouthFrownRight: .45
    }], ['Anger', {
      browDownLeft: .7,
      browDownRight: .7,
      noseSneerLeft: .35,
      noseSneerRight: .35
    }], ['Look left', {
      eyeLookOutLeft: .7,
      eyeLookInRight: .7
    }]]) {
      let b = document.createElement('button');
      b.textContent = name;
      b.onclick = () => {
        humanIdle = false;
        o.captureFacePreview = {
          ...values
        };
        renderUI();
        invalidate();
      };
      demo.append(b);
    }
    panel.append(demo);
    headLabInspector(panel, o);
    let photo = document.createElement('input');
    photo.type = 'file';
    photo.accept = 'image/*';
    photo.hidden = true;
    let photoButton = document.createElement('button');
    photoButton.className = 'full';
    photoButton.textContent = 'AI expression from photo';
    photoButton.onclick = () => photo.click();
    photo.onchange = async () => {
      if (!photo.files[0]) return;
      photoButton.disabled = true;
      try {
        status('Analyzing reference photo locally…');
        let reference = await expressionFromPhoto(photo.files[0]);
        if (studio && objs[0] === o) {
          humanIdle = false;
          let lab = headLabState(o);
          lab.reference = reference;
          lab.fit = null;
          o.captureFacePreview = reference.weights;
          if (lab.active && lab.asset) {
            try {
              lab.fit = fitHeadLabState(lab);
              o.captureFacePreview = {
                ...reference.weights,
                ...lab.fit.weights
              };
            } catch (e) {
              console.warn('Landmark fitting unavailable', e);
            }
          }
          renderUI();
          invalidate();
          status('Reference expression applied · inspect and refine');
        }
      } catch (e) {
        status('Photo reference: ' + e.message);
      } finally {
        photoButton.disabled = false;
        photo.value = '';
      }
    };
    panel.append(photoButton, photo);
    let exportButton = document.createElement('button');
    exportButton.className = 'full';
    exportButton.textContent = 'Export expression preset';
    exportButton.onclick = () => {
      let a = document.createElement('a'),
        url = URL.createObjectURL(new Blob([JSON.stringify({
          format: 'forge-expression-1',
          weights: o.captureFacePreview || {}
        }, null, 2)], {
          type: 'application/json'
        }));
      a.href = url;
      a.download = 'expression.forge.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    let importButton = document.createElement('button'),
      presetFile = document.createElement('input');
    presetFile.type = 'file';
    presetFile.accept = '.json';
    presetFile.hidden = true;
    importButton.className = 'full';
    importButton.textContent = 'Import expression preset';
    importButton.onclick = () => presetFile.click();
    presetFile.onchange = async () => {
      try {
        let data = JSON.parse(await presetFile.files[0].text());
        if (data.format !== 'forge-expression-1') throw Error('Invalid expression');
        o.captureFacePreview = Object.fromEntries(faceChannels.filter(k => Number.isFinite(data.weights?.[k])).map(k => [k, clamp(data.weights[k], 0, 1)]));
        humanIdle = false;
        renderUI();
        invalidate();
      } catch (e) {
        status('Expression import: ' + e.message);
      }
    };
    panel.append(exportButton, importButton, presetFile);
    let note = document.createElement('p');
    note.className = 'label';
    note.textContent = 'Facial actions combine independently. Import a real or AI-generated portrait, then refine the expression.';
    panel.append(note);
    for (let k of faceChannels) {
      let l = document.createElement('label');
      l.className = 'label';
      l.textContent = k;
      let slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'full';
      slider.min = 0;
      slider.max = 1;
      slider.step = .05;
      slider.value = o.captureFacePreview?.[k] || 0;
      slider.setAttribute('aria-label', k);
      slider.oninput = () => {
        humanIdle = false;
        (o.captureFacePreview || (o.captureFacePreview = {}))[k] = Number(slider.value);
        invalidate();
      };
      l.append(slider);
      panel.append(l);
    }
  }
  if (humanTab === 'Face') for (let [label, k] of [['Face width', 'faceWidth'], ['Jaw', 'jaw'], ['Nose', 'nose'], ['Chin', 'chin']]) control(label, k, 'range', -1, 1);
  if (humanTab === 'Appearance') for (let [label, k] of [['Skin', 'skin'], ['Shirt', 'shirt'], ['Pants', 'pants']]) control(label, k, 'color');
  let note = document.createElement('p');
  note.className = 'label';
  note.textContent = 'Shape changes reset the skeleton to its rest pose.';
  panel.append(note);
}
function rigInspector(panel, o) {
  let r = o.rig;
  if (!r) return;
  let label = document.createElement('h3');
  label.textContent = 'Weighted skeleton · ' + r.joints.length + ' joints';
  panel.append(label);
  let pick = document.createElement('select');
  pick.className = 'full';
  r.joints.forEach(j => pick.append(new Option(r.nodes[j].name, j)));
  let fields = document.createElement('div');
  fields.className = 'field';
  function update() {
    fields.replaceChildren();
    let b = r.nodes[Number(pick.value)];
    for (let i = 0; i < 3; i++) {
      let n = document.createElement('input');
      n.type = 'number';
      n.min = -180;
      n.max = 180;
      n.step = 5;
      n.value = b.pose[i];
      n.setAttribute('aria-label', 'Bone rotation ' + 'XYZ'[i]);
      n.onchange = () => {
        record();
        b.pose[i] = clamp(Number(n.value) || 0, -180, 180);
        refresh();
      };
      fields.append(n);
    }
  }
  pick.onchange = update;
  panel.append(pick, fields);
  update();
  let reset = document.createElement('button');
  reset.className = 'full';
  reset.textContent = 'Reset skeleton pose';
  reset.onclick = () => {
    record();
    r.nodes.forEach(n => n.pose = [0, 0, 0]);
    refresh();
  };
  panel.append(reset);
}
