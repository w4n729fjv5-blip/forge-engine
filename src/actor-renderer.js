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
  // Direct software path. Reuse flat screen and lighting buffers and write to
  // the same depth and selection targets as terrain without building face objects.
  function projectSkin(o,d,bones,width,height){
    const screen=d.screen??=new Float32Array(d.pos.length);
    const rgb=d.rgb??=new Float32Array(d.pos.length);
    const {model:m,normal:n}=basis(o),origin=V(o.pos,eye);
    function axis(a,scale){
      const row=[0,0,0,dot(origin,a)*scale];
      for(let j=0;j<3;j++)row[j]=(a[0]*m[4*j]+a[1]*m[4*j+1]+a[2]*m[4*j+2])*scale;
      return row;
    }
    const rx=axis(right,width*focal/W),ry=axis(up,-height*focal/H),rz=axis(forward,1);
    const sun=studio?[-.505,.722,.47]:lighting.dir;
    const half=norm(V(sun,forward));
    const ambient=studio?.54:lighting.ambient, power=studio?.62:lighting.power;
    const tint=Wayfarers.palette(o.actor);
    for(let k=0;k<tint.length;k++)tint[k]=tint[k]**(1/2.2);
    const {norm:normal,color,pos,moved,first,last,joints,weights}=d;
    for(let i=0,k=0;i<pos.length;i+=3,k+=4){
      const animated=i>=first&&i<last;
      const a=animated?moved:pos,off=animated?i-first:i;
      const x=a[off],y=a[off+1],z=a[off+2];
      const nx=normal[i],ny=normal[i+1],nz=normal[i+2];
      let X=0,Y=0,Z=0,U=0,Vy=0,S=0,sum=0;
      for(let j=k;j<k+4;j++){
        const weight=weights[j];
        if(!weight)continue;
        const b=joints[j]*16;
        X+=weight*(bones[b]*x+bones[b+4]*y+bones[b+8]*z+bones[b+12]);
        Y+=weight*(bones[b+1]*x+bones[b+5]*y+bones[b+9]*z+bones[b+13]);
        Z+=weight*(bones[b+2]*x+bones[b+6]*y+bones[b+10]*z+bones[b+14]);
        U+=weight*(bones[b]*nx+bones[b+4]*ny+bones[b+8]*nz);
        Vy+=weight*(bones[b+1]*nx+bones[b+5]*ny+bones[b+9]*nz);
        S+=weight*(bones[b+2]*nx+bones[b+6]*ny+bones[b+10]*nz);
        sum+=weight;
      }
      X/=sum;Y/=sum;Z/=sum;
      const depth=rz[0]*X+rz[1]*Y+rz[2]*Z+rz[3];
      if(depth<=.12){screen[i+2]=0;continue}
      screen[i]=width*.5+(rx[0]*X+rx[1]*Y+rx[2]*Z+rx[3])/depth;
      screen[i+1]=height*.5+(ry[0]*X+ry[1]*Y+ry[2]*Z+ry[3])/depth;
      screen[i+2]=1/depth;
      const u=n[0]*U+n[3]*Vy+n[6]*S,v=n[1]*U+n[4]*Vy+n[7]*S,w=n[2]*U+n[5]*Vy+n[8]*S;
      const inv=1/Math.sqrt(Math.max(1e-8,u*u+v*v+w*w));
      const light=(u*sun[0]+v*sun[1]+w*sun[2])*inv;
      const spec=Math.max(0,(u*half[0]+v*half[1]+w*half[2])*inv);
      const mat=color[k+3]>>3,mask=3*(color[k+3]&7);
      const wrap=mat===0?.25:.07;
      const shade=ambient*(1+.23*v*inv)+power*Math.max(0,(light+wrap)/(1+wrap));
      const shine=spec**24*(mat===5||mat===6?88:mat===7?54:10)*power*1.65;
      rgb[i]=Math.min(255,color[k]*tint[mask])*shade*1.04+shine;
      rgb[i+1]=Math.min(255,color[k+1]*tint[mask+1])*shade+shine;
      rgb[i+2]=Math.min(255,color[k+2]*tint[mask+2])*shade*.98+shine;
    }
  }

  function cpu(queue,data,width,height,depth,pick){
    for(const {o,d,rig,state} of queue){
      const {bones,face}=Wayfarers.pose(rig,o.actor,state);
      Wayfarers.morph(d,face);
      projectSkin(o,d,bones,width,height);
      const {screen:p,rgb,index}=d;
      for(let j=0;j<index.length;j+=3){
        const a=3*index[j],b=3*index[j+1],c=3*index[j+2];
        const az=p[a+2],bz=p[b+2],cz=p[c+2];
        if(!az||!bz||!cz)continue;
        const ax=p[a],ay=p[a+1],bx=p[b],by=p[b+1],cx=p[c],cy=p[c+1];
        const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
        if(det>=-1e-7)continue;
        const x0=Math.max(0,Math.ceil(Math.min(ax,bx,cx)-.5)),x1=Math.min(width-1,Math.floor(Math.max(ax,bx,cx)-.5));
        const y0=Math.max(0,Math.ceil(Math.min(ay,by,cy)-.5)),y1=Math.min(height-1,Math.floor(Math.max(ay,by,cy)-.5));
        if(x0>x1||y0>y1)continue;
        const du=(by-cy)/det,dv=(cy-ay)/det,uy=(cx-bx)/det,vy=(ax-cx)/det;
        const ux0=du*(x0+.5-cx),vx0=dv*(x0+.5-cx);
        for(let y=y0;y<=y1;y++){
          let u=ux0+uy*(y+.5-cy),v=vx0+vy*(y+.5-cy);
          for(let x=x0;x<=x1;x++,u+=du,v+=dv){
            const t=1-u-v;
            if(u<-.000001||v<-.000001||t<-.000001)continue;
            const z=u*az+v*bz+t*cz,idx=y*width+x;
            if(z<=depth[idx])continue;
            depth[idx]=z;pick[idx]=o.id;
            data[4*idx]=u*rgb[a]+v*rgb[b]+t*rgb[c];
            data[4*idx+1]=u*rgb[a+1]+v*rgb[b+1]+t*rgb[c+1];
            data[4*idx+2]=u*rgb[a+2]+v*rgb[b+2]+t*rgb[c+2];
            data[4*idx+3]=255;
          }
        }
      }
    }
  }
  return {render,cpu};
})();
