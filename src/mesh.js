'use strict';

function boundsFor(o) {
  if (o.type === 'landmark') return {
    center: [0, 2, 0],
    radius: 5.2
  };
  if (o.actor) return {
    center: [0, .9, 0],
    radius: 1.32
  };
  if (o.type === 'mesh') {
    let b = meshBounds.get(o.vertices);
    if (b) return b;
    let lo = [Infinity, Infinity, Infinity],
      hi = [-Infinity, -Infinity, -Infinity];
    for (let p of o.vertices) for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i], p[i]);
      hi[i] = Math.max(hi[i], p[i]);
    }
    let center = lo.map((v, i) => (v + hi[i]) / 2),
      radius = Math.hypot(...hi.map((v, i) => v - center[i]));
    b = {
      center,
      radius
    };
    meshBounds.set(o.vertices, b);
    return b;
  }
  if (o.type === 'ground') return {
    center: [0, 0, 0],
    radius: Math.hypot(...o.scale) / 2 + Math.max(0, ...(o.heights || []).map(Math.abs)),
    world: true
  };
  if (o.type === 'character') return {
    center: [0, 1, 0],
    radius: 2.1
  };
  if (o.type === 'tree') return {
    center: [0, 2, 0],
    radius: 3
  };
  return {
    center: [0, 0, 0],
    radius: Math.sqrt(3) / 2
  };
}
function visibleObject(o) {
  if (studio || o.id === selected || o.type === 'ground') return true;
  let b = boundsFor(o),
    p = transform(b.center, o),
    r = b.world ? b.radius : b.radius * Math.max(...o.scale),
    v = V(p, eye),
    z = dot(v, forward),
    x = dot(v, right),
    y = dot(v, up),
    tx = W / (2 * focal),
    ty = H / (2 * focal);
  return z + r > .12 && Math.abs(x) <= z * tx + r * Math.hypot(1, tx) && Math.abs(y) <= z * ty + r * Math.hypot(1, ty);
}
function chooseLOD(o) {
  if (studio || o.id === selected && !playing || o.polygons.length < 2000) return 0;
  let b = boundsFor(o),
    z = dot(V(transform(b.center, o), eye), forward),
    px = b.radius * Math.max(...o.scale) * 2 * focal / Math.max(.12, z);
  return px > 260 ? 0 : px > 110 ? 1 : 2;
}
function lodData(o, level) {
  if (!level) return {
    vertices: o.vertices,
    polygons: o.polygons,
    normals: o.normals,
    colors: o.faceColors
  };
  let cache = meshLOD.get(o.vertices);
  if (!cache) {
    cache = new Map();
    meshLOD.set(o.vertices, cache);
  }
  if (cache.has(level)) return cache.get(level);
  let b = boundsFor(o),
    step = Math.max(.00001, b.radius / (level === 1 ? 45 : 22)),
    map = new Map(),
    remap = [],
    vs = [],
    ns = [],
    counts = [];
  o.vertices.forEach((p, i) => {
    let key = p.map(x => Math.round(x / step)).join(','),
      k = map.get(key);
    if (k === undefined) {
      k = vs.length;
      map.set(key, k);
      vs.push([0, 0, 0]);
      ns.push([0, 0, 0]);
      counts.push(0);
    }
    remap[i] = k;
    counts[k]++;
    for (let j = 0; j < 3; j++) {
      vs[k][j] += p[j];
      ns[k][j] += o.normals?.[i]?.[j] || 0;
    }
  });
  vs = vs.map((p, i) => p.map(x => x / counts[i]));
  ns = ns.map(n => Math.hypot(...n) > 1e-8 ? norm(n) : null);
  let ps = [],
    colors = [],
    seen = new Set();
  o.polygons.forEach((p, i) => {
    let q = p.map(j => remap[j]);
    if (new Set(q).size < 3) return;
    let key = q.slice().sort((a, b) => a - b).join(',');
    if (seen.has(key)) return;
    seen.add(key);
    ps.push(q);
    colors.push(o.faceColors?.[i] || o.color);
  });
  let data = {
    vertices: vs,
    polygons: ps,
    normals: ns,
    colors
  };
  cache.set(level, data);
  return data;
}
function drawCachedMeshes(g) {
  let gl = g.gl,
    u = g.uniforms;
  let live = new Set(objs.filter(o => o.type === 'mesh' && o.faceColors && (!o.rig || o.human)));
  for (let [o, entry] of g.meshes) if (!live.has(o)) {
    for (let item of entry.values()) {
      gl.deleteBuffer(item.buf);
      gl.deleteVertexArray(item.vao);
    }
    g.meshes.delete(o);
  }
  gl.bindTexture(gl.TEXTURE_2D, g.white);
  gl.uniform1i(u.textured, 0);
  for (let {
    o,
    lod
  } of gpuStatic) {
    let cache = g.meshes.get(o);
    if (!cache) {
      cache = new Map();
      g.meshes.set(o, cache);
    }
    let key = JSON.stringify([o.id, o.pos, o.rot, o.scale, o.color]),
      entry = cache.get(lod);
    if (entry && entry.key === key && entry.vertices === o.vertices && entry.polygons === o.polygons) {
      frameStats.cached++;
    } else {
      if (entry) {
        gl.deleteBuffer(entry.buf);
        gl.deleteVertexArray(entry.vao);
      }
      let d = lodData(o, lod),
        arr = [],
        pts = d.vertices.map(p => transform(p, o)),
        ns = d.normals?.map(n => n ? norm(V(transform(n.map((x, i) => x / (o.scale[i] * o.scale[i])), o), o.pos)) : null);
      for (let i = 0; i < d.polygons.length; i++) {
        let p = d.polygons[i],
          rgb = colorRGB(d.colors?.[i] || o.color).map(v => v / 255),
          n = norm(cross(V(pts[p[1]], pts[p[0]]), V(pts[p[2]], pts[p[0]])));
        for (let j = 1; j < p.length - 1; j++) for (let k of [p[0], p[j], p[j + 1]]) arr.push(...pts[k], ...(ns?.[k] || n), ...rgb, 0, 0, o.id);
      }
      let vao = gl.createVertexArray(),
        buf = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
      for (let [i, n, off] of [[0, 3, 0], [1, 3, 3], [2, 3, 6], [3, 2, 9], [4, 1, 11]]) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, n, gl.FLOAT, false, 48, off * 4);
      }
      entry = {
        vao,
        buf,
        count: arr.length / 12,
        key,
        vertices: o.vertices,
        polygons: o.polygons
      };
      cache.set(lod, entry);
    }
    gl.bindVertexArray(entry.vao);
    gl.drawArrays(gl.TRIANGLES, 0, entry.count);
    frameStats.triangles += entry.count / 3;
  }
  gl.bindVertexArray(g.vao);
}
// GPU skin buffers are keyed by immutable geometry rather than transient player objects.
function matrixDQ(m) {
  let x,
    y,
    z,
    w,
    t = m[0] + m[5] + m[10],
    s;
  if (t > 0) {
    s = Math.sqrt(t + 1) * 2;
    w = s / 4;
    x = (m[6] - m[9]) / s;
    y = (m[8] - m[2]) / s;
    z = (m[1] - m[4]) / s;
  } else if (m[0] > m[5] && m[0] > m[10]) {
    s = Math.sqrt(1 + m[0] - m[5] - m[10]) * 2;
    w = (m[6] - m[9]) / s;
    x = s / 4;
    y = (m[4] + m[1]) / s;
    z = (m[8] + m[2]) / s;
  } else if (m[5] > m[10]) {
    s = Math.sqrt(1 + m[5] - m[0] - m[10]) * 2;
    w = (m[8] - m[2]) / s;
    x = (m[4] + m[1]) / s;
    y = s / 4;
    z = (m[9] + m[6]) / s;
  } else {
    s = Math.sqrt(1 + m[10] - m[0] - m[5]) * 2;
    w = (m[1] - m[4]) / s;
    x = (m[8] + m[2]) / s;
    y = (m[9] + m[6]) / s;
    z = s / 4;
  }
  let n = Math.hypot(x, y, z, w) || 1;
  x /= n;
  y /= n;
  z /= n;
  w /= n;
  let [a, b, c] = m.slice(12, 15);
  return [[x, y, z, w], [(a * w + b * z - c * y) / 2, (b * w + c * x - a * z) / 2, (c * w + a * y - b * x) / 2, -(a * x + b * y + c * z) / 2]];
}
function drawGPUSkins(g) {
  let gl = g.gl,
    u = g.uniforms,
    live = new Set(objs.filter(o => o.rig).map(o => o.vertices));
  for (let [key, e] of g.skinMeshes) if (!live.has(key)) {
    gl.deleteBuffer(e.buf);
    gl.deleteVertexArray(e.vao);
    g.skinMeshes.delete(key);
  }
  if (!gpuSkins.length) return;
  gl.bindTexture(gl.TEXTURE_2D, g.white);
  gl.uniform1i(u.textured, 0);
  gl.uniform1i(u.skinned, 1);
  for (let o of gpuSkins) {
    let e = g.skinMeshes.get(o.vertices);
    if (!e || e.polygons !== o.polygons || e.weights !== o.rig.weights || e.colors !== o.faceColors) {
      if (e) {
        gl.deleteBuffer(e.buf);
        gl.deleteVertexArray(e.vao);
      }
      let arr = [],
        r = o.rig;
      for (let j = 0; j < o.polygons.length; j++) {
        let p = o.polygons[j],
          n = norm(cross(V(o.vertices[p[1]], o.vertices[p[0]]), V(o.vertices[p[2]], o.vertices[p[0]]))),
          rgb = colorRGB(o.faceColors?.[j] || o.color).map(v => v / 255);
        for (let k = 1; k < p.length - 1; k++) for (let i of [p[0], p[k], p[k + 1]]) arr.push(...o.vertices[i], ...(o.normals?.[i] || n), ...rgb, 0, 0, 0, ...r.indices[i], ...r.weights[i]);
      }
      let vao = gl.createVertexArray(),
        buf = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
      for (let [i, n, off] of [[0, 3, 0], [1, 3, 3], [2, 3, 6], [3, 2, 9], [4, 1, 11], [5, 4, 12], [6, 4, 16]]) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, n, gl.FLOAT, false, 80, off * 4);
      }
      e = {
        vao,
        buf,
        count: arr.length / 20,
        polygons: o.polygons,
        weights: r.weights,
        colors: o.faceColors
      };
      g.skinMeshes.set(o.vertices, e);
    } else frameStats.cached++;
    let r = o.rig,
      w = rigMatrices(r),
      palette = new Float32Array(64 * 16);
    r.joints.forEach((j, i) => palette.set(mMul(w[j], r.inverse[i]), i * 16));
    let origin = transform([0, 0, 0], o),
      axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(p => V(transform(p, o), origin)),
      model = [...axes[0], 0, ...axes[1], 0, ...axes[2], 0, ...origin, 1],
      normalModel = axes.flatMap((a, i) => a.map(v => v / (o.scale[i] * o.scale[i])));
    gl.uniform1i(u.dualSkin, o.human ? 1 : 0);
    if (o.human) {
      let real = new Float32Array(256),
        dual = new Float32Array(256);
      r.joints.forEach((_, i) => {
        let [a, b] = matrixDQ(palette.subarray(i * 16, i * 16 + 16));
        real.set(a, i * 4);
        dual.set(b, i * 4);
      });
      gl.uniform4fv(u['dqReal[0]'], real);
      gl.uniform4fv(u['dqDual[0]'], dual);
    } else gl.uniformMatrix4fv(u['bones[0]'], false, palette);
    gl.uniformMatrix4fv(u.model, false, model);
    gl.uniformMatrix3fv(u.normalModel, false, normalModel);
    gl.uniform1f(u.skinId, Math.max(0, o.id));
    gl.bindVertexArray(e.vao);
    gl.drawArrays(gl.TRIANGLES, 0, e.count);
    frameStats.triangles += e.count / 3;
    frameStats.skinned++;
  }
  gl.uniform1i(u.skinned, 0);
  gl.bindVertexArray(g.vao);
}
function drawMesh(o) {
  let lab = studio && humanTab === 'Face' && o.human ? headLabStates.get(o) : null;
  if (lab?.active && lab.asset) {
    drawHeadLab(o, lab);
    return;
  }
  if (o.human && o.rig) facialAnatomy(o, (p, col) => face(p, o, col));
  if (gpuCollect && o.rig && o.rig.joints.length <= 64 && (!o.human || !babFailed && window.BABYLON || !faceChannels.some(k => facialChannelWeight(o, k) > .0001))) {
    gpuSkins.push(o);
    if (studio && o.id === selected && (!o.human || showRig)) humanRigOverlay(o);
    return;
  }
  if (gpuCollect && !o.rig && o.faceColors) {
    gpuStatic.push({
      o,
      lod: chooseLOD(o)
    });
    return;
  }
  if (o.rig) {
    let vs = skinnedVertices(o),
      ns = null;
    if (o.normals) {
      let w = rigMatrices(o.rig),
        m = o.rig.joints.map((j, i) => mMul(w[j], o.rig.inverse[i]));
      ns = o.normals.map((n, i) => {
        if (!n) return null;
        let v = [0, 0, 0];
        for (let k = 0; k < 4; k++) {
          let q = mPoint(m[o.rig.indices[i][k]], n, 0),
            a = o.rig.weights[i][k];
          for (let j = 0; j < 3; j++) v[j] += q[j] * a;
        }
        return norm(v);
      });
    }
    for (let j = 0; j < o.polygons.length; j++) {
      let poly = o.polygons[j];
      face(poly.map(i => vs[i]), o, o.faceColors?.[j] || o.color, null, ns && poly.every(i => ns[i]) ? poly.map(i => ns[i]) : null);
    }
    if (studio && o.id === selected && (!o.human || showRig)) {
      let world = rigMatrices(o.rig);
      rigOverlay = o.rig.joints.filter(i => o.rig.nodes[i].parent >= 0).map(i => [transform(mPoint(world[o.rig.nodes[i].parent], [0, 0, 0]), o), transform(mPoint(world[i], [0, 0, 0]), o)]);
    }
    return;
  }
  if (o.faceColors) {
    for (let j = 0; j < o.polygons.length; j++) {
      let p = o.polygons[j];
      face(p.map(i => o.vertices[i]), o, o.faceColors[j], null, p.every(i => o.normals?.[i]) ? p.map(i => o.normals[i]) : null);
    }
    return;
  }
  for (const poly of o.polygons) {
    for (let i = 1; i < poly.length - 1; i++) face([o.vertices[poly[0]], o.vertices[poly[i]], o.vertices[poly[i + 1]]], o, o.color);
  }
}
function meshInspector(panel, o) {
  vertexIndex = clamp(vertexIndex, 0, o.vertices.length - 1);
  let label = document.createElement('div');
  label.className = 'label';
  label.textContent = 'Mesh vertices · local XYZ';
  panel.append(label);
  let sel = document.createElement('select');
  sel.className = 'full';
  o.vertices.forEach((v, i) => sel.append(new Option('Vertex ' + (i + 1), i)));
  sel.value = vertexIndex;
  sel.onchange = () => {
    vertexIndex = Number(sel.value);
    renderUI();
    invalidate();
  };
  panel.append(sel);
  let row = document.createElement('div');
  row.className = 'field';
  o.vertices[vertexIndex].forEach((v, i) => {
    let n = document.createElement('input');
    n.type = 'number';
    n.step = .1;
    n.value = +v.toFixed(3);
    n.setAttribute('aria-label', 'Vertex ' + 'XYZ'[i]);
    n.onchange = () => {
      let v = Number(n.value);
      if (!Number.isFinite(v)) return;
      record();
      o.vertices[vertexIndex][i] = clamp(v, -100, 100);
      meshBounds.delete(o.vertices);
      meshLOD.delete(o.vertices);
      refresh();
    };
    row.append(n);
  });
  panel.append(row);
  for (let [title, fn] of [['Subdivide triangles', () => {
    let vs = clone(o.vertices),
      ps = [],
      edges = new Map();
    function mid(a, b) {
      let k = [Math.min(a, b), Math.max(a, b)].join(':');
      if (!edges.has(k)) {
        edges.set(k, vs.length);
        vs.push(vs[a].map((v, i) => (v + vs[b][i]) / 2));
      }
      return edges.get(k);
    }
    for (let poly of o.polygons) for (let j = 1; j < poly.length - 1; j++) {
      let [a, b, c] = [poly[0], poly[j], poly[j + 1]],
        d = mid(a, b),
        e = mid(b, c),
        f = mid(c, a);
      ps.push([a, d, f], [d, b, e], [f, e, c], [d, e, f]);
    }
    if (vs.length > 512 || ps.length > 1024) {
      status('Mesh detail limit reached');
      return;
    }
    record();
    o.vertices = vs;
    o.polygons = ps;
    refresh();
  }], ['Reset cube shape', () => {
    record();
    o.vertices = clone(cube);
    o.polygons = clone(indices);
    vertexIndex = 0;
    refresh();
  }]]) {
    let b = document.createElement('button');
    b.className = 'full';
    b.textContent = title;
    b.onclick = fn;
    panel.append(b);
  }
}
