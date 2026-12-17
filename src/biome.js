'use strict';

const Biome=(()=>{
  const tau=Math.PI*2;
  const foliage=new WeakMap();
  // The authored angle doubles as an item-specific seed. Erasing one item
  // keeps the size, color and shape of every other plant stable.
  function decoration(o,item,local,y,key){
    const [type,x,z,s,a]=local;
    const old=foliage.get(item);
    if(old?.key===key&&old.y===y)return old.data;
    const r=Landscape.random(Math.floor(a*1e8));
    const b=Scenery.builder(o,true);
    if(type==='Forest')Scenery.tree(b,x,y,z,s,a,r);
    else if(type==='Grass')Scenery.grass(b,x,y,z,s,a,r);
    else Scenery.rock(b,x,y,z,s,a,r,type==='Cliffs');
    const data=b.finish();
    foliage.set(item,{key,y,data});
    return data;
  }
  function material(o,paths,items,props,fast){
    const dim=fast?256:512,sx=dim/o.scale[0],sz=dim/o.scale[2];
    const rand=Landscape.random(o.world?.seed??o.id);
    const layer=document.createElement('canvas');
    layer.width=layer.height=dim;
    const canvas=layer.getContext('2d',{willReadFrequently:true});
    const data=canvas.createImageData(dim,dim),px=data.data;
    const base=colorRGB(o.color);
    const paints=o.paint?.map(c=>c&&colorRGB(c)),side=paints?Math.sqrt(paints.length):0;
    const row=new Float32Array(dim),col=new Float32Array(dim);
    for(let k=0;k<dim;k++){
      row[k]=Math.sin(.049*k)+Math.sin(.149*k)*.52+Math.sin(.61*k)*.21;
      col[k]=Math.cos(.14*k)*.51+Math.cos(.057*k)+Math.sin(.455*k)*.21;
    }
    for(let y=0,i=0;y<dim;y++){
      const sampleY=Math.floor(y*side/dim)*side;
      for(let x=0;x<dim;x++,i+=4){
        const tint=paints?.[sampleY+Math.floor(x*side/dim)]||base;
        const v=row[x]+col[y]+row[(x+y)&(dim-1)]*.67+col[(x-y)&(dim-1)]*.4;
        const f=(rand()-.5)*19;
        px[i]=tint[0]+v*7+f;px[i+1]=tint[1]+v*4+f;px[i+2]=tint[2]-v*3+f*.58;px[i+3]=255;
      }
    }
    canvas.putImageData(data,0,0);
    canvas.setTransform(sx,0,0,sz,dim/2,dim/2);
    canvas.lineCap=canvas.lineJoin='round';
    for(let j=0;j<(fast?0:10000);j++){
      const x=(rand()-.5)*o.scale[0],z=(rand()-.5)*o.scale[2];
      canvas.fillStyle=rand()>.54?'#e5ed7a48':'#315d3230';
      canvas.fillRect(x,z,rand()*.12+.023,.045+rand()*.027);
    }
    for(const path of paths){
      const {points,width}=path;
      canvas.beginPath();
      canvas.moveTo(...points[0]);
      for(const point of points)canvas.lineTo(...point);
      canvas.lineTo(points.at(-1)[0]+.004,points.at(-1)[1]);
      const layers=path.type==='River'?[[1.28,'#859657'],[1.17,'#ae995f'],[1.08,'#c8b587'],[1,'#5bafa6']]:
        [[1.24,'#ceb67950'],[1.08,'#cca76f94'],[1,'#d4ab72'],[.83,'#e1bf84']];
      for(const [scale,color] of layers){
        canvas.lineWidth=width*scale;canvas.strokeStyle=color;canvas.stroke();
      }
      for(let j=1;j<points.length;j++){
        const [x,z]=points[j-1],dx=points[j][0]-x,dz=points[j][1]-z;
        const len=Math.hypot(dx,dz)||1;
        for(let i=0;i<Math.min(140,len*26);i++){
          const t=rand(),k=(rand()-.5)*width*1.26/len;
          canvas.fillStyle=i%2?'#83523144':'#ffeaa980';
          canvas.fillRect(x+dx*t-k*dz,z+dz*t+k*dx,.035+.12*rand(),.065);
        }
      }
    }
    const shadow=document.createElement('canvas');shadow.width=shadow.height=dim;
    const c=shadow.getContext('2d');
    c.setTransform(sx,0,0,sz,dim/2,dim/2);
    c.fillStyle='#152844';
    const [lx,ly,lz]=lighting.dir;
    for(const [type,x,z,s,phase] of items){
      if(type==='Grass')continue;
      const pine=type==='Forest',h=pine?3.74:type==='Cliffs'?1.7:.55;
      c.beginPath();c.ellipse(x,z,s*(pine?.78:.81),s*.59,phase,0,tau);c.fill();
      if(pine){
        const f=1/Math.hypot(lx,lz);
        c.beginPath();c.moveTo(x-lz*f*.73*s,z+lx*f*.73*s);
        c.lineTo(x-lx*h*s/ly,z-lz*h*s/ly);c.lineTo(x+lz*f*.73*s,z-lx*f*.73*s);c.fill();
      }else{
        c.beginPath();c.ellipse(x-lx*h*s*.63/ly,z-lz*h*s*.63/ly,.84*s,s*.64,phase,0,tau);c.fill();
      }
    }
    if(!fast)for(const d of props){
      const p=d.positions,q=d.index;
      const xy=new Float32Array(p.length);
      for(let i=0;i<p.length;i+=3){
        const height=p[i+1]-o.pos[1]-o.scale[1]*.5;
        xy[i]=p[i]-o.pos[0]-lx*height/ly;
        xy[i+1]=p[i+2]-o.pos[2]-lz*height/ly;
      }
      for(let i=0;i<q.length;i+=3){
        const a=3*q[i],b=3*q[i+1],k=3*q[i+2];
        c.beginPath();c.moveTo(xy[a],xy[a+1]);c.lineTo(xy[b],xy[b+1]);c.lineTo(xy[k],xy[k+1]);c.fill();
      }
    }
    canvas.resetTransform();canvas.globalAlpha=Math.min(.52,lighting.power*.68);
    canvas.filter='blur(1px)';canvas.drawImage(shadow,0,0);canvas.filter='none';canvas.globalAlpha=1;
    if(Workspace.gridVisible()){
      canvas.setTransform(sx,0,0,sz,dim/2,dim/2);
      for(let axis=0;axis<2;axis++){
        const extent=Math.min(120,Math.ceil(o.scale[axis*2]*.5));
        for(let k=-extent;k<=extent;k++){
          canvas.fillStyle=k?'#1c344c59':axis?'#ce6a55':'#508bdc';
          if(axis)canvas.fillRect(-o.scale[0]/2,k,o.scale[0],.042);
          else canvas.fillRect(k,-o.scale[2]/2,.042,o.scale[2]);
        }
      }
    }
    return {pixels:canvas.getImageData(0,0,dim,dim).data,size:dim};
  }

  function terrain(o,props,fast=false){
    const ground=Scenery.builder(o,true),details=Scenery.builder(o,true);
    const top=o.scale[1]*.5;
    function altitude(x,z){return top+terrainHeight(o,x/o.scale[0]+.5,z/o.scale[2]+.5)}
    const rand=Landscape.random(o.world?.seed??o.id);
    const items=(o.world?.items||[]).map(([type,u,v,s,a])=>[type,...Landscape.local(o,u,v),s,a]);
    const paths=(o.world?.paths||[]).map(({type,width,points})=>({type,width,points:points.map(p=>Landscape.local(o,...p))}));
    const points=[],normals=[],uv=[];
    const dx=o.scale[0]/TN,dz=o.scale[2]/TN;
    for(let j=0;j<=TN;j++)for(let i=0;i<=TN;i++){
      const [x,z]=Landscape.local(o,i/TN,j/TN);
      points.push([x,altitude(x,z),z]);uv.push([i/TN,j/TN]);
      normals.push(norm([(altitude(x-dx,z)-altitude(x+dx,z))/(2*dx),1,(altitude(x,z-dz)-altitude(x,z+dz))/(2*dz)]));
    }
    for(let j=0;j<TN;j++)for(let i=0;i<TN;i++){
      const k=j*(TN+1)+i,ids=[k,k+TN+1,k+TN+2,k+1];
      ground.add(ids.map(id=>points[id]),[227,230,238],false,ids.map(id=>normals[id]),ids.map(id=>uv[id]));
      const pairs=[];
      if(i===0)pairs.push([k,k+TN+1]);
      if(j===0)pairs.push([k+1,k]);
      if(i===TN-1)pairs.push([k+TN+2,k+1]);
      if(j===TN-1)pairs.push([k+TN+1,k+TN+2]);
      for(const [l,r] of pairs){
        const a=points[l],b=points[r];
        details.add([a,b,[b[0],-top,b[2]],[a[0],-top,a[2]]],'#977751');
      }
    }
    const key=[o.pos,o.rot,o.scale,lighting.dir,lighting.ambient,lighting.power].join('|');
    for(let i=0;i<items.length;i++){
      const local=items[i],y=altitude(local[1],local[2]);
      details.append(decoration(o,o.world.items[i],local,y,key));
    }
    const waterStart=details.count();
    for(const path of paths)if(path.type==='River')river(details,path,altitude,rand);
    const decor=details.finish();
    if(waterStart<details.count())decor.waterStart=waterStart;
    return [ground.finish(material(o,paths,items,props,fast)),decor];
  }

  function river(b,{width,points},height,random){
    // Sample the deformed bed across the full width, including turns.
    const ribbon=[];
    for(let i=0;i<points.length;i++){
      const p=points[i],q=points[i+1]||p;
      const n=i===points.length-1?1:Math.min(60,Math.max(1,Math.ceil(Math.hypot(q[0]-p[0],q[1]-p[1])/.34)));
      for(let k=0;k<n;k++)ribbon.push([p[0]+(q[0]-p[0])*k/n,p[1]+(q[1]-p[1])*k/n]);
    }
    const water=(x,z,dy=0)=>[x,height(x,z)+.058+dy,z];
    for(const [x,z] of [points[0],points.at(-1)]){
      for(let j=0;j<16;j++){
        const a=tau*j/16,c=tau*(j+1)/16;
        b.add([water(x,z),water(x+Math.cos(c)*width/2,z+Math.sin(c)*width/2),
          water(x+Math.cos(a)*width/2,z+Math.sin(a)*width/2)],'#4ab8bb');
      }
    }
    let last;
    const spans=clamp(Math.ceil(width/.44),3,12);
    const bands=[-.5,-.46,...Array.from({length:spans+1},(_,i)=>-.32+i*.64/spans),.46,.5];
    for(let i=0;i<ribbon.length;i++){
      const [x,z]=ribbon[i],p=ribbon[Math.max(0,i-1)],q=ribbon[Math.min(i+1,ribbon.length-1)];
      const l=Math.hypot(q[0]-p[0],q[1]-p[1])||1;
      const ax=(q[0]-p[0])/l,az=(q[1]-p[1])/l;
      const across=(t,s=0,y=0)=>water(x-az*width*t+s*ax,z+ax*width*t+s*az,y);
      const row=bands.map(t=>across(t));
      if(last)for(let k=1;k<row.length;k++){
        const edge=Math.min(k,bands.length-k);
        const col=edge>=3?'#339eae':edge===2?'#5ebfba':'#acdad0';
        b.add([last[k-1],last[k],row[k],row[k-1]],col);
      }
      if(random()<.74){
        const a=(random()-.5)*.92;
        b.add([across(a,-.17,.021),across(a+.019,0,.022),across(a,.25,.024),across(a-.017,0,.023)],'#bdece1');
      }
      if(random()<.27&&l>.01){
        const pos=across((i%2===0?-1:1)*.53);
        Scenery.rock(b,...pos,.1+random()*.26,i,random);
      }
      last=row;
    }
  }
  return {terrain};
})();
