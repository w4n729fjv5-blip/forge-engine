'use strict';

const characterDefaults = {
  height: 1,
  width: 1,
  head: 1,
  arms: 1,
  legs: 1,
  skin: '#c99772',
  hair: '#493426',
  shirt: '#477d9f',
  pants: '#384657',
  hairStyle: 'Short',
  outfit: 'Tunic',
  eye: '#426b83',
  brow: '#493426',
  boots: '#45382f',
  belt: '#694d35',
  nose: 1,
  jaw: 1,
  eyeSpacing: 1
};
const characterRanges = {
  height: [.7, 1.35],
  width: [.65, 1.5],
  head: [.75, 1.35],
  arms: [.7, 1.35],
  legs: [.7, 1.35],
  nose: [.65, 1.5],
  jaw: [.75, 1.3],
  eyeSpacing: [.75, 1.3]
};
const characterPresets = {
  Adventurer: {
    shirt: '#477d9f',
    pants: '#384657',
    hairStyle: 'Short',
    outfit: 'Tunic'
  },
  Villager: {
    shirt: '#a58a54',
    pants: '#695343',
    hairStyle: 'Long',
    outfit: 'Tunic'
  },
  Guard: {
    width: 1.2,
    shirt: '#9da7b6',
    pants: '#4b5364',
    hairStyle: 'Bald',
    outfit: 'Armor'
  }
};
function characterInspector(panel, o) {
  let c = o.character;
  let h = document.createElement('h3');
  h.textContent = 'Character creator';
  panel.append(h);
  let preset = document.createElement('select');
  preset.className = 'full';
  preset.append(new Option('Choose preset', ''));
  Object.keys(characterPresets).forEach(k => preset.append(new Option(k, k)));
  preset.onchange = () => {
    if (!preset.value) return;
    record();
    o.character = {
      ...characterDefaults,
      ...characterPresets[preset.value]
    };
    refresh();
  };
  panel.append(preset);
  function field(label, key, make) {
    let l = document.createElement('label');
    l.className = 'label';
    l.style.display = 'block';
    l.textContent = label;
    let n = make();
    n.className = 'full';
    n.setAttribute('aria-label', label);
    n.value = c[key];
    n.onchange = () => {
      record();
      c[key] = n.type === 'range' ? Number(n.value) : n.value;
      refresh();
    };
    l.append(n);
    panel.append(l);
  }
  for (let [key, range] of Object.entries(characterRanges)) field(key[0].toUpperCase() + key.slice(1) + ' ' + c[key].toFixed(2), key, () => {
    let n = document.createElement('input');
    n.type = 'range';
    n.min = range[0];
    n.max = range[1];
    n.step = .05;
    return n;
  });
  for (let key of ['skin', 'hair', 'shirt', 'pants', 'eye', 'brow', 'boots', 'belt']) field(key[0].toUpperCase() + key.slice(1), key, () => {
    let n = document.createElement('input');
    n.type = 'color';
    return n;
  });
  for (let [key, choices] of [['hairStyle', ['Bald', 'Short', 'Long', 'Spiky']], ['outfit', ['Tunic', 'Armor', 'Robe']]]) field(key === 'hairStyle' ? 'Hairstyle' : 'Outfit', key, () => {
    let n = document.createElement('select');
    choices.forEach(v => n.append(new Option(v, v)));
    return n;
  });
}
const poseKeys = ['leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'leftElbow', 'rightElbow', 'leftKnee', 'rightKnee', 'leftWrist', 'rightWrist', 'leftAnkle', 'rightAnkle', 'spine', 'neck', 'lift'],
  zeroPose = () => Object.fromEntries(poseKeys.map(k => [k, 0]));
const clips = ['Idle', 'Walk', 'Run', 'Jump', 'Attack', 'Custom'];
let animPreview = {
    id: null,
    time: 0,
    playing: false,
    clip: 'Idle'
  },
  playerModel = null,
  playAnimTime = 0;
function duration(clip) {
  return {
    Idle: 2,
    Walk: 1,
    Run: .65,
    Jump: .85,
    Attack: .6,
    Custom: 2
  }[clip] || 2;
}
function baseAnimationPose(clip, t, frames = []) {
  let d = duration(clip),
    q = clamp(t / d, 0, 1),
    a = Math.sin(q * Math.PI * 2);
  if (clip === 'Custom') {
    if (!frames.length) return zeroPose();
    let left = frames[0],
      right = frames[frames.length - 1];
    for (let i = 0; i < frames.length - 1; i++) if (t >= frames[i].t && t <= frames[i + 1].t) {
      left = frames[i];
      right = frames[i + 1];
      break;
    }
    let f = clamp((t - left.t) / Math.max(.001, right.t - left.t), 0, 1);
    return Object.fromEntries(poseKeys.map(k => [k, (left.pose[k] || 0) + ((right.pose[k] || 0) - (left.pose[k] || 0)) * f]));
  }
  if (clip === 'Walk' || clip === 'Run') {
    let m = clip === 'Run' ? 48 : 28;
    return {
      leftArm: -a * m,
      rightArm: a * m,
      leftLeg: a * m,
      rightLeg: -a * m,
      lift: Math.abs(a) * (clip === 'Run' ? .075 : .025)
    };
  }
  if (clip === 'Jump') return {
    leftArm: -70 * Math.sin(q * Math.PI),
    rightArm: -70 * Math.sin(q * Math.PI),
    leftLeg: 35 * Math.sin(q * Math.PI),
    rightLeg: -25 * Math.sin(q * Math.PI),
    lift: 0
  };
  if (clip === 'Attack') return {
    ...zeroPose(),
    rightArm: -115 * Math.sin(q * Math.PI),
    leftArm: 25 * Math.sin(q * Math.PI)
  };
  return {
    ...zeroPose(),
    leftArm: a * 2,
    rightArm: -a * 2,
    lift: Math.abs(a) * .008
  };
}
function animationPose(clip, t, frames = []) {
  let p = {
    ...zeroPose(),
    ...baseAnimationPose(clip, t, frames)
  };
  if (clip === 'Run' || clip === 'Walk') {
    p.leftKnee = Math.max(0, -p.leftLeg) * 1.4;
    p.rightKnee = Math.max(0, -p.rightLeg) * 1.4;
    p.leftElbow = -15 - Math.abs(p.leftArm) * .5;
    p.rightElbow = -15 - Math.abs(p.rightArm) * .5;
    p.spine = clip === 'Run' ? 12 : 3;
  } else if (clip === 'Jump') {
    p.leftKnee = p.rightKnee = 35 * Math.sin(t / duration(clip) * Math.PI);
    p.leftElbow = p.rightElbow = -25;
  }
  return p;
}
let showRig = false;
function animationInspector(panel, o) {
  let title = document.createElement('h3');
  title.textContent = 'Animation';
  panel.append(title);
  let rig = document.createElement('button');
  rig.className = 'full';
  rig.textContent = showRig ? 'Hide skeleton' : 'Show skeleton';
  rig.onclick = () => {
    showRig = !showRig;
    renderUI();
    invalidate();
  };
  panel.append(rig);
  if (animPreview.id !== o.id) animPreview = {
    id: o.id,
    time: 0,
    playing: false,
    clip: 'Idle'
  };
  let frames = o.keyframes || [];
  let chooser = document.createElement('select');
  chooser.className = 'full';
  chooser.id = 'animationClip';
  clips.forEach(c => chooser.append(new Option(c, c)));
  chooser.value = animPreview.clip;
  chooser.onchange = () => {
    animPreview.clip = chooser.value;
    animPreview.time = 0;
    animPreview.playing = false;
    renderUI();
    invalidate();
  };
  panel.append(chooser);
  let row = document.createElement('div');
  row.className = 'toolbar';
  function button(text, fn) {
    let b = document.createElement('button');
    b.textContent = text;
    b.onclick = fn;
    row.append(b);
    return b;
  }
  button(animPreview.playing ? 'Pause' : 'Preview', () => {
    animPreview.playing = !animPreview.playing;
    renderUI();
    invalidate();
  });
  button('Stop', () => {
    animPreview.playing = false;
    animPreview.time = 0;
    renderUI();
    invalidate();
  });
  button('Use as player', () => {
    record();
    choosePlayer(o);
    refresh();
    status(o.name + ' selected as player');
  });
  panel.append(row);
  let slider = document.createElement('input');
  slider.id = 'animationTime';
  slider.type = 'range';
  slider.className = 'full';
  slider.min = 0;
  slider.max = duration(animPreview.clip);
  slider.step = .01;
  slider.value = animPreview.time;
  slider.setAttribute('aria-label', 'Animation timeline');
  let out = document.createElement('output');
  out.id = 'animationTimeLabel';
  out.textContent = animPreview.time.toFixed(2) + ' s';
  slider.oninput = () => {
    animPreview.playing = false;
    animPreview.time = Number(slider.value);
    out.textContent = animPreview.time.toFixed(2) + ' s';
    invalidate();
  };
  panel.append(slider, out);
  if (o.isPlayer) {
    let p = document.createElement('div');
    p.className = 'label';
    p.textContent = 'Active player character';
    panel.append(p);
  }
  if (animPreview.clip === 'Custom') {
    let pose = animationPose('Custom', animPreview.time, frames),
      fields = {};
    for (let k of poseKeys) {
      let l = document.createElement('label');
      l.className = 'label';
      l.textContent = k;
      let n = document.createElement('input');
      n.type = 'number';
      n.className = 'full';
      n.min = k === 'lift' ? -.2 : -180;
      n.max = k === 'lift' ? 1 : 180;
      n.step = k === 'lift' ? .05 : 5;
      n.value = +pose[k].toFixed(2);
      fields[k] = n;
      l.append(n);
      panel.append(l);
    }
    let add = document.createElement('button');
    add.className = 'full';
    add.textContent = 'Save keyframe at timeline';
    add.onclick = () => {
      let p = Object.fromEntries(poseKeys.map(k => [k, clamp(Number(fields[k].value) || 0, k === 'lift' ? -.2 : -180, k === 'lift' ? 1 : 180)])),
        t = Math.round(animPreview.time * 100) / 100,
        fs = (o.keyframes || []).filter(f => Math.abs(f.t - t) > .005);
      if (fs.length >= 100) {
        status('Keyframe limit reached');
        return;
      }
      record();
      o.keyframes = [...fs, {
        t,
        pose: p
      }].sort((a, b) => a.t - b.t);
      refresh();
    };
    panel.append(add);
    for (let f of frames) {
      let b = document.createElement('button');
      b.textContent = f.t.toFixed(2) + 's · delete';
      b.className = 'full';
      b.onclick = () => {
        record();
        o.keyframes = o.keyframes.filter(x => x !== f);
        refresh();
      };
      panel.append(b);
    }
  }
}
function drawCharacter(o, pose = zeroPose()) {
  const c = {
    ...characterDefaults,
    ...o.character
  };
  let h = c.height,
    w = c.width,
    leg = .89 * c.legs * h,
    body = .65 * h,
    head = .28 * c.head * h,
    shoulder = leg + body * .88,
    arm = .68 * c.arms * h;
  const rad = a => a * Math.PI / 180,
    add = (a, b) => a.map((v, i) => v + b[i]),
    sub = (a, b) => a.map((v, i) => v - b[i]),
    mul = (a, n) => a.map(v => v * n),
    unit = a => mul(a, 1 / (Math.hypot(...a) || 1)),
    mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  function pitch(p, a) {
    let r = rad(a);
    return [p[0], p[1] * Math.cos(r) - p[2] * Math.sin(r), p[1] * Math.sin(r) + p[2] * Math.cos(r)];
  }
  function bone(p, len, a) {
    return add(p, pitch([0, -len, 0], a));
  }
  let pelvis = [0, leg, 0],
    lift = pose.lift || 0,
    spine = pose.spine || 0,
    upper = p => add(pelvis, pitch(sub(p, pelvis), spine)),
    bones = [];
  const rigO = {
    ...o,
    pos: transform([0, lift, 0], o)
  };
  function ell(p, d, col, angle = 0, detail = 12) {
    let seg = studio ? Math.ceil(detail * 1.5) : detail,
      lat = Math.max(6, Math.floor(seg * .67));
    function point(a, b) {
      return add(p, pitch([d[0] * .5 * Math.sin(a) * Math.cos(b), d[1] * .5 * Math.cos(a), d[2] * .5 * Math.sin(a) * Math.sin(b)], angle));
    }
    for (let i = 0; i < lat; i++) for (let j = 0; j < seg; j++) {
      let a = i * Math.PI / lat,
        b = j * 2 * Math.PI / seg,
        aa = (i + 1) * Math.PI / lat,
        bb = (j + 1) * 2 * Math.PI / seg;
      let v = [point(a, b), point(a, bb), point(aa, bb), point(aa, b)];
      if (i === 0) v.splice(1, 1);
      if (i === lat - 1) v.pop();
      let ns = v.map(q => {
        let t = pitch(sub(q, p), -angle);
        return unit(pitch(t.map((x, i) => x / (d[i] * d[i])), angle));
      });
      face(v, rigO, col, null, ns);
    }
  }
  function tube(rings, col, seg = 12) {
    let rows = rings.map((r, i) => {
      let p = r[0],
        prev = rings[Math.max(0, i - 1)][0],
        next = rings[Math.min(rings.length - 1, i + 1)][0],
        axis = unit(sub(next, prev)),
        right = unit(cross(axis, [0, 0, 1]));
      if (Math.hypot(...right) < .01) right = [1, 0, 0];
      let front = unit(cross(right, axis));
      return Array.from({
        length: seg
      }, (_, j) => {
        let a = j * 2 * Math.PI / seg;
        return add(p, add(mul(right, Math.cos(a) * r[1]), mul(front, Math.sin(a) * r[2])));
      });
    });
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < seg; j++) {
      let k = (j + 1) % seg,
        v = [rows[i][j], rows[i][k], rows[i + 1][k], rows[i + 1][j]];
      let pts = v.map(p => transform(p, rigO)),
        n = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])),
        out = sub(mix(v[0], v[1], .5), rings[i][0]);
      let origin = transform(rings[i][0], rigO),
        tip = transform(add(rings[i][0], out), rigO);
      let ns = [unit(sub(v[0], rings[i][0])), unit(sub(v[1], rings[i][0])), unit(sub(v[2], rings[i + 1][0])), unit(sub(v[3], rings[i + 1][0]))];
      if (dot(n, sub(tip, origin)) < 0) {
        v.reverse();
        ns.reverse();
      }
      face(v, rigO, col, null, ns);
    }
  }
  function limb(a, b, d, r, col) {
    tube([[a, r * .80, r * .72], [mix(a, b, .35), r, r * .85], [mix(a, b, .84), r * .68, r * .65], [b, r * .64, r * .62], [mix(b, d, .15), r * .72, r * .65], [mix(b, d, .45), r * .72, r * .68], [mix(b, d, .85), r * .47, r * .5], [d, r * .43, r * .46]], col);
    bones.push([a, b], [b, d]);
  }
  for (let side of [-1, 1]) {
    let pre = side < 0 ? 'left' : 'right',
      hip = [side * .13 * w, leg + .01, 0],
      a = pose[pre + 'Leg'] || 0,
      k = a + (pose[pre + 'Knee'] || 0),
      knee = bone(hip, leg * .48, a),
      ankle = bone(knee, leg * .45, k);
    limb(hip, knee, ankle, .125 * w, c.pants);
    ell(add(ankle, pitch([0, -.035, .065], k + (pose[pre + 'Ankle'] || 0))), [.19 * w, .14, .29], c.boots, k + (pose[pre + 'Ankle'] || 0));
    let sh = upper([side * .265 * w, shoulder, 0]),
      sa = spine + (pose[pre + 'Arm'] || 0),
      ea = sa + (pose[pre + 'Elbow'] || 0),
      el = bone(sh, arm * .48, sa),
      wr = bone(el, arm * .40, ea);
    limb(sh, el, wr, .078 * w, c.outfit === 'Armor' ? '#858d99' : c.shirt);
    let wa = ea + (pose[pre + 'Wrist'] || 0),
      hand = bone(wr, arm * .10, wa);
    ell(hand, [.09 * w, .15, .065], c.skin, wa);
    for (let j = 0; j < 4; j++) {
      let f = add(hand, pitch([(j - 1.5) * .021 * w, -.064, 0], wa));
      ell(f, [.023, .075 - j * .003, .025], c.skin, wa, 6);
    }
    ell(add(hand, pitch([-side * .052 * w, -.015, .015], wa)), [.03, .08, .032], c.skin, wa, 6);
    bones.push([wr, hand], [upper([0, shoulder, 0]), sh], [pelvis, hip]);
  }
  tube([[upper([0, leg - .075, 0]), .18 * w, .13], [upper([0, leg + .035, 0]), .23 * w, .15], [upper([0, leg + body * .25, 0]), .17 * w, .12], [upper([0, leg + body * .55, 0]), .21 * w, .14], [upper([0, shoulder, 0]), .27 * w, .145], [upper([0, shoulder + .065, 0]), .12 * w, .09]], c.shirt, 18);
  if (c.outfit === 'Robe') tube([[[0, leg * .55, 0], .30 * w, .20], [[0, leg * .85, 0], .25 * w, .17], [[0, leg + .10, 0], .22 * w, .15]], c.shirt, 18);
  if (c.outfit === 'Armor') ell(upper([0, leg + body * .67, .035]), [.49 * w, .33, .29], '#a2aab6', spine);
  tube([[upper([0, leg + .06, 0]), .23 * w, .15], [upper([0, leg + .12, 0]), .22 * w, .15]], c.belt, 18);
  ell(upper([0, leg + .09, .15]), [.09, .065, .035], '#c7a269', spine);
  let neck = upper([0, shoulder + .09, 0]),
    cy = add(neck, pitch([0, head * .52, 0], spine)),
    ha = spine + (pose.neck || 0);
  function hp(p) {
    return add(cy, pitch(p, ha));
  }
  bones.push([pelvis, upper([0, shoulder, 0])], [upper([0, shoulder, 0]), neck], [neck, cy]);
  ell(neck, [.12, .16, .11], c.skin, spine);
  function faceHead() {
    let rings = 32,
      seg = 64;
    function bump(x, y, a, b, sx, sy) {
      return Math.exp(-(((x - a) / sx) ** 2 + ((y - b) / sy) ** 2));
    }
    function pt(i, j) {
      let a = i * Math.PI / rings,
        b = j * 2 * Math.PI / seg,
        y = Math.cos(a),
        x = Math.sin(a) * Math.cos(b),
        z = Math.sin(a) * Math.sin(b),
        jaw = 1 + (c.jaw - 1) * Math.max(0, -y),
        f = Math.max(0, z);
      let xx = x * .38 * jaw * (1 - .16 * Math.max(0, -y)),
        zz = z * .37;
      zz += f * f * (.09 * bump(x, y, 0, -.10, .19, .31) * c.nose + .035 * bump(x, y, 0, -.48, .36, .16) + .035 * bump(Math.abs(x), y, .46, -.12, .25, .20) - .06 * bump(Math.abs(x), y, .43, .13, .24, .20));
      return hp([xx * head, y * .5 * head, zz * head]);
    }
    for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
      let v = [pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), pt(i + 1, j)];
      if (i === 0) v.splice(1, 1);
      if (i === rings - 1) v.pop();
      let ns = v.map(q => unit(sub(q, cy)));
      face(v, rigO, c.skin, null, ns);
    }
  }
  faceHead();
  for (let side of [-1, 1]) {
    let x = side * head * .18 * c.eyeSpacing;
    ell(hp([x, head * .06, head * .347]), [head * .21, head * .105, head * .06], '#eee8dc', ha, 12);
    ell(hp([x, head * .06, head * .378]), [head * .09, head * .085, head * .035], c.eye, ha, 10);
    ell(hp([x, head * .06, head * .397]), [head * .04, head * .058, head * .013], '#22232a', ha, 8);
    ell(hp([x, head * .15, head * .338]), [head * .23, head * .035, head * .035], c.brow, ha, 10);
    ell(hp([side * head * .39, -head * .03, 0]), [head * .14, head * .30, head * .19], c.skin, ha, 12);
    ell(hp([side * head * .20, -head * .11, head * .26]), [head * .27, head * .20, head * .18], c.skin, ha, 14);
  }
  ell(hp([0, -head * .075, head * .39]), [head * .12 * c.nose, head * .13, head * .10 * c.nose], c.skin, ha, 18);
  for (let side of [-1, 1]) ell(hp([side * head * .055, -head * .12, head * .405]), [head * .045, head * .025, head * .025], '#755047', ha, 10);
  ell(hp([0, -head * .22, head * .355]), [head * .30 * c.jaw, head * .033, head * .027], '#92564d', ha, 18);
  ell(hp([0, -head * .245, head * .35]), [head * .27 * c.jaw, head * .034, head * .028], '#b77a6a', ha, 18);
  if (c.hairStyle !== 'Bald') {
    ell(hp([0, head * .23, -head * .055]), [head * .87, head * .66, head * .89], c.hair, ha, 22);
    for (let i = -2; i <= 2; i++) ell(hp([i * head * .13, head * .35, head * .1]), [head * .22, head * .21, head * .44], c.hair, ha - 10, 10);
    if (c.hairStyle === 'Long') for (let side of [-1, 1]) ell(hp([side * head * .31, -head * .22, -head * .19]), [head * .26, head * 1.08, head * .55], c.hair, ha, 14);
    if (c.hairStyle === 'Spiky') for (let i = -2; i <= 2; i++) ell(hp([i * head * .12, head * .49, -head * .03]), [head * .17, head * .33, head * .25], c.hair, ha, 10);
  }
  if (showRig && studio && o.id === selected) rigOverlay = bones.map(([a, b]) => [transform(a, rigO), transform(b, rigO)]);
}
