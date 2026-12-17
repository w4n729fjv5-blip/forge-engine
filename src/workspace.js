'use strict';

const Workspace=(()=>{
  const {icon}=Icons;
  const body=document.body;
  const narrow=()=>matchMedia('(max-width: 940px)').matches;
  let grid=false,wasStudio=false,panelMode='',lastNarrow;
  const presetSettings={Day:[320,.53,.47,1],Dawn:[300,.62,.43,1.1],Dusk:[62,.34,.31,.91],Mist:[330,.29,.67,1.5]};
  const envFields=['sunAngle','sunPower','ambient','haze'];
  const brushIcons={
    Forest:'tree',Grass:'grass',Rocks:'stones',River:'river',Road:'road',Cliffs:'mountains',
    'Erase details':'eraser',Raise:'lift',Lower:'lower',Flatten:'flatten',Smooth:'smooth',Paint:'brush','Erase paint':'eraser'
  };
  const tips={
    Forest:'Drag to plant a grove. Strength sets tree spacing.',
    Grass:'Scatter grass clumps and wildflowers.',
    Rocks:'Scatter boulders at the surface height.',
    Cliffs:'Place outcrops. Strength controls their height.',
    Road:'Drag a path to smooth the grade and lay an earth track.',
    River:'Carve a shallow channel with a water surface. Radius sets its half-width.',
    'Erase details':'Erase nearby plants, rocks and sections of paths. Previous height changes stay in place.',
    Raise:'Hold or drag to build up the surface.',Lower:'Hold or drag to lower the surface.',
    Smooth:'Soften sharp changes in elevation.',Flatten:'Level the ground to the height of your first touch.',
    Paint:'Paint the selected material onto the terrain.','Erase paint':'Restore the base terrain material.'
  };
  function read(key){
    try{return JSON.parse(localStorage.getItem('forge-'+key))}catch{return null}
  }
  function write(key,value){
    try{localStorage.setItem('forge-'+key,JSON.stringify(value))}catch{}
  }
  function show(side,visible){
    body.classList.toggle('no'+side,!visible);
    if(narrow()&&visible&&!studio)body.classList.add(side==='Left'?'noRight':'noLeft');
    invalidate();
  }
  function layout(){
    if(lastNarrow===narrow())return;
    lastNarrow=narrow();
    show('Left',!lastNarrow);show('Right',!lastNarrow||!!studio);
  }
  function resize(side,min,max){
    const handle=$('resize'+side),prop='--'+side.toLowerCase();
    const apply=w=>{
      w=clamp(w,min,Math.min(max,innerWidth*.32));
      document.documentElement.style.setProperty(prop,w+'px');
      handle.setAttribute('aria-valuenow',w);invalidate();
    };
    const initial=read(side+'Width');if(Number.isFinite(initial))apply(initial);
    const sign=side==='Left'?1:-1;
    handle.onpointerdown=e=>{
      handle.setPointerCapture(e.pointerId);
      const orig=handle.parentElement.offsetWidth;
      handle.onpointermove=f=>apply(orig+sign*(f.clientX-e.clientX));
    };
    handle.onlostpointercapture=()=>{handle.onpointermove=null;write(side+'Width',handle.parentElement.offsetWidth)};
    handle.onkeydown=e=>{
      if(['ArrowLeft','ArrowRight'].includes(e.key)){
        e.preventDefault();apply(handle.parentElement.offsetWidth+(e.key==='ArrowLeft'?-10:10)*sign);
        write(side+'Width',handle.parentElement.offsetWidth);
      }
    };
  }
  function slider(input){
    const output=input.nextElementSibling;if(!output)return;
    output.textContent=input.id==='sunAngle'?input.value+'°':input.id==='radius'?Number(input.value).toFixed(1)+' m':Math.round(input.value*100)+'%';
    input.style.setProperty('--progress',((+input.value-input.min)/(input.max-input.min))*100+'%');
  }
  function environment(){
    return {sky:$('skyStyle').value,values:envFields.map(k=>+$(k).value),quality:$('quality').value};
  }
  function applyEnvironment(value){
    const sky=Object.hasOwn(presetSettings,value?.sky)?value.sky:'Day';
    $('skyStyle').value=sky;
    for(const [i,k] of envFields.entries()){
      const x=value?.values?.[i];
      $(k).value=Number.isFinite(x)?x:presetSettings[sky][i];slider($(k));
    }
    $('quality').value=value?.quality==='fixed'?'fixed':'auto';
    for(const button of $('skies').children){
      button.setAttribute('aria-pressed',button.dataset.sky===sky);
      button.classList.toggle('chosen',button.dataset.sky===sky);
    }
    updateLighting();write('environment',environment());
  }
  function setupSkies(){
    for(const key in presetSettings){
      const button=document.createElement('button');
      button.dataset.sky=key;button.append(Sky.thumbnail(key),key);
      button.onclick=()=>applyEnvironment({sky:key,quality:$('quality').value});
      $('skies').append(button);
    }
    applyEnvironment(read('environment'));
    for(const k of [...envFields,'quality']){
      $(k).addEventListener('input',()=>{invalidate();write('environment',environment())});
    }
    document.querySelectorAll('label.slider input').forEach(el=>{
      slider(el);el.addEventListener('input',()=>slider(el));
    });
  }
  function generator(on){
    $('generator').hidden=!on;$('brushes').hidden=on;
    $('brushPanel').classList.toggle('generating',on);
    hoverPoint=null;invalidate();
    $('createTerrain').classList.toggle('active',on);$('drawTerrain').classList.toggle('active',!on);
    const g=targetGround();
    $('generateNote').textContent=g?'Replace terrain and painted features on “'+g.name+'”. Placed objects stay. Undo reverses generation.':'Add a new 36 m landscape to this scene.';
  }
  function targetGround(){
    return objs.find(o=>o.id===selected&&o.type==='ground')||objs.find(o=>o.type==='ground');
  }
  function generate(){
    let g=targetGround();
    if(!g&&objs.length>=400)return status('Scene is full');
    record();
    if(!g){g=obj('ground','Landscape',[0,-1,0],[36,2,36],'#91b759');objs.push(g)}
    const seed=clamp(Math.trunc(+$('seed').value),0,999999);
    $('seed').value=seed;delete g.paint;
    const grounded=Landscape.anchors(g,objs);
    Landscape.generate(g,$('biome').value,seed,+$('relief').value,+$('density').value);
    Landscape.reseat(g,grounded);
    Landscape.change(g);selected=g.id;
    refresh();generator(false);status('Landscape generated · Seed '+seed+' · Undo to restore');
  }
  function chooseBrush(name){
    $('brush').value=name;
    for(const b of document.querySelectorAll('[data-brush]')){
      const on=b.dataset.brush===name;
      b.classList.toggle('active',on);b.setAttribute('aria-pressed',on);
    }
    $('materialRow').hidden=name!=='Paint';
    $('strength').closest('label').hidden=['Road','River','Paint','Erase paint','Erase details'].includes(name);
    $('brushTip').textContent=tips[name];invalidate();
  }
  function setupTerrain(){
    const names=['Raise','Lower','Smooth','Flatten','Paint','Erase paint','Forest','Grass','Rocks','River','Road','Cliffs','Erase details'];
    for(const name of names){
      $('brush').add(new Option(name,name));
      const b=document.createElement('button');b.dataset.brush=name;
      b.append(icon(brushIcons[name]),name);b.onclick=()=>chooseBrush(name);
      $(Landscape.tools.includes(name)?'natureBrushes':'sculptBrushes').append(b);
    }
    $('brush').onchange=()=>chooseBrush($('brush').value);
    chooseBrush('Raise');
    $('openGenerator').onclick=()=>{setMode('terrain');show('Right',true);generator(true)};
    $('drawTerrain').onclick=()=>generator(false);$('createTerrain').onclick=()=>generator(true);
    $('roll').onclick=()=>$('seed').value=Math.floor(Math.random()*1e6);
    $('generate').onclick=generate;
    $('terrain').onclick=()=>{setMode('terrain');show('Right',true);generator(false)};
    $('terrainMap').onclick=()=>cameraView('top');
  }
  function cameraView(name){
    if(studio&&objs[0]?.actor)return Actors.focus();
    const ground=targetGround();
    if(name==='home'){
      cam=studio?{yaw:.28,pitch:.18,dist:3.8,target:[0,.5,0]}:
        {yaw:.115,pitch:.255,dist:15.3,target:ground?[ground.pos[0],ground.pos[1]+ground.scale[1]/2+2.14,ground.pos[2]-1.2]:[0,1,0]};
    }else{
      cam.pitch=name==='top'?1.565:.04;
      cam.yaw=name==='side'?Math.PI/2:0;
      if(name==='top'&&ground&&mode==='terrain'){
        cam.target=[ground.pos[0],ground.pos[1]+ground.scale[1]/2,ground.pos[2]];
        cam.dist=Math.min(124,1.18*Math.max(ground.scale[0],ground.scale[2])+Math.max(0,...(ground.heights||[])));
      }
    }
    $('viewName').textContent=({home:'Perspective',top:'Top view',front:'Front view',side:'Side view'})[name];
    invalidate();
  }
  function compass(){
    if(playing)return;
    const c=$('compass').getContext('2d');
    c.setTransform(2,0,0,2,0,0);c.clearRect(0,0,74,74);
    const axes=['X','Y','Z'].map((name,i)=>({name,x:right[i]*24,y:-up[i]*24,z:forward[i],color:['#fa7765','#a3df8c','#73c2ff'][i]})).sort((a,b)=>b.z-a.z);
    c.lineWidth=2.2;c.font='bold 10px system-ui';c.textAlign='center';c.textBaseline='middle';
    c.shadowColor='#0006';c.shadowBlur=3;
    for(const {name,x,y,color} of axes){
      if(Math.hypot(x,y)<7)continue;
      c.beginPath();c.moveTo(37,37);c.lineTo(37+x,37+y);c.strokeStyle=color;c.stroke();
      c.beginPath();c.arc(37+x,37+y,8,0,Math.PI*2);c.fillStyle=color;c.fill();
      c.fillStyle='#152024';c.fillText(name,37+x,37+y+.6);
    }
    c.beginPath();c.arc(37,37,3,0,Math.PI*2);c.fillStyle='#fff';c.fill();
  }
  function item(b,o){
    const key=({ground:'mountains',box:'cube',character:'person',actor:'person',tree:'tree',mesh:'nodes',sphere:'sphere'})[o.type]||({mill:'mill',bridge:'bridge',lodge:'house'})[o.blueprint];
    const label=document.createElement('span');
    label.textContent=o.name;b.dataset.kind=key;
    b.append(icon(key),label);
    b.setAttribute('aria-pressed',o.id===selected);
    b.hidden=!o.name.toLowerCase().includes($('sceneFilter').value.trim().toLowerCase());
    b.title=o.name+' · Double-click to frame';
    if(o.isPlayer)b.append(icon('game'));
    b.onclick=e=>{
      const now=performance.now(),again=lastItem.id===o.id&&now-lastItem.time<380;
      lastItem={id:o.id,time:now};
      if(mode==='terrain')setMode('select');
      select(o.id);show('Right',true);if(again)$('focus').click();
    };
  }
  let lastItem={};
  function sync(){
    const isTerrain=!studio&&mode==='terrain';
    const o=objs.find(x=>x.id===selected);
    if(wasStudio!==!!studio){
      if(studio){
        panelMode=[body.classList.contains('noLeft'),body.classList.contains('noRight')];
        show('Right',true);
      }else{
        body.classList.toggle('noLeft',panelMode[0]);body.classList.toggle('noRight',panelMode[1]);
      }
      $('viewName').textContent='Perspective';wasStudio=!!studio;
    }
    body.classList.toggle('terrainMode',isTerrain);
    if(isTerrain&&$('brushPanel').hidden){show('Right',true);document.querySelector('.detailScroll').scrollTop=0;}
    $('sceneTab').classList.toggle('active',!isTerrain);
    $('sceneCount').textContent=objs.length;
    $('panelTitle').textContent=isTerrain?'Terrain':o?'Inspector':'Scene settings';
    $('settings').hidden=isTerrain||!!studio;
    $('inspector').hidden=isTerrain||!o;
    $('worldSettings').classList.toggle('active',!o&&!isTerrain);
    $('worldSettings').setAttribute('aria-pressed',!o&&!isTerrain);
    $('undo').disabled=!history.length;
    $('redo').disabled=!future.length;
    $('sceneFilter').oninput=()=>{
      const q=$('sceneFilter').value.trim().toLowerCase();
      for(const row of $('hierarchy').children)row.hidden=!row.textContent.toLowerCase().includes(q);
      $('hierarchy').classList.toggle('empty',![...$('hierarchy').children].some(b=>!b.hidden));
    };
    $('hierarchy').classList.remove('empty');
    $('status').classList.toggle('busy',!!studio||playing);
  }
  function playButton(){
    $('play').replaceChildren(icon(playing?'stop':'play'),playing?'Stop':'Play');
    status(playing?'Play mode · Drag to look around':'Scene editor');
  }
  function openAssets(){
    $('assetSave').disabled=!objs.some(o=>o.id===selected&&o.type!=='ground');
    $('assetAdd').disabled=$('assetList').value==='';
    $('assetsDialog').showModal();
  }
  function addModel(name){
    if(objs.length>=400)return status('Scene is full');
    const x=cam.target[0],z=cam.target[2],y=topAt(x,z,100);
    record();const o=Landscape.landmark(name,x,Number.isFinite(y)?y:0,z);
    objs.push(o);selected=o.id;refresh();show('Right',true);
  }
  function newScene(starter){
    record();
    if(starter)objs=Landscape.starter();
    else{next=1;objs=[obj('ground','Ground',[0,-1,0],[36,2,36],'#91b759')]}
    selected=null;$('sceneFilter').value='';$('newDialog').close();
    setMode('select');cameraView('home');refresh();status('New scene · Undo to restore');
  }
  function closeMenus(){
    for(const b of document.querySelectorAll('[data-pop]')){
      $(b.dataset.pop).hidden=true;b.setAttribute('aria-expanded','false');
    }
  }
  const shortcuts={q:'select',w:'move',e:'rotate',r:'scale',o:'orbit',p:'pan',f:'focus',h:'homeView',g:'grid',b:'library',t:'terrain'};
  function showCommands(){
    closeMenus();
    const choices=[
      ['Select','select','Q'],['Move','move','W'],['Rotate','rotate','E'],['Scale','scale','R'],
      ['Orbit','orbit','O'],['Pan','pan','P'],['Frame selection','focus','F'],['Reset camera','homeView','H'],
      ['Show or hide panels','cleanView','Tab'],['Toggle grid','grid','G'],['Asset browser','library','B'],
      ['Generate landscape','openGenerator'],['Terrain tools','terrain','T'],['Character Studio','studioCharacter'],
      ['Rig tools','humanBase'],['Model Studio','studioModel'],['Open project','load','⌘ O'],['Export project','save','⌘ S'],['Import GLB','importGLB'],
      ['Undo','undo','⌘ Z'],['Redo','redo','⌘ ⇧ Z'],['Add box','addCube'],['Add tree','addTree'],['Add ground','addGround'],
      ...Object.keys(brushIcons).map(k=>['Brush · '+k,()=>{setMode('terrain');show('Right',true);generator(false);chooseBrush(k)}])
    ];
    const input=$('commandInput'),root=$('results');
    input.value='';
    input.oninput=()=>{
      root.replaceChildren();
      for(const [label,id,key] of choices){
        if(!label.toLowerCase().includes(input.value.toLowerCase()))continue;
        const b=document.createElement('button');b.textContent=label;
        if(key){const k=document.createElement('kbd');k.textContent=key;b.append(k)}
        b.onclick=()=>{$('commandDialog').close();typeof id==='function'?id():$(id).click()};
        root.append(b);
      }
      if(!root.children.length)root.textContent='No matching commands';
    };
    input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();root.firstElementChild?.click()}};
    input.oninput();$('commandDialog').showModal();input.focus();
  }
  function init(){
    for(const el of document.querySelectorAll('[data-i]'))el.prepend(icon(el.dataset.i));
    setupSkies();setupTerrain();resize('Left',185,342);resize('Right',244,395);
    layout();window.addEventListener('resize',layout);
    for(const side of ['Left','Right']){
      $('hide'+side).onclick=()=>show(side,false);
      $('show'+side).onclick=()=>show(side,true);
    }
    $('sceneTab').onclick=()=>{if(mode==='terrain')setMode('select');show('Left',true)};
    $('worldSettings').onclick=()=>{selected=null;setMode('select');show('Right',true);document.querySelector('.detailScroll').scrollTop=0};
    $('library').onclick=openAssets;
    $('assetList').onchange=()=>$('assetAdd').disabled=!$('assetList').value;
    for(const btn of document.querySelectorAll('[data-close]'))btn.onclick=()=>btn.closest('dialog').close();
    for(const btn of document.querySelectorAll('#assetsDialog button')){
      if(btn.dataset.model)btn.onclick=()=>addModel(btn.dataset.model);
      btn.addEventListener('click',()=>$('assetsDialog').close());
    }
    for(const b of document.querySelectorAll('[data-camera]'))b.onclick=()=>cameraView(b.dataset.camera);
    $('compass').onclick=()=>cameraView('home');
    $('compass').onkeydown=e=>{if(e.key==='Enter')cameraView('home')};
    $('grid').onclick=()=>{
      grid=!grid;$('grid').setAttribute('aria-pressed',grid);$('grid').classList.toggle('active',grid);
      for(const o of objs)if(o.type==='ground')Landscape.change(o);
      invalidate();
    };
    $('cleanView').onclick=()=>{
      const any=!body.classList.contains('noLeft')||!body.classList.contains('noRight');
      show('Left',!any&&!narrow());show('Right',!any);
    };
    $('emptyScene').onclick=()=>newScene(false);$('starterScene').onclick=()=>newScene(true);
    $('commands').onclick=$('shortcuts').onclick=showCommands;
    for(const b of document.querySelectorAll('[data-pop]'))b.onclick=()=>{
      const m=$(b.dataset.pop),open=m.hidden;closeMenus();m.hidden=!open;b.setAttribute('aria-expanded',open);
    };
    document.addEventListener('click',e=>{if(!e.target.closest('[data-pop]'))closeMenus()});
    document.addEventListener('keydown',e=>{
      if(playing||studio||document.querySelector('dialog[open]')||e.target.closest('input,select,textarea,[contenteditable]'))return;
      let k=e.key.toLowerCase();
      if(e.ctrlKey||e.metaKey){
        const command={k:'commands',s:'save',o:'load'}[k];
        if(command){e.preventDefault();$(command).click()}
        return;
      }
      if(e.altKey)return;
      if(k==='escape'){closeMenus();setMode('select');select(null)}
      if(k==='tab'&&['BODY','CANVAS'].includes(e.target.tagName)){e.preventDefault();$('cleanView').click()}
      if(shortcuts[k]&&!e.repeat){e.preventDefault();$(shortcuts[k]).click()}
      if(['1','3','7'].includes(k))cameraView({'1':'front','3':'side','7':'top'}[k]);
    });
    if(matchMedia('(pointer: coarse)').matches)$('layout').click();
  }
  return {init,sync,item,cameraView,compass,playButton,environment,applyEnvironment,gridVisible:()=>grid&&!playing&&!studio};
})();
