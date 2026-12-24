// 2D advection field (12 CSS px pitch) driving sky trails and release ripples.
function SkyFlow(width, height, coarse, grid) {
  'use strict';
  const {cols, rows, left, top, tile, air, cutoff} = grid;
  const pitch = 12, nx = Math.ceil(width/pitch)+1, ny = Math.ceil(height/pitch)+1;
  const density = new Float32Array(nx*ny), advected = new Float32Array(nx*ny);
  const vx = new Float32Array(nx*ny), vy = new Float32Array(nx*ny);
  const heat = new Float32Array(air.length);
  const drops = [], pending = [], waves = [];
  const minSide = Math.min(width,height), limit = coarse ? 140 : 450;
  const clamp = (v,lo,hi) => Math.min(hi,Math.max(lo,v));
  const length = (x,y) => Math.sqrt(x*x+y*y);
  let hold = null, pointer = null, peak = 0, time = 0, warm = false;

  function sample(field,x,y) {
    x = clamp(x,0,nx-1.001);
    y = clamp(y,0,ny-1.001);
    const i = x|0, j = y|0, at = j*nx+i, u = x-i, v = y-j;
    const a = field[at]+(field[at+1]-field[at])*u;
    const b = field[at+nx]+(field[at+nx+1]-field[at+nx])*u;
    return a+(b-a)*v;
  }

  function brush(x,y,radius,apply) {
    const x0 = Math.max(0,Math.floor((x-radius)/pitch));
    const x1 = Math.min(nx-1,Math.ceil((x+radius)/pitch));
    const y0 = Math.max(0,Math.floor((y-radius)/pitch));
    const y1 = Math.min(ny-1,Math.ceil((y+radius)/pitch));
    for (let j=y0;j<=y1;j++) for (let i=x0;i<=x1;i++) {
      const dx = (i+.5)*pitch-x, dy = (j+.5)*pitch-y, d = length(dx,dy);
      if (d>=radius) continue;
      const weight = 1-d/radius;
      apply(j*nx+i,dx,dy,weight*weight,d);
    }
  }

  function scramble(x,y) {
    const falloff = 2.25*tile, r = 1.2*falloff;
    const x0 = Math.max(0,Math.floor((x-r-left)/tile));
    const x1 = Math.min(cols-1,Math.floor((x+r-left)/tile));
    const y0 = Math.max(0,Math.floor((y-r-top)/tile));
    const y1 = Math.min(rows-1,Math.floor((y+r-top)/tile));
    for (let j=y0;j<=y1;j++) for (let i=x0;i<=x1;i++) {
      const k = j*cols+i;
      if (air[k]<=.05) continue;
      const d = length(left+(i+.5)*tile-x,top+(j+.5)*tile-y);
      if (d<r) heat[k] = Math.max(heat[k],Math.exp(-d*d/(falloff*falloff)));
    }
  }

  function scatter(x,y,dx,dy,count,speed,life) {
    for (let i=0;i<count && drops.length<limit;i++) {
      const a = Math.random()*Math.PI*2, v = speed*(.35+.65*Math.random());
      drops.push({
        code:Math.random()<.25 ? 1+Math.floor(10*Math.random()) : 0,
        x:x+6*(Math.random()-.5), y:y+6*(Math.random()-.5),
        vx:dx+Math.cos(a)*v, vy:dy+Math.sin(a)*v,
        age:0, life:life*(.6+.8*Math.random())
      });
    }
  }

  function move(x,y,now) {
    if (y>=cutoff && (!pointer || pointer.y>=cutoff)) {
      if (hold) { hold.x=x; hold.y=y; }
      pointer=null;
      return;
    }
    const dx = pointer ? x-pointer.x : 0, dy = pointer ? y-pointer.y : 0;
    const distance = length(dx,dy);
    if (y<cutoff) scatter(x,y,-2*dx,-2*dy,Math.min(5,Math.floor(1+distance/8)),70,.9);
    if (pointer && distance>.5*tile) {
      const steps = Math.min(12,Math.ceil(distance/(.5*tile)));
      for (let i=1;i<=steps;i++) scramble(pointer.x+dx*i/steps,pointer.y+dy*i/steps);
    } else scramble(x,y);
    if (pointer) {
      const dt = Math.max((now-pointer.t)/1000,1/240);
      const u = clamp(dx/dt,-3000,3000), v = clamp(dy/dt,-3000,3000);
      const steps = clamp(Math.ceil(distance/5),1,80);
      const radius = Math.min(67,34+.013*length(u,v));
      pending.push({x:pointer.x,y:pointer.y,dx,dy,u,v,steps,radius});
    }
    pointer = {x,y,t:now};
    if (hold) { hold.x=x; hold.y=y; }
    warm = true;
  }

  function press(x,y,now) {
    pointer = null;
    hold = y<cutoff ? {x,y,held:0} : null;
    move(x,y,now);
  }
  function release(emit) {
    if (hold && emit && hold.y<cutoff) {
      const {x,y,held} = hold;
      const charge = Math.min(held/1.2,1), strength = .18+.82*charge;
      waves.push({x,y,age:0,strength});
      if (charge>.6) waves.push({x,y,age:-.14,strength:.45*strength});
      const count = Math.floor(1.25*((coarse?4:6)+(coarse?10:18)*strength));
      scatter(x,y,0,0,count,1.1*minSide*(.06+.16*strength),.5+.38*strength);
      warm = true;
    }
    hold = null;
  }

  function drift(dt) {
    const drag = Math.exp(-2.6*dt);
    for (let i=drops.length-1;i>=0;i--) {
      const p=drops[i];
      p.age+=dt;
      if (p.age>p.life || p.x< -20 || p.y< -20 || p.x>width+20 || p.y>height+20) {
        drops.splice(i,1);
        continue;
      }
      const x = p.x/pitch-.5, y = p.y/pitch-.5;
      p.vx = p.vx*drag+sample(vx,x,y)*(1-drag)*.9;
      p.vy = p.vy*drag+sample(vy,x,y)*(1-drag)*.9;
      p.x += p.vx*dt;
      p.y += p.vy*dt;
    }
  }

  function stir(dt) {
    for (const p of pending) {
      const inject = (k,dx,dy,a) => {
        density[k] += (1-density[k])*a*.87;
        vx[k] += (.45*p.u-vx[k])*a*.78;
        vy[k] += (.45*p.v-vy[k])*a*.78;
      };
      for (let i=1;i<=p.steps;i++) {
        const f = i/p.steps;
        brush(p.x+p.dx*f,p.y+p.dy*f,p.radius,inject);
      }
    }
    if (!hold) return;
    hold.held += dt;
    const {x,y} = hold, charge = Math.min(hold.held/1.2,1);
    const r = 55+130*charge, speed = 220+540*charge;
    brush(x,y,r,(k,dx,dy,a,distance)=>{
      const d = Math.max(distance,1), f = Math.min(8*dt,1)*Math.sqrt(a);
      vx[k] += (-dy/d*speed*a-dx/d*(110*a)-vx[k])*f;
      vy[k] += ( dx/d*speed*a-dy/d*(110*a)-vy[k])*f;
    });
    for (let j=0;j<2;j++) {
      const angle = time*(5+6*charge)+j*Math.PI;
      brush(x+Math.cos(angle)*r*.55,y+Math.sin(angle)*r*.55,17,(k,dx,dy,a)=>{
        density[k] += (1-density[k])*a*.5;
      });
    }
  }

  function rings() {
    const list=[];
    for (const {x,y,age,strength} of waves) {
      if (age<0) continue;
      const life=.6+.6*strength, remaining=1-Math.min(age/life,1);
      const radius=1.12*minSide*(.1+.22*strength)*life*.5*(1-remaining**3);
      const band=Math.max(4,minSide*(.012+.02*strength));
      list.push({x,y,strength,radius,band,amplitude:strength*remaining**1.5,
        heat:strength*remaining**1.3,light:Math.min(1,1.25*strength)*remaining**1.3});
    }
    return list;
  }
  function waveAt(list,x,y,key) {
    let v=0;
    for (const r of list) {
      const u=length(x-r.x,y-r.y)-r.radius;
      if (Math.abs(u)<2.5*r.band) v=Math.max(v,Math.exp(-((u/r.band)**2))*r[key]);
    }
    return v;
  }
  function ripple(dt) {
    const list=rings();
    warm=drops.length>0;
    for (let k=0;k<heat.length;k++) {
      if (list.length && air[k]>.05) {
        const a=waveAt(list,left+(k%cols+.5)*tile,top+(Math.floor(k/cols)+.5)*tile,'heat');
        if (a>heat[k]) heat[k]=Math.min(1,1.4*a);
      }
      if (heat[k]>0) {
        heat[k]=Math.max(0,heat[k]-dt/.7);
        warm=true;
      }
    }
    for (const r of list) {
      brush(r.x,r.y,r.radius+2.5*r.band,(k,dx,dy,a,distance)=>{
        const d=Math.max(1,distance);
        const intensity=Math.exp(-(((d-r.radius)/r.band)**2))*r.amplitude;
        if (intensity<=.02) return;
        const force=525*r.strength*intensity*dt;
        vx[k]+=dx/d*force;
        vy[k]+=dy/d*force;
        density[k]+=(1-density[k])*intensity*2.2*dt;
      });
    }
    for (let i=waves.length-1;i>=0;i--) {
      const r=waves[i];
      r.age+=dt;
      if (r.age>=.6+.6*r.strength) waves.splice(i,1);
    }
  }

  // Backtrace density through the wind and diffuse into the four neighbours.
  // Limit the expensive sampling pass to a 12-cell margin around moving air.
  function transport(dt) {
    const drag=Math.exp(-1.8*dt);
    let x0=nx, x1=-1, y0=ny, y1=-1;
    for (let j=0,k=0;j<ny;j++) for (let i=0;i<nx;i++,k++) {
      if (density[k]>.001) {
        x0=Math.min(i,x0); x1=Math.max(i,x1);
        y0=Math.min(j,y0); y1=j;
      } else density[k]=0;
      vx[k]*=drag; vy[k]*=drag;
    }
    peak=0;
    if (x1<0) return;
    x0=Math.max(0,x0-12); x1=Math.min(nx-1,x1+12);
    y0=Math.max(0,y0-12); y1=Math.min(ny-1,y1+12);
    advected.fill(0);
    for (let j=y0;j<=y1;j++) for (let i=x0;i<=x1;i++) {
      const k=j*nx+i;
      if (density[k]>.01) {
        const x=i*pitch, y=j*pitch;
        const a=1.4*(Math.sin(.021*x+.37*time)+Math.cos(.027*y-.29*time)
                     +Math.sin(.013*(x+y)+.21*time));
        vx[k]+=45*Math.cos(a)*dt;
        vy[k]+=45*Math.sin(a)*dt;
      }
      advected[k]=sample(density,i-vx[k]*dt/pitch,j-vy[k]*dt/pitch);
    }
    const decay=Math.exp(-dt*(pending.length || hold ? .7 : 3.4));
    for (let j=y0;j<=y1;j++) for (let i=x0;i<=x1;i++) {
      const k=j*nx+i;
      const sum=advected[i ? k-1 : k]+advected[i<nx-1 ? k+1 : k]
        +advected[j ? k-nx : k]+advected[j<ny-1 ? k+nx : k];
      const next=clamp((.94*advected[k]+.015*sum)*decay-.002,0,1);
      density[k]=next;
      peak=Math.max(peak,next);
    }
  }

  function active() {
    return warm || peak>=.01 || pending.length>0 || waves.length>0 || !!hold;
  }
  function advance(dt) {
    if (!active() && !pointer) return;
    time+=dt;
    drift(dt);
    stir(dt);
    ripple(dt);
    transport(dt);
    pending.length=0;
  }
  function reset() {
    pointer=hold=null;
    warm=false;
    peak=time=0;
    drops.length=pending.length=waves.length=0;
    for (const data of [density,vx,vy,heat]) data.fill(0);
  }
  function highlights() {
    const list=rings();
    const charge=hold ? Math.min(hold.held/1.2,1) : 0;
    const radius=4+16*charge+1.5*Math.sin(9*time);
    const spot={ink:0,light:0};
    return (x,y) => {
      const ink=sample(density,x/pitch-.5,y/pitch-.5);
      let light=waveAt(list,x,y,'light');
      if (hold) {
        const d=length(x-hold.x,y-hold.y);
        if (d<radius) light=Math.max(light,Math.sqrt(1-d/radius)*(.5+.5*charge));
      }
      spot.ink=ink; spot.light=light;
      return spot;
    };
  }
  return {advance,move,press,release,leave(){pointer=null;},reset,active,
    heat,drops,highlights,get time(){return time;}};
}
