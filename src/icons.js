'use strict';

// Consistent 24-unit line icons. Keep controls labelled for touch and keyboard use.
const Icons=(()=>{
  const paths={
    down:'M6 9l6 6 6-6',
    plus:'M12 5v14M5 12h14',minus:'M5 12h14',close:'M6 6l12 12M18 6 6 18',
    search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
    undo:'M8 4 3 9l5 5M3 9h11a6 6 0 0 1 0 12h-2',
    redo:'M16 4l5 5-5 5M21 9H10a6 6 0 0 0 0 12h2',
    play:'M6 4 20 12 6 20Z',stop:'M5 5h14v14H5z',
    layers:'M12 3 1.8 8 12 13l10.2-5L12 3ZM2 12l10 5 10-5M2 16l10 5 10-5',
    mountains:'M2 19 9 5l4 7 3-5 6 12H2ZM6 11l3 1.6 2-1.7M13 12l2 3',
    cube:'M12 2 3 7v10l9 5 9-5V7L12 2ZM3 7l9 5 9-5M12 12v10',
    sphere:'M21.4 12A9.4 9.4 0 1 1 2.6 12a9.4 9.4 0 1 1 18.8 0ZM12 2.6c-5.5 3.1-5.5 15.7 0 18.8 5.5-3.1 5.5-15.7 0-18.8ZM2.6 12c4.8 3.9 14 3.9 18.8 0',
    tree:'M12 2 5.3 11h3L3 18h18l-5.3-7h3L12 2ZM12 18v4',
    grass:'M5 20q0-5-3-9 5 1 7 5 1-7-3-11 6 2 7 11 2-9 7-12-3 5-3 12 1-3 5-5-2 4-2 9Z',
    ground:'M12 4 1 10l11 6 11-6-11-6ZM1 10v4l11 6 11-6v-4M12 16v4',
    house:'M2 11 12 3l10 8M5 9v12h14V9M10 21v-7h4v7',
    vase:'M7 3h10M8 3c0 6-4 6-4 10s2 6 4 8h8c2-2 4-4 4-8s-4-4-4-10M5 10h14M5 16h14',
    person:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0H4Z',
    panelLeft:'M3 4h18v16H3zM9 4v16',panelRight:'M3 4h18v16H3zM15 4v16',
    sliders:'M3 7h5m4 0h9M3 17h10m4 0h4M12 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM17 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
    folder:'M2 5h8l2.5 3H22v12H2zM2 9h20',
    file:'M5 2h10l4 5v15H5V2ZM14 2v6h5',
    keyboard:'M2 5h20v14H2zM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8',
    download:'M12 2v13m-5-5 5 5 5-5M3 15v6h18v-6',
    view:'M12 2 2 7v10l10 5 10-5V7L12 2ZM2 7l10 5 10-5M12 12v10',
    focus:'M3 9V3h6M15 3h6v6m0 6v6h-6m-6 0H3v-6M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
    rotate:'M20 10a8 8 0 1 0-1.4 7M20 4v6h-6',
    scale:'M4 4h6M4 10V4m16 10v6h-6M4 4l6 6m4 4 6 6M17 7h.1M7 17h.1',
    cursor:'M4 3 20 11l-7.5 1.8L9 20Z',
    move:'M2 12h20M12 2v20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3',
    nodes:'M3 3h5v5H3zM16 3h5v5h-5zM3 16h5v5H3zM16 16h5v5h-5zM8 5.5h8M8 18.5h8M5.5 8v8M18.5 8v8',
    orbit:'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM5 9c-5 4-6 7 2 6s19-9 13-9h-2M12 12h.1',
    hand:'M7 12V6a1.5 1.5 0 0 1 3 0v4-6a1.5 1.5 0 0 1 3 0v6-5a1.5 1.5 0 0 1 3 0v6-4a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 7h-1c-3 0-4-1-6-4l-3-5c-.7-2 1.1-3 2.5-1.5L7 13Z',
    magnet:'M4 4h5v9a3 3 0 0 0 6 0V4h5v9a8 8 0 1 1-16 0V4ZM4 9h5m6 0h5',
    sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.6 1.6M18.4 18.4 20 20M4 20l1.6-1.6M18.4 5.6 20 4',
    game:'M8 6h8q5 0 6 12c0 2-2 3-4 1l-3-3H9l-3 3c-2 2-4 1-4-1Q3 6 8 6ZM6 11h4M8 9v4M15 12h.1M18 10h.1',
    mill:'M8 10 6 22h12l-2-12M4 2l16 12M4 14 20 2M11 22v-4h2v4',
    bridge:'M2 16h20M5 21V4M19 21V4M5 6q7 8 14 0M9 9v7m6-7v7',
    dice:'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM7 7h.4M17 7h.4M12 12h.4M7 17h.4M17 17h.4',
    stones:'m2 17 2-8 6-5 7 2 1 4 3 2 1 6-6 2H7ZM4 9l6 2 2 8M10 11l7-5M18 10l-4 4 2 6',
    river:'M3 7q3 3 6 0t6 0 6 0M3 12q3 3 6 0t6 0 6 0M3 17q3 3 6 0t6 0 6 0',
    road:'M3 21 9 3M21 21 15 3M12 4v2m0 4v3m0 4v4',
    eraser:'M3 14 14 3l7 7-11 11H9L3 15ZM8 9l7 7M9 21h12',
    lift:'M2 19h20M12 15V4M7 9l5-5 5 5',
    lower:'M2 20h20M12 15V4m-5 6 5 5 5-5',
    flatten:'M2 18h20M3 14l5-6h8l5 6',
    smooth:'M2 16q3-2 6-7t8 0 6 7M5 19h14',
    brush:'m10 12 9-10 3 3-10 9M12 15q0 6-10 6 3-3 3-6t7-2Z',
  };
  function icon(name){
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    const p=document.createElementNS(ns,'path');p.setAttribute('d',paths[name]||paths.cube);
    if(['play','stop','cursor'].includes(name))p.setAttribute('fill','currentColor');
    svg.append(p);return svg;
  }
  return {icon};
})();
