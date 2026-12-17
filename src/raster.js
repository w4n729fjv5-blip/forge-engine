'use strict';

// Shared reciprocal-depth rasterizer for animated and static scene geometry.
const Raster={
  draw(d,id,data,width,height,depth,pick,doubleSided=false){
    const {screen:p,rgb,index}=d;
    for(let j=0;j<index.length;j+=3){
      const a=3*index[j],b=3*index[j+1],c=3*index[j+2];
      const az=p[a+2],bz=p[b+2],cz=p[c+2];
      if(!az||!bz||!cz)continue;
      const ax=p[a],ay=p[a+1],bx=p[b],by=p[b+1],cx=p[c],cy=p[c+1];
      const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
      if(doubleSided?Math.abs(det)<1e-7:det>=-1e-7)continue;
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
          if(d.texture){
            const tex=d.texture,uv=d.uv,m=tex.size-1;
            const su=u*az/z,sv=v*bz/z,sw=1-su-sv;
            const px=Math.max(0,Math.min(m,Math.round((uv[2*a/3]*su+uv[2*b/3]*sv+uv[2*c/3]*sw)*m)));
            const py=Math.max(0,Math.min(m,Math.round((uv[2*a/3+1]*su+uv[2*b/3+1]*sv+uv[2*c/3+1]*sw)*m)));
            const off=4*(py*tex.size+px);
            data[4*idx]*=tex.pixels[off]/255;
            data[4*idx+1]*=tex.pixels[off+1]/255;
            data[4*idx+2]*=tex.pixels[off+2]/255;
          }
          data[4*idx+3]=255;
        }
      }
    }
  }
};
