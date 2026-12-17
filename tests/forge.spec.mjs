import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
const babylon = readFileSync('node_modules/babylonjs/babylon.js');
const html = readFileSync('index.html','utf8');
test.beforeEach(async ({page}) => {
  await page.route('http://forge.test/', route => route.fulfill({contentType:'text/html',body:html}));
  await page.route('https://cdn.jsdelivr.net/npm/babylonjs@8.0.0/babylon.js', route => route.fulfill({contentType:'application/javascript',body:babylon}));
  await page.route('http://forge.test/assets/*.json', route => route.fulfill({contentType:'application/json',body:readFileSync('assets/'+new URL(route.request().url()).pathname.split('/').pop())}));
  for(const [dir,pattern,type] of [['src','*.js*','application/javascript'],['src','*.css','text/css'],['assets/actors','*.bin','application/octet-stream']]){
    await page.route('http://forge.test/'+dir+'/'+pattern,route=>route.fulfill({contentType:type,body:readFileSync(dir+'/'+new URL(route.request().url()).pathname.split('/').pop())}));
  }
  await page.goto('http://forge.test/');
  await page.locator('#view').waitFor();
});
test('editor loads without uncaught errors and supports add, undo, redo and play', async ({page}) => {
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.reload();
  await expect(page.locator('#hierarchy button')).toHaveCount(5);
  await page.locator('#addCube').click();
  await expect(page.locator('#hierarchy button')).toHaveCount(6);
  await page.locator('#undo').click();
  await expect(page.locator('#hierarchy button')).toHaveCount(5);
  await page.locator('#redo').click();
  await expect(page.locator('#hierarchy button')).toHaveCount(6);
  await page.locator('#play').click();
  await expect(page.locator('body')).toHaveClass(/playing/);
  await page.locator('#play').click();
  await expect(page.locator('body')).not.toHaveClass(/playing/);
  expect(errors).toEqual([]);
});
test('terrain controls, persistence and depth buffer', async ({page}) => {
  await page.locator('#terrain').click();
  await expect(page.locator('#brushPanel')).toBeVisible();
  await page.waitForFunction(()=>typeof gpuActive!=='undefined' && (gpuActive || depthBuffer?.some(v=>v>0)));
  const result=await page.evaluate(()=>{
    const g=objs.find(o=>o.type==='ground');
    const p=project([0,g.pos[1]+g.scale[1]/2,2]);
    if(!p || hit(p[0],p[1])!==g.id) return {visible:false};
    const before=topAt(0,2,100);
    sculpt(g,p,0);
    const after=topAt(0,2,100);
    refresh();
    const saved=JSON.parse(localStorage.getItem('forge-v1')).find(o=>o.id===g.id);
    return {visible:true,raised:after>before,saved:saved.heights?.length===625};
  });
  expect(result).toEqual({visible:true,raised:true,saved:true});
});
test('grid snapping preserves selected object and step', async ({page})=>{
  await page.locator('#hierarchy button').nth(2).click();
  await page.locator('#move').click();
  await page.locator('#snapGrid').click();
  await page.locator('#snapStep').selectOption('0.5');
  expect(await page.evaluate(()=>snapPosition(.76))).toBe(1);
  expect(await page.evaluate(()=>gizmoAxes(objs.find(o=>o.id===selected)).length)).toBeGreaterThan(0);
});

test('GPU rendering and CPU fallback preserve terrain picking', async ({page})=>{
  await page.waitForFunction(()=>gpuActive || depthBuffer?.some(v=>v>0));
  const result=await page.evaluate(()=>{
    const g=objs.find(o=>o.type==='ground');
    const p=project([0,0,2]);
    return {gpu:gpuActive,hit:hit(...p)===g.id,depth:!!surfacePoint(p)};
  });
  expect(result.hit).toBe(true);
  expect(result.depth).toBe(true);
  if(result.gpu){
    await page.evaluate(()=>{forceCPUForDiagnostics()});
    await expect(page.locator('#renderer')).toHaveText('Renderer: CPU');
    await page.waitForFunction(()=>!gpuActive && depthBuffer?.some(v=>v>0));
    expect(await page.evaluate(()=>hit(...project([0,0,2]))===objs.find(o=>o.type==='ground').id)).toBe(true);
  }
});

test('automatically falls back when WebGL2 is unavailable',async ({page})=>{
 await page.addInitScript(()=>{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){return type==='webgl2'?null:get.call(this,type,...args)}});
 await page.reload();
 await expect(page.locator('#renderer')).toHaveText('Renderer: CPU');
 await page.waitForFunction(()=>depthBuffer?.some(v=>v>0));
 expect(await page.evaluate(()=>hit(...project([0,0,2]))===objs.find(o=>o.type==='ground').id)).toBe(true);
});

test('Babylon initializes and preserves terrain picking', async ({page,browserName})=>{
  await page.waitForFunction(()=>window.BABYLON && (babActive || babFailed || !gpuWanted));
  if(browserName==='chromium'){
    await expect(page.locator('#renderer')).toHaveText('Renderer: Babylon GPU',{timeout:15000});
  }
  expect(await page.evaluate(()=>hit(...project([0,0,2]))===objs.find(o=>o.type==='ground').id)).toBe(true);
});
test('human rig bends and can be selected as a playable character',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.evaluate(async()=>{await openHuman()});
  await expect(page.locator('#studioTitle')).toHaveText('Character Studio');
  const bends=await page.evaluate(()=>{
    let o=objs[0],p=humanoidProfile(o),b=p.by;
    bendTest(o,0);let a=rigMatrices(o.rig);
    bendTest(o,1);let c=rigMatrices(o.rig);
    return ['l-knee','l-elbow','r-knee','r-elbow'].map(k=>({finite:c[b[k]].every(Number.isFinite),delta:Math.hypot(...c[b[k]].map((v,i)=>v-a[b[k]][i]))}));
  });
  for(const b of bends){expect(b.finite).toBe(true);expect(b.delta).toBeGreaterThan(.05)}
  await page.evaluate(()=>{let o=clone(objs[0]);closeStudio(false);o.id=next++;o.pos=[2,0,2];o.isPlayer=true;objs.push(o);refresh();togglePlay()});
  await expect(page.locator('body')).toHaveClass(/playing/);
  expect(await page.evaluate(()=>!!playerModel?.human&&player.x===2&&player.z===2)).toBe(true);
  await page.keyboard.down('w');
  await page.waitForFunction(()=>Math.hypot(player.x-2,player.z-2)>.1);
  await page.keyboard.up('w');
  await page.evaluate(()=>togglePlay());
  expect(errors).toEqual([]);
});

test('full motion capture retargets, loops and plays in Babylon',async({page,browserName})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.waitForFunction(()=>fullWalk!==null);
 await page.evaluate(async()=>{await openHuman()});
 await expect(page.locator('#studioTitle')).toHaveText('Character Studio');
 const result=await page.evaluate(()=>{
   const o=objs[0],c=nativeWalkFrames(o),p=humanoidProfile(o);
   const i=p.by['l-knee'],j=p.by['l-elbow'];
   const delta=k=>Math.max(...c.frames.map(f=>Math.hypot(...f[k].q.map((v,n)=>v-c.frames[0][k].q[n]))));
   return {count:c.frames.length,finite:c.frames.every(f=>f.every(n=>n.q.every(Number.isFinite)&&n.t.every(Number.isFinite)&&Math.abs(Math.hypot(...n.q)-1)<.001)),loop:JSON.stringify(c.frames[0])===JSON.stringify(c.frames.at(-1)),knee:delta(i),elbow:delta(j),cached:c===nativeWalkFrames(o)};
 });
 expect(result.count).toBe(68);expect(result.finite).toBe(true);expect(result.loop).toBe(true);expect(result.knee).toBeGreaterThan(.01);expect(result.elbow).toBeGreaterThan(.01);expect(result.cached).toBe(true);
 await page.evaluate(()=>{humanClip='Native walk';humanIdle=true;humanIdleTime=0;invalidate()});
 await page.waitForFunction(()=>humanIdleTime>.2);
 if(browserName==='chromium'){
   await expect(page.locator('#renderer')).toHaveText('Renderer: Babylon GPU');
   await page.waitForFunction(()=>[...bab.entries.values()].some(e=>e.nativeGroup?.targetedAnimations.length>0));
   const poses=await page.evaluate(()=>{let e=[...bab.entries.values()].find(e=>e.nativeGroup),b=e.bones[humanoidProfile(objs[0]).by['l-knee']],g=e.nativeGroup;humanIdle=false;g.goToFrame(0);let a=Array.from(b.getLocalMatrix().toArray());g.goToFrame(20);let c=Array.from(b.getLocalMatrix().toArray());return Math.hypot(...a.map((v,i)=>v-c[i]))});
   expect(poses).toBeGreaterThan(.001);
 }
 expect(errors).toEqual([]);
});

