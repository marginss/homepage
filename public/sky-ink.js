// Bayer-quantized sky glyph grid and particle layer.
function SkyInk(surface) {
  'use strict';
  const coarse=matchMedia('(pointer: coarse)').matches;
  const ctx=surface.getContext('2d');
  const alphabet=[
    [],[0,0,0,0,0,4,0],[0,4,0,0,4,0,0],[0,4,4,31,4,4,0],
    [0,21,14,31,14,21,0],[0,0,17,10,4,10,17],[10,10,31,10,31,10,10],
    [17,17,10,4,10,17,17],[14,17,19,21,25,17,14],
    [14,17,23,21,23,16,15],[4,12,4,4,4,4,14]
  ];
  const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
  const hash=(x,y,n)=>{
    const a=43758.5453*Math.sin(127.1*x+311.7*y+74.7*n);
    return a-Math.floor(a);
  };
  function canvas(w,h,options) {
    const c=document.createElement('canvas');
    c.width=w;
    c.height=h;
    return c.getContext('2d',options);
  }

  // The character grid keeps the proportions of a 2560 x 1807 plate, and its
  // size follows the display in four steps.
  const PLATE_W=2560, PLATE_H=1807;
  function plateWidth() {
    const need=Math.max(innerWidth,innerHeight*3024/2134)*.98;
    return need<=1280 ? 1280 : need<=1440 ? 1440 : need<=1920 ? 1920 : 2560;
  }

  // 8x8 Bayer matrices (transposed for motion highlights).
  const bayer=Uint8Array.of(
     0,48,12,60, 3,51,15,63, 32,16,44,28,35,19,47,31,
     8,56, 4,52,11,59, 7,55, 40,24,36,20,43,27,39,23,
     2,50,14,62, 1,49,13,61, 34,18,46,30,33,17,45,29,
    10,58, 6,54, 9,57, 5,53, 42,26,38,22,41,25,37,21
  );
  // Read a small copy of the live sky. The canvas is reused between reads.
  let small;
  function sampler(image,w,h) {
    const sw=Math.ceil(w/6), sh=Math.ceil(h/6);
    if(!small || small.canvas.width!==sw || small.canvas.height!==sh) {
      small=canvas(sw,sh,{alpha:false,willReadFrequently:true});
    }
    small.drawImage(image,0,0,sw,sh);
    const data=small.getImageData(0,0,sw,sh).data;
    return (x,y)=>{
      const k=4*(clamp(y/6|0,0,sh-1)*sw+clamp(x/6|0,0,sw-1));
      return [data[k],data[k+1],data[k+2]];
    };
  }
  function wash(rgb,amount,saturation=1.35) {
    const gray=(rgb[0]+rgb[1]+rgb[2])/3;
    return rgb.map(c=>{
      const v=gray+saturation*(c-gray);
      return clamp((v+(255-v)*amount)|0,0,255);
    });
  }
  // Marks on a cloud are neutral: white over its shaded parts and grey over
  // its lit parts. Marks on open sky keep a lighter version of the blue.
  function mark(rgb,amount,saturation) {
    const spread=Math.max(...rgb)-Math.min(...rgb);
    const cloud=clamp((132-spread)/34,0,1);
    const sky=wash(rgb,amount,saturation);
    if(!cloud) return sky;
    const luma=.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
    const lit=clamp((luma-206)/24,0,1);
    return sky.map((c,i)=>Math.round(c+(255-[62,55,42][i]*lit-c)*cloud));
  }
  function ink([r,g,b]) {
    return 'rgba('+r+','+g+','+b+',';
  }
  function tint([r,g,b]) {
    return 'rgba('+((.35*r+.65*228)|0)+','+((.35*g+.65*246)|0)+','+((.35*b+.65*255)|0)+',';
  }
  function glyph(pen,code,x,y,paint) {
    const shape=alphabet[code], pitch=tile/(tile>=20 ? 8 : 9);
    const x0=x+(tile-5*pitch)/2, y0=y+(tile-7*pitch)/2;
    pen.fillStyle=paint;
    for(let j=0;j<7;j++) if(shape[j]) for(let i=0;i<5;i++) {
      if(shape[j]&(16>>i)) pen.fillRect(x0+i*pitch,y0+j*pitch,pitch+.02,pitch+.02);
    }
  }

  let tile,left,top,cols,rows,scale,cutoff,flow,palette,base,rest,fx;
  let previous=0, cursor=0, painted=false, sky, sampled=0;
  const cells=[], ambient=[], blocks=new Map();

  function buildGrid(w,h,weather) {
    const zoom=Math.max(w/PLATE_W,h/PLATE_H);
    const pw=PLATE_W*zoom, ph=PLATE_H*zoom;
    const ox=(w-pw)/2, oy=(h-ph)/2;
    tile=Math.max(2,18*zoom*PLATE_W/plateWidth());
    left=((ox%tile+tile)%tile)-tile;
    top=((oy%tile+tile)%tile)-tile;
    cols=Math.ceil((w-left)/tile);
    rows=Math.ceil((h-top)/tile);
    cutoff=Math.min(h*.60,oy+ph*.56);
    palette=sampler(weather,w,h*.8);
    const mask=new Float32Array(cols*rows), air=new Float32Array(cols*rows);
    cells.length=ambient.length=0;
    for(let j=0,k=0;j<rows;j++) for(let i=0;i<cols;i++,k++) {
      const x=left+i*tile, y=top+j*tile;
      const rgb=palette(left+(i+.5)*tile,top+(j+.5)*tile);
      const [r,g,b]=rgb;
      const elevation=clamp((top+(j+.5)*tile-oy)/ph,0,1);
      const luma=(.2126*r+.7152*g+.0722*b)/255;
      const green=g>=r ? clamp((g-b)/60,0,1) : 0;
      const f=clamp((.56-elevation)/(.56-(.45-.18)),0,1);
      const fade=f*f*(3-2*f);
      let value=fade*clamp((luma-.12)/(.65-.12),0,1)*(1-green);
      if(green<.35 && fade>.12) value=Math.max(value,fade*(.65+.2*luma)*(1-green));
      mask[k]=value;
      cells.push({x,y,i,j,k,luma,green,elevation,rgb,code:0});
    }
    // 3x3 dilation mask around active sky cells.
    for(const c of cells) {
      const {i,j,k,luma,green,elevation}=c;
      let sum=0, n=0;
      for(let y=j-1;y<=j+1;y++) for(let x=i-1;x<=i+1;x++) {
        if(x>=0 && y>=0 && x<cols && y<rows) { sum+=mask[y*cols+x]; n++; }
      }
      air[k]=Math.min(sum/n,mask[k]+.08);
      const a=air[k];
      c.response=a**1.2;
      c.chance=1.3*a**1.6;
      let weight=a<.03 ? 0 : a**1.05*(.55+.45*(1-elevation));
      if(green<.45 && elevation<.6) weight=Math.max(weight,.62*(.6-elevation)/.6*(1-green));
      if(weight<=.02 || hash(i,j,1)>=.75*weight) continue;
      c.code=clamp(Math.round(10*luma+4.4*(hash(i,j,2)-.5)),1,10);
      c.phase=Math.fround(hash(k,7,1));
      c.period=8+8*hash(k,3,9);
      c.tint=tint(c.rgb);
      ambient.push(c);
    }
    flow=SkyFlow(w,h,coarse,{cols,rows,left,top,tile,air,cutoff});
  }

  function paintAmbient(time,initial=false) {
    const count=initial ? ambient.length : Math.ceil(ambient.length/(coarse?15:7.5));
    let changed=false;
    for(let i=0;i<count;i++) {
      const c=ambient[cursor++%ambient.length];
      const phase=time/c.period+c.phase;
      const cycle=Math.floor(phase+.25);
      const light=1.15*Math.fround(.72)*(.75+.25*Math.sin(6.2832*phase));
      const alpha=initial ? light : Math.round(light*40)/40;
      if(c.cycle===cycle && c.alpha===alpha) continue;
      c.cycle=cycle; c.alpha=alpha;
      const code=clamp(c.code+Math.round(4*(hash(c.k,cycle,4)-.5)),1,10);
      const extent=Math.ceil(tile)+1;
      rest.clearRect(Math.floor(c.x),Math.floor(c.y),extent,extent);
      glyph(rest,code,c.x,c.y,c.tint+alpha.toFixed(3)+')');
      changed=true;
    }
    if(changed) {
      base.clearRect(0,0,base.canvas.width,base.canvas.height);
      base.drawImage(rest.canvas,0,0,base.canvas.width,base.canvas.height);
    }
    return changed;
  }

  function paintScramble() {
    const beat=Math.floor(20*flow.time);
    for(const c of cells) {
      const strength=flow.heat[c.k];
      if(strength<.02) continue;
      const x=Math.round(c.x), y=Math.round(c.y);
      const w=Math.round(left+(c.i+1)*tile)-x, h=Math.round(top+(c.j+1)*tile)-y;
      ctx.clearRect(x,y,w,h);
      if(!c.code && hash(c.i,c.j,5)>c.chance) continue;
      const code=c.code && hash(c.i,c.j,beat)>1.25*strength
        ? c.code : 1+Math.floor(10*hash(c.i+1.37*beat,c.j,3));
      const alpha=Math.min(1,(.7+.3*strength)*c.response);
      glyph(ctx,code,x,y,ink(mark(palette(x+w/2,y+h/2),.72))+alpha+')');
    }
  }

  function paintParticles() {
    const highlights=flow.highlights();
    const side=Math.max(3,Math.round(.3*tile));
    fx.clearRect(0,0,surface.width/scale,surface.height/scale);
    for(let j=0;j<rows && top+(j+.5)*tile<cutoff;j++) for(let i=0;i<cols;i++) {
      const x=left+(i+.5)*tile, y=top+(j+.5)*tile;
      const {ink,light}=highlights(x,y);
      const threshold=(bayer[(i&7)*8+(j&7)]+.5)/64;
      let alpha, lift;
      if(light>ink && threshold<.5*light) {
        alpha=light>=.5 ? .62 : .44;
        lift=light>=.5 ? .18 : .13;
      } else if(threshold<.95*ink) {
        alpha=ink>=.5 ? .5 : .36;
        lift=ink>=.5 ? .11 : .07;
      } else continue;
      fx.fillStyle='rgba('+mark(palette(x,y),lift,1.18)+','+alpha+')';
      fx.fillRect(Math.round(x-side/2),Math.round(y-side/2),side,side);
    }

    // Quarter of the particles are characters. All other particles share one
    // colour tile per location, with the strongest opacity winning each frame.
    blocks.clear();
    for(const p of flow.drops) {
      const t=p.age/p.life, a=(1-t)*(t<.1 ? t/.1 : 1);
      const i=Math.floor((p.x-left)/tile), j=Math.floor((p.y-top)/tile);
      if(p.code) {
        const x=Math.round(left+i*tile), y=Math.round(top+j*tile);
        const color=mark(palette(x+tile/2,y+tile/2),.76);
        glyph(fx,p.code,x,y,ink(color)+(.85*a).toFixed(3)+')');
      } else {
        const index=(j+64)*8192+(i+64);
        if(!blocks.has(index) || blocks.get(index)<a) blocks.set(index,a);
      }
    }
    for(const [index,a] of blocks) {
      const i=index%8192-64, j=Math.floor(index/8192)-64;
      const x=Math.round(left+i*tile), y=Math.round(top+j*tile);
      const w=Math.round(left+(i+1)*tile)-x, h=Math.round(top+(j+1)*tile)-y;
      const color=mark(palette(x+w/2,y+h/2),.18);
      fx.fillStyle='rgba('+color+','+(.55*a).toFixed(3)+')';
      fx.fillRect(x,y,w,h);
    }
    ctx.save();
    ctx.resetTransform();
    ctx.beginPath();
    ctx.rect(0,0,surface.width,cutoff*scale);
    ctx.clip();
    if(!coarse) ctx.filter='blur('+(.35*scale)+'px)';
    ctx.drawImage(fx.canvas,0,0);
    ctx.restore();
  }

  function paint(active) {
    ctx.clearRect(0,0,surface.width/scale,surface.height/scale);
    ctx.drawImage(base.canvas,0,0);
    if(active) {
      paintScramble();
      paintParticles();
    }
    painted=active;
  }
  let budget=6500000, least=1;
  function setQuality(pixels,floor) { budget=pixels; least=floor; }
  function setScene(w,h,weather) {
    sky={w,h,weather};
    buildGrid(w,h,weather);
    scale=Math.min(coarse ? (Math.min(w,h)<500 ? 1.25 : 1.5) : 2,devicePixelRatio || 1,Math.max(least,Math.sqrt(budget/(w*h))));
    const height=Math.ceil(h*.60);
    surface.width=Math.round(w*scale);
    surface.height=Math.round(height*scale);
    surface.style.height=height+'px';
    ctx.setTransform(scale,0,0,scale,0,0);
    ctx.imageSmoothingEnabled=scale<1.75;
    rest=canvas(w*2,height*2);
    rest.scale(2,2);
    base=canvas(w,height);
    base.imageSmoothingQuality='medium';
    fx=canvas(surface.width,surface.height);
    fx.scale(scale,scale);
    cursor=previous=0;
    paintAmbient(0,true);
    paint(false);
  }
  function draw(now,time,ambientFrame,skyFrame) {
    if(!flow) return;
    const dt=previous ? Math.min(.05,Math.max(0,(now-previous)/1000)) : 0;
    previous=now;
    if(dt) flow.advance(dt);
    const active=flow.active();
    // The clouds drift, so refresh their colours while a trail is visible.
    // The sky was drawn earlier in this frame and can still be read.
    if(active && skyFrame && now-sampled>200) {
      palette=sampler(sky.weather,sky.w,sky.h*.8);
      sampled=now;
    }
    if((ambientFrame && paintAmbient(time)) || active || painted) paint(active);
  }
  function reset() {
    if(!flow) return;
    flow.reset();
    previous=0;
    if(painted) paint(false);
  }
  return {setScene,setQuality,draw,reset,get input(){return flow;}};
}
