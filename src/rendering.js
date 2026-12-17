'use strict';

let gpu = null,
  gpuWanted = true,
  gpuCollect = false,
  gpuActive = false,
  gpuFaces = [],
  gpuLastPick = null,
  gpuStatic = [],
  meshBounds = new WeakMap(),
  meshLOD = new WeakMap(),
  frameStats = {
    triangles: 0,
    culled: 0,
    cached: 0
  };
const gpuCanvas = document.createElement('canvas');
// During play the browser composites WebGL over the sky. The editor still
// composites into one canvas to draw handles and provide pixel inspection.
gpuCanvas.className = 'playSurface';
gpuCanvas.setAttribute('aria-hidden', 'true');
gpuCanvas.hidden = true;
cv.after(gpuCanvas);
function initGPU() {
  const gl = gpuCanvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    preserveDrawingBuffer: true
  });
  if (!gl) throw Error('WebGL 2 unavailable');
  function shader(type, source) {
    let sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
    return sh;
  }
  const vs = `#version 300 es
precision highp float;
layout(location=0) in vec3 position;layout(location=1) in vec3 normal;layout(location=2) in vec3 color;layout(location=3) in vec2 uv;layout(location=4) in float objectId;
layout(location=5) in vec4 jointIds;layout(location=6) in vec4 jointWeights;
uniform bool skinned;uniform mat4 model;uniform mat3 normalModel;uniform mat4 bones[64];uniform vec4 dqReal[64],dqDual[64];uniform bool dualSkin;uniform float skinId;
uniform vec3 eye,forward,right,up;uniform vec2 projection;
out vec3 vWorld;out vec3 vNormal;out vec3 vColor;out vec2 vUV;flat out float vId;out float vDepth;
vec4 qmul(vec4 a,vec4 b){return vec4(a.w*b.xyz+b.w*a.xyz+cross(a.xyz,b.xyz),a.w*b.w-dot(a.xyz,b.xyz));}vec3 qrot(vec4 q,vec3 p){return p+2.0*cross(q.xyz,cross(q.xyz,p)+q.w*p);}
void main(){vec3 wp=position,wn=normal;float id=objectId;if(skinned){if(dualSkin){vec4 ref=dqReal[int(jointIds.x)],qr=vec4(0),qd=vec4(0);for(int k=0;k<4;k++){int j=int(jointIds[k]);float w=jointWeights[k]*(dot(ref,dqReal[j])<0.0?-1.0:1.0);qr+=dqReal[j]*w;qd+=dqDual[j]*w;}float len=max(length(qr),0.00001);qr/=len;qd/=len;qd-=qr*dot(qr,qd);vec3 p=qrot(qr,position)+2.0*qmul(qd,vec4(-qr.xyz,qr.w)).xyz;wp=(model*vec4(p,1)).xyz;wn=normalModel*qrot(qr,normal);id=skinId;}else{mat4 skin=bones[int(jointIds.x)]*jointWeights.x+bones[int(jointIds.y)]*jointWeights.y+bones[int(jointIds.z)]*jointWeights.z+bones[int(jointIds.w)]*jointWeights.w;wp=(model*skin*vec4(position,1.0)).xyz;wn=normalModel*mat3(skin)*normal;id=skinId;}}vec3 p=wp-eye;float z=dot(p,forward);gl_Position=vec4(dot(p,right)*projection.x,dot(p,up)*projection.y,1.00012*z-.240014,z);vWorld=wp;vNormal=wn;vColor=color;vUV=uv;vId=id;vDepth=z;}`;
  const fs = `#version 300 es
precision highp float;precision highp int;
in vec3 vWorld;in vec3 vNormal;in vec3 vColor;in vec2 vUV;flat in float vId;in float vDepth;
uniform sampler2D material;uniform bool textured;uniform vec3 eye;uniform vec3 sun;uniform float ambient,power,selected;
uniform int contactCount;
uniform vec4 contacts[4];
float contactLight(vec3 wp,vec3 n){
  if(contactCount==0||n.y<.35)return 1.;
  float shade=0.;
  for(int i=0;i<4;i++){
    if(i>=contactCount)break;
    vec3 d=(wp-contacts[i].xyz)/contacts[i].w;
    float vertical=1.-smoothstep(.035,.24,abs(d.y));
    vec2 offset=d.xz+.13*sun.xz;
    float core=1.-smoothstep(.01,.20,dot(d.xz,d.xz));
    float soft=1.-smoothstep(.02,.54,dot(offset,offset));
    shade=max(shade,vertical*(.29*core+.22*soft));
  }
  return 1.-shade;
}
layout(location=0) out vec4 outputColor;layout(location=1) out vec4 pickColor;layout(location=2) out vec4 depthColor;
vec4 encode(uint n){return vec4(float(n&255u),float((n>>8u)&255u),float((n>>16u)&255u),float((n>>24u)&255u))/255.0;}
void main(){vec3 n=normalize(vNormal);if(!gl_FrontFacing)discard;float l=clamp(ambient+power*max(0.0,dot(n,sun)),0.0,1.5);vec3 base=textured?texture(material,vUV).rgb:vColor;vec3 view=normalize(eye-vWorld);vec3 halfDir=normalize(sun+view);float spec=pow(max(0.0,dot(n,halfDir)),32.0)*power*.13;vec3 c=(base*l+vec3(spec))*contactLight(vWorld,n);if(vId==selected&&selected>0.0)c=mix(c,vec3(1.0,.72,.28),.11);outputColor=vec4(clamp(c,0.0,1.0),1.0);pickColor=encode(uint(max(0.0,vId)+.5));depthColor=encode(uint(clamp(vDepth*4096.0,0.0,16777215.0)));}`;
  let p = gl.createProgram(),
    v = shader(gl.VERTEX_SHADER, vs),
    f = shader(gl.FRAGMENT_SHADER, fs);
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  let vao = gl.createVertexArray(),
    buf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  for (let [i, n, off] of [[0, 3, 0], [1, 3, 3], [2, 3, 6], [3, 2, 9], [4, 1, 11]]) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, n, gl.FLOAT, false, 48, off * 4);
  }
  let uniforms = {};
  for (let n of ['eye', 'forward', 'right', 'up', 'projection', 'material', 'textured', 'sun', 'ambient', 'power', 'selected', 'skinned', 'model', 'normalModel', 'bones[0]', 'dqReal[0]', 'dqDual[0]', 'dualSkin', 'skinId', 'contactCount', 'contacts[0]']) uniforms[n] = gl.getUniformLocation(p, n);
  let frame = gl.createFramebuffer(),
    targets = Array.from({
      length: 3
    }, () => gl.createTexture()),
    depth = gl.createRenderbuffer(),
    white = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, white);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  return {
    gl,
    p,
    vao,
    buf,
    uniforms,
    frame,
    targets,
    depth,
    white,
    w: 0,
    h: 0,
    textures: new Map(),
    pixel: new Uint8Array(4),
    meshes: new Map(),
    skinMeshes: new Map()
  };
}
function gpuRender() {
  let g = gpu,
    gl = g.gl,
    u = g.uniforms;
  if (gl.isContextLost()) throw Error('GPU context lost');
  let scale = WorldRenderer.ratio(),
    w = Math.max(1, Math.round(W * scale)),
    h = Math.max(1, Math.round(H * scale));
  if (w !== g.w || h !== g.h) {
    gpuCanvas.width = g.w = w;
    gpuCanvas.height = g.h = h;
  }
  // Only an editor frame needs object identifiers and readable depth. Retain
  // those buffers at the last editor size as Play resolution changes.
  if (!playing && (g.editW !== w || g.editH !== h)) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.frame);
    g.targets.forEach((tex, i) => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, tex, 0);
    });
    gl.bindRenderbuffer(gl.RENDERBUFFER, g.depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, g.depth);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error('GPU framebuffer incomplete');
    g.editW = w; g.editH = h;
  }
  let groups = new Map();
  for (let f of gpuFaces) {
    let key = f.texture || null,
      arr = groups.get(key);
    if (!arr) groups.set(key, arr = []);
    let rgb = colorRGB(f.col).map(v => v / 255);
    for (let j = 1; j < f.pts.length - 1; j++) for (let k of [0, j, j + 1]) arr.push(...f.pts[k], ...(f.normals?.[k] || f.n), ...rgb, ...(f.uv?.[k] || [0, 0]), f.id > 0 ? f.id : 0);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, playing ? null : g.frame);
  if (!playing) gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clearDepth(1);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  gl.disable(gl.BLEND);
  gl.disable(gl.DITHER);
  gl.disable(gl.CULL_FACE);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.useProgram(g.p);
  gl.bindVertexArray(g.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
  for (let k of ['eye', 'forward', 'right', 'up']) gl.uniform3fv(u[k], {
    eye,
    forward,
    right,
    up
  }[k]);
  gl.uniform2f(u.projection, 2 * focal / W, 2 * focal / H);
  gl.uniform3fv(u.sun, lighting.dir);
  gl.uniform1f(u.ambient, lighting.ambient);
  gl.uniform1f(u.power, lighting.power);
  gl.uniform1f(u.selected, playing ? -1 : selected ?? -1);
  gl.uniform1i(u.material, 0);
  gl.uniform1i(u.skinned, 0);
  Actors.contacts(gl, u);
  gl.activeTexture(gl.TEXTURE0);
  for (let [tex, arr] of groups) {
    let t = g.white;
    if (tex) {
      t = g.textures.get(tex);
      if (!t) {
        t = gl.createTexture();
        g.textures.set(tex, t);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, tex.n, tex.n, 0, gl.RGB, gl.UNSIGNED_BYTE, tex.rgb);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(u.textured, tex ? 1 : 0);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, arr.length / 12);
    frameStats.triangles += arr.length / 36;
  }
  drawCachedMeshes(g);
  drawGPUSkins(g);
  WorldRenderer.gpu(g);
  Actors.drawGPU(g);
  for (let [tex, t] of g.textures) if (!groups.has(tex)) {
    gl.deleteTexture(t);
    g.textures.delete(tex);
  }
  if (!playing) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, g.frame);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    ctx.drawImage(gpuCanvas, 0, 0, W, H);
  }
  depthW = w;
  depthH = h;
  gpuLastPick = null;
}
// Babylon adapter. Forge keeps scene data, input, editing and animation intent.
function initBabylon() {
  let B = window.BABYLON,
    canvas = document.createElement('canvas'),
    engine = new B.Engine(canvas, false, {
      preserveDrawingBuffer: true,
      stencil: false,
      antialias: false,
      disableWebGL2Support: false
    }, false),
    scene = new B.Scene(engine);
  if (engine.webGLVersion < 2) {
    engine.dispose();
    throw Error('WebGL2 required');
  }
  scene.useRightHandedSystem = true;
  scene.clearColor = new B.Color4(0, 0, 0, 0);
  scene.skipPointerMovePicking = true;
  let camera = new B.FreeCamera('Forge camera', B.Vector3.Zero(), scene);
  camera.minZ = .12;
  camera.maxZ = 2000;
  camera.fovMode = B.Camera.FOVMODE_VERTICAL_FIXED;
  scene.activeCamera = camera;
  let ambient = new B.HemisphericLight('Ambient', new B.Vector3(0, 1, 0), scene),
    sun = new B.DirectionalLight('Sun', new B.Vector3(0, -1, 0), scene),
    mat = new B.StandardMaterial('Vertex materials', scene);
  mat.diffuseColor = B.Color3.White();
  mat.specularColor = new B.Color3(.12, .12, .12);
  mat.backFaceCulling = false;
  mat.freeze();
  engine.onContextLostObservable.add(() => {
    babFailed = true;
    babActive = false;
    invalidate();
  });
  return {
    B,
    canvas,
    engine,
    scene,
    camera,
    ambient,
    sun,
    mat,
    entries: new Map(),
    textures: new Map(),
    w: 0,
    h: 0
  };
}
function babMesh(g, key, data, rig = null) {
  let B = g.B,
    e = g.entries.get(key);
  if (e && e.signature === data.signature) {
    e.mesh.setEnabled(true);
    e.used = true;
    frameStats.cached++;
    return e;
  }
  if (e) {
    e.nativeGroup?.dispose();
    e.mesh.dispose();
    e.skeleton?.dispose();
  }
  let mesh = new B.Mesh('Forge ' + key, g.scene),
    v = new B.VertexData();
  v.positions = data.positions;
  v.normals = data.normals;
  v.colors = data.colors;
  v.indices = data.indices;
  v.uvs = data.uvs;
  if (rig) {
    v.matricesIndices = data.joints;
    v.matricesWeights = data.weights;
  }
  v.applyToMesh(mesh, !!rig);
  mesh.material = data.material || g.mat;
  mesh.useVertexColors = true;
  mesh.hasVertexAlpha = false;
  mesh.isPickable = true;
  e = {
    mesh,
    signature: data.signature,
    used: true
  };
  if (rig) {
    let skeleton = new B.Skeleton('Forge rig ' + key, 'rig' + key, g.scene),
      bones = [],
      jointMap = new Map(rig.joints.map((j, i) => [j, i]));
    function bone(i) {
      if (bones[i]) return bones[i];
      let n = rig.nodes[i],
        parent = n.parent < 0 ? null : bone(n.parent),
        m = B.Matrix.FromArray(n.matrix);
      return bones[i] = new B.Bone(n.name, skeleton, parent, m, m.clone(), m.clone(), jointMap.has(i) ? jointMap.get(i) : -1);
    }
    rig.nodes.forEach((_, i) => bone(i));
    mesh.skeleton = skeleton;
    mesh.numBoneInfluencers = 4;
    mesh.computeBonesUsingShaders = true;
    e.skeleton = skeleton;
    e.bones = bones;
  }
  g.entries.set(key, e);
  invalidate();
  return e;
}
function babData(o, d, rig) {
  let positions = [],
    normals = [],
    colors = [],
    indices = [],
    uvs = [],
    joints = [],
    weights = [],
    map = new Map();
  for (let j = 0; j < d.polygons.length; j++) {
    let p = d.polygons[j],
      rgb = colorRGB(d.colors?.[j] || o.color).map(v => v / 255),
      n = norm(cross(V(d.vertices[p[1]], d.vertices[p[0]]), V(d.vertices[p[2]], d.vertices[p[0]])));
    for (let k = 1; k < p.length - 1; k++) for (let i of [p[0], p[k], p[k + 1]]) {
      let token = i + ':' + rgb.join(',') + (d.normals?.[i] ? '' : ':' + j),
        idx = map.get(token);
      if (idx === undefined) {
        idx = positions.length / 3;
        map.set(token, idx);
        positions.push(...d.vertices[i]);
        normals.push(...(d.normals?.[i] || n));
        colors.push(...rgb, 1);
        uvs.push(0, 0);
        if (rig) {
          joints.push(...rig.indices[i]);
          weights.push(...rig.weights[i]);
        }
      }
      indices.push(idx);
    }
  }
  return {
    positions,
    normals,
    colors,
    indices,
    uvs,
    joints,
    weights
  };
}
function babNativeGroup(g, e, o) {
  let clip = nativeWalkFrames(o);
  if (!clip) return null;
  if (e.nativeGroup) return e.nativeGroup;
  let B = g.B,
    group = new B.AnimationGroup('CMU walk ' + o.id, g.scene);
  for (let i = 0; i < e.bones.length; i++) {
    let animation = new B.Animation('walk ' + i, '_matrix', clip.fps, B.Animation.ANIMATIONTYPE_MATRIX, B.Animation.ANIMATIONLOOPMODE_CYCLE),
      rest = o.rig.nodes[i].matrix;
    animation.allowMatricesInterpolation = true;
    animation.allowMatrixDecomposeForInterpolation = true;
    animation.setKeys(clip.frames.map((f, j) => ({
      frame: j,
      value: B.Matrix.FromArray(mMul(mMul(rest, mTRS({
        translation: f[i].t
      })), mTRS({
        rotation: f[i].q
      })))
    })));
    group.addTargetedAnimation(animation, e.bones[i]);
  }
  group.start(true, 1, 0, clip.frames.length - 1);
  group.pause();
  e.nativeGroup = group;
  return group;
}
function babTransform(g, e, o) {
  let B = g.B,
    m = e.mesh,
    origin = transform([0, 0, 0], o),
    axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(p => V(transform(p, o), origin)),
    matrix = B.Matrix.FromArray([...axes[0], 0, ...axes[1], 0, ...axes[2], 0, ...origin, 1]);
  m.unfreezeWorldMatrix();
  m.freezeWorldMatrix(matrix);
  m.metadata = {
    forgeId: o.id
  };
  if (e.skeleton) {
    if (studio && humanIdle && humanClip === 'Native walk' && o.human) {
      let group = babNativeGroup(g, e, o);
      if (group) {
        let clip = nativeWalkFrames(o);
        group.goToFrame(humanIdleTime % clip.duration * clip.fps); /* Apply layered pose below even when foot correction is disabled. */
      }
    }
    if (e.nativeGroup && !(studio && humanIdle && humanClip === 'Native walk')) {
      e.nativeGroup.dispose();
      e.nativeGroup = null;
    }
    let world = rigMatrices(o.rig);
    for (let i = 0; i < e.bones.length; i++) {
      let node = o.rig.nodes[i],
        local = node.parent < 0 ? world[i] : g.B.Matrix.FromArray(world[i]).multiply(g.B.Matrix.FromArray(world[node.parent]).invert()).toArray();
      e.bones[i]._matrix = B.Matrix.FromArray(local);
    }
    e.skeleton.prepare();
    if (o.human && (e.faceBase || Object.keys(o.captureFacePreview || {}).length)) facialTargets(g, e, o);
    frameStats.skinned++;
  }
}
function babylonRender() {
  let g = bab || (bab = initBabylon()),
    B = g.B,
    scale = WorldRenderer.ratio(),
    w = Math.max(1, Math.round(W * scale)),
    h = Math.max(1, Math.round(H * scale));
  if (w !== g.w || h !== g.h) {
    g.engine.setSize(w, h);
    g.w = w;
    g.h = h;
  }
  g.camera.position.copyFromFloats(...eye);
  g.camera.setTarget(new B.Vector3(...cam.target));
  g.camera.fov = 2 * Math.atan(H / (2 * focal));
  g.ambient.intensity = lighting.ambient;
  g.sun.intensity = lighting.power;
  g.sun.direction.copyFromFloats(...lighting.dir.map(v => -v));
  for (let e of g.entries.values()) {
    e.used = false;
    e.mesh.setEnabled(false);
  }
  WorldRenderer.babylon(g);
  let batches = new Map();
  for (let f of gpuFaces) {
    let key = f.id + ':' + (f.texture ? 'paint' : 'plain'),
      d = batches.get(key);
    if (!d) {
      d = {
        positions: [],
        normals: [],
        colors: [],
        indices: [],
        uvs: [],
        id: f.id,
        tex: f.texture
      };
      batches.set(key, d);
    }
    let rgb = colorRGB(f.col).map(v => v / 255);
    for (let j = 1; j < f.pts.length - 1; j++) for (let k of [0, j, j + 1]) {
      d.indices.push(d.positions.length / 3);
      d.positions.push(...f.pts[k]);
      d.normals.push(...(f.normals?.[k] || f.n));
      d.colors.push(...(f.texture ? [1, 1, 1] : rgb), 1);
      d.uvs.push(...(f.uv?.[k] || [0, 0]));
    }
  }
  for (let [key, d] of batches) {
    let sig = JSON.stringify([d.positions, d.colors, d.normals, d.tex?.rgb?.length]),
      entry = g.entries.get('batch' + key);
    if (d.tex) {
      let t = g.textures.get(d.tex);
      if (!t) {
        let tex = B.RawTexture.CreateRGBTexture(d.tex.rgb, d.tex.n, d.tex.n, g.scene, false, false, B.Texture.BILINEAR_SAMPLINGMODE);
        tex.wrapU = tex.wrapV = B.Texture.CLAMP_ADDRESSMODE;
        let material = g.mat.clone('Terrain paint');
        material.diffuseTexture = tex;
        t = {
          tex,
          material
        };
        g.textures.set(d.tex, t);
      }
      d.material = t.material;
      sig += t.tex.uniqueId;
    }
    d.signature = sig;
    let e = babMesh(g, 'batch' + key, d);
    e.mesh.metadata = {
      forgeId: d.id
    };
    frameStats.triangles += d.indices.length / 3;
  }
  for (let {
    o,
    lod
  } of gpuStatic) {
    let key = 'static' + o.id + ':' + lod,
      old = g.entries.get(key),
      signature = old?.vertices === o.vertices && old?.polygons === o.polygons && old?.color === o.color && old?.faceColors === o.faceColors ? old.signature : {};
    let e = old && old.signature === signature ? babMesh(g, key, {
      signature
    }) : babMesh(g, key, {
      ...babData(o, lodData(o, lod), null),
      signature
    });
    e.vertices = o.vertices;
    e.polygons = o.polygons;
    e.color = o.color;
    e.faceColors = o.faceColors;
    babTransform(g, e, o);
    frameStats.triangles += e.mesh.getTotalIndices() / 3;
  }
  for (let o of gpuSkins) {
    let key = 'skin' + o.id,
      old = g.entries.get(key),
      signature = old?.vertices === o.vertices && old?.weights === o.rig.weights && old?.polygons === o.polygons && old?.faceColors === o.faceColors && old?.color === o.color ? old.signature : {};
    let e = old && old.signature === signature ? babMesh(g, key, {
      signature
    }) : babMesh(g, key, {
      ...babData(o, {
        vertices: o.vertices,
        normals: o.normals,
        polygons: o.polygons,
        colors: o.faceColors
      }, o.rig),
      signature
    }, o.rig);
    e.vertices = o.vertices;
    e.weights = o.rig.weights;
    e.polygons = o.polygons;
    e.faceColors = o.faceColors;
    e.color = o.color;
    babTransform(g, e, o);
    frameStats.triangles += e.mesh.getTotalIndices() / 3;
  }
  for (let [key, e] of g.entries) if (!e.used) {
    if (e.scenery) {
      WorldRenderer.dispose(e);
      g.entries.delete(key);
      continue;
    }
    e.nativeGroup?.dispose();
    e.mesh.dispose();
    e.skeleton?.dispose();
    g.entries.delete(key);
  }
  let liveTex = new Set([...batches.values()].map(d => d.tex));
  for (let [key, t] of g.textures) if (!liveTex.has(key)) {
    t.material.dispose();
    t.tex.dispose();
    g.textures.delete(key);
  }
  g.scene.render();
  if ([...g.entries.values()].some(e => e.used && !e.mesh.isReady(true))) {
    invalidate();
  }
  ctx.drawImage(g.canvas, 0, 0, W, H);
  depthW = w;
  depthH = h;
  gpuLastPick = null;
}
function babylonPick(x, y) {
  let g = bab,
    px = x * g.w / W,
    py = y * g.h / H;
  if (gpuLastPick?.x === px && gpuLastPick?.y === py) return gpuLastPick;
  let p = g.scene.pick(px, py, m => m.isEnabled() && m.metadata?.forgeId > 0, false, g.camera),
    id = p?.hit ? p.pickedMesh.metadata.forgeId : 0,
    depth = p?.pickedPoint ? dot(V(p.pickedPoint.asArray(), eye), forward) : Infinity;
  return gpuLastPick = {
    x: px,
    y: py,
    id,
    depth
  };
}
function forceCPUForDiagnostics() {
  gpuWanted = false;
  invalidate();
  draw();
  return !gpuActive;
}
function gpuPick(x, y) {
  if (!gpuActive || x < 0 || y < 0 || x >= W || y >= H) return null;
  if (babActive) return babylonPick(x, y);
  let g = gpu,
    gl = g.gl,
    px = Math.floor(x * g.w / W),
    py = g.h - 1 - Math.floor(y * g.h / H);
  if (gpuLastPick?.x === px && gpuLastPick?.y === py) return gpuLastPick;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, g.frame);
  function read(i) {
    gl.readBuffer(gl.COLOR_ATTACHMENT0 + i);
    gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, g.pixel);
    return g.pixel[0] + 256 * g.pixel[1] + 65536 * g.pixel[2] + 16777216 * g.pixel[3];
  }
  let id = read(1),
    depth = id ? read(2) / 4096 : Infinity;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  return gpuLastPick = {
    x: px,
    y: py,
    id,
    depth
  };
}
let gpuSkins = [],
  bab = null,
  babFailed = false,
  babActive = false;