test('native walk seam has bounded pose and velocity changes',async({page})=>{
 await page.waitForFunction(()=>fullWalk!==null);
 await page.evaluate(async()=>{await openHuman()});
 const result=await page.evaluate(()=>{
   let f=nativeWalkFrames(objs[0]).frames,n=f.length-1;
   const angle=(a,b)=>2*Math.acos(Math.min(1,Math.abs(a.reduce((s,v,i)=>s+v*b[i],0))));
   const step=(i,j)=>Math.max(...f[i].map((v,k)=>angle(v.q,f[j][k].q)));
   const internal=Array.from({length:n-2},(_,i)=>step(i+1,i+2));
   let a=step(n-1,n),b=step(0,1);
   return {seam:Math.max(a,b),velocityChange:Math.abs(a-b),internal:Math.max(...internal),rootJump:Math.abs(f[n-1][0].t[1]-f[0][0].t[1])};
 });
 expect(result.seam).toBeLessThan(.22);
 expect(result.velocityChange).toBeLessThan(.10);
 expect(result.seam).toBeLessThanOrEqual(result.internal+.02);
 expect(result.rootJump).toBeLessThan(.015);
});

test('head stays forward in native walk and procedural layers reach Babylon',async({page,browserName})=>{
 await page.waitForFunction(()=>fullWalk!==null);
 await page.evaluate(async()=>{await openHuman()});
 const result=await page.evaluate(()=>{
   const o=objs[0],p=humanoidProfile(o),i=p.by.head,c=nativeWalkFrames(o);
   let min=Infinity,max=-Infinity;
   for(let j=0;j<c.frames.length;j++){
     nativePreviewPose(o,j/c.fps);
     let f=mPoint(rigMatrices(o.rig)[i],[0,0,1],0),pitch=-Math.asin(clamp(f[1],-1,1))*180/Math.PI;
     min=Math.min(min,pitch);max=Math.max(max,pitch);
   }
   o.bodyLayers={lookYaw:30};nativePreviewPose(o,.2);let w=rigMatrices(o.rig),f=mPoint(w[i],[0,0,1],0),yaw=Math.atan2(f[0],f[2])*180/Math.PI;
   humanIdle=false;invalidate();draw();
   let entry=babActive&&[...bab.entries.values()].find(e=>e.bones),bone=entry?.bones[i],bind=bone?.getBindMatrix().toArray(),expected=o.rig.nodes[i].matrix;
   let bindError=bone?Math.hypot(...Array.from(bind,(v,k)=>v-expected[k])):null;
   let localError=bone?Math.hypot(...Array.from(bone.getLocalMatrix().toArray(),(v,k)=>v-BABYLON.Matrix.FromArray(w[i]).multiply(BABYLON.Matrix.FromArray(w[o.rig.nodes[i].parent]).invert()).toArray()[k])):null;
   return {min,max,yaw,bindError,localError};
 });
 expect(result.min).toBeGreaterThanOrEqual(.9);
 expect(result.max).toBeLessThanOrEqual(5.1);
 expect(result.yaw).toBeGreaterThan(24);expect(result.yaw).toBeLessThan(36);
 if(browserName==='chromium'){expect(result.bindError).not.toBeNull();expect(result.bindError).toBeLessThan(.001);expect(result.localError).toBeLessThan(.001)}
});

test('ground correction preserves captured gait rather than replacing it',async({page})=>{
 await page.waitForFunction(()=>fullWalk!==null);
 await page.evaluate(async()=>{await openHuman()});
 const result=await page.evaluate(()=>{
  const o=objs[0],p=humanoidProfile(o),clip=nativeWalkFrames(o),legs=['l','r'].flatMap(s=>['upper-leg','knee','ankle'].map(k=>p.by[s+'-'+k]));
  let max=0,ankle=0;
  for(let j=0;j<clip.frames.length-1;j++){
    humanFootIK=false;nativePreviewPose(o,j/clip.fps);
    const a=legs.map(i=>o.rig.nodes[i].motionRotation.slice());
    humanFootIK=true;nativePreviewPose(o,j/clip.fps);
    for(let k=0;k<legs.length;k++){const q=o.rig.nodes[legs[k]].motionRotation,d=2*Math.acos(Math.min(1,Math.abs(q.reduce((s,x,i)=>s+x*a[k][i],0))));max=Math.max(max,d);if(k%3===2)ankle=Math.max(ankle,d)}
  }
  return {max,ankle};
 });
 expect(result.max).toBeLessThan(1.5);
 expect(result.ankle).toBeLessThan(.001);
});

test('native idle and run loop and locomotion preview blends continuously',async({page})=>{
 await page.waitForFunction(()=>fullWalk&&extraNativeClips.run&&extraNativeClips.idle);
 await page.evaluate(async()=>{await openHuman()});
 const result=await page.evaluate(()=>{
  const o=objs[0],p=humanoidProfile(o),i=p.by['l-knee'],idle=nativeWalkFrames(o,'idle'),run=nativeWalkFrames(o,'run'),walk=nativeWalkFrames(o);
  const valid=c=>c.frames.every(f=>f.every(n=>n.q.every(Number.isFinite)&&n.t.every(Number.isFinite)&&Math.abs(Math.hypot(...n.q)-1)<.001))&&JSON.stringify(c.frames[0])===JSON.stringify(c.frames.at(-1));
  const angle=(a,b)=>2*Math.acos(Math.min(1,Math.abs(a.reduce((s,x,k)=>s+x*b[k],0))));
  let speed=[],maxStep=0,prev=null;
  for(let j=0;j<180;j++){nativeBlendPreview(o,j/60,1/60,j<60?0:j<120?1.45:3.6);let q=o.rig.nodes[i].motionRotation.slice();if(prev)maxStep=Math.max(maxStep,angle(prev,q));prev=q;if(j%60===59)speed.push(previewBlendStates.get(o).speed)}
  return {idle:valid(idle),run:valid(run),walk:valid(walk),speed,maxStep,runDuration:run.duration,walkDuration:walk.duration};
 });
 expect(result.idle&&result.run&&result.walk).toBe(true);
 expect(result.speed[0]).toBeLessThan(.01);expect(result.speed[1]).toBeGreaterThan(1.4);expect(result.speed[2]).toBeGreaterThan(3.5);
 expect(result.runDuration).toBeLessThan(result.walkDuration);
 expect(result.maxStep).toBeLessThan(.8);
 await page.evaluate(()=>{humanClip='Locomotion blend';renderUI()});
 await expect(page.getByRole('slider',{name:'Locomotion speed'})).toBeVisible();
 await page.getByRole('button',{name:'Run',exact:true}).click();
 await expect(page.getByRole('slider',{name:'Locomotion speed'})).toHaveValue('3.6');
 await page.waitForFunction(()=>humanIdleTime>.2);
});

