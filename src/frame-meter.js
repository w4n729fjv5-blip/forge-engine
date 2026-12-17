'use strict';

// The graph measures presented requestAnimationFrame intervals and excludes
// idle editor gaps. Browser timing includes work outside the 3D renderer.
const FrameMeter=(()=>{
  const button=$('fps'),panel=$('perf'),graph=$('frameGraph').getContext('2d');
  const max=120,intervals=new Float32Array(max);
  let last,write=0,count=0,painted=0;
  const format=value=>Number.isFinite(value)?value.toFixed(1)+' ms':'—';
  function reset(){last=0;count=write=0;painted=0}
  function sample(now,rendered){
    if(!rendered||document.hidden){last=0;return}
    if(last&&now>last){
      intervals[write]=(now-last);
      write=(write+1)%max;count=Math.min(max,count+1);
    }
    last=now;
    if(!panel.hidden&&now-painted>220){painted=now;redraw()}
  }
  function redraw(){
    const sorted=intervals.slice(0,count).sort();
    $('frameMedian').textContent=format(sorted[Math.floor(count*.5)]);
    $('frameSlow').textContent=format(sorted[Math.ceil(count*.95)-1]);
    $('frameBuffer').textContent=depthW+' × '+depthH;
    $('frameTris').textContent=frameStats.triangles.toLocaleString();
    graph.clearRect(0,0,432,88);
    for(let i=0;i<count;i++){
      const dt=intervals[(write+max-count+i)%max];
      graph.fillStyle=dt>20?'#ff985a':'#87d5ae';
      graph.fillRect((max-count+i)*3.6,88,2.7,-Math.min(88,dt*1.76));
    }
    graph.fillStyle='#f6edd8bb';graph.fillRect(0,58,432,1.6);
  }
  button.onclick=()=>{
    panel.hidden=!panel.hidden;
    button.setAttribute('aria-expanded',String(!panel.hidden));
    if(!panel.hidden)redraw();
    cv.focus({preventScroll:true});
  };
  document.addEventListener('visibilitychange',reset);
  return {sample,reset};
})();
