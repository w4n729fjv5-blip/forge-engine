'use strict';

// Heights stay in Forge's original 25 x 25 grid. Painted features use normalized
// ground coordinates, so they survive resizing without serializing any meshes.
const Landscape=(()=>{
  const detail=['Forest','Grass','Rocks','Cliffs'], trails=['River','Road'];
  const tools=[...detail,...trails,'Erase details'];
  const types=['mill','lodge','bridge'];
  const TAU=Math.PI*2;
  const revisions=new WeakMap();
  function change(o){
    revisions.set(o,(revisions.get(o)||0)+1);
    invalidate();
  }
  function random(seed){
    let k=seed>>>0;
    return ()=>{
      k=(Math.imul(k,1664525)+1013904223)>>>0;
      return k/4294967296;
    };
  }
  function empty(seed=1){return {seed,items:[],paths:[]}}
  function validate(data){
    if(!data||!Number.isInteger(data.seed)||!Array.isArray(data.items)||!Array.isArray(data.paths)||
       data.items.length>900||data.paths.length>100)throw Error('Invalid landscape');
    const inside=v=>Number.isFinite(v)&&v>=0&&v<=1;
    const out=empty(data.seed>>>0);
    for(const a of data.items){
      if(!Array.isArray(a)||!detail.includes(a[0])||!inside(a[1])||!inside(a[2])||
        !Number.isFinite(a[3])||a[3]<.05||a[3]>6||!Number.isFinite(a[4]))throw Error('Invalid terrain feature');
      out.items.push(a.slice(0,5));
    }
    let count=0;
    for(const {type,width,points} of data.paths){
      if(!trails.includes(type)||!Number.isFinite(width)||width<.1||width>16||!Array.isArray(points)||
        !points.length||(count+=points.length)>2500)throw Error('Invalid terrain path');
      out.paths.push({type,width,points:points.map(p=>{
        if(!Array.isArray(p)||!inside(p[0])||!inside(p[1]))throw Error('Invalid path point');
        return [p[0],p[1]];
      })});
    }
    return out;
  }
  function distance(x,z,a,b){
    const vx=b[0]-a[0],vz=b[1]-a[1];
    const u=clamp(((x-a[0])*vx+(z-a[1])*vz)/(vx*vx+vz*vz||1),0,1);
    return Math.hypot(x-a[0]-u*vx,z-a[1]-u*vz);
  }
  function along(x,z,points){
    let d=Math.hypot(points[0][0]-x,points[0][1]-z);
    for(let j=1;j<points.length;j++)d=Math.min(d,distance(x,z,points[j-1],points[j]));
    return d;
  }
  const uv=(o,x,z)=>[x/o.scale[0]+.5,z/o.scale[2]+.5];
  const local=(o,u,v)=>[(u-.5)*o.scale[0],(v-.5)*o.scale[2]];
  function generate(o,kind,seed,relief=1,density=1){
    const r=random(seed),w=o.world=empty(seed);
    const X=o.scale[0],Z=o.scale[2],unit=Math.min(X,Z)/36;
    const valley=kind==='Valley',coast=kind==='Highlands',plain=kind==='Meadow';
    o.heights=Array.from({length:(TN+1)**2},(_,i)=>{
      if(kind==='Flat')return 0;
      const u=i%(TN+1)/TN,v=Math.floor(i/(TN+1))/TN;
      const x=u*36-18,z=v*36-18;
      const a=.86*Math.sin(x*.44+seed)+.8*Math.cos(z*.62+seed*.1)+1.03*Math.sin((x+z)*.24);
      const rim=Math.max(0,(Math.abs(x)-6)/12,(-z-5)/13,(z-5)/13);
      const flat=valley?clamp(Math.max(Math.abs(x)-5,Math.abs(z)-5)/4,0,1):clamp(Math.hypot(x,z)/7,0,1);
      const gain=plain?.24:coast?1.33:.79;
      const h=flat*(rim*(4.9+2.1*r())+a*(.47+rim*.52)+.35*r())*gain;
      return clamp(h*relief*unit,-o.scale[1]+.02,16);
    });
    if(kind==='Flat')return;
    const paths=[];
    function path(type,width,points){
      paths.push({type,width,points});
      w.paths.push({type,width:clamp(width*unit,.2,16),points:points.map(([x,z])=>[x/36+.5,z/36+.5])});
    }
    if(valley){
      path('River',1.92,[[-18,8],[-12,6.7],[-7,6.4],[-4.7,5.9],[-3,5.5],[-1.9,5],[.1,4.65],[1.55,4],[2.65,3.08],[3.23,2.02],[3.72,1.04],[4.64,.22],[6.2,-.52],[6.9,-2.6],[7,-5.5],[8,-8],[11,-11],[13,-18]]);
      path('Road',1.26,[[-15,-9],[-8,-4],[-5,-2],[-2.4,-.55],[-1.1,.38],[.1,1.02],[1.5,1.33],[3.25,1.98],[5.1,2.8],[9,3.1],[15,2.5],[18,1]]);
      path('Road',1.08,[[.15,1.02],[1.24,.15],[2.35,-.78],[3.45,-1.25]]);
    }else if(!plain){
      const a=Array.from({length:17},(_,i)=>[4.8*Math.sin(i*.53+seed)+3,(i/16-.5)*36]);
      path('River',1.5,a);
    }
    function scatter(type,count,small,large,gap){
      const used=[];
      for(let j=0;j<count*density;j++){
        const x=(r()-.5)*35.6,z=(r()-.5)*35.6;
        if(Math.hypot(x,z)<2.5||valley&&z>8||z>2&&z<16&&Math.abs(x)<6&&type==='Forest')continue;
        if(valley&&type!=='Grass'&&Math.abs(x)<5.6&&z>-5.4&&z<3)continue;
        if(valley&&((Math.abs(x+2.35)<1.8&&Math.abs(z+2.8)<1.8)||(Math.abs(x-3.42)<2.3&&Math.abs(z+3.35)<2)))continue;
        if(paths.some(p=>along(x,z,p.points)<p.width*.53+(type==='Forest'?.6:.09)))continue;
        if(type==='Forest'&&plain&&r()<.59)continue;
        if(type==='Cliffs'&&valley&&Math.abs(x)<7.7&&z>-7.3)continue;
        if(used.some(([a,b])=>(x-a)**2+(z-b)**2<gap*gap))continue;
        used.push([x,z]);
        w.items.push([type,x/36+.5,z/36+.5,clamp((small+r()*(large-small))*unit,.05,5),r()*TAU]);
      }
    }
    scatter('Forest',225,.58,1.48,1.55);
    scatter('Rocks',170,.21,1.05,1.08);
    scatter('Grass',385,.49,1.36,.54);
    if(!plain)scatter('Cliffs',42,.65,1.7,2.6);
    if(valley&&density>0){
      for(const [x,z,s] of [[-6,-2,1.35],[-7.2,-4.6,1.52],[-4.9,-6,.82],[5.45,-7.3,1.25],[8.84,-4,1.04],[-1.6,-7,.92],[1.45,-6.2,.78]]){
        w.items.push(['Forest',x/36+.5,z/36+.5,clamp(s*unit,.05,5),r()*TAU]);
      }
      for(let j=0;j<Math.round(80*density);j++){
        let x=r()*13-6,z=r()*6;
        if(Math.hypot(x,z-2)<.82||paths.some(p=>along(x,z,p.points)<p.width*.6))continue;
        w.items.push(['Grass',x/36+.5,z/36+.5,clamp((.75+r())*unit,.05,5),r()*TAU]);
      }
    }
    if(valley){
      // Leave the initial sight line into the village open. Continue the
      // wooded rim and meadow around the southern side of the map.
      for(let j=0;j<157*density;j++){
        const x=35*(r()-.5),z=9.5+8*r();
        const type=j%5===0?'Forest':j%4===0?'Rocks':'Grass';
        if(type==='Forest'&&Math.abs(x)<7.8&&z<16.6)continue;
        const u=x/36+.5,v=z/36+.5;
        const gap=type==='Forest'?2.12:.83;
        if(w.items.some(t=>t[0]===type&&((u-t[1])**2+(v-t[2])**2)*1296<gap*gap))continue;
        const scale=(type==='Forest'?.67+r()*.66:type==='Grass'?.56+r()*.53:.25+r()*.57);
        w.items.push([type,u,v,clamp(scale*unit,.05,5),r()*TAU]);
      }
    }
    w.items.length=Math.min(900,w.items.length);
    for(const p of w.paths)grade(o,p);
  }

  function grade(o,path,stroke=null){
    const points=path.points.map(p=>local(o,...p));
    const radius=path.width*.5,water=path.type==='River',h=heights(o);
    const before=stroke?.before||h.slice();
    const edge=Math.min(...[o.scale[0],o.scale[2]])/TN;
    for(let j=0;j<=TN;j++)for(let i=0;i<=TN;i++){
      const k=j*(TN+1)+i,[x,z]=local(o,i/TN,j/TN);
      const d=along(x,z,points);
      if(d>radius+edge*.35)continue;
      const f=clamp(1-d/(radius+edge*.35),0,1);
      if(water){
        h[k]=Math.min(h[k],Math.max(-o.scale[1]+.025,before[k]-Math.min(.32,radius*.38)*f));
      }else{
        let sum=0,n=0;
        for(let b=Math.max(0,j-1);b<=Math.min(TN,j+1);b++)for(let a=Math.max(0,i-1);a<=Math.min(TN,i+1);a++){sum+=before[b*(TN+1)+a];n++}
        h[k]=before[k]+(sum/n-before[k])*f*.6;
      }
    }
  }
  function landmark(blueprint,x,y,z,yaw=0){
    const [name,color]={mill:['Windmill','#c75634'],lodge:['Timber cottage','#b94a2a'],bridge:['Footbridge','#a76a3d']}[blueprint];
    const o=obj('landmark',name,[x,y,z],[1,1,1],color);
    o.blueprint=blueprint;o.rot[1]=yaw;
    return o;
  }
  function starter(){
    next=1;
    const g=obj('ground','Windward valley',[0,-1,0],[36,2,36],'#91b759');
    generate(g,'Valley',412,1,1);
    return [g,landmark('mill',-2.35,0,-2.8,12),landmark('lodge',3.42,0,-3.35,-16),
      landmark('bridge',3.23,.04,2.02,-25),obj('tree','Copper maple',[-5.15,0,1.02],[1.09,1.09,1.09],'#df7228')];
  }
  function groundAt(g,o){
    const [u,v]=uv(g,o.pos[0]-g.pos[0],o.pos[2]-g.pos[2]);
    if(u<0||u>1||v<0||v>1||g.rot.some(v=>v%360))return null;
    return g.pos[1]+g.scale[1]/2+terrainHeight(g,u,v);
  }
  function anchors(g,scene){
    const result=[];
    for(const o of scene){
      if(o.type!=='tree'&&o.type!=='landmark'&&!isPlayable(o))continue;
      const y=groundAt(g,o);
      if(y!==null&&Math.abs(o.pos[1]-y)<.4)result.push([o,o.blueprint==='bridge'?.04:0]);
    }
    return result;
  }
  function reseat(g,list){
    for(const [o,offset] of list)o.pos[1]=groundAt(g,o)+offset;
  }
  // Clip only the span that enters the eraser. A path can split in two.
  // The expanded radius accounts for the rounded caps at each new end.
  function cutPaths(o,paths,x,z,radius){
    const result=[];
    for(const path of paths){
      const r=radius+path.width*.5;
      const points=path.points.map(p=>local(o,...p));
      if(along(x,z,points)>=r){result.push(path);continue}
      let span=[];
      function flush(){
        if(span.length>1)result.push({type:path.type,width:path.width,points:span});
        span=[];
      }
      for(let i=1;i<points.length;i++){
        const [ax,az]=points[i-1],dx=points[i][0]-ax,dz=points[i][1]-az;
        const a=dx*dx+dz*dz;
        if(a<1e-10)continue;
        const b=(ax-x)*dx+(az-z)*dz,c=(ax-x)**2+(az-z)**2-r*r;
        const discriminant=b*b-a*c;
        const root=Math.sqrt(Math.max(0,discriminant));
        const lo=clamp((-b-root)/a,0,1),hi=clamp((-b+root)/a,0,1);
        const point=t=>uv(o,ax+t*dx,az+t*dz).map(q=>clamp(q,0,1));
        if(!span.length)span.push(path.points[i-1]);
        if(hi-lo>.000001){
          if(lo>0)span.push(point(lo));
          flush();
          if(hi<1)span.push(point(hi));
        }
        if(span.length)span.push(path.points[i]);
      }
      flush();
    }
    if(result.length>100||result.reduce((n,p)=>n+p.points.length,0)>2500){
      status('Path limit reached · Undo or erase an entire short path first');
      return paths;
    }
    return result;
  }
  function stroke(o,point,drag){
    const kind=$('brush').value,radius=+$('radius').value,power=+$('strength').value;
    const x=point[0]-o.pos[0],z=point[2]-o.pos[2],w=o.world??=empty(o.id);
    if(!drag.pen)drag.pen={random:random(w.seed+w.items.length*5+w.paths.length),before:heights(o).slice()};
    const pen=drag.pen,rand=pen.random;
    const spacing=trails.includes(kind)?Math.min(.56,radius*.28):Math.max(.15,radius*.28);
    const n=pen.prev?Math.min(80,Math.floor(Math.hypot(pen.prev[0]-x,pen.prev[1]-z)/spacing)):1;
    if(!n)return;
    const from=pen.prev||[x,z];
    const spots=w.items;
    const routes=detail.includes(kind)?w.paths.map(p=>({width:p.width,points:p.points.map(a=>local(o,...a))})):[];
    for(let step=1;step<=n;step++){
      const X=from[0]+(x-from[0])*step/n,Z=from[1]+(z-from[1])*step/n;
      if(kind==='Erase details'){
        w.items=w.items.filter(a=>{const [px,pz]=local(o,a[1],a[2]);return Math.hypot(px-X,pz-Z)>radius});
        w.paths=cutPaths(o,w.paths,X,Z,radius);
      }else if(trails.includes(kind)){
        if(!pen.path){
          if(w.paths.length>=100){status('Trail limit reached · Erase details to make room');break}
          pen.path={type:kind,width:radius*2,points:[]};w.paths.push(pen.path);
        }
        if(w.paths.reduce((n,path)=>n+path.points.length,0)>=2500){status('Trail point limit reached');break}
        pen.path.points.push(uv(o,X,Z).map(v=>clamp(v,0,1)));
        const end=pen.path.points.slice(-2);
        const segment=end.map(p=>local(o,...p));
        // A track clears plants and outcrops in its bed in the same undo step.
        w.items=w.items.filter(([type,u,v])=>{
          const [a,b]=local(o,u,v);
          return along(a,b,segment)>radius+(type==='Forest'?.28:0);
        });
        grade(o,{...pen.path,points:end},pen);
      }else{
        const gap=({Forest:1.38,Grass:.33,Rocks:.61,Cliffs:.87})[kind]/Math.sqrt(power+.25);
        const count=clamp(Math.ceil((radius/gap)**2*1.8),1,64);
        for(let k=0;k<count;k++){
          if(spots.length>=900){status('Detail limit reached · Erase details to make room');break}
          const a=rand()*TAU,rad=k?Math.sqrt(rand())*radius:0;
          const px=X+Math.cos(a)*rad,pz=Z+Math.sin(a)*rad;
          const [u,v]=uv(o,px,pz);
          if(u<0||u>1||v<0||v>1)continue;
          if(routes.some(p=>along(px,pz,p.points)<p.width*.5+(kind==='Forest'?.28:0)))continue;
          if(spots.some(t=>t[0]===kind&&((u-t[1])*o.scale[0])**2+((v-t[2])*o.scale[2])**2<gap*gap))continue;
          const scale=(.63+rand()*.69)*(kind==='Cliffs'?.76+power*.7:1);
          spots.push([kind,u,v,scale,rand()*TAU]);
        }
      }
    }
    pen.prev=[x,z];change(o);
  }

  // March against the actual height field. Water and decorations remain paintable.
  function intersect(o,p){
    if(!o||!p||o.rot.some(x=>Math.abs(x%360)>.001)||p[0]<0||p[1]<0||p[0]>=W||p[1]>=H)return null;
    const dir=forward.map((v,i)=>v+right[i]*(p[0]-W/2)/focal-up[i]*(p[1]-H/2)/focal);
    const extent=Math.max(o.scale[0],o.scale[2]);
    const floor=o.pos[1]+o.scale[1]*.5;
    let lo=.12,hi=Math.hypot(...V(o.pos,eye))+extent*2+30;
    for(const k of [0,2]){
      const d=dir[k]||1e-12,a=(o.pos[k]-.5*o.scale[k]-eye[k])/d,b=a+o.scale[k]/d;
      lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
    }
    if(hi<lo)return null;
    const height=t=>eye[1]+dir[1]*t-floor-terrainHeight(o,(eye[0]-o.pos[0]+dir[0]*t)/o.scale[0]+.5,(eye[2]-o.pos[2]+dir[2]*t)/o.scale[2]+.5);
    let above=height(lo)>=0;
    for(let i=1;i<=96;i++){
      const t=lo+(hi-lo)*i/96;
      if(height(t)<0){
        if(above){
          let a=t-(hi-lo)/96,b=t;
          for(let j=0;j<13;j++){const mid=(a+b)/2;if(height(mid)<0)b=mid;else a=mid}
          return eye.map((x,k)=>x+dir[k]*(a+b)*.5);
        }
        above=false;
      }else above=true;
    }
    return null;
  }
  function surface(p){
    let g=null,dist=Infinity,point;
    for(const o of objs)if(o.type==='ground'){
      const q=intersect(o,p);
      if(q){
        let z=dot(V(q,eye),forward);
        if(z<dist){dist=z;g=o;point=q}
      }
    }
    return g?{g,point}:null;
  }
  function localAt(o,x,z){
    const yaw=o.rot[1]*Math.PI/180,c=Math.cos(yaw),s=Math.sin(yaw);
    return [((x-o.pos[0])*c-(z-o.pos[2])*s)/o.scale[0],((x-o.pos[0])*s+(z-o.pos[2])*c)/o.scale[2]];
  }
  function blockedBy(o,x,z,y){
    if(o.type!=='landmark'||o.blueprint==='bridge'||y>o.pos[1]+3*o.scale[1])return false;
    const [a,b]=localAt(o,x,z);
    if(o.blueprint==='mill')return a*a+b*b<1.58**2;
    return Math.abs(a)<2.02&&Math.abs(b)<1.51;
  }
  function bridgeHeight(o,x,z){
    const [a,b]=localAt(o,x,z);
    return Math.abs(a)<2.08&&Math.abs(b)<.79?o.pos[1]+o.scale[1]*(.14+.16*(1-(a/2.08)**2)):-Infinity;
  }
  return {generate,starter,anchors,reseat,groundAt,landmark,types,tools,validate,random,local,change,stroke,intersect,surface,blockedBy,bridgeHeight,
    revision:o=>revisions.get(o)||0};
})();
