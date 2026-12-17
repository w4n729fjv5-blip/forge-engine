'use strict';

// Shared reciprocal-depth rasterizer for animated and static scene geometry.
const Raster={
  // Scenery has a single lit color per face. Only visit covered spans and write
  // a packed pixel, reserving barycentric interpolation for skin and terrain.
  flat(d,id,data,width,height,depth,pick){
    const {screen:p,rgb,index}=d;
    const rgba=new Uint32Array(data.buffer,data.byteOffset,width*height);
    for(let j=0;j<index.length;j+=3){
      let a=3*index[j],b=3*index[j+1],c=3*index[j+2];
      if(!p[a+2]||!p[b+2]||!p[c+2])continue;
      if(p[a+1]>p[b+1]){const tmp=a;a=b;b=tmp}
      if(p[b+1]>p[c+1]){const tmp=c;c=b;b=tmp}
      if(p[a+1]>p[b+1]){const tmp=a;a=b;b=tmp}
      const ax=p[a],ay=p[a+1],bx=p[b],by=p[b+1],cx=p[c],cy=p[c+1];
      if(ay>=height||cy<0||Math.max(ax,bx,cx)<0||Math.min(ax,bx,cx)>=width)continue;
      const y0=Math.max(0,Math.ceil(ay-.5)),y1=Math.min(height,Math.ceil(cy-.5));
      if(y0>=y1)continue;
      const long=(cx-ax)/(cy-ay),first=(bx-ax)/(by-ay||1),second=(cx-bx)/(cy-by||1);
      const az=p[a+2],bz=p[b+2],cz=p[c+2],dz=(cz-az)/(cy-ay);
      const w=bx-ax-long*(by-ay);
      if(Math.abs(w)<1e-8)continue;
      const dx=(bz-az-dz*(by-ay))/w;
      const color=0xff000000|rgb[a+2]<<16|rgb[a+1]<<8|rgb[a];
      for(let y=y0;y<y1;y++){
        const yy=y+.5,dy=yy-ay,left=ax+dy*long,right=yy<by?ax+dy*first:bx+(yy-by)*second;
        const x0=Math.max(0,Math.ceil(Math.min(left,right)-.5));
        const x1=Math.min(width,Math.ceil(Math.max(left,right)-.5));
        let z=az+dy*dz+dx*(x0+.5-left);
        for(let k=y*width+x0,end=y*width+x1;k<end;k++,z+=dx){
          if(z<=depth[k])continue;
          depth[k]=z;pick[k]=id;rgba[k]=color;
        }
      }
    }
  },
  // Affine gradients of reciprocal depth and UV/depth give perspective-
  // correct texture coordinates with just one division per visible pixel.
  terrain(d,id,data,width,height,depth,pick){
    const {screen:p,rgb,index,uv,texture:{pixels,size}}=d;
    const m=size-1;
    for(let j=0;j<index.length;j+=3){
      let a=3*index[j],b=3*index[j+1],c=3*index[j+2];
      if(!p[a+2]||!p[b+2]||!p[c+2])continue;
      if(p[a+1]>p[b+1]){const tmp=a;a=b;b=tmp}
      if(p[b+1]>p[c+1]){const tmp=c;c=b;b=tmp}
      if(p[a+1]>p[b+1]){const tmp=a;a=b;b=tmp}
      const ax=p[a],ay=p[a+1],bx=p[b],by=p[b+1],cx=p[c],cy=p[c+1];
      if(ay>=height||cy<0||Math.max(ax,bx,cx)<0||Math.min(ax,bx,cx)>=width)continue;
      const y0=Math.max(0,Math.ceil(ay-.5)),y1=Math.min(height,Math.ceil(cy-.5));
      if(y0>=y1)continue;
      const invH=1/(cy-ay),long=(cx-ax)*invH,first=(bx-ax)/(by-ay||1),second=(cx-bx)/(cy-by||1);
      const az=p[a+2],bz=p[b+2],cz=p[c+2],dz=(cz-az)*invH;
      const w=bx-ax-long*(by-ay);
      if(Math.abs(w)<1e-8)continue;
      const dx=(bz-az-dz*(by-ay))/w;
      const A=a/3*2,B=b/3*2,C=c/3*2,ua=uv[A]*az*m,va=uv[A+1]*az*m;
      const uy=(uv[C]*cz*m-ua)*invH,vy=(uv[C+1]*cz*m-va)*invH;
      const ux=(uv[B]*bz*m-ua-uy*(by-ay))/w,vx=(uv[B+1]*bz*m-va-vy*(by-ay))/w;
      const r=rgb[a]/255,g=rgb[a+1]/255,blue=rgb[a+2]/255;
      const ry=(rgb[c]/255-r)*invH,gy=(rgb[c+1]/255-g)*invH,byGrad=(rgb[c+2]/255-blue)*invH;
      const rx=(rgb[b]/255-r-ry*(by-ay))/w,gx=(rgb[b+1]/255-g-gy*(by-ay))/w,bxGrad=(rgb[b+2]/255-blue-byGrad*(by-ay))/w;
      for(let y=y0;y<y1;y++){
        const yy=y+.5,dy=yy-ay,left=ax+dy*long,right=yy<by?ax+dy*first:bx+(yy-by)*second;
        const x0=Math.max(0,Math.ceil(Math.min(left,right)-.5));
        const x1=Math.min(width,Math.ceil(Math.max(left,right)-.5));
        const offset=x0+.5-left;
        let z=az+dy*dz+dx*offset,u=ua+uy*dy+ux*offset,v=va+vy*dy+vx*offset;
        let red=r+ry*dy+rx*offset,green=g+gy*dy+gx*offset,bl=blue+byGrad*dy+bxGrad*offset;
        for(let k=y*width+x0,end=y*width+x1;k<end;k++,z+=dx,u+=ux,v+=vx,red+=rx,green+=gx,bl+=bxGrad){
          if(z<=depth[k])continue;
          depth[k]=z;pick[k]=id;
          const inv=1/z;
          const addr=4*(((v*inv+.5)|0)*size+((u*inv+.5)|0));
          data[4*k]=red*pixels[addr];data[4*k+1]=green*pixels[addr+1];
          data[4*k+2]=bl*pixels[addr+2];data[4*k+3]=255;
        }
      }
    }
  },
  draw(d,id,data,width,height,depth,pick){
    const {screen:p,rgb,index}=d;
    for(let j=0;j<index.length;j+=3){
      const a=3*index[j],b=3*index[j+1],c=3*index[j+2];
      const az=p[a+2],bz=p[b+2],cz=p[c+2];
      if(!az||!bz||!cz)continue;
      const ax=p[a],ay=p[a+1],bx=p[b],by=p[b+1],cx=p[c],cy=p[c+1];
      const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
      if(det>=-1e-7)continue;
      const x0=Math.max(0,Math.ceil(Math.min(ax,bx,cx)-.5)),x1=Math.min(width-1,Math.floor(Math.max(ax,bx,cx)-.5));
      const y0=Math.max(0,Math.ceil(Math.min(ay,by,cy)-.5)),y1=Math.min(height-1,Math.floor(Math.max(ay,by,cy)-.5));
      if(x0>x1||y0>y1)continue;
      const du=(by-cy)/det,dv=(cy-ay)/det,uy=(cx-bx)/det,vy=(ax-cx)/det;
      const ux0=du*(x0+.5-cx),vx0=dv*(x0+.5-cx);
      for(let y=y0;y<=y1;y++){
        let u=ux0+uy*(y+.5-cy),v=vx0+vy*(y+.5-cy);
        for(let x=x0;x<=x1;x++,u+=du,v+=dv){
          const t=1-u-v;
          if(u<-.000001||v<-.000001||t<-.000001)continue;
          const z=u*az+v*bz+t*cz,idx=y*width+x;
          if(z<=depth[idx])continue;
          depth[idx]=z;pick[idx]=id;
          data[4*idx]=u*rgb[a]+v*rgb[b]+t*rgb[c];
          data[4*idx+1]=u*rgb[a+1]+v*rgb[b+1]+t*rgb[c+1];
          data[4*idx+2]=u*rgb[a+2]+v*rgb[b+2]+t*rgb[c+2];
          data[4*idx+3]=255;
        }
      }
    }
  }
};
