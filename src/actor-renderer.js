'use strict';
// Forge's color, object ID and depth attachments share a depth test with the rest of the scene.
const ActorRenderer=(()=>{
  const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 pigment;
layout(location=3) in vec4 ids;
layout(location=4) in vec4 weights;
layout(location=5) in vec2 coords;
uniform mat4 bones[54], model;
uniform mat3 normalModel;
uniform vec3 tint[8], eye, forward, right, up;
uniform vec2 projection;
out vec3 wp,wn,albedo;
out vec2 uv;
out float depth;
flat out int surface;
void main(){
  ivec4 j=ivec4(ids);
  vec4 w=weights/max(.00001,dot(weights,vec4(1)));
  mat4 skin=w.x*bones[j.x]+w.y*bones[j.y]+w.z*bones[j.z]+w.w*bones[j.w];
  wp=(model*skin*vec4(position,1)).xyz;
  wn=normalModel*mat3(skin)*normal;
  uv=coords/1024.;
  surface=int(pigment.a)/8;
  albedo=min(vec3(1),pow(pigment.rgb/255.,vec3(2.2))*tint[int(pigment.a)%8]);
  vec3 p=wp-eye;
  depth=dot(p,forward);
  gl_Position=vec4(dot(p,right)*projection.x,dot(p,up)*projection.y,1.00012*depth-.240014,depth);
}`;
  const fragment=`#version 300 es
precision highp float;
precision highp int;
in vec3 wp,wn,albedo;
in vec2 uv;
in float depth;
flat in int surface;
uniform vec3 eye, sun;
uniform float power,ambient,objectID;
uniform bool mapped,selected;
uniform highp sampler2DArray detail;
layout(location=0) out vec4 outputColor;
layout(location=1) out vec4 pickColor;
layout(location=2) out vec4 depthColor;
vec4 encode(uint n){return vec4(float(n&255u),float((n>>8u)&255u),float((n>>16u)&255u),float((n>>24u)&255u))/255.;}
vec3 perturb(vec3 n){
  vec2 xy=texture(detail,vec3(uv,float(surface))).rg*2.-1.;
  vec3 u=dFdx(wp),w=dFdy(wp);
  vec2 a=dFdx(uv),b=dFdy(uv);
  vec3 l=cross(w,n),r=cross(n,u);
  vec3 t=l*a.x+r*b.x,bt=l*a.y+r*b.y;
  float scale=inversesqrt(max(1.e-12,max(dot(t,t),dot(bt,bt))));
  return normalize(n+.78*scale*(xy.x*t+xy.y*bt));
}
void main(){
  const float roughness[10]=float[10](.53,.8,.51,.91,.46,.31,.29,.19,.72,.34);
  float rough=roughness[surface],metal=surface==5||surface==6?.77:0.;
  vec3 V=normalize(eye-wp), n=normalize(wn);
  if(dot(n,V)<-.01)n=-n;
  vec3 N=mapped&&surface<5?perturb(n):n,H=normalize(V+sun);
  float ndv=clamp(dot(V,N),.001,1.);
  float lobe=pow(max(0.,dot(N,H)),clamp(2./pow(rough,4.)-2.,3.,170.));
  float wrap=surface==0?.26:.09;
  float key=clamp((dot(N,sun)+wrap)/(1.+wrap),0.,1.);
  vec3 fill=vec3(.43,.49,.58)*(.82+.32*N.y)*ambient;
  vec3 bounce=vec3(.10,.066,.058)*max(0.,-N.y);
  vec3 refl=mix(vec3(.032),albedo,metal);
  vec3 direct=vec3(1.27,1.035,.864)*power;
  vec3 col=albedo*(1.-metal*.75)*(fill+bounce+direct*key);
  col+=refl*(.17+lobe*(.32+.34/max(.035,rough*rough)))*direct;
  vec3 rim=normalize(vec3(.63,.56,-.63));
  float edge=pow(1.-ndv,2.35)*max(0.,dot(rim,N));
  col+=vec3(1.15,.83,.54)*edge*(.34+.65*metal)+albedo*pow(max(0.,dot(N,rim)),3.)*.39;
  col+=vec3(.19,.30,.43)*pow(1.-ndv,3.)*max(0.,dot(normalize(vec3(-.8,.38,-.42)),N));
  col+=metal*refl*(.51+.27*sin(14.*reflect(-V,N).y));
  vec3 c=pow(max(vec3(0),col*(1.+col*.19)/(1.+col*.89)),vec3(1./2.2));
  if(selected)c=mix(c,vec3(1.,.72,.28),.09);
  outputColor=vec4(c,1.);
  pickColor=encode(uint(max(0.,objectID)+.5));
  depthColor=encode(uint(clamp(depth*4096.,0.,16777215.)));
}`;

  function pipeline(gl){
    const program=gl.createProgram();
    for(const [kind,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
      const shader=gl.createShader(kind);
      gl.shaderSource(shader,src);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    const u={};
    for(const key of ['eye','forward','right','up','projection','sun','ambient','power','selected','objectID',
                      'bones[0]','model','normalModel','tint[0]','detail','mapped']){
      u[key]=gl.getUniformLocation(program,key);
    }
    const map=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY,map);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,gl.RG8,1,1,1,0,gl.RG,gl.UNSIGNED_BYTE,new Uint8Array([128,128]));
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    return {program,u,map,meshes:new Map()};
  }
  function upload(gl,d){
    const vao=gl.createVertexArray(),buffers=[];
    gl.bindVertexArray(vao);
    function buffer(target,data,usage){
      const b=gl.createBuffer();buffers.push(b);
      gl.bindBuffer(target,b);gl.bufferData(target,data,usage);
    }
    const attributes=[
      [d.pos,3,gl.FLOAT,false],[d.norm,3,gl.BYTE,true],[d.color,4,gl.UNSIGNED_BYTE,false],
      [d.joints,4,gl.UNSIGNED_BYTE,false],[d.weights,4,gl.UNSIGNED_BYTE,true],[d.uv,2,gl.SHORT,false]
    ];
    attributes.forEach(([values,n,type,normalized],i)=>{
      if(!values)return;
      buffer(gl.ARRAY_BUFFER,values,i?gl.STATIC_DRAW:gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,type,normalized,0,0);
    });
    buffer(gl.ELEMENT_ARRAY_BUFFER,d.index,gl.STATIC_DRAW);
    return {vao,buffers,version:-1};
  }
  function basis(o){
    const axes=[[1,0,0],[0,1,0],[0,0,1]].map(v=>V(transform(v,o),o.pos));
    return {
      model:[...axes[0],0,...axes[1],0,...axes[2],0,...o.pos,1],
      normal:axes.flatMap((v,i)=>v.map(x=>x/(o.scale[i]*o.scale[i])))
    };
  }
  function render(g,queue,detail){
    if(!queue.length)return;
    const gl=g.gl,p=g.actors??=pipeline(gl),u=p.u;
    gl.useProgram(p.program);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D_ARRAY,p.map);
    if(detail&&!p.mapped){
      gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,gl.RG8,128,128,5,0,gl.RG,gl.UNSIGNED_BYTE,detail.maps);
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      p.mapped=true;
    }
    gl.uniform1i(u.detail,0);
    for(const [k,v] of Object.entries({eye,forward,right,up}))gl.uniform3fv(u[k],v);
    gl.uniform2f(u.projection,2*focal/W,2*focal/H);
    gl.uniform3fv(u.sun,studio?[-.505,.722,.47]:lighting.dir);
    gl.uniform1f(u.power,studio?1:lighting.power/.53);
    gl.uniform1f(u.ambient,studio?1:lighting.ambient/.47);
    for(const {o,d,rig,state} of queue){
      let mesh=p.meshes.get(d);
      if(!mesh){mesh=upload(gl,d);p.meshes.set(d,mesh)}
      else frameStats.cached++;
      const {bones,face}=Wayfarers.pose(rig,o.actor,state);
      Wayfarers.morph(d,face);
      gl.bindVertexArray(mesh.vao);
      if(mesh.version!==d.version){
        gl.bindBuffer(gl.ARRAY_BUFFER,mesh.buffers[0]);
        gl.bufferSubData(gl.ARRAY_BUFFER,d.first*4,d.moved);
        mesh.version=d.version;
      }
      const {model,normal}=basis(o);
      gl.uniformMatrix4fv(u.model,false,model);
      gl.uniformMatrix3fv(u.normalModel,false,normal);
      gl.uniformMatrix4fv(u['bones[0]'],false,bones);
      gl.uniform3fv(u['tint[0]'],Wayfarers.palette(o.actor));
      gl.uniform1f(u.objectID,o.id);
      gl.uniform1i(u.selected,!studio&&!playing&&selected===o.id?1:0);
      gl.uniform1i(u.mapped,d.uv&&p.mapped?1:0);
      gl.drawElements(gl.TRIANGLES,d.index.length,gl.UNSIGNED_SHORT,0);
      frameStats.triangles+=d.index.length/3;frameStats.skinned++;
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY,null);
    gl.bindVertexArray(null);
  }
  // Use the existing software depth buffer on systems without WebGL2. Each vertex is
  // transformed and projected once. Avoid constructing a fresh world transform for every triangle.
  function cpu({o,d,rig,state}){
    const {bones,face}=Wayfarers.pose(rig,o.actor,state);
    Wayfarers.morph(d,face);
    const colors=Wayfarers.palette(o.actor),n=d.pos.length/3;
    const world=[],screen=[];
    for(let i=0;i<n;i++){
      const off=i*3,changed=off>=d.first&&off<d.last,a=changed?d.moved:d.pos,k=changed?off-d.first:off;
      const x=a[k],y=a[k+1],z=a[k+2],v=[0,0,0];
      let sum=0;
      for(let j=4*i;j<4*i+4;j++){
        const w=d.weights[j],b=d.joints[j]*16;
        if(!w)continue;
        sum+=w;
        for(let t=0;t<3;t++)v[t]+=w*(bones[b+t]*x+bones[b+4+t]*y+bones[b+8+t]*z+bones[b+12+t]);
      }
      const p=transform(v.map(x=>x/sum),o);
      world.push(p);screen.push(project(p));
    }
    for(let i=0;i<d.index.length;i+=3){
      const a=d.index[i],b=d.index[i+1],c=d.index[i+2],p=screen[a],q=screen[b],r=screen[c];
      if(!p||!q||!r||(q[0]-p[0])*(r[1]-p[1])>=(r[0]-p[0])*(q[1]-p[1]))continue;
      const normal=norm(cross(V(world[b],world[a]),V(world[c],world[a])));
      const light=.56+.55*Math.max(0,dot(normal,lighting.dir));
      const mask=3*(d.color[4*a+3]%8);
      let rgb=0;
      for(let j=0;j<3;j++)rgb=256*rgb+Math.min(255,Math.round(d.color[4*a+j]*light*colors[mask+j]**(1/2.2)));
      faces.push({p:[p,q,r],z:(p[2]+q[2]+r[2])/3,id:o.id,color:'rgb('+(rgb>>16)+','+((rgb>>8)&255)+','+(rgb&255)+')',light});
    }
  }
  return {render,cpu};
})();