test('native hand curl changes with locomotion and idle adds subtle motion',async({page})=>{
 await page.waitForFunction(()=>fullWalk&&extraNativeClips.run&&extraNativeClips.idle);
 await page.evaluate(async()=>{await openHuman()});
 const result=await page.evaluate(()=>{
  const o=objs[0],p=humanoidProfile(o),i=p.by['l-finger-3-2'],j=p.by['spine-2'];
  const angle=q=>2*Math.acos(Math.min(1,Math.abs(q[3])));
  const curls=['idle','walk','run'].map(k=>{nativePreviewPose(o,.2,k);return angle(o.rig.nodes[i].motionRotation)});
  nativePreviewPose(o,.2,'idle');let a=o.rig.nodes[j].motionRotation.slice();nativePreviewPose(o,3.4,'idle');let b=o.rig.nodes[j].motionRotation.slice();
  const delta=Math.hypot(...a.map((v,k)=>v-b[k]));
  o.bodyLayers={gripL:1};nativePreviewPose(o,.2,'walk');
  return {curls,delta,manual:angle(o.rig.nodes[i].motionRotation)};
 });
 expect(result.curls[0]).toBeGreaterThan(0);expect(result.curls[1]).toBeGreaterThan(result.curls[0]);expect(result.curls[2]).toBeGreaterThan(result.curls[1]);
 expect(result.manual).toBeGreaterThan(result.curls[2]);expect(result.delta).toBeGreaterThan(.001);
});

