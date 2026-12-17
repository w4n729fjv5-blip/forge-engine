'use strict';
// Runtime counterpart of tools/pack_actors.py. Only bundled assets enter this decoder.
const Wayfarers=(()=>{
  const names=['Rowan','Mara'], keys=['skin','hair','iris','tunic','scarf','leather','armor'];
  const palettes=[
    ['#c98b69','#392420','#937047','#294d58','#ae4630','#663b29','#64737c'],
    ['#e8ae8b','#673527','#699387','#3a465f','#19817e','#724338','#64737c']
  ];
  const clips=['Idle','Walk','Run','Expression'];
  const frames=[156,34,22,120];
  const limit=x=>Number.isFinite(x)?Math.min(1,Math.max(0,x)):0;
  const mix=(a,b,u)=>a+(b-a)*u, F=Float32Array;
  const linear=(hex)=>hex.slice(1).match(/../g).map(h=>{let v=parseInt(h,16)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});
  function preset(options={}){
    const idx=names.indexOf(options.base);
    if(idx<0)throw Error('Unknown character');
    return {base:names[idx],
      colors:palettes[idx].map((v,i)=>typeof options.colors?.[i]==='string'&&/^#[0-9a-f]{6}$/i.test(options.colors[i])?options.colors[i]:v),
      dials:Array.from({length:14},(_,i)=>limit(options.dials?.[i])),
      pace:Number.isFinite(options.pace)?Math.min(1.3,Math.max(.7,options.pace)):1};
  }
  function palette(a){
    const factors=new F(24).fill(1), origin=palettes[names.indexOf(a.base)];
    a.colors.forEach((v,i)=>{
      const ref=linear(origin[i]);
      factors.set(linear(v).map((x,k)=>x/ref[k]),3*(i+1));
    });
    return factors;
  }
  function decode(buffer){
    const size=new DataView(buffer).getUint32(0,true);
    const d=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,size)));
    if(d.format!==1)throw Error('Character data version mismatch');
    const types={u1:Uint8Array,i1:Int8Array,u2:Uint16Array,i2:Int16Array,f4:F};
    for(const [key,[type,start,length]] of Object.entries(d.arrays)){
      d[key]=new types[type](buffer,4+size+start,length);
    }
    if(d.pos){
      d.pos=F.from(d.pos,x=>x/10000);
      d.first=d.pos.length;d.last=0;
      for(let j=0;j<14;j++){
        const ids=d['ids'+j];
        if(ids.length){d.first=Math.min(d.first,3*ids[0]);d.last=Math.max(d.last,3*ids[ids.length-1]+3)}
      }
      d.moved=d.pos.slice(d.first,d.last);
    }
    return d;
  }
  const cache=new Map();
  function load(key){
    if(!cache.has(key)){
      const entry={};
      cache.set(key,entry);
      entry.ready=(async()=>{
        const r=await fetch('assets/actors/'+key+'.bin');
        if(!r.ok)throw Error('Could not load '+key+' ('+r.status+')');
        const raw=await r.arrayBuffer();
        const gzip=new Uint8Array(raw,0,2);
        const plain=gzip[0]===31&&gzip[1]===139
          ?await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
          :raw;
        entry.data=decode(plain);
        return entry.data;
      })().catch(e=>{entry.error=e;console.warn('Character asset',e);return null}).finally(()=>invalidate());
    }
    return cache.get(key);
  }
  function retry(){for(const [key,e] of cache)if(e.error)cache.delete(key)}
  // Only read presets from this pair of Blender exports. Geometry always comes from Forge.
  async function recognize(buf){
    if(buf.byteLength<28)return null;
    const h=new DataView(buf),n=h.getUint32(12,true);
    if(h.getUint32(0,true)!==0x46546c67||h.getUint32(4,true)!==2||
       h.getUint32(8,true)!==buf.byteLength||n>2e6||20+n>buf.byteLength)return null;
    const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,20,n)));
    if(doc.meshes?.length!==5||doc.animations?.length!==4||doc.skins?.[0]?.joints?.length!==54)return null;
    const head=doc.meshes.find(m=>m.name==='Portrait');
    const base=names.find(b=>doc.nodes?.some(x=>x.name===b));
    if(!base||head?.extras?.targetNames?.length!==14)return null;
    const rig=await load(base.toLowerCase()+'-play').ready;
    if(!rig)throw Error('Character assets unavailable. Reconnect and retry.');
    if(!rig.meshes.every((v,i)=>v===doc.meshes[i].name))return null;
    const custom=doc.extras?.wayfarer;
    if(custom?.version===1)return preset({base,dials:head.weights,colors:keys.map(k=>custom.colors?.[k])});
    const a=preset({base,dials:head.weights});
    for(const [key,[acc,vertex,original]] of Object.entries(rig.probes)){
      const k=keys.indexOf(key),src=doc.accessors?.[acc],view=doc.bufferViews?.[src?.bufferView];
      if(!view||src.type!=='VEC3'||src.componentType!==5126||vertex>=src.count)return null;
      const offset=28+n+(view.byteOffset||0)+(src.byteOffset||0)+vertex*12;
      if(!Number.isSafeInteger(offset)||offset<28+n||offset+12>buf.byteLength)return null;
      const value=linear(a.colors[k]).map((v,j)=>{
        const x=limit(v*h.getFloat32(offset+4*j,true)/original[j]);
        return Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055)).toString(16).padStart(2,'0');
      });
      a.colors[k]='#'+value.join('');
    }
    return a;
  }
  function multiply(out,d,a,x,b,y){
    for(let j=0;j<16;j+=4)for(let i=0;i<4;i++){
      out[d+j+i]=a[x+i]*b[y+j]+a[x+i+4]*b[y+j+1]+a[x+i+8]*b[y+j+2]+a[x+i+12]*b[y+j+3];
    }
  }
  function local(out,t,q,i){
    const x=q[i],y=q[i+1],z=q[i+2],w=q[i+3];
    out[0]=1-2*(y*y+z*z);out[1]=2*(x*y+z*w);out[2]=2*(x*z-y*w);
    out[4]=2*(x*y-z*w);out[5]=1-2*(x*x+z*z);out[6]=2*(y*z+x*w);
    out[8]=2*(x*z+y*w);out[9]=2*(y*z-x*w);out[10]=1-2*(x*x+y*y);
    for(let k=0;k<3;k++)out[k+12]=t[i/4*3+k];
    out[15]=1;
  }
  // Scratch buffers are shared. The renderer consumes one palette before evaluating the next.
  const world=new F(54*16), bones=new F(54*16), offset=new F(54*3), matrix=new F(16);
  const rotation=new F(54*4), face=new F(14);
  function sample(rig,label,cycle,weight){
    if(!weight)return;
    const ft=(cycle-Math.floor(cycle))*rig.frames[label],f=Math.floor(ft),u=ft-f;
    const q=rig[label+'Q'],r=rig[label+'Root'],v=rig[label+'Face'];
    for(let i=0;i<3;i++)offset[i]=mix(offset[i],mix(r[3*f+i],r[3*f+i+3],u),weight);
    for(let i=0;i<14;i++)face[i]=mix(face[i],mix(v[14*f+i],v[14*f+i+14],u)/255,weight);
    for(let i=0;i<216;i+=4){
      const j=216*f+i;
      let dot=0;
      for(let k=j;k<j+4;k++)dot+=q[k]*q[k+216];
      const sign=dot<0?-1:1;
      let len=0,same=0;
      for(let k=0;k<4;k++){
        const value=mix(q[j+k],sign*q[j+k+216],u)/32767;
        matrix[k]=value;same+=rotation[i+k]*value;
      }
      for(let k=0;k<4;k++){
        const value=mix(rotation[i+k],same<0?-matrix[k]:matrix[k],weight);
        rotation[i+k]=value;len+=value*value;
      }
      len=1/Math.sqrt(len);
      for(let k=0;k<4;k++)rotation[i+k]*=len;
    }
    matrix.fill(0);
  }
  function pose(rig,a,state){
    offset.set(rig.offsets);
    if(state.clip)sample(rig,state.clip,state.phase,1);
    else{
      // Both moving clips start at the same heel strike.
      sample(rig,'Walk',state.phase,1);
      sample(rig,'Run',state.phase,state.run);
      sample(rig,'Idle',state.idle,1-state.move);
    }
    for(let i=0;i<14;i++)face[i]=mix(face[i],1,a.dials[i]);
    for(let i=0;i<54;i++){
      local(matrix,offset,rotation,i*4);
      if(!i)world.set(matrix);
      else multiply(world,16*i,world,16*rig.parents[i],matrix,0);
      multiply(bones,i*16,world,i*16,rig.bind,i*16);
    }
    return {bones,face};
  }
  function morph(d,weights){
    if(d.prev&&d.prev.every((x,i)=>x===weights[i]))return false;
    (d.prev??=new F(14)).set(weights);
    d.moved.set(d.pos.subarray(d.first,d.last));
    for(let j=0;j<14;j++)if(weights[j]){
      const ids=d['ids'+j],delta=d['delta'+j],w=weights[j]/100000;
      for(let i=0;i<ids.length;i++){
        const dst=3*ids[i]-d.first;
        for(let k=0;k<3;k++)d.moved[dst+k]+=delta[3*i+k]*w;
      }
    }
    d.version=(d.version||0)+1;
    return true;
  }
  function height(a){return a.base==='Mara'?.934:1}
  function speed(o,run){return (run?3.014:1.253)*height(o.actor)*o.actor.pace*o.scale[2]}
  function travel(player,o,time){
    const dt=player.animDt||0, walk=speed(o,false), fast=speed(o,true);
    const v=player.actualSpeed||0, moving=limit(v/walk), run=limit((v-walk)/(fast-walk));
    const s=player.gait??={phase:0,move:0,run:0};
    s.idle=time*30/frames[0];
    const ease=1-Math.exp(-dt*18);
    s.move+=((player.grounded?moving:0)-s.move)*ease;
    s.run+=(run-s.run)*ease;
    const stride=mix(walk*frames[1],fast*frames[2],s.run)/(30*o.actor.pace);
    if(player.grounded)s.phase=(s.phase+dt*v/stride)%1;
    return s;
  }
  return {names,clips,frames,preset,palette,recognize,decode,load,retry,pose,morph,height,speed,travel};
})();
