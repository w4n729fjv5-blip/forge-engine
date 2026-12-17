'use strict';

const Sky=(()=>{
  const styles={
    Day:['#438ec6','#8ecadd','#ffe9bf','#fffbda','#bdd2cc','#91b6ba','#6899a3','#477f85','#f2e2c6'],
    Dawn:['#7e90c6','#f9b795','#ffdfa9','#fff0bc','#d99e90','#bb8591','#8a788d','#545c78','#fcd4b2'],
    Dusk:['#25395d','#82679f','#ff9479','#ffd4a4','#a06a88','#755b87','#504f77','#39435e','#e9acb2'],
    Mist:['#6c92a6','#bdd3d9','#f5ede1','#fff5dd','#c5d1ce','#abc2c7','#8ca6aa','#76959e','#e0e8e5']
  };
  let key='',cache;
  function draw(){
    // In plan view a neutral surround makes the edge of the height field clear.
    if(cam.pitch>1.54){
      ctx.fillStyle='#28313b';ctx.fillRect(0,0,W,H);
      ctx.fillStyle='#a5bace2b';
      const step=Math.max(12,focal/cam.dist);
      const ox=(W*.5-cam.target[0]*step)%step;
      const oy=(H*.5-cam.target[2]*step)%step;
      for(let x=ox;x<W;x+=step)for(let y=oy;y<H;y+=step)ctx.fillRect(x,y,1.45,1.45);
      return;
    }
    const style=$('skyStyle').value;
    const token=[W,H,cam.yaw,cam.pitch,cam.dist,style,lighting.dir[0]].join('|');
    if(token!==key){
      key=token;
      cache??=document.createElement('canvas');
      cache.width=Math.ceil(W);cache.height=Math.ceil(H);
      paint(cache.getContext('2d'),styles[style]);
    }
    ctx.drawImage(cache,0,0,W,H);
  }
  function paint(c,p){
    const horizon=H*.5-Math.tan(cam.pitch)*focal;
    const y=Math.max(-.54*H,horizon);
    const yaw=cam.yaw*focal,unit=Math.min(W,H),sky=Math.max(1,y+.085*H);
    const grad=c.createLinearGradient(0,-.23*H,0,sky);
    grad.addColorStop(0,p[0]);grad.addColorStop(.56,p[1]);grad.addColorStop(1,p[2]);
    c.fillStyle=grad;c.fillRect(0,0,W,H);
    const xSun=W*.5+lighting.dir[0]*W*.55+Math.sin(cam.yaw)*W*.09;
    const ySun=y-unit*.135;
    const glow=c.createRadialGradient(xSun,ySun,0,xSun,ySun,.39*unit);
    glow.addColorStop(0,p[3]+'ee');glow.addColorStop(.32,p[3]+'77');glow.addColorStop(1,p[3]+'00');
    c.fillStyle=glow;c.fillRect(0,0,W,H);
    c.fillStyle=p[3];c.beginPath();c.arc(xSun,ySun,unit*.026,0,Math.PI*2);c.fill();
    const cloudRand=Landscape.random(4821);
    for(let i=0;i<16;i++){
      const size=unit*(.059+cloudRand()*.142);
      let x=(i*147.31+yaw*.42)%(W+size*3);if(x<0)x+=W+size*3;
      const cy=y-unit*(.012+cloudRand()*.34);
      c.save();c.translate(x-size*1.2,cy);c.scale(size,size*.54);
      const clouds=c.createLinearGradient(0,-.62,0,.17);
      clouds.addColorStop(0,p[3]+'df');clouds.addColorStop(.72,p[3]+'a8');clouds.addColorStop(1,p[8]+'3b');
      c.fillStyle=clouds;c.beginPath();
      c.moveTo(-1.1,0);c.bezierCurveTo(-.8,-.02,-.87,-.18,-.51,-.14);
      c.bezierCurveTo(-.5,-.28,-.35,-.36,-.22,-.31);
      c.bezierCurveTo(-.13,-.72,.37,-.57,.41,-.24);
      c.bezierCurveTo(.55,-.28,.66,-.17,.7,-.1);
      c.bezierCurveTo(.83,-.14,.87,-.035,1.19,0);
      c.quadraticCurveTo(.03,.17,-1.1,0);c.fill();c.restore();
    }
    // Stepped ridgelines and broken snow fields move with the camera's bearing.
    for(let i=0;i<4;i++){
      const ridge=[],r=Landscape.random(331+61*i);
      const step=unit*.013;
      function elevation(x){
        const a=x/unit+yaw/unit*(.72+.055*i);
        return y+unit*(-.018+.058*i+.058*Math.sin(a*7+1.5*i)+.035*Math.cos(a*19+i*8)+.017*Math.sin(a*38+22*i)+.008*Math.sin(a*78));
      }
      for(let x=-step;x<=W+step;x+=step)ridge.push([x,elevation(x)+r()*unit*.007]);
      const gradient=c.createLinearGradient(0,y+unit*(.058*i-.13),0,y+unit*(.058*i+.21));
      gradient.addColorStop(0,p[4+i]);gradient.addColorStop(1,p[5+i]);
      c.fillStyle=gradient;c.beginPath();c.moveTo(-1,H);
      for(let [x,z] of ridge)c.lineTo(x,z);
      c.lineTo(W+2,H);c.closePath();c.fill();
      for(let j=1;j<ridge.length;j++){
        let [x0,y0]=ridge[j-1],[x1,y1]=ridge[j];
        const drop=unit*(.06+r()*.08);
        c.fillStyle=y1<y0?'#f6e4be1f':'#28456b17';
        c.beginPath();c.moveTo(x0,y0);c.lineTo(x1,y1);c.lineTo(x0+drop*.56,y0+drop);c.fill();
        if(i<2){
          const snow=y+unit*(.058*i-.054);
          if(y1<snow&&y0<snow){
            c.fillStyle=p[3]+(i?'77':'a3');c.beginPath();c.moveTo(x0,y0);
            c.lineTo(x1,y1);c.lineTo(x1+step*.65,y1+(snow-y1)*(.37+r()*.45));c.lineTo(x0,y0+(snow-y0)*.38);c.fill();
          }
        }
      }
      if(i>1)for(let x=0;x<W;x+=2){
        const z=elevation(x),h=3+r()*unit*.018;
        c.fillStyle=p[i+4]+'ce';c.beginPath();c.moveTo(x-h*.24,z+6);c.lineTo(x,z-h);
        c.lineTo(x+h*.24,z+6);c.fill();
      }
    }
    c.lineWidth=1.35;c.strokeStyle='#203443a8';
    for(let i=0;i<7;i++){
      const x=W*.71+i*unit*.033+Math.sin(cam.yaw)*.23*W;
      const z=y-.147*unit+Math.sin(i*1.6)*8;
      c.beginPath();c.moveTo(x-5,z-2);c.quadraticCurveTo(x-1,z-2,x,z+1);
      c.quadraticCurveTo(x+2,z-3,x+5,z-3);c.stroke();
    }
  }
  function thumbnail(name){
    const t=document.createElement('canvas'),p=styles[name];
    t.width=240;t.height=140;
    const c=t.getContext('2d'),g=c.createLinearGradient(0,0,0,102);
    g.addColorStop(0,p[0]);g.addColorStop(.64,p[1]);g.addColorStop(1,p[2]);
    c.fillStyle=g;c.fillRect(0,0,240,140);
    const x=name==='Day'?66:name==='Dawn'?120:174;
    c.fillStyle=p[3];c.beginPath();c.arc(x,name==='Day'?36:55,13,0,Math.PI*2);c.fill();
    for(let j=0;j<4;j++){
      c.beginPath();c.moveTo(0,140);
      for(let i=0;i<33;i++){
        const height=65+16*j+15*Math.sin(i*.35+j*2+name.length)+Math.cos(i*.69+j)*6;
        c.lineTo(i*8,height+Math.sin(i*7)*3);
      }
      c.lineTo(250,140);c.fillStyle=p[j+4];c.fill();
    }
    return t;
  }
  return {draw,thumbnail};
})();