test('save human as playable character and use native locomotion in play',async({page})=>{
 await page.waitForFunction(()=>fullWalk&&extraNativeClips.run&&extraNativeClips.idle);
 await page.evaluate(async()=>{await openHuman()});
 await expect(page.getByRole('button',{name:'Save & use as player',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Save & use as player',exact:true}).click();
 let id=await page.evaluate(()=>objs.find(o=>o.isPlayer&&o.human)?.id);
 expect(id).toBeGreaterThan(0);
 await expect(page.getByRole('combobox',{name:'Playable character'})).toHaveValue(String(id));
 await page.locator('#play').click();
 await page.waitForFunction(()=>playerModel?.human&&previewBlendStates.has(player));
 expect(await page.evaluate(()=>playerModel.id)).toBe(id);
 await page.keyboard.down('w');
 await page.waitForFunction(()=>previewBlendStates.get(player)?.speed>.6);
 await page.keyboard.down('Shift');
 await page.waitForFunction(()=>previewBlendStates.get(player)?.speed>1.5);
 await page.keyboard.up('Shift');await page.keyboard.up('w');
 await page.locator('#play').click();
 expect(await page.evaluate(()=>objs.some(o=>o.id===selected&&o.isPlayer))).toBe(true);
});

test('dedicated recorded idle has a long loop and genuine captured movement',async({page})=>{
 await page.waitForFunction(()=>extraNativeClips.idle&&fullWalk);
 await page.evaluate(async()=>{await openHuman()});
 const result=await page.evaluate(()=>{
  let o=objs[0],d=extraNativeClips.idle,c=nativeWalkFrames(o,'idle');
  let i=humanoidProfile(o).by['l-shoulder'],q=c.frames[0][i].q;
  return {source:d.source,duration:c.duration,closed:JSON.stringify(c.frames[0])===JSON.stringify(c.frames.at(-1)),motion:Math.max(...c.frames.map(f=>2*Math.acos(Math.min(1,Math.abs(f[i].q.reduce((s,v,k)=>s+v*q[k],0))))))};
 });
 expect(result.source).toContain('140_07');expect(result.duration).toBeGreaterThan(6);expect(result.closed).toBe(true);expect(result.motion).toBeGreaterThan(.02);
});

test('captured walk includes pelvis, waist and shoulder girdle articulation',async({page})=>{
 await page.waitForFunction(()=>fullWalk&&extraNativeClips.idle);
 await page.evaluate(async()=>{await openHuman()});
 const result=await page.evaluate(()=>{
  let o=objs[0],p=humanoidProfile(o),c=nativeWalkFrames(o),frames=c.frames;
  const angle=(a,b)=>2*Math.acos(Math.min(1,Math.abs(a.reduce((s,v,i)=>s+v*b[i],0))));
  const range=name=>{let i=p.by[name];return Math.max(...frames.map(f=>angle(f[i].q,frames[0][i].q)))};
  const shift=name=>{let i=p.by[name];return Math.max(...frames.map(f=>Math.hypot(...f[i].t.map((v,k)=>v-frames[0][i].t[k]))))};
  return {pelvis:range('pelvis'),waist:range('spine-3'),chest:range('spine-1'),shoulders:Math.max(shift('l-shoulder'),shift('r-shoulder')),finite:frames.every(f=>f.every(n=>n.q.every(Number.isFinite)&&n.t.every(Number.isFinite)))};
 });
 expect(result.finite).toBe(true);
 expect(result.pelvis).toBeGreaterThan(.04);expect(result.waist).toBeGreaterThan(.01);expect(result.chest).toBeGreaterThan(.01);expect(result.shoulders).toBeGreaterThan(.0001);
});

test('idle holds upright pelvis and planted feet throughout capture and blend',async({page})=>{
 await page.waitForFunction(()=>fullWalk&&extraNativeClips.idle&&extraNativeClips.run);
 await page.evaluate(async()=>{await openHuman()});
 const result=await page.evaluate(()=>{
 const o=objs[0],p=humanoidProfile(o),b=p.by,c=nativeWalkFrames(o,'idle'),ids=['pelvis','l-knee','r-knee','l-ankle','r-ankle','l-foot-1','r-foot-1'].map(n=>b[n]);let error=0,upper=0;
 for(let i=0;i<c.frames.length;i+=4){nativePreviewPose(o,i/c.fps,'idle');let w=rigMatrices(o.rig);for(let k of ids)error=Math.max(error,Math.hypot(...V(mPoint(w[k],[0,0,0]),p.points[k])));upper=Math.max(upper,Math.abs(o.rig.nodes[b['spine-2']].motionRotation[0]));}
 for(let j=0;j<240;j++)nativeBlendPreview(o,j/60,1/60,j<60?1.45:0);
 let w=rigMatrices(o.rig),first=ids.map(k=>mPoint(w[k],[0,0,0]));for(let j=240;j<300;j++)nativeBlendPreview(o,j/60,1/60,0);w=rigMatrices(o.rig);let settled=Math.max(...ids.map((k,i)=>Math.hypot(...V(mPoint(w[k],[0,0,0]),first[i]))));
 return {error,upper,settled,speed:previewBlendStates.get(o).speed};
 });
 expect(result.error).toBeLessThan(.00001);expect(result.settled).toBeLessThan(.00001);expect(result.speed).toBe(0);expect(result.upper).toBeGreaterThan(.001);
});

test('motion capture editor imports, interprets, scrubs and preserves facial coefficients',async({page})=>{
 await page.evaluate(async()=>{await openHuman()});
 await page.getByRole('button',{name:'Motion Capture',exact:true}).click();
 await expect(page.getByRole('button',{name:'Analyze video',exact:true})).toBeVisible();
 let result=await page.evaluate(()=>{
 let o=objs[0],body=Array.from({length:33},()=>[0,0,0,1]);
 for(let [i,v] of Object.entries({0:[0,.7,.08],7:[.07,.68,0],8:[-.07,.68,0],11:[.2,.45,0],12:[-.2,.45,0],13:[.35,.18,.04],14:[-.35,.18,.04],15:[.4,-.05,.16],16:[-.4,-.05,.16],23:[.12,0,0],24:[-.12,0,0],25:[.12,-.4,.06],26:[-.12,-.4,.06],27:[.12,-.8,0],28:[-.12,-.8,0],31:[.12,-.85,.16],32:[-.12,-.85,.16]}))body[i]=[...v,1];
 let frames=Array.from({length:25},(_,i)=>{let b=clone(body);b[15][2]+=.15*Math.sin(i/24*Math.PI);return {body:b,face:{jawOpen:i/24,eyeBlinkLeft:.2}}});
 o.captureClip=validateCapture({format:'forge-capture-1',fps:24,name:'Fixture',frames,loop:false});humanIdleTime=0;
 capturePreview(o,0);let a=rigMatrices(o.rig),p=humanoidProfile(o);
 capturePreview(o,.5);let b=rigMatrices(o.rig);
 let motion=Math.hypot(...a[p.by['l-hand']].map((v,i)=>v-b[p.by['l-hand']][i]));
 o.captureClip.style='Creature';capturePreview(o,.5);let c=rigMatrices(o.rig);
 let saved=validate([o])[0].captureClip;
 let invalid=false;try{validateCapture({...o.captureClip,frames:[]})}catch(e){invalid=true}
 renderUI();invalidate();
 return {motion,creature:c[p.by.pelvis][13]<b[p.by.pelvis][13],face:saved.frames[12].face.jawOpen,finite:c.every(m=>m.every(Number.isFinite)),invalid};
 });
 expect(result.motion).toBeGreaterThan(.01);expect(result.creature).toBe(true);expect(result.face).toBe(.5);expect(result.finite&&result.invalid).toBe(true);
 await expect(page.getByRole('slider',{name:'Timeline seconds'})).toBeVisible();
 await page.getByRole('combobox',{name:'Movement interpretation'}).selectOption('Heavy');
 expect(await page.evaluate(()=>objs[0].captureClip.style)).toBe('Heavy');
 await page.getByRole('button',{name:'Play capture preview',exact:true}).click();
 await page.waitForFunction(()=>humanIdleTime>.2);
});

test('animation library saves clips, blends timeline poses and retains face and fingers',async({page})=>{
 await page.waitForFunction(()=>fullWalk&&extraNativeClips.idle&&extraNativeClips.run);
 await page.evaluate(async()=>{await openHuman()});
 let result=await page.evaluate(()=>{
  let o=objs[0],body=Array.from({length:33},()=>[0,0,0,1]);
  for(let [i,v] of Object.entries({0:[0,.7,.08],7:[.07,.68,0],8:[-.07,.68,0],11:[.2,.45,0],12:[-.2,.45,0],13:[.35,.18,.04],14:[-.35,.18,.04],15:[.4,-.05,.16],16:[-.4,-.05,.16],23:[.12,0,0],24:[-.12,0,0],25:[.12,-.4,.06],26:[-.12,-.4,.06],27:[.12,-.8,0],28:[-.12,-.8,0],31:[.12,-.85,.16],32:[-.12,-.85,.16]}))body[i]=[...v,1];
  let hand=[[0,0,0]];for(let f=0;f<5;f++)for(let j=0;j<4;j++)hand.push([(f-2)*.018,.035+j*.016,f===2?j*j*.004:0]);
  let frames=Array.from({length:25},()=>({body:clone(body),hands:{l:clone(hand)},face:{jawOpen:1,eyeBlinkLeft:.4}}));
  o.captureClip=validateCapture({format:'forge-capture-1',name:'Gesture',fps:24,frames,feet:'Planted'});
  capturePreview(o,0);let p=humanoidProfile(o),q=o.rig.nodes[p.by['l-finger-3-2']].motionRotation,angle=2*Math.acos(Math.min(1,Math.abs(q[3])));
  let id=saveCaptureToLibrary(o);o.animationSequence=[{id:'native-idle',length:2,blend:0},{id,length:1,blend:.4}];
  let layout=sequenceLayout(o);sequencePreview(o,1.8);let face=o.captureFacePreview.jawOpen;
  let saved=validate([o])[0],delta=facialDelta(o,faceFit(o).lower,'jawOpen');
  humanTab='Animations';humanIdle=false;renderUI();invalidate();
  return {angle,face,duration:sequenceDuration(o),overlap:layout[1].overlap,library:saved.animationLibrary.length,hands:saved.animationLibrary[0].clip.frames[0].hands.l.length,delta:delta[1],finite:rigMatrices(o.rig).every(m=>m.every(Number.isFinite))};
 });
 expect(result.angle).toBeGreaterThan(.01);expect(result.face).toBeGreaterThan(.4);expect(result.face).toBeLessThan(.6);
 expect(result.duration).toBeCloseTo(2.6);expect(result.overlap).toBe(.4);expect(result.library).toBe(1);expect(result.hands).toBe(21);expect(result.delta).toBeLessThan(-.01);expect(result.finite).toBe(true);
 await expect(page.getByRole('slider',{name:'Transition 1 seconds'})).toBeVisible();
 await expect(page.getByRole('slider',{name:'Sequence time'})).toBeVisible();
});

test('expression sliders change actual rendered mesh positions and reset to neutral',async({page,browserName})=>{
 await page.evaluate(async()=>{await openHuman()});
 await page.getByRole('button',{name:'Face',exact:true}).click();
 await page.waitForFunction(()=>gpuActive||depthBuffer?.some(v=>v>0));
 const result=await page.evaluate(()=>{
  let o=objs[0];humanIdle=false;o.captureFacePreview={jawOpen:0};invalidate();draw();
  let cpu=skinnedVertices(o),entry=babActive&&[...bab.entries.values()].find(e=>e.bones),read=()=>entry?Array.from(entry.mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind)):null,a=read();
  o.captureFacePreview={jawOpen:1};invalidate();draw();let b=read(),moved=skinnedVertices(o);
  let cpuDelta=Math.max(...moved.map((p,i)=>Math.hypot(...V(p,cpu[i])))),gpuDelta=a?b.reduce((v,x,i)=>Math.max(v,Math.abs(x-a[i])),0):null;
  o.captureFacePreview={jawOpen:0};invalidate();draw();let c=read(),reset=a?c.reduce((v,x,i)=>Math.max(v,Math.abs(x-a[i])),0):null;
  return {cpuDelta,gpuDelta,reset};
 });
 expect(result.cpuDelta).toBeGreaterThan(.015);
 if(browserName==='chromium'){expect(result.gpuDelta).not.toBeNull();expect(result.gpuDelta).toBeGreaterThan(.015);expect(result.reset).toBeLessThan(.00001)}
 await page.getByRole('slider',{name:'jawOpen',exact:true}).fill('1');
 expect(await page.evaluate(()=>objs[0].captureFacePreview.jawOpen)).toBe(1);
});

test('relaxed locomotion idle crosses arms and holds asymmetric stance',async({page})=>{
 await page.waitForFunction(()=>fullWalk&&extraNativeClips.idle&&extraNativeClips.run);
 await page.evaluate(async()=>{await openHuman()});
 const result=await page.evaluate(()=>{
 let o=objs[0],p=humanoidProfile(o),b=p.by,c=relaxedIdleFrames(o);
 nativeBlendPreview(o,0,1/60,0);let w=rigMatrices(o.rig),root=mPoint(w[b.pelvis],[0,0,0]),l=mPoint(w[b['l-hand']],[0,0,0]),r=mPoint(w[b['r-hand']],[0,0,0]),chest=mPoint(w[b['spine-1']],[0,0,0]);
 let ids=['l-ankle','r-ankle','l-foot-1','r-foot-1'].map(k=>b[k]),first=ids.map(k=>mPoint(w[k],[0,0,0])),drift=0;
 for(let j=1;j<120;j++){nativeBlendPreview(o,j/60,1/60,0);w=rigMatrices(o.rig);drift=Math.max(drift,...ids.map((k,i)=>Math.hypot(...V(mPoint(w[k],[0,0,0]),first[i]))))}
 return {offset:root[0]-p.points[b.pelvis][0],cross:l[0]<chest[0]&&r[0]>chest[0],drift,loop:JSON.stringify(c.frames[0])===JSON.stringify(c.frames.at(-1))};
 });
 expect(result.offset).toBeLessThan(-.03);expect(result.cross).toBe(true);expect(result.drift).toBeLessThan(.00001);expect(result.loop).toBe(true);
});

test('face presets change visible canvas pixels and target actual mouth and eyelids',async({page})=>{
 await page.evaluate(async()=>{await openHuman()});
 await page.getByRole('button',{name:'Face',exact:true}).click();
 await page.waitForFunction(()=>gpuActive||depthBuffer?.some(v=>v>0));
 await page.getByRole('button',{name:'Neutral',exact:true}).click();
 await page.evaluate(()=>{invalidate();draw();window.neutralPixels=ctx.getImageData(0,0,cv.width,cv.height).data});
 await page.getByRole('button',{name:'Open mouth',exact:true}).click();
 await page.waitForFunction(()=>{let a=window.neutralPixels,b=ctx.getImageData(0,0,cv.width,cv.height).data;if(!a||a.length!==b.length)return false;let changed=0;for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>20)changed++;return changed>100});
 let result=await page.evaluate(()=>{
  let o=objs[0],fit=faceFit(o),lower=facialDelta(o,fit.lower,'jawOpen'),upper=facialDelta(o,fit.upper,'jawOpen'),eye=facialDelta(o,[fit.eyeX,fit.eyeY+.008,fit.eyeZ],'eyeBlinkLeft');
  return {lower:lower[1],upper:upper[1],eye:eye[1],value:o.captureFacePreview.jawOpen,colors:new Set(o.faceColors).size};
 });
 expect(result.lower).toBeLessThan(-.015);expect(Math.abs(result.upper)).toBeLessThan(.005);expect(result.eye).toBeLessThan(-.005);expect(result.value).toBe(1);expect(result.colors).toBeGreaterThan(3);
 await page.getByRole('button',{name:'Smile',exact:true}).click();
 expect(await page.evaluate(()=>objs[0].captureFacePreview.mouthSmileLeft)).toBe(1);
 await page.getByRole('button',{name:'Blink',exact:true}).click();
 expect(await page.evaluate(()=>objs[0].captureFacePreview.eyeBlinkLeft)).toBe(1);
});

test('facial targets track actual male and female lids and preserve upper lip',async({page})=>{
 await page.evaluate(async()=>{await openHuman()});
 const data=await page.evaluate(()=>{
  let o=objs[0],out=[];
  for(let sex of ['Male','Female']){o.human.sex=sex;humanRebuild(o);let f=faceFit(o),lo=facialDelta(o,f.lower,'jawOpen'),up=facialDelta(o,f.upper,'jawOpen'),ul=facialDelta(o,f.upperLid,'eyeBlinkLeft'),ll=facialDelta(o,f.lowerLid,'eyeBlinkLeft'),other=facialDelta(o,[-f.upperLid[0],f.upperLid[1],f.upperLid[2]],'eyeBlinkLeft');out.push({lo:lo[1],up:up[1],ul:ul[1],ll:ll[1],other:other[1]})}
  invalidate();return out
 });
 for(let v of data){expect(v.lo).toBeLessThan(-.015);expect(Math.abs(v.up)).toBeLessThan(.005);expect(v.ul).toBeLessThan(-.003);expect(v.ll).toBeGreaterThan(0);expect(Math.abs(v.other)).toBeLessThan(.00001)}
});


test('anatomical eye gaze, independent blink, teeth and jaw follow the head for both bases',async({page})=>{
 await page.evaluate(async()=>{await openHuman()});
 const results=await page.evaluate(()=>{
  let o=objs[0],out=[];
  const geometry=()=>{let parts=[];facialAnatomy(o,(p,col)=>parts.push({p,col}));return parts};
  const centroid=(parts,colors)=>{let points=parts.filter(v=>colors.includes(v.col)).flatMap(v=>v.p);return points.reduce((a,p)=>a.map((v,i)=>v+p[i]/points.length),[0,0,0])};
  for(let sex of ['Male','Female']){
   o.human.sex=sex;humanRebuild(o);o.captureFacePreview={};let neutral=geometry(),iris=centroid(neutral,['#202026']);
   o.captureFacePreview={eyeLookOutLeft:1,eyeLookInRight:1};let gaze=centroid(geometry(),['#202026']);
   o.captureFacePreview={eyeBlinkLeft:1};let wink=geometry();
   o.captureFacePreview={jawOpen:.2};let small=geometry();
   o.captureFacePreview={jawOpen:1};let open=geometry(),teeth=['#e5d9bd','#eee3ca'];
   let old=centroid(open,teeth);let head=o.rig.nodes.find(n=>n.name==='head');head.pose=[0,20,0];let moved=centroid(geometry(),teeth);
   let upper=facialDelta(o,faceFit(o).upper,'jawOpen'),lower=facialDelta(o,faceFit(o).lower,'jawOpen');
   out.push({channels:faceChannels.length,finite:open.every(v=>v.p.flat().every(Number.isFinite)),iris:neutral.filter(v=>v.col==='#202026').length,gaze:gaze[0]-iris[0],wink:wink.length<neutral.length,teeth:open.filter(v=>teeth.includes(v.col)).length,drop:centroid(open,teeth)[1]-centroid(small,teeth)[1],head:Math.hypot(...V(old,moved)),upper:upper[1],lower:lower[1],tongue:open.some(v=>v.col==='#a56c68')});
  }return out
 });
 for(let r of results){expect(r.channels).toBe(51);expect(r.finite&&r.wink&&r.tongue).toBe(true);expect(r.iris).toBeGreaterThan(0);expect(r.gaze).toBeGreaterThan(.001);expect(r.teeth).toBeGreaterThan(100);expect(r.drop).toBeLessThan(-.005);expect(r.head).toBeGreaterThan(.005);expect(Math.abs(r.upper)).toBeLessThan(.005);expect(r.lower).toBeLessThan(-.015)}
 await page.getByRole('button',{name:'Face',exact:true}).click();
 await expect(page.getByRole('button',{name:'AI expression from photo',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Natural smile',exact:true}).click();
 expect(await page.evaluate(()=>objs[0].captureFacePreview.cheekSquintLeft)).toBe(.45);
});


test('character topology adapters preserve semantic controls and isolate facial motion from body geometry',async({page})=>{
 await page.evaluate(async()=>{await openHuman()});
 const result=await page.evaluate(()=>{
  const o=objs[0],profile=characterRigProfile(o),fit=faceFit(o),neutral=skinnedVertices(o);
  o.captureFacePreview={jawOpen:1,mouthSmileLeft:.8,eyeLookOutLeft:.5,browInnerUp:.7};
  let active=skinnedVertices(o),bodyMax=0,headMax=0;
  for(let i=0;i<o.vertices.length;i++){let d=Math.hypot(...V(neutral[i],active[i]));if(o.vertices[i][1]<fit.lip[1]-.13*o.human.height)bodyMax=Math.max(bodyMax,d);else headMax=Math.max(headMax,d)}
  let invalid=false;try{registerCharacterRigProfile('invalid',{vertexCount:1,headBone:'head',anchors:{upperLip:5}})}catch(e){invalid=true}
  let unknown=characterRigProfile({...o,human:{...o.human,rigProfile:'unknown'}})===null;
  let wrongMesh=characterRigProfile({...o,vertices:o.vertices.slice(1)})===null;
  let faces=[];facialAnatomy(o,(p,col)=>faces.push({p,col}));
  return {anchors:profile.anchors.upperSeam===521,invalid,unknown,wrongMesh,bodyMax,headMax,finite:faces.every(f=>f.p.flat().every(Number.isFinite)),toothFaces:faces.filter(f=>['#e5d9bd','#eee3ca'].includes(f.col)).length}
 });
 expect(result.anchors&&result.invalid&&result.unknown&&result.wrongMesh&&result.finite).toBe(true);
 expect(result.bodyMax).toBeLessThan(1e-8);expect(result.headMax).toBeGreaterThan(.015);expect(result.toothFaces).toBeGreaterThan(1000);
});


test('head lab validates authored targets, fits reference and preserves current character',async({page})=>{
 await page.evaluate(async()=>{await openHuman()});
 await page.getByRole('button',{name:'Face',exact:true}).click();
 const data=await page.evaluate(()=>{
  let o=objs[0],before=JSON.stringify(o.vertices),a=validateHeadAsset({format:'forge-head-1',name:'Synthetic fitting fixture',vertices:[[-.04,0,0],[.04,0,0],[-.02,-.035,.01],[.02,-.035,.01],[0,-.032,.015],[0,-.038,.015],[-.02,.005,0],[.02,.005,0]],triangles:[[0,2,4],[4,3,1],[0,4,1],[2,5,3]],landmarks:{33:0,263:1,61:2,291:3,13:4,14:5,159:6,386:7},targets:{jawOpen:[[0,0,0],[0,0,0],[0,-.01,0],[0,-.01,0],[0,0,0],[0,-.025,0],[0,0,0],[0,0,0]]}});
  let ref=[];for(let [id,i] of Object.entries(a.landmarks)){let p=headAssetVertex(a,i,{jawOpen:.8});ref[id]=[p[0]/.08,p[1]/.08]}
  let fit=fitHeadReference(a,ref,{jawOpen:.1}),state=headLabState(o);state.asset=a;state.active=true;state.reference={weights:{jawOpen:.1},landmarks:ref};o.captureFacePreview=fit.weights;
  renderUI();invalidate();draw();
  let invalid=false;try{validateHeadAsset({...a,triangles:[[0,1,99]]})}catch(e){invalid=true}
  let raw=Array.from({length:478},()=>({x:.5,y:.5}));raw[33]={x:.3,y:.4};raw[263]={x:.7,y:.4};raw[13]={x:.5,y:.6};let normalized=referenceLandmarks(raw,1000,500);
  return {initial:fit.before,final:fit.after,weight:fit.weights.jawOpen,count:fit.count,unchanged:before===JSON.stringify(o.vertices),invalid,normalized:normalized[13]};
 });
 expect(data.invalid&&data.unchanged).toBe(true);expect(data.count).toBe(8);
 expect(data.final).toBeLessThan(data.initial*.15);expect(data.weight).toBeCloseTo(.8,1);
 expect(data.normalized[0]).toBeCloseTo(0);expect(data.normalized[1]).toBeCloseTo(-.25);
 await page.getByRole('button',{name:'Compare original head',exact:true}).click();
 expect(await page.evaluate(()=>headLabState(objs[0]).active)).toBe(false);
 await page.getByRole('button',{name:'Fit imported head to reference',exact:true}).click();
 expect(await page.evaluate(()=>headLabState(objs[0]).fit.after)).toBeLessThan(data.initial*.15);
});


test('bundled head bakes reusable morphs and preserves body, with neutral-relative calibration',async({page})=>{
 await page.evaluate(async()=>{await openHuman()});
 await page.getByRole('button',{name:'Face',exact:true}).click();
 await page.getByRole('button',{name:'Use bundled head · bake rig',exact:true}).click();
 const result=await page.evaluate(()=>{
  let o=objs[0],state=headLabState(o),a=state.asset;
  if(!a)return {loaded:false};
  let before=JSON.stringify(o.vertices),l=a.vertices[a.landmarks[33]],r=a.vertices[a.landmarks[263]],s=r[0]-l[0],cx=(l[0]+r[0])/2,cy=(l[1]+r[1])/2;
  let neutral=[],expr=[];for(let [id,i] of Object.entries(a.landmarks)){let p=a.vertices[i],q=headAssetVertex(a,i,{jawOpen:.65});neutral[id]=[(p[0]-cx)/s+.025,(p[1]-cy)/s-.035];expr[id]=[(q[0]-cx)/s+.025,(q[1]-cy)/s-.035]}
  let calibrated=headReferenceTarget(a,expr,neutral),fit=fitHeadReference(a,calibrated,{jawOpen:.2});
  let finite=headAssetPositions(a,{jawOpen:1,mouthSmileLeft:.5}).every(p=>p.every(Number.isFinite));
  return {loaded:true,active:state.active,builtin:state.builtin,verts:a.vertices.length,body:o.vertices.length,targets:Object.keys(a.targets).length,anchors:Object.keys(a.landmarks).length,unchanged:before===JSON.stringify(o.vertices),finite,initial:fit.before,final:fit.after};
 });
 expect(result.loaded&&result.active&&result.builtin&&result.unchanged&&result.finite).toBe(true);
 expect(result.verts).toBeGreaterThan(100);expect(result.verts).toBeLessThan(result.body);expect(result.targets).toBeGreaterThan(25);expect(result.anchors).toBeGreaterThanOrEqual(12);
 expect(result.final).toBeLessThan(result.initial);
 await page.getByRole('button',{name:'Compare original head',exact:true}).click();
 expect(await page.evaluate(()=>headLabState(objs[0]).active)).toBe(false);
});


test('CC0 facial shape pack drives both body mesh and baked head in matching topology',async({page})=>{
 await page.evaluate(async()=>{await openHuman()});
 const data=await page.evaluate(()=>{
  let o=objs[0],out=[];
  for(let sex of ['Male','Female']){
   o.human.sex=sex;humanRebuild(o);let f=faceFit(o),d=modelFacialDelta(o,f.lowerSeam,'jawOpen'),u=modelFacialDelta(o,f.lip,'jawOpen'),source=faceUnitPack.get('jawOpen').get(678),blink=modelFacialDelta(o,f.upperLid,'eyeBlinkLeft'),bake=bakeBundledHead(o),p=bake.targets.jawOpen[bake.landmarks[14]];
   out.push({sex,units:faceUnitPack.size,d,u,blink,p,source,lowerMatch:Math.abs(p[1]-d[1]/o.human.height)<1e-8,finite:headAssetPositions(bake,{jawOpen:.6,mouthSmileLeft:.7}).every(v=>v.every(Number.isFinite))});
  }
  let rejected=false;try{parseFaceUnits({format:'forge-face-units-1',vertexCount:13380,targets:{jawOpen:[[20000,0,0,0]]}})}catch(e){rejected=true}
  return {out,rejected};
 });
 expect(data.rejected).toBe(true);
 for(let v of data.out){expect(v.units).toBe(6);expect(v.d[1]).toBeLessThan(-.025);expect(Math.abs(v.u[1])).toBeLessThan(.002);expect(v.blink[1]).toBeLessThan(-.008);expect(v.lowerMatch&&v.finite).toBe(true);expect(v.source[1]).toBeCloseTo(-.035717,5)}
});

test('Wayfarers use the scene depth buffer, persist compact edits and drive Play',async({page,browserName})=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.text().includes('Forge CPU fallback')||m.text().includes('INVALID_OPERATION'))errors.push(m.text())});
  await page.setViewportSize({width:1024,height:768});
  await page.locator('#studioCharacter').click();
  await expect(page.locator('#actorInfo')).toContainText('triangles');
  if(browserName==='chromium'){
    await expect(page.locator('#actorInfo')).toContainText('Close-up');
    await page.waitForFunction(()=>gpuActive&&gpu?.actors?.mapped);
    const result=await page.evaluate(()=>{
      const center=project([0,1,0]);
      return [gpu.gl.getError(),hit(...center),objs[0].id,frameStats.skinned,frameStats.triangles];
    });
    expect(result).toEqual([0,result[2],result[2],1,93828]);
    expect(errors).toEqual([]);
  }
  await page.locator('#actorMara').click();
  await expect(page.locator('#actorInfo')).toContainText('triangles');
  await page.locator('#actorShape').click();
  await expect(page.locator('#actorHead')).toHaveClass(/active/);
  await page.getByLabel('Jaw width',{exact:true}).fill('64');
  await page.locator('#undo').click();
  await expect(page.getByLabel('Jaw width',{exact:true})).toHaveValue('0');
  await page.locator('#redo').click();
  await expect(page.getByLabel('Jaw width',{exact:true})).toHaveValue('64');
  await page.locator('#actorClip').selectOption('Run');
  await page.locator('#actorTime').fill('345');
  await expect(page.locator('#actorPause')).toHaveText('Play');
  await page.locator('#actorColors').click();
  await page.getByLabel('Mantle',{exact:true}).fill('#aa4433');
  await page.locator('#studioPlayer').click();
  const saved=await page.evaluate(()=>{
    const models=validate(JSON.parse(snap())),a=models.find(o=>o.isPlayer);
    return [a.actor.base,a.actor.dials[8],a.actor.colors[4],JSON.stringify(a).length<700,!!a.vertices];
  });
  expect(saved).toEqual(['Mara',.64,'#aa4433',true,false]);
  await page.reload();
  await page.locator('#play').click();
  await page.waitForFunction(()=>player?.gait);
  expect(await page.evaluate(()=>playerModel.actor.base)).toBe('Mara');
  if(browserName==='chromium'){
    await page.waitForFunction(()=>gpuActive&&gpu.actors?.meshes.size===1&&frameStats.skinned===1);
    expect(await page.evaluate(()=>[...gpu.actors.meshes.keys()][0].index.length/3)).toBe(41561);
  }
  await page.keyboard.down('w');
  await page.waitForFunction(()=>player.gait.move>.52);
  await page.keyboard.down('Shift');
  await page.waitForFunction(()=>player.gait.run>.42);
  await page.keyboard.up('Shift');await page.keyboard.up('w');
  await page.locator('#play').click();
  await page.evaluate(()=>select(resolvePlayer().id));
  await page.locator('#actorEdit').click();
  expect(await page.evaluate(()=>objs[0].actor.colors[4])).toBe('#aa4433');
  await page.locator('#studioCancel').click();
  expect(errors.filter(e=>!e.includes('WebGL 2 unavailable'))).toEqual([]);
});

