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
  // Neighbouring dots in a row are drawn as one stroke.
  const strokes=alphabet.map(shape=>{
    const list=[];
    shape.forEach((bits,j)=>{
      for(let i=0;i<5;i++) if(bits&(16>>i)) {
        const start=i;
        while(i<4 && bits&(16>>(i+1))) i++;
        list.push([start,j,i-start+1]);
      }
    });
    return list;
  });
  const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
  const ease=(lo,hi,v)=>{
    const t=clamp((v-lo)/(hi-lo),0,1);
    return t*t*(3-2*t);
  };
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
    const sw=Math.ceil(w/12), sh=Math.ceil(h/12);
    if(!small || small.canvas.width!==sw || small.canvas.height!==sh) {
      small=canvas(sw,sh,{alpha:false,willReadFrequently:true});
    }
    small.drawImage(image,0,0,sw,sh);
    const data=small.getImageData(0,0,sw,sh).data;
    return (x,y)=>{
      const k=4*(clamp(y/12|0,0,sh-1)*sw+clamp(x/12|0,0,sw-1));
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
  function tint([r,g,b]) {
    return 'rgba('+((.35*r+.65*228)|0)+','+((.35*g+.65*246)|0)+','+((.35*b+.65*255)|0)+',';
  }
  function glyph(pen,code,x,y,paint) {
    const pitch=tile/(tile>=20 ? 8 : 9);
    const x0=x+(tile-5*pitch)/2, y0=y+(tile-7*pitch)/2;
    pen.fillStyle=paint;
    for(const [i,j,run] of strokes[code]) pen.fillRect(x0+i*pitch,y0+j*pitch,run*pitch+.02,pitch+.02);
  }

  let tile,left,top,cols,rows,scale,cutoff,flow,palette,base,rest,fx;
  let previous=0, cursor=0, painted=false, sky, sampled=0, settling=false, box=null;
  const cells=[], ambient=[], tiles=new Map();
  // Move a value toward its target. Marks appear quickly and leave slowly.
  const follow=(v,target,dt,rise,fall)=>v+(target-v)*-Math.expm1(-dt/(target>v ? rise : fall));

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
      cells.push({x,y,i,j,k,luma,green,elevation,rgb,code:0,alpha:0,shown:0,glow:0});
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

  // Resting characters breathe slowly. One fades out before it changes, so a
  // new character never pops in. Those few are redrawn on every step.
  function paintAmbient(time,initial=false) {
    const count=initial ? ambient.length : Math.ceil(ambient.length/(coarse?15:7.5));
    const extent=Math.ceil(tile)+1;
    let changed=false;
    for(let i=0;i<ambient.length;i++) {
      const c=ambient[i];
      const phase=time/c.period+c.phase, turn=phase+.25, cycle=Math.floor(turn);
      const away=Math.min(turn-cycle,cycle+1-turn)*c.period;
      const turning=away<.7;
      if(!turning && (i-cursor+ambient.length)%ambient.length>=count) continue;
      const alpha=.828*(.75+.25*Math.sin(6.2832*phase))*ease(0,.7,away);
      if(c.cycle===cycle && Math.abs(c.alpha-alpha)<.008) continue;
      c.cycle=cycle; c.alpha=alpha;
      c.shown=clamp(c.code+Math.round(4*(hash(c.k,cycle,4)-.5)),1,10);
      rest.clearRect(Math.floor(c.x),Math.floor(c.y),extent,extent);
      if(alpha>.01) glyph(rest,c.shown,c.x,c.y,c.tint+alpha.toFixed(3)+')');
      changed=true;
    }
    cursor=(cursor+count)%Math.max(1,ambient.length);
    if(changed) {
      base.clearRect(0,0,base.canvas.width,base.canvas.height);
      base.drawImage(rest.canvas,0,0,base.canvas.width,base.canvas.height);
    }
    return changed;
  }

  // Colours only change when the sky is sampled again, so keep them per cell.
  function colours(cell,x,y) {
    if(cell.stamp!==sampled) {
      const rgb=palette(x,y);
      cell.stamp=sampled;
      cell.letterInk='rgb('+mark(rgb,.74)+')';
      cell.blockInk='rgb('+mark(rgb,.18)+')';
      cell.dotInk='rgb('+mark(rgb,.12,1.18)+')';
    }
    return cell;
  }

  // Under the pointer every cell runs through characters on its own beat and
  // each one melts into the next. The resting character returns the same way.
  function paintScramble(dt) {
    for(const c of cells) {
      const heat=flow.heat[c.k];
      if(!heat && !c.glow) continue;
      c.glow=follow(c.glow,heat,dt,.07,.16);
      if(c.glow<.012 && !heat) { c.glow=0; continue; }
      settling=true;
      if(!c.code && hash(c.i,c.j,5)>c.chance) continue;
      const x=Math.round(c.x), y=Math.round(c.y);
      const w=Math.round(left+(c.i+1)*tile)-x, h=Math.round(top+(c.j+1)*tile)-y;
      const mix=ease(.02,.55,c.glow);
      ctx.clearRect(x,y,w,h);
      if(c.shown && mix<1) {
        ctx.globalAlpha=c.alpha*(1-mix);
        glyph(ctx,c.shown,c.x,c.y,c.tint+'1)');
      }
      const beat=flow.time*6.5+hash(c.k,2,6), n=Math.floor(beat), fade=ease(.45,1,beat-n);
      const alpha=mix*Math.min(1,(.7+.3*c.glow)*c.response);
      const paint=colours(c,x+w/2,y+h/2).letterInk;
      const code=m=>1+Math.floor(10*hash(c.i+1.37*m,c.j,3));
      ctx.globalAlpha=alpha*(1-fade);
      if(fade<1) glyph(ctx,code(n),x,y,paint);
      ctx.globalAlpha=alpha*fade;
      if(fade>0) glyph(ctx,code(n+1),x,y,paint);
    }
    ctx.globalAlpha=1;
  }

  function paintParticles(dt) {
    const highlights=flow.highlights();
    const side=Math.max(3,.3*tile);
    // Clear and blur only the part of the sky that holds the trail.
    if(box) fx.clearRect(box[0],box[1],box[2]-box[0],box[3]-box[1]);
    box=null;
    const cover=(x,y,w,h)=>{
      if(!box) box=[x,y,x+w,y+h];
      else {
        box[0]=Math.min(box[0],x); box[1]=Math.min(box[1],y);
        box[2]=Math.max(box[2],x+w); box[3]=Math.max(box[3],y+h);
      }
    };
    for(let j=0;j<rows && top+(j+.5)*tile<cutoff;j++) for(let i=0;i<cols;i++) {
      const x=left+(i+.5)*tile, y=top+(j+.5)*tile;
      const {ink,light}=highlights(x,y);
      if(ink<.01 && light<.02) continue;
      // The ordered threshold decides when a dot starts to grow.
      const threshold=(bayer[(i&7)*8+(j&7)]+.5)/64;
      const wake=ease(0,.22,.95*ink-threshold), flash=ease(0,.22,.5*light-threshold);
      const grow=Math.max(wake,flash);
      if(grow<.02) continue;
      const alpha=Math.max(wake*(.34+.18*ink),flash*(.42+.22*light));
      const size=side*(.45+.55*grow);
      fx.globalAlpha=alpha;
      fx.fillStyle=colours(cells[j*cols+i],x,y).dotInk;
      fx.fillRect(x-size/2,y-size/2,size,size);
      cover(x-side,y-side,2*side,2*side);
    }

    // Particles light up the cell they cross. A quarter of them carry a
    // character. Cells follow with a delay, so a particle glides across the
    // grid instead of jumping from one cell to the next.
    for(const cell of tiles.values()) cell.block=cell.letter=0;
    for(const p of flow.drops) {
      const t=p.age/p.life, a=(1-t)*(t<.1 ? t/.1 : 1);
      const i=Math.floor((p.x-left)/tile), j=Math.floor((p.y-top)/tile);
      const index=(j+64)*8192+(i+64);
      let cell=tiles.get(index);
      if(!cell) tiles.set(index,cell={i,j,block:0,letter:0,code:0,b:0,l:0});
      if(!p.code) cell.block=Math.max(cell.block,a);
      else if(a>cell.letter) {
        cell.letter=a;
        if(cell.l<.05) cell.code=p.code;
      }
    }
    for(const [index,cell] of tiles) {
      cell.b=follow(cell.b,cell.block,dt,.06,.2);
      cell.l=follow(cell.l,cell.letter,dt,.06,.2);
      if(!cell.block && !cell.letter && cell.b<.012 && cell.l<.012) { tiles.delete(index); continue; }
      settling=true;
      const x=Math.round(left+cell.i*tile), y=Math.round(top+cell.j*tile);
      const w=Math.round(left+(cell.i+1)*tile)-x, h=Math.round(top+(cell.j+1)*tile)-y;
      colours(cell,x+w/2,y+h/2);
      cover(x-1,y-1,w+2,h+2);
      if(cell.b>.01) {
        fx.globalAlpha=.55*cell.b;
        fx.fillStyle=cell.blockInk;
        fx.fillRect(x,y,w,h);
      }
      if(cell.l>.01 && cell.code) {
        fx.globalAlpha=.85*cell.l;
        glyph(fx,cell.code,x,y,cell.letterInk);
      }
    }
    fx.globalAlpha=1;
    if(!box) return;
    box=[Math.max(0,Math.floor(box[0])-2),Math.max(0,Math.floor(box[1])-2),Math.ceil(box[2])+2,Math.ceil(box[3])+2];
    const px=Math.round(box[0]*scale), py=Math.round(box[1]*scale);
    const pw=Math.min(surface.width,Math.ceil(box[2]*scale))-px, ph=Math.min(surface.height,Math.ceil(box[3]*scale))-py;
    if(pw<1 || ph<1) return;
    ctx.save();
    ctx.resetTransform();
    ctx.beginPath();
    ctx.rect(0,0,surface.width,cutoff*scale);
    ctx.clip();
    if(!coarse) ctx.filter='blur('+(.35*scale)+'px)';
    ctx.drawImage(fx.canvas,px,py,pw,ph,px,py,pw,ph);
    ctx.restore();
  }

  function paint(active,dt=0) {
    ctx.clearRect(0,0,surface.width/scale,surface.height/scale);
    ctx.drawImage(base.canvas,0,0);
    settling=false;
    if(active) {
      paintScramble(dt);
      paintParticles(dt);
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
    box=null;
    cursor=previous=0;
    tiles.clear();
    paintAmbient(0,true);
    paint(false);
  }
  function draw(now,time,ambientFrame,skyFrame) {
    if(!flow) return;
    const dt=previous ? Math.min(.05,Math.max(0,(now-previous)/1000)) : 0;
    previous=now;
    if(dt) flow.advance(dt);
    const active=flow.active() || settling;
    // The clouds drift, so refresh their colours while a trail is visible.
    // The sky was drawn earlier in this frame and can still be read.
    if(active && skyFrame && now-sampled>200) {
      palette=sampler(sky.weather,sky.w,sky.h*.8);
      sampled=now;
    }
    if((ambientFrame && paintAmbient(time)) || active || painted) paint(active,dt);
  }
  function reset() {
    if(!flow) return;
    flow.reset();
    tiles.clear();
    for(const c of cells) c.glow=0;
    previous=0;
    if(painted) paint(false);
  }
  return {setScene,setQuality,draw,reset,get input(){return flow;}};
}
