(() => {
  'use strict';
  const world = document.querySelector('.hero');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  // Read the preference on change. Polling .matches in the animation
  // callback can stop a frame before Chromium delivers its reset event.
  let reduced=reduce.matches;
  const brushConfig = {
    radius: .11, minRadius: 56, maxRadius: 145,
    frequency: 1.28, damping: .47, spread: 1.48, tipDelay: .08,
    part: .27
  };

  let landscape, brush, area, pointer=null, contact=null;
  let gust=null;
  let tick=0, time=0, previous=0, due=0, raf=0, pixelRatio=0;
  const strokes=[];
  const weather=world.querySelector('.weather');
  const ink=SkyInk(world.querySelector('.symbols'));
  const field=MeadowField(world.querySelector('.field'));
  const sky=MeadowSky(weather,world.querySelector('.ridges'));
  const assets=Promise.all([MeadowLand.load(field.gpu),sky.load()]);
  // From full detail to the lightest meadow that still looks closed:
  // share of the blades, grass samples, lowest sampling ratio, sky samples.
  const LEVELS=[[1,2900000,1,5200000],[.7,2000000,1,3000000],[.5,1400000,.75,2000000],[.35,900000,.5,1400000]];
  let level=field.modest ? 1 : 0;
  function apply() {
    const [blades,grass,least,clouds]=LEVELS[level];
    field.setQuality?.(blades,grass,least);
    sky.setQuality(clouds,least);
    ink.setQuality(clouds,least);
  }
  apply();
  // Step down when frames keep arriving late. Never step up again, so the
  // picture cannot flicker between two levels.
  let last=0, watched=0, late=0, span=0;
  function watch(now) {
    const gap=now-last;
    last=now;
    if (gap>250) { watched=late=span=0; return; }
    watched++;
    if (gap>22) late++;
    span+=gap;
    if (span<1200) return;
    if (late>watched*.3 && level<LEVELS.length-1) {
      level++;
      apply();
      const {w,h}=landscape;
      sky.setScene(w,h);
      sky.draw(time);
      if (ink.input) ink.setScene(w,h,weather);
      last=0;
    }
    watched=late=span=0;
  }
  function size() {
    area=world.getBoundingClientRect();
    const w=Math.round(area.width), h=Math.round(area.height);
    if (!w || !h) return;
    if (landscape && landscape.w===w && landscape.h===h && pixelRatio===devicePixelRatio) return;
    pixelRatio=devicePixelRatio;
    brush=new GrassBrush(w,h,brushConfig);
    strokes.length=0;
    pointer=contact=gust=null;
    landscape=MeadowLand.create(w,h);
    world.style.setProperty('--baseline',landscape.baseline*100+'%');
    sky.setScene(w,h);
    field.setScene(landscape,brush);
    sky.draw(time);
    if (ink.input) ink.setScene(w,h,weather);
    field.draw(time,true);
  }
  // Opening or closing the projects sends one breath of wind over the hill.
  function blow(now) {
    const k=Math.min(1,(now-gust.start)/460), {w,h}=landscape;
    const x=(gust.reverse ? 1.1-1.2*k : 1.2*k-.1)*w, dx=x-gust.x;
    if (dx) for (const y of [.80,.93]) {
      strokes.push({x:gust.x,y:y*h,dx,dy:0,power:.72,dt:.016});
      field.shed?.(x,y*h,dx,0,.95);
    }
    gust=k<1 ? {...gust,x} : null;
  }
  for (const type of ['open','close']) {
    document.querySelector('#projects').addEventListener('projects-'+type,()=>{
      if (!landscape || reduced) return;
      const reverse=type==='close';
      gust={start:performance.now(),reverse,x:(reverse ? 1.1 : -.1)*landscape.w};
    });
  }
  // The sky and ambient wind share one deadline. Contact gets a simulation
  // step on every refresh, without changing the slower sky cadence.
  const interval=1000/30;
  function frame(now) {
    raf=0;
    if (reduced || document.hidden) return;
    watch(now);
    const ambient=now+.6>=due;
    let fresh=false;
    if (gust) blow(now);
    if (ambient || brush.active || strokes.length) {
      const dt=Math.min(.083,Math.max(0,(now-previous)/1000));
      previous=now;
      time+=dt;
      brush.advance(dt,strokes);
      if (ambient) {
        due+=interval;
        if (due<=now) due=now+interval;
        // The clouds crawl, so every second step is enough for them.
        fresh=tick++%2===0;
        if (fresh) sky.draw(time);
      }
      field.draw(time);
    }
    ink.draw(now,time,ambient,fresh);
    raf=requestAnimationFrame(frame);
  }
  function playback(event) {
    cancelAnimationFrame(raf);
    pointer=contact=null;
    strokes.length=0;
    if (!landscape) return;
    if (brush.active) brush.reset();
    if (event) ink.reset();
    if (document.hidden) return;
    if (reduced) {
      if (event) field.draw(time,true);
    } else {
      previous=performance.now();
      due=previous+interval;
      raf=requestAnimationFrame(frame);
    }
  }

  // How hard the pointer is really moving, from 0 to 1. Single events are
  // noisy: one pixel can arrive within a millisecond. Low-passed speed
  // ignores such twitches, and acceleration gives a sudden flick its punch.
  const motion={speed:0,push:0};
  function effort(distance,seconds) {
    const before=motion.speed;
    motion.speed+=(distance/seconds-before)*-Math.expm1(-seconds/.07);
    const gain=Math.max(0,motion.speed-before)/seconds;
    motion.push+=(gain-motion.push)*-Math.expm1(-seconds/.05);
    return -Math.expm1(-((motion.speed/900)**1.45+motion.push/26000*Math.min(1,motion.speed/300)));
  }
  function sample(event) {
    const x=event.clientX-area.left, y=event.clientY-area.top;
    const t=event.timeStamp;
    const from=pointer?.id===event.pointerId ? pointer : null;
    const elapsed=from ? t-from.t : 0;
    if (!from) motion.speed=motion.push=0;
    const power=from ? effort(Math.hypot(x-from.x,y-from.y),Math.max(.001,elapsed*.001)) : 0;
    if (from && Math.max(from.y,y)>area.height*.54) {
      const dx=x-from.x, dy=y-from.y;
      if (dx*dx+dy*dy>.001 && (elapsed<160 || Math.hypot(dx,dy)<brush.radius)) {
        strokes.push({x:from.x,y:from.y,dx,dy,power,dt:Math.min(.055,Math.max(.001,elapsed*.001))});
        if (power>.5) field.shed?.(x,y,dx,dy,power);
      }
    }
    pointer={x,y,t,id:event.pointerId};
  }
  function stroke(event) {
    if (!landscape || reduced || !event.isPrimary) return;
    if (contact!==null ? contact!==event.pointerId : event.pointerType==='touch') return;
    // The sky emits once per event. Sub-frame samples shape the grass brush.
    const x=(event.clientX-area.left)*landscape.w/area.width;
    const y=(event.clientY-area.top)*landscape.h/area.height;
    if (event.type==='pointerdown') ink.input?.press(x,y,performance.now());
    else ink.input?.move(x,y,performance.now());
    const samples=event.getCoalescedEvents?.();
    if (samples?.length) for (const point of samples) sample(point);
    else sample(event);
  }
  world.addEventListener('pointermove',stroke);
  world.addEventListener('pointerdown',event=>{
    if (!landscape || reduced) return;
    if (!event.isPrimary || contact!==null) {
      if (event.pointerType==='touch') {
        ink.input?.release(false);
        ink.input?.leave();
        pointer=contact=null;
      }
      return;
    }
    pointer=null;
    contact=event.pointerId;
    world.setPointerCapture(contact);
    stroke(event);
  });
  // Mouse hover continues after a click. End it when crossing into Projects
  // even when pointerup has already ended the captured brush stroke.
  world.addEventListener('pointerleave',event=>{
    if (!event.isPrimary || contact!==null) return;
    ink.input?.leave();
    pointer=null;
  });
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    world.addEventListener(type,event=>{
      if (event.pointerId!==contact) return;
      ink.input?.release(type==='pointerup');
      if (type!=='pointerup' || event.pointerType!=='mouse') ink.input?.leave();
      pointer=contact=null;
    });
  }
  world.addEventListener('touchstart',event=>{
    if (event.cancelable && event.touches.length===1) event.preventDefault();
  },{passive:false});
  reduce.addEventListener('change',event=>{
    reduced=event.matches;
    playback(event);
  });
  document.addEventListener('visibilitychange',playback);
  assets.then(()=>{
    size();
    world.classList.add('ready');
    new ResizeObserver(size).observe(world);
    window.addEventListener('resize',size);
    playback();
    // Let the landscape reach the screen before building the character grid.
    requestAnimationFrame(()=>setTimeout(()=>{
      if (landscape) {
        // WebGL clears its buffer after each frame. Redraw before sampling it.
        sky.draw(time);
        ink.setScene(landscape.w,landscape.h,weather);
      }
      world.classList.add('inked');
    }));
  });
})();