test('Wayfarer packs keep all clips seamless and reject invalid character presets',async({page})=>{
  const stats=await page.evaluate(async()=>{
    const values=[];
    for(const base of Wayfarers.names){
      const a=Wayfarers.preset({base}),d=await Wayfarers.load(base.toLowerCase()+'-play').ready;
      const full=await Wayfarers.load(base.toLowerCase()+'-close').ready;
      for(const clip of Wayfarers.clips){
        const start=Wayfarers.pose(d,a,{clip,phase:0}).bones.slice();
        const end=Wayfarers.pose(d,a,{clip,phase:1-1e-7}).bones.slice();
        const mid=Wayfarers.pose(d,a,{clip,phase:.36}).bones;
        if(!end.every((v,i)=>Math.abs(v-start[i])<.0005)||!mid.some((v,i)=>Math.abs(v-start[i])>.001))throw Error('Bad loop '+clip);
      }
      for(const mesh of [d,full]){
        if(mesh.moved.byteLength>mesh.pos.byteLength*.26)throw Error('Unexpected facial upload size');
        const neutral=new Float32Array(14);
        Wayfarers.morph(mesh,neutral);
        const rest=mesh.moved.slice();
        neutral[8]=1;
        Wayfarers.morph(mesh,neutral);
        if(!rest.some((x,i)=>Math.abs(x-mesh.moved[i])>.001))throw Error('Missing jaw target');
        if(!mesh.index.every(x=>3*x<mesh.pos.length)||!mesh.joints.every(x=>x<54))throw Error('Invalid index');
      }
      values.push([d.parents.length,d.index.length/3,full.index.length/3]);
    }
    let rejected=false;
    try{validate([{...objs[0],type:'actor',actor:{base:'unknown'}}])}catch{rejected=true}
    return {values,rejected};
  });
  expect(stats).toEqual({values:[[54,39571,93828],[54,41561,100116]],rejected:true});
});

