'use strict';
const Actors=(()=>{
  const Wf=Wayfarers,queue=[],near=new WeakMap();
  const sections=['Colors','Shape','Expression'];
  const fields=[
    ['Skin','Hair','Iris','Tunic','Mantle','Leather','Armor'],
    ['Chin length','Jaw width','Lip fullness','Nose bridge','Cheek volume','Nose width','Ear size'],
    ['Jaw open','Left smile','Right smile','Right brow','Left brow','Left blink','Right blink']
  ];
  let active=false,detail=null,tab=0,portrait=false,clip=0,phase=0,running=true,lastUpdate=0;
  function begin(){
    active=!!playerModel?.actor&&playing||objs.some(o=>o.actor);
    detail=null;queue.length=0;
  }
  function focus(head=portrait){
    portrait=head;
    const h=Wf.height(objs[0].actor);
    cam.yaw=head?-.12:.29;
    cam.pitch=head?.012:.058;
    cam.dist=(head?.52:2.24)*h;
    cam.target=[0,h*(head?[1.61,1.566,1.493,1.61][clip]:.91),head?(clip===2?.13:.04):0];
    for(const k of ['actorBody','actorHead'])$(k)?.classList.toggle('active',head===(k==='actorHead'));
    invalidate();
  }
  function open(source=null,imported=null){
    if(studio||playing)return;
    tab=0;clip=0;phase=0;portrait=false;running=true;
    openStudio('actor',source);
    const o=objs[0];
    if(imported){o.actor=imported;o.name=imported.base;refresh()}
    focus(false);
    $('hint').textContent='Drag to orbit · Pinch to zoom';
    status('Character Studio · Save to keep your changes');
  }
  function advance(dt,now){
    if(!running)return;
    phase=(phase+dt*30*objs[0].actor.pace/Wf.frames[clip])%1;
    if(!gpuWanted&&now-lastUpdate<30)return;
    lastUpdate=now;
    const slider=$('actorTime');
    if(slider)slider.value=Math.round(phase*1000);
    invalidate();
  }
  function enqueue(o,player=null){
    const key=o.actor.base.toLowerCase(),play=Wf.load(key+'-play');
    const center=transform([0,.9,0],o),size=Math.max(...o.scale);
    const distance=Math.hypot(...V(eye,center))/size;
    const close=gpuCollect&&(studio||distance<(near.get(o.actor)?3.7:3.1));
    near.set(o.actor,!!close);
    const full=close?Wf.load(key+'-close'):null;
    const maps=close?Wf.load('detail'):null;
    if(maps?.data)detail=maps.data;
    const rig=play.data,d=full?.data||rig;
    if(studio){
      const error=play.error||full?.error||maps?.error;
      const info=$('actorInfo'),retry=$('actorRetry');
      const message=!rig?(error?'Character unavailable':'Loading character…'):
        (d.uv?'Close-up':gpuCollect?'Gameplay':'Software')+' · '+(d.index.length/3).toLocaleString()+' triangles';
      if(info&&info.textContent!==message)info.textContent=message;
      if(retry)retry.hidden=!error;
    }
    if(!rig){
      if(!studio){
        box({...o,pos:center,scale:[.48*size,1.78*size,.32*size]});
        if(play.error)status('Character unavailable · Open Character Studio to retry');
      }
      return;
    }
    const state=player?Wf.travel(player,o,playAnimTime):{clip:studio?Wf.clips[clip]:'Idle',phase:studio?phase:0};
    const item={o,d,rig,state};
    queue.push(item);
  }
  // A small, fixed set of soft ground contacts in the existing world shader.
  // Draw the player first so the contact is retained even in a crowd.
  const origins=new Float32Array(16);
  function contacts(gl,u){
    const count=studio?0:Math.min(4,queue.length);
    gl.uniform1i(u.contactCount,count);
    if(!count)return;
    for(let i=0;i<count;i++){
      const o=queue[queue.length-1-i].o;
      origins.set(o.pos,4*i);
      origins[4*i+3]=Wf.height(o.actor)*Math.max(o.scale[0],o.scale[2]);
    }
    gl.uniform4fv(u['contacts[0]'],origins);
  }
  function background(){
    const gradient=ctx.createRadialGradient(W*.46,H*.42,0,W*.5,H*.45,Math.max(W,H)*.77);
    gradient.addColorStop(0,'#596674');gradient.addColorStop(.63,'#29323e');gradient.addColorStop(1,'#131920');
    ctx.fillStyle=gradient;ctx.fillRect(0,0,W,H);
    const foot=project([0,0,0]);
    if(!foot||portrait)return;
    const w=.57*focal/foot[2];
    ctx.save();ctx.translate(foot[0],foot[1]);ctx.scale(w,w*.14);
    const shade=ctx.createRadialGradient(0,0,0,0,0,1);
    shade.addColorStop(0,'#05090dde');shade.addColorStop(1,'#060a1000');
    ctx.fillStyle=shade;ctx.fillRect(-1,-1,2,2);ctx.restore();
  }
  function add(parent,type,text='',className='',id=''){
    const node=document.createElement(type);
    if(text)node.textContent=text;
    if(className)node.className=className;
    if(id)node.id=id;
    parent.append(node);
    return node;
  }
  function button(root,text,click,id,chosen=false){
    const b=add(root,'button',text,chosen?'active':'',id);
    b.onclick=click;return b;
  }
  function editor(panel,o){
    const edit=button(panel,'Edit in Character Studio',()=>open(o),'actorEdit');
    edit.className='full';
    const use=button(panel,o.isPlayer?'Active player':'Use as player',()=>{record();choosePlayer(o);refresh()},'actorUse',!!o.isPlayer);
    use.classList.add('full');
  }
  function control(parent,label,type,value,apply){
    const row=add(parent,'label','','actorField');
    const span=add(row,'span',label),out=type==='range'?add(span,'span','','actorValue'):null;
    const input=add(row,'input');
    input.type=type;input.setAttribute('aria-label',label);
    if(type==='range'){
      input.min=label==='Pace'?70:0;input.max=label==='Pace'?130:100;
      input.value=Math.round(value*100);out.textContent=input.value+'%';
    }else input.value=value;
    let editing=false;
    input.oninput=()=>{
      if(!editing){record();editing=true}
      if(type==='range')out.textContent=input.value+'%';
      apply(type==='range'?Number(input.value)/100:input.value);
      invalidate();
    };
    input.onchange=input.onblur=()=>{editing=false};
  }
  function inspect(panel,o){
    const root=add(panel,'div','','actorPanel'),a=o.actor;
    const bases=add(root,'div','','actorRow');
    Wf.names.forEach(name=>button(bases,name,()=>{
      if(name===a.base)return;
      record();
      if(Wf.names.includes(o.name))o.name=name;
      o.actor=Wf.preset({base:name,pace:a.pace});
      focus();refresh();
    },'actor'+name,name===a.base));
    const info=add(root,'div','','actorInfo');
    add(info,'span','Loading…','label','actorInfo');
    button(info,'Retry',()=>{Wf.retry();invalidate()},'actorRetry').hidden=true;
    const camera=add(root,'div','','actorRow');
    button(camera,'Full body',()=>focus(false),'actorBody',!portrait);
    button(camera,'Portrait',()=>focus(true),'actorHead',portrait);
    add(root,'h3','Motion');
    const motion=add(root,'div','','actorRow');
    const menu=add(motion,'select','','','actorClip');
    menu.setAttribute('aria-label','Animation');
    for(const label of Wf.clips)menu.add(new Option(label,label));
    menu.selectedIndex=clip;
    menu.onchange=()=>{clip=menu.selectedIndex;phase=0;running=true;focus(clip===3);renderUI()};
    button(motion,running?'Pause':'Play',e=>{
      running=!running;e.currentTarget.textContent=running?'Pause':'Play';
    },'actorPause');
    const seek=add(root,'input','','','actorTime');
    seek.type='range';seek.min=0;seek.max=1000;seek.value=Math.round(phase*1000);
    seek.setAttribute('aria-label','Animation time');
    seek.oninput=()=>{running=false;phase=+seek.value/1000;$('actorPause').textContent='Play';invalidate()};
    control(root,'Pace','range',a.pace,v=>a.pace=v);
    const tabs=add(root,'div','','actorRow actorTabs');
    sections.forEach((label,i)=>button(tabs,label,()=>{
      tab=i;focus(i!==0);
      if(i===2){clip=0;phase=0;running=false;focus(true)}
      renderUI();
    },'actor'+label,i===tab));
    const list=add(root,'div','',tab?'actorSliders':'actorSwatches');
    fields[tab].forEach((label,j)=>{
      const i=j+(tab===1?7:0);
      if(tab)control(list,label,'range',a.dials[i],v=>a.dials[i]=v);
      else control(list,label,'color',a.colors[j],v=>a.colors[j]=v);
    });
    const reset=button(root,'Reset '+sections[tab].toLowerCase(),()=>{
      record();
      if(!tab)a.colors=Wf.preset({base:a.base}).colors;
      else a.dials.fill(0,tab===1?7:0,tab===1?14:7);
      refresh();
    },'actorReset');
    reset.className='full';
  }
  return {begin,open,focus,contacts,advance,enqueue,inspect,editor,background,present:()=>active,
          drawCPU:(...args)=>ActorRenderer.cpu(queue,...args),
          drawGPU:g=>ActorRenderer.render(g,queue,detail)};
})();
