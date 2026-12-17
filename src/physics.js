'use strict';

function topAt(x, z, maxY) {
  let y = -Infinity;
  for (let o of objs) {
    if (o.blueprint === 'bridge') {
      let h = Landscape.bridgeHeight(o, x, z);
      if (h <= maxY) y = Math.max(y, h);
    }
    if (!['box', 'ground'].includes(o.type) || o.rot.some(v => Math.abs(v % 360) > .001)) continue;
    if (Math.abs(x - o.pos[0]) <= o.scale[0] / 2 + .22 && Math.abs(z - o.pos[2]) <= o.scale[2] / 2 + .22) {
      let t = o.pos[1] + o.scale[1] / 2;
      if (o.type === 'ground' && o.heights) {
        t+=terrainHeight(o,(x-o.pos[0])/o.scale[0]+.5,(z-o.pos[2])/o.scale[2]+.5);
      }
      if (t <= maxY) y = Math.max(y, t);
    }
  }
  return y;
}
// Broad-phase index for painted trunks and solid outcrops. One terrain
// edit invalidates its own cells. Grass and small pebbles remain traversable.
const TerrainCollision=(()=>{
  const cache=new WeakMap(),cellSize=3;
  function key(x,z){return Math.floor(x/cellSize)*65536+Math.floor(z/cellSize)}
  function build(o,signature){
    const cells=new Map();
    for(const [type,u,v,s] of o.world.items){
      if(type==='Grass'||type==='Rocks'&&s<.7)continue;
      const x=o.pos[0]+(u-.5)*o.scale[0],z=o.pos[2]+(v-.5)*o.scale[2];
      const top=o.pos[1]+o.scale[1]*.5+terrainHeight(o,u,v);
      const radius=.22+s*(type==='Forest'?.15:.65);
      const height=s*(type==='Forest'?2.7:type==='Cliffs'?1.7:.57);
      const shape={x,z,radius,bottom:top-.15,top:top+height};
      for(let i=Math.floor((x-radius)/cellSize);i<=Math.floor((x+radius)/cellSize);i++)
        for(let j=Math.floor((z-radius)/cellSize);j<=Math.floor((z+radius)/cellSize);j++){
          const k=i*65536+j;
          if(!cells.has(k))cells.set(k,[]);
          cells.get(k).push(shape);
        }
    }
    cache.set(o,{cells,signature});
    return cells;
  }
  function solid(o,x,z,y){
    if(!o.world?.items.length||o.rot.some(v=>v%360))return false;
    const signature=[o.pos,o.scale,Landscape.revision(o)].join('|');
    const old=cache.get(o);
    const cells=old?.signature===signature?old.cells:build(o,signature);
    const nearby=cells.get(key(x,z));
    if(!nearby)return false;
    for(const shape of nearby){
      if(y+1.8<shape.bottom||y>shape.top-.03)continue;
      const d=(x-shape.x)**2+(z-shape.z)**2;
      if(d>=shape.radius**2)continue;
      // Let the player walk out if they spawn inside a hand-painted object.
      if(player&&d>(player.x-shape.x)**2+(player.z-shape.z)**2)continue;
      return true;
    }
    return false;
  }
  return {solid};
})();
function blocked(x,z,y) {
  for (const o of objs) {
    if (o.type==='ground') {
      if (TerrainCollision.solid(o,x,z,y)) return true;
      const t=Landscape.groundAt(o,{pos:[x,y,z]});
      if(t!==null&&t>y+.35&&y+1.8>o.pos[1]-o.scale[1]*.5) return true;
    } else if (o.type==='tree') {
      const radius=.24+.15*Math.max(o.scale[0],o.scale[2]);
      if(y<o.pos[1]+2.4*o.scale[1]&&y+1.8>o.pos[1]&&(x-o.pos[0])**2+(z-o.pos[2])**2<radius*radius)return true;
    } else if (o.type==='landmark') {
      if(Landscape.blockedBy(o,x,z,y))return true;
    } else if(o.type==='box'&&o.rot.every(v=>Math.abs(v%360)<.001)&&
      Math.abs(x-o.pos[0])<o.scale[0]/2+.3&&Math.abs(z-o.pos[2])<o.scale[2]/2+.3&&
      y<o.pos[1]+o.scale[1]/2-.04&&y+1.8>o.pos[1]-o.scale[1]/2)return true;
  }
  return false;
}
function advancePlayer(dt) {
  let p = player;
  p.animDt = dt;
  let f = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0),
    r = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  let dx = -Math.sin(cam.yaw) * f + Math.cos(cam.yaw) * r,
    dz = -Math.cos(cam.yaw) * f - Math.sin(cam.yaw) * r,
    l = Math.hypot(dx, dz);
  p.moving = l > 0;
  playAnimTime += dt;
  p.speed += ((l ? playerModel?.actor ? Wayfarers.speed(playerModel, keys.has('shift')) : playerModel?.human ? keys.has('shift') ? 3.6 : 1.45 : 4 : 0) - p.speed) * Math.min(1, dt * 7);
  let oldX = p.x,
    oldZ = p.z;
  if (l) {
    p.dir = [dx / l, dz / l];
  }
  if (p.dir && p.speed > .005) {
    dx = p.dir[0] * p.speed * dt;
    dz = p.dir[1] * p.speed * dt;
    p.yaw = Math.atan2(dx, dz) * 180 / Math.PI;
    if (!blocked(p.x + dx, p.z, p.y)) p.x += dx;
    if (!blocked(p.x, p.z + dz, p.y)) p.z += dz;
  }
  p.actualSpeed = Math.hypot(p.x - oldX, p.z - oldZ) / Math.max(dt, .001);
  if (keys.has(' ') && p.grounded) {
    p.vy = 5.5;
    p.grounded = false;
  }
  let prev = p.y;
  p.vy -= 14 * dt;
  p.y += p.vy * dt;
  let floor = topAt(p.x, p.z, prev + (p.grounded ? .35 : .08));
  if (p.vy <= 0 && p.y <= floor) {
    p.y = floor;
    p.vy = 0;
    p.grounded = true;
  } else p.grounded = false;
  if (p.y < -12) {
    p.x = 0;
    p.z = 0;
    p.y = Math.max(0, topAt(0, 0, 100));
    p.vy = 0;
  }
  cam.target = [p.x, p.y + 1, p.z];
}
