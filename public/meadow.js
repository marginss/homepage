(() => {
  'use strict';
  const world = document.querySelector('.hero');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  // Read the preference on change. Polling .matches in the animation
  // callback can stop a frame before Chromium delivers its reset event.
  let reduced=reduce.matches;
  const brushConfig = {
    radius: .11, minRadius: 56, maxRadius: 145,
    frequency: 1.75, damping: .40, spread: 1.48, tipDelay: .05,
    part: .27
  };

  let landscape, brush, area, pointer=null, contact=null;
  let gust=null;
  let cloudy=0, time=0, previous=0, due=0, raf=0, pixelRatio=0;
  const strokes=[];
  const weather=world.querySelector('.weather');
  const field=MeadowField(world.querySelector('.field'));
  const sky=MeadowSky(weather,world.querySelector('.ridges'));
  const ink=SkyInk(sky);
  const assets=Promise.all([MeadowLand.load(field.gpu),sky.load()]);
  // From full detail to the lightest meadow that still looks closed:
  // share of the blades, grass samples, lowest sampling ratio, sky samples,
  // size of the blade pass, milliseconds between two steps of the wind.
  const LEVELS=[
    [1,2900000,1,5200000,1,0],[.7,2000000,1,3000000,.85,1000/60],
    [.36,1700000,.85,2200000,.85,1000/60],[.25,1400000,.75,1400000,.8,1000/30]
  ];
  let level=field.modest ? 2 : 0;
  function apply() {
    const [blades,grass,least,clouds,size,pause]=LEVELS[level];
    field.setQuality(blades,grass,least,size);
    sky.setQuality(clouds,least);
    interval=pause;
  }
  let interval=1000/30;
  apply();
  function change(next) {
    level=next;
    apply();
    sky.setScene(landscape.w,landscape.h);
    sky.draw(time);
    if (ink.input) letters();
    last=0;
  }
  // Step down only when frames arrive late for several seconds. Once the
  // meadow has run smoothly for a while, try the better level again.
  const best=level, worst=LEVELS.length-1;
  let last=0, watched=0, late=0, span=0, settled=0, stirred=0;
  let pace=1000/60, bad=0, good=0, wait=16, trial=0, before=0, origin=level;
  function watch(now) {
    const gap=now-last;
    last=now;
    // Ignore pauses and the busy first moments after loading.
    if (gap>250 || now<settled) { watched=late=span=0; return; }
    watched++;
    if (gap>1.32*pace) late++;
    span+=gap;
    if (span<1200) return;
    const mean=span/watched, slow=late>watched*.25 || mean>1.14*pace;
    watched=late=span=0;
    if (mean<.9*pace) pace=Math.max(1000/60,mean);
    if (!slow) {
      bad=before=0;
      if (trial) trial--;
      if (++good>=wait && level>best && now-stirred>2000) {
        good=0;
        trial=8;
        change(level-1);
      }
      return;
    }
    good=0;
    if (++bad<(trial || mean>45 ? 2 : 3)) return;
    bad=0;
    if (trial) {
      // The better level is too much. Wait much longer before the next try.
      trial=0;
      wait*=4;
      change(level+1);
    } else if (level<worst) {
      if (!before) { before=mean; origin=level; }
      change(level+1);
    } else if (mean<36 && !(mean<.9*before)) {
      // Lighter grass did not help, so something else sets the pace, such as
      // a battery saver or a slow display. Accept it and keep the detail.
      pace=mean;
      if (before) change(origin);
      before=0;
    }
  }
  // The grid takes its colours from a freshly drawn sky.
  function letters() {
    ink.setScene(landscape.w,landscape.h,weather);
    sky.draw(time);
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
    if (ink.input) letters();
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
      const reverse=type==='close';
      sky.reveal(reverse ? 1 : .3,reduced);
      if (!landscape || reduced) return;
      gust={start:performance.now(),reverse,x:(reverse ? 1.1 : -.1)*landscape.w};
    });
  }
  // The sky and ambient wind share one deadline. Contact gets a simulation
  // step on every refresh, without changing the slower sky cadence.
  function frame(now) {
    raf=0;
    if (reduced || document.hidden) return;
    watch(now);
    const ambient=now+3>=due;
    // A trail redraws the sky on every refresh. Without one the falling
    // characters set the pace: every step of the wind, or half of them on
    // lighter levels. The plain canvas sky only has slow clouds to move.
    let fresh=sky.gpu && ink.step(now);
    if (gust) blow(now);
    if (ambient || brush.active || strokes.length) {
      const dt=Math.min(.083,Math.max(0,(now-previous)/1000));
      previous=now;
      time+=dt;
      brush.advance(dt,strokes);
      if (ambient) {
        due+=interval;
        if (due<=now) due=now+interval;
        if (now>=cloudy) { fresh=true; cloudy=now+(sky.gpu ? level<2 ? 0 : 30 : 66); }
      }
      field.draw(time);
    }
    if (fresh) sky.draw(time);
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
      settled=Math.max(settled,previous+1500);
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
    motion.speed+=(distance/seconds-before)*-Math.expm1(-seconds/.03);
    const gain=Math.max(0,motion.speed-before)/seconds;
    motion.push+=(gain-motion.push)*-Math.expm1(-seconds/.03);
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
    stirred=performance.now();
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
        if (reduced) sky.reveal(1,true);
        letters();
      }
      world.classList.add('inked');
      settled=performance.now()+1500;
    }));
  });
})();