window.addEventListener('forge-babylon-ready', () => invalidate());
function prepareRenderer() {
  Actors.begin();
  gpuCollect = false;
  gpuFaces = [];
  gpuStatic = [];
  gpuSkins.length = 0;
  frameStats = {
    triangles: 0,
    culled: 0,
    cached: 0,
    skinned: 0
  };
  if (gpuWanted) {
    try {
      if (window.BABYLON && !babFailed && !Actors.present()) {
        gpuCollect = true;
        return;
      }
      if (!gpu) gpu = initGPU();
      gpuCollect = !gpu.gl.isContextLost();
    } catch (e) {
      gpuWanted = false;
      console.warn('Forge CPU fallback', e);
    }
  }
}
function depthDraw() {
  gpuActive = false;
  babActive = false;
  if (gpuCollect) {
    try {
      if (window.BABYLON && !babFailed && !Actors.present()) {
        try {
          babylonRender();
          babActive = true;
        } catch (e) {
          babFailed = true;
          bab?.engine.dispose();
          bab = null;
          console.warn('Babylon fallback', e);
          if (!gpu) gpu = initGPU();
          gpuRender();
        }
      } else gpuRender();
      gpuActive = true;
    } catch (e) {
      gpuWanted = false;
      gpuCollect = false;
      gpuCanvas.hidden = true;
      console.warn('Forge CPU fallback', e);
      invalidate();
      return;
    }
  }
  gpuCanvas.hidden = !(playing && gpuActive && !babActive);
  if (!gpuActive && !gpuCollect) cpuDepthDraw();
  $('renderer').textContent = gpuActive ? babActive ? 'Renderer: Babylon GPU' : 'Renderer: GPU' : 'Renderer: CPU';
}
gpuCanvas.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  gpuWanted = false;
  gpuActive = false;
  invalidate();
});
gpuCanvas.addEventListener('webglcontextrestored', () => {
  gpu = null;
  gpuWanted = true;
  invalidate();
});
let depthCanvas = document.createElement('canvas'),
  depthCtx = depthCanvas.getContext('2d'),
  depthBuffer,
  pickBuffer,
  depthW = 0,
  depthH = 0,
  depthImage = null;
