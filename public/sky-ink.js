// The character grid in the sky. This file decides how strongly each cell
// glows. The sky shader draws the characters from two tiny textures.
function SkyInk(sky) {
  'use strict';
  const coarse=matchMedia('(pointer: coarse)').matches;
  const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
  const ease=(lo,hi,v)=>{
    const t=clamp((v-lo)/(hi-lo),0,1);
    return t*t*(3-2*t);
  };
  const hash=(x,y,n)=>{
    const a=43758.5453*Math.sin(127.1*x+311.7*y+74.7*n);
    return a-Math.floor(a);
  };
  // 8x8 Bayer matrix. It decides in which order the dots of a trail appear.
  const bayer=Uint8Array.of(
     0,48,12,60, 3,51,15,63, 32,16,44,28,35,19,47,31,
     8,56, 4,52,11,59, 7,55, 40,24,36,20,43,27,39,23,
     2,50,14,62, 1,49,13,61, 34,18,46,30,33,17,45,29,
    10,58, 6,54, 9,57, 5,53, 42,26,38,22,41,25,37,21
  );
  // The character grid keeps the proportions of a 2560 x 1807 plate, and its
  // size follows the display in four steps.
  const PLATE_W=2560, PLATE_H=1807;
  function plateWidth() {
    const need=Math.max(innerWidth,innerHeight*3024/2134)*.98;
    return need<=1280 ? 1280 : need<=1440 ? 1440 : need<=1920 ? 1920 : 2560;
  }
  // Average colour per cell, read once from the drawn sky.
  function sampler(image,w,h,tile) {
    const sw=Math.ceil(w/tile), sh=Math.ceil(h/tile);
    const c=document.createElement('canvas');
    c.width=sw; c.height=sh;
    const pen=c.getContext('2d',{alpha:false,willReadFrequently:true});
    pen.drawImage(image,0,0,sw,sh);
    const data=pen.getImageData(0,0,sw,sh).data;
    return (x,y)=>{
      const k=4*(clamp(y/tile|0,0,sh-1)*sw+clamp(x/tile|0,0,sw-1));
      return [data[k],data[k+1],data[k+2]];
    };
  }

  let grid, flow, live, target, eased, previous=0, resting=true;

  function setScene(w,h,weather) {
    const zoom=Math.max(w/PLATE_W,h/PLATE_H);
    const pw=PLATE_W*zoom, ph=PLATE_H*zoom;
    const ox=(w-pw)/2, oy=(h-ph)/2;
    const tile=Math.max(2,18*zoom*PLATE_W/plateWidth());
    const left=((ox%tile+tile)%tile)-tile, top=((oy%tile+tile)%tile)-tile;
    const cutoff=Math.min(h*.60,oy+ph*.56);
    const cols=Math.ceil((w-left)/tile), rows=Math.ceil((h*.60-top)/tile);
    const count=cols*rows, palette=sampler(weather,w,h*.8,tile);
    const mask=new Float32Array(count), air=new Float32Array(count);
    const still=new Uint8Array(4*count), traits=new Array(count);
    for(let j=0,k=0;j<rows;j++) for(let i=0;i<cols;i++,k++) {
      const y=top+(j+.5)*tile, [r,g,b]=palette(left+(i+.5)*tile,y);
      const elevation=clamp((y-oy)/ph,0,1);
      const luma=(.2126*r+.7152*g+.0722*b)/255;
      const green=g>=r ? clamp((g-b)/60,0,1) : 0;
      const fade=ease(0,1,(.56-elevation)/(.56-(.45-.18)));
      let value=fade*clamp((luma-.12)/(.65-.12),0,1)*(1-green);
      if(green<.35 && fade>.12) value=Math.max(value,fade*(.65+.2*luma)*(1-green));
      mask[k]=value;
      traits[k]=[luma,green,elevation];
    }
    for(let j=0,k=0;j<rows;j++) for(let i=0;i<cols;i++,k++) {
      let sum=0, n=0;
      for(let y=Math.max(0,j-1);y<=Math.min(rows-1,j+1);y++) {
        for(let x=Math.max(0,i-1);x<=Math.min(cols-1,i+1);x++) { sum+=mask[y*cols+x]; n++; }
      }
      const a=air[k]=Math.min(sum/n,mask[k]+.08), [luma,green,elevation]=traits[k];
      let weight=a<.03 ? 0 : a**1.05*(.55+.45*(1-elevation));
      if(green<.45 && elevation<.6) weight=Math.max(weight,.62*(.6-elevation)/.6*(1-green));
      const rests=weight>.02 && hash(i,j,1)<.75*weight;
      // Still character for the canvas fallback, chance of a character here,
      // brightness, response to touch.
      if(rests) still[4*k]=clamp(Math.round(10*luma+4.4*(hash(i,j,2)-.5)),1,10);
      still[4*k+1]=weight>.02 ? 255*Math.min(1,.75*weight) : 0;
      still[4*k+2]=255*luma;
      still[4*k+3]=rests || hash(i,j,5)<=1.3*a**1.6 ? 255*Math.min(1,a**1.2) : 0;
    }
    grid={cols,rows,left,top,tile,air,cutoff};
    flow=SkyFlow(w,h,coarse,grid);
    live=new Uint8Array(4*count);
    target=new Float32Array(4*count);
    eased=new Float32Array(4*count);
    resting=true;
    previous=0;
    sky.setInk({...grid,still,live});
  }

  // Glow, dot, square and character of every cell follow the flow with a
  // short delay. Marks appear quickly and leave slowly.
  function step(now) {
    if(!flow) return false;
    const dt=previous ? Math.min(.05,Math.max(0,(now-previous)/1000)) : 0;
    previous=now;
    if(dt) flow.advance(dt);
    const active=flow.active();
    if(!active && resting) return false;
    const {cols,rows,left,top,tile,cutoff}=grid;
    target.fill(0);
    if(active) {
      const mark=flow.highlights();
      for(let j=0,k=0;j<rows;j++) {
        const y=top+(j+.5)*tile, open=y<cutoff;
        for(let i=0;i<cols;i++,k++) {
          target[4*k]=flow.heat[k];
          if(!open) continue;
          const {ink,light}=mark(left+(i+.5)*tile,y);
          if(ink<.01 && light<.02) continue;
          const threshold=(bayer[(i&7)*8+(j&7)]+.5)/64;
          target[4*k+1]=Math.max(ease(0,.22,.95*ink-threshold)*(.7+.3*ink),ease(0,.22,.5*light-threshold));
        }
      }
      for(const p of flow.drops) {
        const i=Math.floor((p.x-left)/tile), j=Math.floor((p.y-top)/tile);
        if(i<0 || j<0 || i>=cols || j>=rows || p.y>=cutoff) continue;
        const t=p.age/p.life, a=(1-t)*(t<.1 ? t/.1 : 1), k=4*(j*cols+i)+(p.code ? 3 : 2);
        if(a>target[k]) target[k]=a;
      }
    }
    const rise=-Math.expm1(-dt/.06), fall=-Math.expm1(-dt/.18);
    resting=true;
    for(let k=0;k<eased.length;k++) {
      const goal=target[k];
      let v=eased[k];
      if(!v && !goal) continue;
      v+=(goal-v)*(goal>v ? rise : fall);
      if(v<.004 && !goal) v=0;
      else resting=false;
      eased[k]=v;
      live[k]=255*v;
    }
    sky.touch(flow.time);
    return true;
  }
  function reset() {
    if(!flow) return;
    flow.reset();
    eased.fill(0);
    live.fill(0);
    resting=true;
    previous=0;
    sky.touch(0);
  }
  return {setScene,step,reset,get input(){return flow;}};
}