test('software characters share scene depth, picking and reusable animation buffers',async({page})=>{
  await page.locator('#studioCharacter').click();
  await page.waitForFunction(()=>Wayfarers.load('rowan-play').data!==undefined);
  const result=await page.evaluate(()=>{
    const d=Wayfarers.load('rowan-play').data;
    const cpu=forceCPUForDiagnostics();
    const id=objs[0].id,p=project([0,1,0]),center=hit(...p),screen=d.screen,rgb=d.rgb;
    const hits=pickBuffer.reduce((n,k)=>n+(k===id),0);
    const initial=screen.slice();
    const seek=document.getElementById('actorTime');
    seek.value=612;seek.dispatchEvent(new Event('input'));
    draw();
    const changed=screen.some((v,i)=>Math.abs(v-initial[i])>.01);
    const reused=d.screen===screen&&d.rgb===rgb;
    // Simulate a nearer opaque surface occupying every pixel of the depth target.
    const z=new Float32Array(depthBuffer.length).fill(12),ids=new Int32Array(z.length).fill(77);
    const color=new Uint8ClampedArray(z.length*4);
    Actors.drawCPU(color,depthW,depthH,z,ids);
    return {cpu,picked:center===id,visible:hits>1000,changed,reused,occluded:ids.every(i=>i===77)&&!color.some(x=>x)};
  });
  expect(result).toEqual({cpu:true,picked:true,visible:true,changed:true,reused:true,occluded:true});
});