function cpuDepthDraw() {
  const ratio = WorldRenderer.ratio(false);
  let w = Math.max(1, Math.round(W * ratio)),
    h = Math.max(1, Math.round(H * ratio));
  if (!depthBuffer || !pickBuffer || !depthImage || depthCanvas.width !== w || depthCanvas.height !== h || depthBuffer.length !== w * h) {
    depthW = w;
    depthH = h;
    depthCanvas.width = w;
    depthCanvas.height = h;
    depthBuffer = new Float32Array(w * h);
    pickBuffer = new Int32Array(w * h);
    depthImage = depthCtx.createImageData(w, h);
  }
  depthW = w;
  depthH = h;
  depthBuffer.fill(0);
  pickBuffer.fill(0);
  const im = depthImage,
    data = im.data;
  data.fill(0);
  for (const f of faces) {
    const rgb = f.color.match(/\d+/g).map(Number);
    for (let j = 1; j < f.p.length - 1; j++) {
      let [a, b, c] = [f.p[0], f.p[j], f.p[j + 1]].map(p => [p[0] * w / W, p[1] * h / H, 1 / p[2]]);
      let det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(det) < 1e-7) continue;
      let x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))),
        x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0]))),
        y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))),
        y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        let u = ((b[1] - c[1]) * (x + .5 - c[0]) + (c[0] - b[0]) * (y + .5 - c[1])) / det,
          v = ((c[1] - a[1]) * (x + .5 - c[0]) + (a[0] - c[0]) * (y + .5 - c[1])) / det,
          t = 1 - u - v;
        if (Math.min(u, v, t) < -1e-7) continue;
        let z = u * a[2] + v * b[2] + t * c[2],
          i = y * w + x;
        if (z <= depthBuffer[i]) continue;
        depthBuffer[i] = z;
        pickBuffer[i] = f.id;
        let k = i * 4;
        if (f.texture) {
          let A = f.uv[0],
            B = f.uv[j],
            C = f.uv[j + 1];
          sampleTerrain(f.texture, (u * A[0] * a[2] + v * B[0] * b[2] + t * C[0] * c[2]) / z, (u * A[1] * a[2] + v * B[1] * b[2] + t * C[1] * c[2]) / z, data, k, f.light);
        } else {
          data[k] = rgb[0];
          data[k + 1] = rgb[1];
          data[k + 2] = rgb[2];
        }
        data[k + 3] = 255;
      }
    }
  }
  WorldRenderer.software(data, w, h, depthBuffer, pickBuffer);
  Actors.drawCPU(data, w, h, depthBuffer, pickBuffer);
  if (!playing && selected !== null && mode !== 'terrain' && !(studio && objs[0]?.actor)) {
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      let i = y * w + x;
      if (pickBuffer[i] === selected && (pickBuffer[i - 1] !== selected || pickBuffer[i + 1] !== selected || pickBuffer[i - w] !== selected || pickBuffer[i + w] !== selected)) {
        let k = i * 4;
        data[k] = 255;
        data[k + 1] = 209;
        data[k + 2] = 121;
      }
    }
  }
  depthCtx.putImageData(im, 0, 0);
  ctx.drawImage(depthCanvas, 0, 0, W, H);
}
function depthIndex(x, y) {
  return Math.max(0, Math.min(depthH - 1, Math.floor(y * depthH / H))) * depthW + Math.max(0, Math.min(depthW - 1, Math.floor(x * depthW / W)));
}
function surfacePoint(p) {
  let z;
  if (gpuActive) z = gpuPick(...p)?.depth ?? Infinity;else {
    if (!depthBuffer) return null;
    z = 1 / depthBuffer[depthIndex(...p)];
  }
  if (!Number.isFinite(z)) return null;
  return eye.map((v, j) => v + z * (forward[j] + right[j] * (p[0] - W / 2) / focal - up[j] * (p[1] - H / 2) / focal));
}
let hoverPoint = null,
  sceneDirty = true,
  lastFrameKey = '';
function invalidate() {
  sceneDirty = true;
}
