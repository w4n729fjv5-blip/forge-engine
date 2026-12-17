'use strict';

// Deterministic scenery recipes. All geometry is real, pickable triangle data.
// Positions are authored in metres around the object's pivot.
const Scenery=(()=>{
  const tau=2*Math.PI,{sin,cos}=Math;
  const tint=(hex,f)=>hex.map(v=>Math.min(255,Math.max(0,v*f)));
  function builder(o,ground=false){
    const positions=[],rgb=[],uv=[],index=[];
    const axis=[[1,0,0],[0,1,0],[0,0,1]].map((p,k)=>V(transform(ground?p.map(x=>x/o.scale[k]):p,o),o.pos));
    const translate=p=>o.pos.map((x,i)=>x+p[0]*axis[0][i]+p[1]*axis[1][i]+p[2]*axis[2][i]);
    const light=lighting.dir;
    const golden=$('skyStyle').value==='Dusk'||$('skyStyle').value==='Dawn';
    function add(points,color,flip=false,custom=null,coords=null){
      const world=points.map(translate);
      const normal=norm(cross(V(world[1],world[0]),V(world[2],world[0])));
      if(flip)normal.forEach((v,i)=>normal[i]=-v);
      const base=Array.isArray(color)?color:colorRGB(color);
      const start=positions.length/3;
      for(let i=0;i<world.length;i++){
        const n=custom?.[i]||normal;
        const key=Math.max(0,dot(n,light));
        const fill=(.99+.18*n[1])*lighting.ambient;
        const direct=key*lighting.power*1.25;
        const glow=Math.max(0,-n[1])*.1;
        const strength=fill+direct;
        const c=base;
        if(golden&&color===glass){
          const edge=points[i][1]>points[0][1];
          rgb.push(255,edge?180:211,edge?86:134);
        }else rgb.push(Math.min(255,c[0]*(strength*.91+direct*.2+glow)),
                 Math.min(255,c[1]*(strength+.035+glow*.6)),
                 Math.min(255,c[2]*(fill*1.25+direct*.78+.075+glow*.3)));
        positions.push(...world[i]);
        if(coords)uv.push(...coords[i]);
      }
      for(let j=1;j<points.length-1;j++)index.push(start,start+j,start+j+1);
    }
    function block(center,dims,color,rot=0,zAngle=0){
      const s=sin(rot),c=cos(rot),sa=sin(zAngle),ca=cos(zAngle);
      const ps=cube.map(v=>{
        const x=v[0]*dims[0],y=v[1]*dims[1],z=v[2]*dims[2],u=x*ca-y*sa;
        return [center[0]+u*c+s*z,center[1]+x*sa+y*ca,center[2]-s*u+c*z];
      });
      for(const poly of indices)add(poly.map(i=>ps[i]),color);
    }
    function beam(a,b,width,color,depth=width){
      const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],w=Math.hypot(x,z);
      block(a.map((v,i)=>(v+b[i])*.5),[Math.hypot(w,y),width,depth],color,-Math.atan2(z,x),Math.atan2(y,w));
    }
    function rings(x,y,z,layers,sides,color,phase=0,jitter=0,rand=Math.random,ratio=1){
      let prev=null;
      for(let h=0;h<layers.length;h++){
        const [e,r,shade=1]=layers[h];
        const ring=[];
        for(let i=0;i<sides;i++){
          const a=i*tau/sides+phase,dr=jitter?(rand()-.5)*r*jitter:0;
          ring.push([x+(r+dr)*cos(a),y+e+(jitter?(rand()-.5)*r*jitter*.38:0),z+(r+dr)*sin(a)*ratio]);
        }
        if(prev){
          const base=typeof color==='string'?colorRGB(color):color;
          for(let i=0;i<sides;i++){
            const j=(i+1)%sides,shadeColor=tint(base,shade*(jitter?.92+.14*rand():1));
            if(r===0)add([prev[i],ring[i],prev[j]],shadeColor);
            else add([prev[i],ring[i],ring[j],prev[j]],shadeColor);
          }
        }
        prev=ring;
      }
      if(layers.at(-1)[1]>0)add(prev.reverse(),color);
    }
    // Concatenate cached decorations without allocating new face descriptions.
    function append(mesh){
      const start=positions.length/3;
      for(let i=0;i<mesh.positions.length;i++){
        positions.push(mesh.positions[i]);rgb.push(mesh.rgb[i]);
      }
      for(let i=0;i<mesh.index.length;i++)index.push(start+mesh.index[i]);
    }
    function finish(texture=null){
      const verts=new Float32Array(positions),colors=new Uint8ClampedArray(rgb);
      const ids=positions.length/3<65536?new Uint16Array(index):new Uint32Array(index);
      return {positions:verts,rgb:colors,index:ids,uv:uv.length?new Float32Array(uv):null,texture,id:o.id};
    }
    return {add,block,beam,rings,append,finish,count:()=>positions.length/3};
  }

  const wood='#77462d',dark='#492d28',edge='#ad6b39',plaster='#f9e8ba',glass='#294653';
  function windowFrame(b,x,y,z,w,h,shutters=true){
    const {block}=b;
    block([x,y,z],[w+.11,h+.1,.09],dark);
    block([x,y,z+.065],[w,h,.045],glass);
    block([x,y,z+.099],[.043,h,.035],edge);
    block([x,y,z+.101],[w,.05,.035],edge);
    block([x,y-h*.5-.07,z+.035],[w+.24,.105,.24],wood);
    if(shutters)for(let sign of [-1,1]){
      const a=x+sign*(w*.77+.085);
      block([a,y,z+.046],[w*.45,h,.085],'#31777a');
      for(let j of [-1,1])block([a,y+j*h*.35,z+.094],[w*.46,.045,.03],'#25515a');
    }
  }
  function door(b,x,z){
    b.block([x,1,z],[1.12,2.08,.16],dark);
    for(let i=0;i<6;i++)b.block([x+(i-2.5)*.15,.94,z+.1],[.14,1.86,.065],i%2?wood:'#8b512d');
    for(let j of [.3,1.56])b.block([x,j,z+.16],[.98,.09,.06],dark);
    b.block([x+.31,.97,z+.21],[.095,.1,.08],'#e7b246');
    for(let j=0;j<2;j++)b.block([x,.065+j*.15,z+.32-j*.13],[1.56,.15,.6-j*.16],'#9d8c72');
  }
  function mill(o){
    const b=builder(o),{block,beam,rings,add}=b;
    const wall=plaster;
    rings(0,0,0,[[-.38,1.34],[.47,1.32],[4.72,.97],[4.86,.96]],16,wall,Math.PI/16);
    rings(0,0,0,[[-.32,1.39],[.47,1.36],[.59,1.31]],16,'#948976',Math.PI/16);
    for(let i=0;i<32;i++){
      const a=i*tau/16+(i>=16?.19:0);
      block([1.36*sin(a),i>=16?.32:.09,1.36*cos(a)],[.49,.203,.071],['#9a8d77','#b2a695','#827565'][i%3],a);
    }
    for(let [y,r] of [[.55,1.35],[2.38,1.22],[4.59,1.12],[4.79,1.16]])rings(0,y,0,[[0,r],[.125,r]],16,wood);
    rings(0,4.84,0,[[0,1.42],[.18,1.39],[.65,1.02],[1.57,.19],[1.72,0]],16,o.color);
    for(let j=0;j<6;j++){
      const t=j/6;
      rings(0,5.01+1.28*t,0,[[0,1.45-t*1.14],[.055,1.4-t*1.14]],16,tint(colorRGB(o.color),1.19));
    }
    rings(0,6.44,0,[[0,.09],[.48,.04],[.52,0]],8,dark);
    add([[0,6.9,0],[.86,6.75,.08],[0,6.61,0]],'#e96735');
    door(b,0,1.28);
    windowFrame(b,0,3.03,1.1,.48,.69,false);
    for(const side of [-1,1]){
      block([side*1.2,1.54,.32],[.14,.76,.47],wood,side*.29);
      block([side*1.24,1.54,.33],[.14,.61,.36],glass,side*.29);
    }
    for(let i=0;i<16;i++){
      let a=i*tau/16;
      block([1.01*sin(a),4.08,1.01*cos(a)],[.085,1.15,.12],wood,a);
    }
    const at=(r,v,d,a)=>[r*cos(a)-v*sin(a),4.46+r*sin(a)+v*cos(a),d];
    block([0,4.46,1.34],[.24,.24,.88],dark);
    const bladeStart=b.count();
    for(let j=0;j<4;j++){
      const a=.57+tauj(j);
      function slat(x,y,w,h,c,z){block(at(x,y,z,a),[w,h,.064],c,0,a)}
      slat(1.48,0,3.02,.128,dark,1.82);
      slat(1.94,.65,2.14,.071,wood,1.83);
      for(let k=0;k<8;k++){
        slat(.94+.29*k,.325,.052,.72,dark,1.83);
        if(k<7)slat(1.085+.29*k,.327,.284,.605,k===6?o.color:k%2?'#ffe5ac':'#fff4cd',1.807);
      }
      slat(1.94,.31,2.11,.033,edge,1.885);
      slat(1.98,.02,2.12,.045,edge,1.909);
      beam(at(.42,0,1.81,a),at(.91,.66,1.81,a),.045,wood);
    }
    function tauj(j){return j*Math.PI/2}
    block([0,4.46,1.93],[.44,.44,.21],wood,0,.57);
    block([0,4.46,2.09],[.22,.22,.14],'#e4a245',0,.57);
    const mesh=b.finish();
    mesh.blades={first:bladeStart,hub:transform([0,4.46,1.82],o),axis:norm(V(transform([0,0,1],o),o.pos))};
    return mesh;
  }
  function cottage(o){
    const b=builder(o),{block,beam,add}=b;
    const roof=colorRGB(o.color);
    block([0,.11,0],[3.93,.47,3.02],'#9b8c74');
    block([0,1.3,0],[3.72,2.12,2.84],plaster);
    for(const sign of [-1,1]){
      add([[-1.86,2.31,1.42*sign],[1.86,2.31,1.42*sign],[0,3.99,1.42*sign]],plaster,sign<0);
      for(let k=-2;k<=2;k++)block([k*.885,1.32,1.438*sign],[.125,2.22,.13],wood);
      for(let k=-1;k<=1;k++)block([1.85*sign,1.32,k*1.36],[.14,2.22,.135],wood);
      for(let h of [.37,2.29]){
        block([0,h,1.45*sign],[3.88,.154,.135],wood);
        block([1.876*sign,h,0],[.135,.154,2.89],wood);
      }
      for(let i=0;i<10;i++){
        const u=i/10;
        block([sign*(2.04-2.15*u),2.26+1.916*u,0],[.42,.115,3.59],tint(roof,i%2?.96:1.09),0,-sign*.724);
        for(let k=0;k<7;k++){
          block([sign*(2.04-2.15*u),2.33+1.916*u,-1.53+k*.51+(i%2?.032:0)],[.32,.06,.451],tint(roof,1.06+.12*Math.sin(i*14+k)),0,-sign*.724);
        }
      }
      beam([0,4.12,1.834],[sign*2.24,2.1,1.834],.18,dark,.14);
      beam([0,4.18,1.916],[sign*2.24,2.16,1.916],.054,edge,.046);
      beam([sign*1.32,2.35,1.5],[sign*.56,3.12,1.5],.11,wood);
      block([sign*1.93,1.45,.53],[.065,.92,.65],dark);
      block([sign*1.964,1.45,.53],[.03,.78,.54],glass);
    }
    block([0,4.115,0],[.21,.16,3.75],dark);
    door(b,0,1.49);
    windowFrame(b,0,3.03,1.465,.56,.56,false);
    for(const side of [-1,1])windowFrame(b,side*1.214,1.43,1.48,.54,.78);
    for(let k=0;k<9;k++)block([-1.12,3.23+k*.156,-.51],[.46,.15,.48],k%2?'#a46249':'#94523b');
    block([-1.12,4.6,-.51],[.62,.17,.62],'#7b6354');
    block([-1.12,4.702,-.51],[.29,.04,.29],dark);
    return b.finish();
  }
  function bridge(o){
    const b=builder(o),{block,beam}=b;
    const y=x=>.065+.16*(1-(x/2.08)**2);
    for(let j=0;j<17;j++){
      const x=(j-8)*.245;
      block([x,y(x),0],[.23,.143,1.56],tint(colorRGB(o.color),.94+.14*Math.sin(j*7)),0,-x*.073);
    }
    for(const z of [-.674,.674]){
      for(let k=-2;k<=2;k++){
        const x=k*.99;
        block([x,y(x)+.32,z],[.135,1.09,.135],wood);
        block([x,y(x)+.86,z],[.175,.088,.175],edge);
        if(k<2){
          for(let h of [.72,.29,-.12])beam([x,y(x)+h,z],[x+.99,y(x+.99)+h,z],h<0?.19:.083,h===.72?o.color:wood,.09);
        }
      }
    }
    return b.finish();
  }

  function tree(b,x,y,z,s,phase,r,leaf){
    const {rings,beam}=b;
    const col=leaf||[45+20*r(),103+32*r(),66+21*r()];
    const broad=leaf&&leaf[0]>leaf[1];
    rings(x,y,z,[[-.23*s,.17*s],[1.1*s,.106*s],[2.45*s,.044*s]],6,wood,phase,.1,r);
    if(broad){
      for(let j=0;j<10;j++){
        const a=phase+j*2.4,h=1.53+j*.182,rad=(1.19-.073*j)*s;
        const tx=x+cos(a)*rad,tz=z+sin(a)*rad;
        beam([x,y+(h-.96)*s,z],[tx,y+h*s,tz],s*.104,wood);
        const size=s*(.78+r()*.31);
        rings(tx,y+h*s,tz,[[-.52*size,.46*size],[-.18*size,size,.89],[.39*size,.86*size,1.06],[.7*size,.41*size,1.23],[.79*size,0,1.23]],8,tint(col,.81+.34*r()),a,.4,r);
      }
    }else{
      for(let j=0;j<4;j++){
        const rad=(.95-j*.155)*s;
        rings(x,y+s*(.58+j*.622),z,[[.05*rad,.55*rad],[0,rad,.69],[.41*rad,.79*rad,.95],[(1.69-.12*j)*s,0,1.12]],7,tint(col,.8+.095*j),phase+j,.32,r);
      }
    }
  }
  function rock(b,x,y,z,s,a,r,tall=false){
    const c=r()>.48?[143,141,125]:[125,132,127],h=s*(tall?1.66:.63);
    b.rings(x,y,z,[[-.36*s,.61*s],[h*.23,.84*s,.77],[h*.84,.7*s],[h,.47*s,1.16]],tall?7:6,c,a,.37,r,.76);
    if(tall)b.rings(x,y+h-.065*s,z,[[0,.45*s],[.09*s,.4*s]],7,'#8aad4d',a,.3,r,.73);
  }
  function grass(b,x,y,z,s,a,r){
    const flower=r()<.43,petals=r()<.48?'#fff3c5':r()<.56?'#eda43a':'#e98a83';
    for(let j=0;j<9;j++){
      const angle=j*2.4+a,dx=cos(angle)*s,dz=sin(angle)*s;
      const px=x+dx*.26*r(),pz=z+dz*.26*r(),h=(.085+r()*.17)*s;
      const tip=[px+dx*.066,y+h,pz+dz*.064];
      b.add([[px-dz*.032,y-.029,pz+dx*.032],tip,[px+dz*.032,y-.029,pz-dx*.032]],j%2?'#83af40':'#b2c54e');
      if(flower&&j<4){
        const u=.045*s;
        b.add([[tip[0]-u,tip[1],tip[2]],[tip[0],tip[1]+u,tip[2]-u],[tip[0]+u,tip[1],tip[2]],[tip[0],tip[1]-u,tip[2]+u]],petals);
      }
    }
  }
  function build(o){
    if(o.type==='tree'){
      const b=builder(o);tree(b,0,0,0,1,o.id,Landscape.random(o.id),colorRGB(o.color));return b.finish();
    }
    return ({mill,lodge:cottage,bridge})[o.blueprint](o);
  }
  return {builder,build,tree,rock,grass};
})();