test('seeded landscapes reproduce terrain and keep old project data valid',async({page})=>{
  const result=await page.evaluate(()=>{
    const g=clone(objs[0]);
    delete g.world;delete g.heights;
    const old=validate([g])[0];
    const build=(type,seed,density=1)=>{
      const draft=clone(old);
      Landscape.generate(draft,type,seed,1,density);
      return validate([draft])[0];
    };
    const a=build('Valley',412),b=build('Valley',412);
    const c=build('Highlands',191),d=build('Meadow',191);
    const empty=build('Valley',99,0),flat=build('Flat',99,0);
    const invalid=clone(c);invalid.world.items[0][1]=-1;
    let rejected=false;
    try{validate([invalid])}catch{rejected=true}
    return [!old.world,JSON.stringify(a)===JSON.stringify(b),JSON.stringify(a)!==JSON.stringify(build('Valley',414)),
      Math.max(...c.heights)>Math.max(...d.heights),empty.world.items.length===0,flat.heights.every(v=>v===0),rejected,
      a.world.items.length<=900, new Set(a.world.items.map(f=>f[0])).size===4];
  });
  expect(result.every(Boolean),JSON.stringify(result)).toBeTruthy();
});

test('generator and six landscape brushes work in the viewport with undo and autosave',async({page})=>{
  test.setTimeout(80000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.locator('#fileMenu').click();
  await page.locator('#new').click();
  await page.locator('#emptyScene').click();
  await page.locator('#terrain').click();
  await page.locator('#createTerrain').click();
  await page.locator('#biome').selectOption('Meadow');
  await page.locator('#density').fill('0');
  await page.locator('#seed').fill('51');
  await page.locator('#generate').click();
  expect(await page.evaluate(()=>objs[0].world.seed)).toBe(51);
  await page.locator('#radius').fill('1');
  await page.locator('#view').focus();
  await page.keyboard.press('7');
  await page.waitForFunction(()=>cam.pitch>1.55 && forward[1]<-.99);
  const b=await page.locator('#view').boundingBox();
  const position=async (x,z)=>page.evaluate(([x,z])=>project([x,topAt(x,z,100),z]),[x,z]);
  let n=0;
  for(const kind of ['Forest','Grass','Rocks','Cliffs','River','Road']){
    await page.locator('[data-brush="'+kind+'"]').click();
    const x=(n%3-1)*3,z=2.8*(Math.floor(n++/3)-.5);
    const p=await position(x,z);
    await page.mouse.move(b.x+p[0],b.y+p[1]);
    await page.mouse.down();
    await page.mouse.move(b.x+p[0]+b.width*.08,b.y+p[1],{steps:3});
    await page.mouse.up();
    const found=await page.evaluate(kind=>{
      const w=objs[0].world;
      return w.items.some(a=>a[0]===kind)||w.paths.some(p=>p.type===kind&&p.points.length>=2);
    },kind);
    expect(found,kind).toBe(true);
  }
  await page.locator('#undo').click();
  expect(await page.evaluate(()=>objs[0].world.paths.map(p=>p.type))).toEqual(['River']);
  await page.locator('#redo').click();
  const scene=await page.evaluate(()=>snap());
  await page.reload();
  expect(await page.evaluate(()=>JSON.parse(snap()))).toEqual(JSON.parse(scene));
  expect(errors).toEqual([]);
});

test('iPad layouts keep workspace controls accessible and allow filtering and command search',async({page})=>{
  for(const [width,height] of [[1180,820],[1024,768],[820,1180]]){
    await page.setViewportSize({width,height});
    await page.locator('#terrain').click();
    for(const selector of ['#play','#studioCharacter','#sceneTab','[data-brush="Cliffs"]','#drawTerrain']){
      await expect(page.locator(selector)).toBeInViewport({ratio:.94});
    }
    await page.locator('#sceneTab').click();
    await expect(page.locator('#sceneFilter')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  }
  await page.locator('#sceneFilter').fill('mill');
  await expect(page.locator('#hierarchy button:visible')).toHaveCount(1);
  await page.locator('#hierarchy button:visible').click();
  await expect(page.locator('#panelTitle')).toHaveText('Inspector');
  await page.keyboard.press('Control+k');
  await page.locator('#commandInput').fill('river');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-brush="River"]')).toHaveAttribute('aria-pressed','true');
  await page.locator('#studioModel').click();
  await expect(page.locator('#studioTitle')).toHaveText('Model Studio');
  await page.locator('#studioCancel').click();
  await expect(page.locator('#brushPanel')).toBeVisible();
});

test('landmarks, bridge footing and the shared scene renderer survive Play',async({page,browserName})=>{
  const errors=[];
  page.on('console',m=>{if(/Unable to compile effect|INVALID_OPERATION|shader compilation error/i.test(m.text()))errors.push(m.text())});
  await page.waitForFunction(()=>frameStats.triangles>1000);
  const world=await page.evaluate(()=>{
    const [g,m,h,b]=objs;
    return [blocked(m.pos[0],m.pos[2],0),blocked(h.pos[0],h.pos[2],0),
      topAt(b.pos[0],b.pos[2],2)>.2,!blocked(0,0,0),!!Landscape.surface(project([0,0,2]))];
  });
  expect(world).toEqual([true,true,true,true,true]);
  if(browserName==='chromium'){
    await page.waitForFunction(()=>babActive && [...bab.entries.values()].filter(e=>e.scenery&&e.mesh.isReady(true)).length>=5);
  }
  await page.locator('#play').click();
  await page.waitForFunction(()=>player?.gait&&frameStats.cached>=4);
  if(browserName==='chromium'){
    const gpuState=await page.evaluate(()=>[gpuActive,gpu.gl.getError(),gpu.scenery.entries.size,frameStats.skinned]);
    expect(gpuState).toEqual([true,0,6,1]);
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('#play')).toHaveText('Play');
  expect(errors).toEqual([]);
});

test('sky choice and project settings persist, invalid autosaves stay intact',async({page})=>{
  await page.locator('[data-sky="Dusk"]').click();
  await page.locator('#haze').fill('0.5');
  await page.reload();
  await expect(page.locator('[data-sky="Dusk"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#haze')).toHaveValue('0.5');
  await page.evaluate(()=>localStorage.setItem('forge-v1','bad-data'));
  await page.reload();
  await expect(page.locator('#status')).toContainText('unreadable');
  expect(await page.evaluate(()=>localStorage.getItem('forge-v1'))).toBe('bad-data');
});

test('terrain eraser cuts one section, and painted colliders update without reloading',async({page})=>{
  const data=await page.evaluate(()=>{
    const g=objs[0];
    Landscape.generate(g,'Flat',71);
    g.world.paths.push({type:'Road',width:1,points:[[.2,.5],[.8,.5]]});
    $('radius').value='1';
    $('brush').value='Erase details';
    Landscape.stroke(g,[0,0,0],{});
    const parts=Landscape.validate(g.world).paths;
    const before=blocked(0,0,0);
    $('brush').value='Forest';
    Landscape.stroke(g,[0,0,0],{});
    const solid=blocked(0,0,0);
    $('brush').value='Erase details';
    Landscape.stroke(g,[0,0,0],{});
    return [parts.length,parts[0].points.at(-1)[0]<.5,parts[1].points[0][0]>.5,before,solid,blocked(0,0,0)];
  });
  expect(data).toEqual([2,true,true,false,true,false]);
});

test('opening a project preserves its environment and undo restores the previous asset library',async({page})=>{
  const asset=await page.evaluate(()=>clone(objs[2]));
  const project={format:'forge',version:1,assets:[asset],objects:[asset],environment:{sky:'Mist',quality:'fixed'}};
  await page.locator('#file').setInputFiles({name:'example.forge.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
  await expect(page.locator('#status')).toHaveText('Project opened');
  await expect(page.locator('#hierarchy button')).toHaveCount(1);
  await expect(page.locator('#assetList option')).toHaveCount(2);
  await expect(page.locator('#quality')).toHaveValue('fixed');
  await expect(page.locator('[data-sky="Mist"]')).toHaveAttribute('aria-pressed','true');
  await page.locator('#undo').click();
  await expect(page.locator('#assetList option')).toHaveCount(1);
  await expect(page.locator('#hierarchy button')).toHaveCount(5);
  await expect(page.locator('#quality')).toHaveValue('auto');
  await page.locator('#redo').click();
  await expect(page.locator('#assetList option')).toHaveCount(2);
  await expect(page.locator('#hierarchy button')).toHaveCount(1);
  await expect(page.locator('#quality')).toHaveValue('fixed');
});

test('Play measures real frame intervals and draws color, and Stop restores editor picking',async({page,browserName})=>{
  test.setTimeout(55000);
  await page.locator('#play').click();
  await page.waitForFunction(()=>player?.gait&&frameStats.triangles>40000);
  await page.locator('#fps').click();
  await expect(page.locator('#perf')).toBeVisible();
  await expect(page.locator('#frameMedian')).toContainText('ms');
  await page.keyboard.down('w');
  await page.waitForFunction(()=>Math.abs(player.z)>.3);
  await page.keyboard.up('w');
  const result=await page.evaluate(async()=>{
    let times=[];
    for(let i=0;i<24;i++)times.push(await new Promise(resolve=>requestAnimationFrame(resolve)));
    const ms=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
    const surface=gpuActive&&!babActive?gpuCanvas:cv;
    const sample=document.createElement('canvas');sample.width=64;sample.height=36;
    const ctx=sample.getContext('2d');
    ctx.drawImage(surface,0,0,64,36);
    const px=ctx.getImageData(0,0,64,36).data;
    let opaque=0;
    for(let i=0;i<px.length;i+=4)if(px[i+3]&&px[i]+px[i+1]+px[i+2]>60)opaque++;
    return {backend:$('renderer').textContent,median:ms[11],p95:ms[21],frames:times.length,
      width:depthW,height:depthH,triangles:frameStats.triangles,opaque,gpuError:gpuActive?gpu.gl.getError():0};
  });
  console.log('Forge Play browser sample',browserName,JSON.stringify(result));
  expect(result.opaque).toBeGreaterThan(800);
  expect(result.gpuError).toBe(0);
  if(browserName==='chromium')await expect(page.locator('.playSurface')).toBeVisible();
  await page.locator('#fps').click();
  await page.locator('#play').click();
  await expect(page.locator('.playSurface')).toBeHidden();
  await page.waitForFunction(()=>!playing&&hit(...project([0,0,2]))===objs[0].id);
});

test.describe('iPad touch and hardware keyboard together',()=>{
  test.use({hasTouch:true,viewport:{width:1180,height:820}});
  test('tap a brush stroke, undo it by keyboard and navigate on a narrow screen',async({page})=>{
    test.setTimeout(45000);
    await page.locator('#terrain').tap();
    await page.locator('#terrainMap').tap();
    await page.locator('[data-brush="Grass"]').tap();
    await page.waitForFunction(()=>forward[1]<-.99);
    const before=await page.evaluate(()=>objs[0].world.items.length);
    const box=await page.locator('#view').boundingBox();
    await page.touchscreen.tap(box.x+box.width*.5,box.y+box.height*.5);
    await page.waitForFunction(n=>objs[0].world.items.length>n,before);
    await page.keyboard.press('Control+z');
    expect(await page.evaluate(()=>objs[0].world.items.length)).toBe(before);
    await page.setViewportSize({width:820,height:1180});
    await page.locator('#sceneTab').tap();
    await page.locator('#hierarchy button').nth(1).tap();
    await expect(page.getByLabel('Object name')).toHaveValue('Windmill');
    await page.locator('#hideRight').tap();
    await expect(page.locator('#details')).toBeHidden();
    await page.locator('#showRight').tap();
    await expect(page.locator('#details')).toBeVisible();
  });
});
