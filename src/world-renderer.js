'use strict';

// One cache and one set of meshes for the scene, player camera and three backends.
// The cache never enters project files or undo history.
const WorldRenderer=(()=>{
  const cache=new WeakMap(),batches=[];
  let light='',haze=1,scale=1,last=0,average=16.7,samples=0;
  function budget(now){
    const elapsed=now-last;last=now;
    if(!playing||studio){average=16.7;samples=0;scale=1;return}
    if(elapsed>1200||elapsed<5||document.hidden)return;
    average+=(Math.min(elapsed,90)-average)*.08;
    // React quickly to a missed frame budget. Require sustained headroom
    // before increasing resolution to avoid large per-frame reallocations.
    if(++samples<(average>27?8:average>19?20:75))return;
    samples=0;
    if(average>19)scale=Math.max(gpuActive?.62:.5,scale-(average>27?.14:.06));
    else if(average<17.3)scale=Math.min(1.6,scale+.075);
  }
  function ratio(gpu=true){
    const auto=playing&&$('quality').value==='auto';
    const factor=auto?scale:1;
    if(!gpu)return Math.min(1,(playing?840:1024)*Math.min(1,factor)/Math.max(W,H));
    const full=Math.min(devicePixelRatio||1,1.6,1850/Math.max(W,H));
    // Start Auto at one buffer pixel per CSS pixel, then use available headroom
    // on high-DPI displays. This keeps the overlay and text at native size.
    return auto?Math.min(full,factor):full;
  }
  function signature(o){
    return [o.id,o.type,o.blueprint,o.pos,o.rot,o.scale,o.color,light,Landscape.revision(o)].join('|');
  }
  function pack(o,key,make){
    const prev=cache.get(o);
    if(prev?.key===key){frameStats.cached++;return prev.data}
    const data=make();
    for(const d of data){
      d.key=o.id+'-'+Number(!!d.texture);d.source=d.rgb;
    }
    cache.set(o,{key,data});
    return data;
  }
  function begin(){
    batches.length=0;
    if(studio)return;
    light=[$('skyStyle').value,lighting.dir,lighting.ambient,lighting.power].join(',');
    haze=+$('haze').value*clamp((1.54-cam.pitch)/.55,0,1);
    const casters=[],sig=[];
    for(const o of objs){
      if(o.type!=='tree'&&o.type!=='landmark')continue;
      const key=signature(o);
      const data=pack(o,key,()=>[Scenery.build(o)]);
      sig.push(key);casters.push(data[0]);
      if(visibleObject(o))batches.push(...data);
    }
    const shadows=sig.join(':');
    for(const o of objs)if(o.type==='ground'){
      const fast=Boolean(drag?.terrain===o||drag?.editing&&drag.moved);
      const key=[signature(o),shadows,Workspace.gridVisible(),fast].join('|');
      const data=pack(o,key,()=>Biome.terrain(o,casters,fast));
      batches.push(...data);
    }
    if(!playing)scale=1;
  }
  function handles(o){return !studio&&['ground','tree','landmark'].includes(o.type)}

  const vary=`
    varying vec3 vColor;
    varying vec2 vUV;
    varying float vDistance;
    uniform vec3 viewpoint;
  `;
  const bv=`precision highp float;
    attribute vec3 position;
    attribute vec3 color;
    attribute vec2 uv;
    uniform mat4 worldViewProjection;
    ${vary}
    void main(){
      gl_Position=worldViewProjection*vec4(position,1.);
      vUV=uv;vDistance=distance(position,viewpoint);vColor=color;
    }`;
  const shade=`
    uniform float haze;
    uniform float highlight;
    uniform sampler2D surfaceMap;
    uniform float painted;
    vec3 lit(){
      vec3 c=vColor;
      if(painted>.5)c*=texture2D(surfaceMap,vUV).rgb;
      float mist=smoothstep(14.,46.,vDistance)*.59*haze;
      c=mix(c,vec3(.72,.85,.88),mist);
      return mix(c,vec3(1.,.71,.31),highlight);
    }`;
  const bf=`precision highp float;
    ${vary}
    ${shade}
    void main(){gl_FragColor=vec4(lit(),1.);}`;

  function babylon(g){
    const B=g.B;
    for(const d of batches){
      const key='world'+d.key;
      let e=g.entries.get(key);
      if(!e||e.signature!==d){
        if(e)dispose(e);
        const mat=new B.ShaderMaterial(key,g.scene,{vertexSource:bv,fragmentSource:bf},{
          attributes:['position','color','uv'],uniforms:['worldViewProjection','viewpoint','haze','highlight','painted'],samplers:['surfaceMap']
        });
        mat.backFaceCulling=false;
        const tex=d.texture,dim=tex?.size||1;
        const raw=B.RawTexture.CreateRGBATexture(tex?new Uint8Array(tex.pixels.buffer):new Uint8Array([255,255,255,255]),dim,dim,g.scene,true,false,B.Texture.TRILINEAR_SAMPLINGMODE);
        raw.wrapU=raw.wrapV=B.Texture.CLAMP_ADDRESSMODE;
        mat.setTexture('surfaceMap',raw);mat.setFloat('painted',tex?1:0);
        const mesh=new B.Mesh('Scenery '+d.id,g.scene);
        mesh.setVerticesData(B.VertexBuffer.PositionKind,d.positions,false,3);
        mesh.setVerticesData(B.VertexBuffer.ColorKind,Float32Array.from(d.source,v=>v/255),false,3);
        mesh.setVerticesData(B.VertexBuffer.UVKind,d.uv||new Float32Array(d.positions.length/3*2),false,2);
        mesh.setIndices(d.index);mesh.material=mat;
        mesh.metadata={forgeId:d.id};mesh.isPickable=true;
        e={mesh,signature:d,scenery:true,raw,mat};
        g.entries.set(key,e);invalidate();
      }
      e.mat.setVector3('viewpoint',new B.Vector3(...eye));e.mat.setFloat('haze',haze);
      e.mat.setFloat('highlight',d.id===selected&&!playing&&mode!=='terrain'&&objs.find(o=>o.id===selected)?.type!=='ground' ? .16 : 0);
      e.mesh.setEnabled(true);e.used=true;
      frameStats.triangles+=d.index.length/3;
    }
  }
  function dispose(e){
    e.mesh.dispose();e.mat.dispose();e.raw.dispose();
  }
  const nv=`#version 300 es
    precision highp float;
    layout(location=0) in vec3 position;
    layout(location=1) in vec3 color;
    layout(location=2) in vec2 uv;
    uniform vec3 viewpoint,forward,right,up;
    uniform vec2 projection;
    out vec2 vUV;
    out vec3 vColor;
    out float vDistance,z;
    uniform float clock;
    uniform int bladeStart,waterStart;
    uniform vec3 hub,axis;
    void main(){
      vec3 pos=position;
      if(gl_VertexID>=bladeStart){
        vec3 v=pos-hub;
        float a=-clock*.32;
        pos=hub+v*cos(a)+cross(axis,v)*sin(a)+axis*dot(axis,v)*(1.-cos(a));
      }
      vec3 p=pos-viewpoint;
      z=dot(p,forward);
      gl_Position=vec4(dot(p,right)*projection.x,dot(p,up)*projection.y,1.00012*z-.240014,z);
      vColor=color;vUV=uv;vDistance=length(p);
      if(gl_VertexID>=waterStart && color.b>color.r*1.16 && color.g>color.r*1.15){
        float ripple=sin(pos.x*4.8+pos.z*2.5+clock*1.65)+sin(pos.z*6.2-clock*1.44);
        vColor+=vec3(.035,.059,.060)*ripple;
      }
    }`;
  const nf=`#version 300 es
    precision highp float;
    precision highp int;
    in vec3 vColor;
    in vec2 vUV;
    in float vDistance,z;
    uniform float id;
    uniform vec4 contacts[4];
    uniform int contactCount;
    uniform vec3 viewpoint,forward,right,up;
    uniform vec2 pixelScale,projection;
    layout(location=0) out vec4 color;
    layout(location=1) out vec4 pick;
    layout(location=2) out vec4 depth;
    ${shade.replace('texture2D','texture')}
    vec4 encode(uint n){return vec4(float(n&255u),float((n>>8u)&255u),float((n>>16u)&255u),float((n>>24u)&255u))/255.;}
    void main(){
      vec3 c=lit();
      if(painted>.5&&contactCount>0){
        vec2 arm=(gl_FragCoord.xy*pixelScale.xy-vec2(1.))/projection;
        vec3 pos=viewpoint+z*(forward+right*arm.x+up*arm.y);
        float amount=0.;
        for(int i=0;i<4;i++){
          if(i>=contactCount)break;
          vec3 delta=(pos-contacts[i].xyz)/contacts[i].w;
          amount=max(amount,.48*(1.-smoothstep(.0,.48,dot(delta.xz,delta.xz)))*(1.-smoothstep(.05,.26,abs(delta.y))));
        }
        c*=1.-amount;
      }
      color=vec4(c,1.);pick=encode(uint(id+.5));depth=encode(uint(clamp(z*4096.,0.,16777215.)));
    }`;
  function nativeSetup(gl){
    const program=gl.createProgram();
    for(const [kind,src] of [[gl.VERTEX_SHADER,nv],[gl.FRAGMENT_SHADER,nf]]){
      const sh=gl.createShader(kind);
      gl.shaderSource(sh,src);gl.compileShader(sh);
      if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
      gl.attachShader(program,sh);gl.deleteShader(sh);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    const u={};
    for(const k of ['viewpoint','forward','right','up','projection','id','surfaceMap','painted','highlight','haze','contacts[0]','contactCount','pixelScale','clock','bladeStart','waterStart','axis','hub'])
      u[k]=gl.getUniformLocation(program,k);
    return {program,u,entries:new Map()};
  }
  function upload(gl,d){
    const vao=gl.createVertexArray(),buffers=[];
    gl.bindVertexArray(vao);
    const attributes=[[d.positions,3,gl.FLOAT],[new Uint8Array(d.source.buffer),3,gl.UNSIGNED_BYTE],[d.uv,2,gl.FLOAT]];
    attributes.forEach(([data,n,t],i)=>{
      if(!data)return;
      const buffer=gl.createBuffer();buffers.push(buffer);
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
      gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,t,t===gl.UNSIGNED_BYTE,0,0);
    });
    const index=gl.createBuffer();buffers.push(index);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,d.index,gl.STATIC_DRAW);
    let texture;
    if(d.texture){
      const {size,pixels}=d.texture;
      texture=gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(pixels.buffer));
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      for(const wrap of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,wrap,gl.CLAMP_TO_EDGE);
    }
    return {vao,texture,buffers};
  }
  function gpu(g){
    if(!batches.length&&!g.scenery)return;
    const gl=g.gl,{program,u,entries}=g.scenery??=nativeSetup(gl);
    for(const [d,entry] of entries){
      if(batches.includes(d))continue;
      gl.deleteVertexArray(entry.vao);
      for(const b of entry.buffers)gl.deleteBuffer(b);
      if(entry.texture)gl.deleteTexture(entry.texture);
      entries.delete(d);
    }
    gl.useProgram(program);
    gl.uniform2f(u.projection,2*focal/W,2*focal/H);
    gl.uniform2f(u.pixelScale,2/g.w,2/g.h);
    gl.uniform1f(u.clock,playing?playAnimTime:0);
    for(const [name,value] of Object.entries({viewpoint:eye,forward,right,up}))gl.uniform3fv(u[name],value);
    Actors.contacts(gl,u);
    gl.uniform1f(u.haze,haze);gl.activeTexture(gl.TEXTURE0);gl.uniform1i(u.surfaceMap,0);
    for(const d of batches){
      let e=entries.get(d);
      if(!e){e=upload(gl,d);entries.set(d,e)}
      gl.bindVertexArray(e.vao);
      const end=d.positions.length/3;
      gl.uniform1i(u.bladeStart,d.blades?.first??end);
      gl.uniform1i(u.waterStart,d.waterStart??end);
      if(d.blades){
        gl.uniform3fv(u.axis,d.blades.axis);gl.uniform3fv(u.hub,d.blades.hub);
      }
      gl.bindTexture(gl.TEXTURE_2D,e.texture||g.white);
      gl.uniform1f(u.painted,d.texture?1:0);gl.uniform1f(u.id,d.id);
      gl.uniform1f(u.highlight,d.id===selected&&!playing&&mode!=='terrain'&&objs.find(o=>o.id===selected)?.type!=='ground' ? .16 : 0);
      gl.drawElements(gl.TRIANGLES,d.index.length,d.index.BYTES_PER_ELEMENT===2?gl.UNSIGNED_SHORT:gl.UNSIGNED_INT,0);
      frameStats.triangles+=d.index.length/3;
    }
    gl.bindVertexArray(g.vao);gl.useProgram(g.p);
  }
  function renderStatic(data,width,height,depth,pick){
    for(const d of batches){
      const p=d.positions,screen=d.screen??=new Float32Array(p.length),src=d.source;
      if(d.rgb===src)d.rgb=new Uint8ClampedArray(p.length);
      const rgb=d.rgb;
      const sX=focal*width/W,sY=focal*height/H;
      for(let i=0;i<p.length;i+=3){
        const x=p[i]-eye[0],y=p[i+1]-eye[1],z=p[i+2]-eye[2];
        const dist=x*forward[0]+y*forward[1]+z*forward[2];
        if(dist<=.12){screen[i+2]=0;continue}
        const f=1/dist;
        screen[i]=width*.5+sX*f*(x*right[0]+y*right[1]+z*right[2]);
        screen[i+1]=height*.5-sY*f*(x*up[0]+y*up[1]+z*up[2]);
        screen[i+2]=f;
        const k=Math.min(1,Math.max(0,(Math.sqrt(x*x+y*y+z*z)-14)/32));
        const mist=k*k*(3-2*k)*.59*haze;
        rgb[i]=src[i]+mist*(184-src[i]);
        rgb[i+1]=src[i+1]+mist*(217-src[i+1]);
        rgb[i+2]=src[i+2]+mist*(224-src[i+2]);
      }
      if(d.texture)Raster.terrain(d,d.id,data,width,height,depth,pick);
      else Raster.flat(d,d.id,data,width,height,depth,pick);
      frameStats.triangles+=d.index.length/3;
    }
  }
  // With a fixed camera, walking animations and the brush cursor can reuse
  // the last opaque color, depth and object id layers. Dynamic faces opt out.
  let retained;
  function software(data,width,height,depth,pick){
    if(!batches.length||faces.length){retained=null;renderStatic(data,width,height,depth,pick);return}
    const key=[width,height,eye,forward,focal,haze].join('|');
    const hit=retained?.key===key&&retained.meshes.length===batches.length&&batches.every((d,i)=>retained.meshes[i]===d);
    if(hit){
      data.set(retained.pixels);depth.set(retained.z);pick.set(retained.ids);
      frameStats.triangles+=retained.triangles;
      return;
    }
    const count=frameStats.triangles;
    renderStatic(data,width,height,depth,pick);
    if(!retained||retained.z.length!==depth.length){
      retained={pixels:data.slice(),z:depth.slice(),ids:pick.slice()};
    }else{
      retained.pixels.set(data);retained.z.set(depth);retained.ids.set(pick);
    }
    retained.key=key;retained.meshes=batches.slice();retained.triangles=frameStats.triangles-count;
  }
  return {begin,handles,babylon,gpu,software,dispose,ratio,budget};
})();
