// One canvas holds the painted clouds and the characters in front of them.
function MeadowSky(weather,ridges) {
  'use strict';
  const {noise,smooth}=MeadowLand;
  function canvas(w,h) {
    const c=document.createElement('canvas');
    c.width=w; c.height=h;
    return c;
  }

  const period=1.6;
  // The sheet stacks a near cloud layer over a far one. These are the parts
  // of the sky they cover, from the zenith (0) to the horizon (1).
  const NEAR=[0,.72], FAR=[.40,1], SPLIT=736/1350;
  const zenith=[[0,26,66,170],[.35,34,92,200],[.65,50,146,222],[.88,120,205,240],[1,215,243,252]];
  const plate=new Image();
  async function load() {
    plate.src='clouds.webp?v=2';
    await plate.decode();
  }

  // 8x8 Bayer ordered dithering with per-channel offsets.
  function bayer(x,y) {
    let n=0;
    for (let j=0;j<3;j++) {
      n=4*n+2*((x^y)&1)+(x&1);
      x>>=1; y>>=1;
    }
    return n;
  }
  const threshold=canvas(8,8), tile=threshold.getContext('2d');
  for(let y=0;y<8;y++) for(let x=0;x<8;x++) {
    const at=(a,b)=>Math.round((bayer(a,b)+.5)*255/64);
    tile.fillStyle='rgb('+at(x,y)+','+at(x+5,y+3)+','+at(x+3,y+5)+')';
    tile.fillRect(x,y,1,1);
  }

  // Dot patterns of the characters, seven rows of five bits each.
  const alphabet=[
    [],[0,0,0,0,0,4,0],[0,4,0,0,4,0,0],[0,4,4,31,4,4,0],
    [0,21,14,31,14,21,0],[0,0,17,10,4,10,17],[10,10,31,10,31,10,10],
    [17,17,10,4,10,17,17],[14,17,19,21,25,17,14],
    [14,17,23,21,23,16,15],[4,12,4,4,4,4,14]
  ];
  // Every character sits in a 7 x 9 field with an empty border.
  const GLYPHS=alphabet.length;
  const atlas=new Uint8Array(7*GLYPHS*9);
  alphabet.forEach((shape,n)=>shape.forEach((bits,j)=>{
    for(let i=0;i<5;i++) if(bits&(16>>i)) atlas[(j+1)*7*GLYPHS+7*n+i+1]=255;
  }));

  // Character grid: fixed traits per cell and the live glow from sky-ink.js.
  let ink=null, stale=false, beat=0, shown=0, goal=1;
  function cloudRenderer() {
    const gl=weather.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false});
    if(!gl) return canvasClouds();
    const program=gl.createProgram();
    function attach(type,source) {
      const shader=gl.createShader(type);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    attach(gl.VERTEX_SHADER,`#version 300 es
      out vec2 uv;
      void main() {
        vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
        uv=vec2(p.x,1.-p.y);
        gl_Position=vec4(2.*p-1.,0.,1.);
      }`);
    attach(gl.FRAGMENT_SHADER,`#version 300 es
      precision highp float;
      in vec2 uv;
      uniform sampler2D clouds, bayer;
      uniform vec4 drift; // near offset, visible span, sun, far offset
      uniform sampler2D still, live, letters;
      uniform vec4 grid;   // left, top, cell size, share of the characters shown
      uniform vec4 view;   // CSS size, columns, rows
      uniform vec4 clock;  // time, beat of the touched cells, device pixels, end of the trail
      out vec4 pixel;
      vec4 layer(float x,float v,vec2 reach,vec2 rows) {
        float k=(v-reach.x)/(reach.y-reach.x);
        if(k<0. || k>1.) return vec4(0.);
        return texture(clouds,vec2(x,mix(rows.x+.0008,rows.y-.0008,k)));
      }
      vec3 air(vec2 uv) {
        float v=uv.y;
        vec3 c=vec3(26.,66.,170.);
        c=mix(c,vec3(34.,92.,200.),smoothstep(0.00,0.35,v));
        c=mix(c,vec3(50.,146.,222.),smoothstep(0.35,0.65,v));
        c=mix(c,vec3(120.,205.,240.),smoothstep(0.65,0.88,v));
        c=mix(c,vec3(215.,243.,252.),smoothstep(0.88,1.00,v));
        c/=255.;
        float x=uv.x*drift.y;
        vec4 far=layer(x+drift.w,v,vec2(${FAR}),vec2(${SPLIT},1.));
        vec4 near=layer(x+drift.x,v,vec2(${NEAR}),vec2(0.,${SPLIT}));
        // Mute the clouds behind the white wordmark so it stays readable.
        far.rgb*=mix(vec3(1.),vec3(.60,.78,.97),smoothstep(.56,.70,v));
        c=far.rgb+c*(1.-far.a);
        c=near.rgb+c*(1.-near.a);
        // Air thickens toward the horizon and warms with the sun.
        c=mix(c,vec3(.62,.86,1.),.30*smoothstep(.66,1.,v));
        c+=vec3(.035,.03,.01)*drift.z*smoothstep(.3,1.,uv.x);
        return c;
      }
      float hash(float a,float b) { return fract(sin(127.1*a+311.7*b)*43758.5453); }
      // Coverage of one character. The edge between two dots is one pixel wide.
      float letter(float code,vec2 local) {
        float size=grid.z/(grid.z>=20.?8.:9.);
        vec2 q=(local-.5*(grid.z-vec2(5.,7.)*size))/size+1.;
        if(any(lessThan(q,vec2(.5))) || q.x>6.5 || q.y>8.5) return 0.;
        q-=.5;
        vec2 f=fract(q);
        q=floor(q)+.5+clamp((f-.5)*size*clock.z+.5,0.,1.);
        return texture(letters,vec2((floor(code+.5)*7.+q.x)/${7*GLYPHS}.,q.y/9.)).r;
      }
      // Marks on a cloud are neutral: white over its shaded parts and grey over
      // its lit parts. Marks on open sky keep a lighter version of the blue.
      vec3 mark(vec3 c,float amount) {
        float cloud=clamp((132.-255.*(max(max(c.r,c.g),c.b)-min(min(c.r,c.g),c.b)))/34.,0.,1.);
        float gray=dot(c,vec3(1./3.));
        vec3 blue=clamp(mix(gray+1.35*(c-gray),vec3(1.),amount),0.,1.);
        float lit=clamp((255.*dot(c,vec3(.2126,.7152,.0722))-206.)/24.,0.,1.);
        return mix(blue,1.-vec3(.243,.216,.165)*lit,cloud);
      }
      // Characters rest in their cells and breathe. Now and then one comes loose,
      // trickles down a few rows at its own pace and melts away. A new one then
      // appears where it started. More of them fall near the bottom than at the
      // top. A falling one can come from any cell above.
      vec3 rest(vec3 c,vec2 spot) {
        vec2 cell=floor(spot);
        for(float up=0.;up<9.;up++) {
          float row=cell.y-up;
          if(row<0.) break;
          vec4 trait=texelFetch(still,ivec2(cell.x,row),0);
          float code=floor(trait.r*255.+.5);
          if(code==0.) continue;
          float id=cell.x+row*view.z, period=8.+8.*trait.b;
          float phase=clock.x/period+trait.g, turn=phase+.25, cycle=floor(turn);
          bool loose=hash(id+.5,cycle)<mix(.04,.75,smoothstep(.1,.85,row/view.w));
          if(up>0. && !loose) continue;
          float age=turn-cycle, fallen=0., melt=.7;
          if(loose) {
            float a=hash(id,cycle+.3), b=hash(id+.2,cycle), wait=.1+.4*a;
            fallen=1.3*(1.+4.9*b*b)*pow(max(0.,age-wait)/(1.-wait),1.2+1.2*hash(id+.8,cycle));
            melt=1.5+2.*a;
          }
          vec2 local=spot-vec2(cell.x,row+fallen);
          if(local.y<0. || local.y>=1.) continue;
          // One fades out before it changes.
          float a=.828*(.75+.25*sin(6.2832*phase))*smoothstep(0.,.7,age*period)*smoothstep(0.,melt,(1.-age)*period);
          float at=row+fallen, low=floor(at);
          float glow=mix(texelFetch(live,ivec2(cell.x,min(low,view.w-1.)),0).r,texelFetch(live,ivec2(cell.x,min(low+1.,view.w-1.)),0).r,at-low);
          a*=1.-smoothstep(.02,.55,glow);
          if(loose) a*=1.-smoothstep(.60,.74,uv.y);
          if(a<=0.) continue;
          a*=letter(clamp(code+floor(4.*(hash(id,cycle)-.5)+.5),1.,10.),local*grid.z);
          if(a<=0.) continue;
          vec3 behind=air((grid.xy+(vec2(cell.x,at)+.5)*grid.z)/view.xy);
          c=mix(c,.35*behind+.65*vec3(.894,.965,1.),a*grid.w);
        }
        return c;
      }
      void main() {
        vec3 t=texelFetch(bayer,ivec2(gl_FragCoord.xy)&7,0).rgb;
        vec3 c=18./255.*floor(air(uv)*255./18.+t);
        vec2 spot=(uv*view.xy-grid.xy)/grid.z, cell=floor(spot);
        if(grid.w>0. && cell.x>=0. && cell.y>=0. && cell.x<view.z && cell.y<view.w) {
          vec4 trait=texelFetch(still,ivec2(cell),0), glow=texelFetch(live,ivec2(cell),0);
          c=rest(c,spot);
          if(glow.r+glow.g+glow.b+glow.a>0.) {
            vec2 local=(spot-cell)*grid.z;
            vec3 behind=air((grid.xy+(cell+.5)*grid.z)/view.xy);
            float id=cell.x+cell.y*view.z, touched=smoothstep(.02,.55,glow.r);
            if(touched>0. && trait.a>0.) {
              // Touched cells run through characters, each melting into the next.
              float run=clock.y+hash(id,2.), n=floor(run), melt=smoothstep(.45,1.,run-n);
              float a=touched*min(1.,(.7+.3*glow.r)*trait.a);
              float old=letter(1.+floor(10.*hash(id,n)),local), next=letter(1.+floor(10.*hash(id,n+1.)),local);
              c=mix(c,mark(behind,.74),a*mix(old,next,melt)*grid.w);
            }
            if(uv.y*view.y<clock.w) {
              vec2 d=abs(local-.5*grid.z);
              float reach=.5*max(3.,.3*grid.z)*(.45+.55*glow.g);
              float dot_=clamp((reach-max(d.x,d.y))*clock.z+.5,0.,1.);
              c=mix(c,mark(behind,.12),.5*glow.g*dot_*grid.w);
              c=mix(c,mark(behind,.18),.55*glow.b*grid.w);
              if(glow.a>0.) c=mix(c,mark(behind,.74),.85*glow.a*letter(1.+floor(10.*hash(id,7.)),local)*grid.w);
            }
          }
        }
        pixel=vec4(c,1.);
      }`);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    function upload(key,unit,source) {
      gl.activeTexture(gl.TEXTURE0+unit);
      gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,key==='clouds'?gl.REPEAT:gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,key==='clouds');
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
      gl.uniform1i(gl.getUniformLocation(program,key),unit);
    }
    upload('bayer',0,threshold);
    upload('clouds',1,plate);
    const at={};
    for(const name of ['drift','grid','view','clock']) at[name]=gl.getUniformLocation(program,name);
    // Small data textures without filtering, apart from the characters.
    function table(key,unit,smooth) {
      gl.activeTexture(gl.TEXTURE0+unit);
      gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
      for(const side of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,side,smooth ? gl.LINEAR : gl.NEAREST);
      for(const side of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,side,gl.CLAMP_TO_EDGE);
      gl.uniform1i(gl.getUniformLocation(program,key),unit);
    }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    table('letters',2,true);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,7*GLYPHS,9,0,gl.RED,gl.UNSIGNED_BYTE,atlas);
    table('still',3);
    table('live',4);
    let held=null;
    return (near,span,sun,far,time)=>{
      gl.viewport(0,0,weather.width,weather.height);
      gl.uniform4f(at.drift,near,span,sun,far);
      if(ink) {
        const {cols,rows,left,top,tile,cutoff}=ink;
        if(held!==ink) {
          held=ink;
          gl.activeTexture(gl.TEXTURE3);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,cols,rows,0,gl.RGBA,gl.UNSIGNED_BYTE,ink.still);
          gl.activeTexture(gl.TEXTURE4);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,cols,rows,0,gl.RGBA,gl.UNSIGNED_BYTE,ink.live);
        } else if(stale) {
          gl.activeTexture(gl.TEXTURE4);
          gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,cols,rows,gl.RGBA,gl.UNSIGNED_BYTE,ink.live);
        }
        stale=false;
        gl.uniform4f(at.view,size.w,size.h,cols,rows);
        gl.uniform4f(at.clock,time,beat,weather.width/size.w,cutoff);
        gl.uniform4f(at.grid,left,top,tile,shown);
      } else gl.uniform4f(at.grid,0,0,1,0);
      gl.drawArrays(gl.TRIANGLES,0,3);
    };
  }
  function canvasClouds() {
    const ctx=weather.getContext('2d',{alpha:false});
    let held=null, stamp=null;
    // Without WebGL the characters rest. They are drawn once and reused.
    function characters() {
      held=ink;
      stamp=canvas(weather.width,weather.height);
      const pen=stamp.getContext('2d'), k=weather.width/size.w, {cols,rows,left,top,tile,still}=ink;
      const dot=tile/(tile>=20 ? 8 : 9);
      pen.scale(k,k);
      pen.fillStyle='rgba(206,228,255,.55)';
      for(let j=0;j<rows;j++) for(let i=0;i<cols;i++) {
        alphabet[still[4*(j*cols+i)]].forEach((bits,y)=>{
          for(let x=0;x<5;x++) if(bits&(16>>x)) {
            pen.fillRect(left+i*tile+(tile-5*dot)/2+x*dot,top+j*tile+(tile-7*dot)/2+y*dot,dot,dot);
          }
        });
      }
    }
    return (at,span,sun,offset)=>{
      const w=weather.width,h=weather.height;
      const air=ctx.createLinearGradient(0,0,0,h);
      for(const [stop,r,g,b] of zenith) air.addColorStop(stop,'rgb('+r+','+g+','+b+')');
      ctx.fillStyle=air;
      ctx.fillRect(0,0,w,h);
      const wide=w/span, cut=plate.naturalHeight*SPLIT;
      for(const [shift,[lo,hi],y,rows] of [[offset,FAR,cut,plate.naturalHeight-cut],[at,NEAR,0,cut]]) {
        for(let x=-shift*wide;x<w;x+=wide) {
          ctx.drawImage(plate,0,y,plate.naturalWidth,rows,x,lo*h,wide+1,(hi-lo)*h);
        }
      }
      if(ink && shown>0) {
        if(held!==ink) characters();
        ctx.globalAlpha=shown;
        ctx.drawImage(stamp,0,0);
        ctx.globalAlpha=1;
      }
    };
  }

  let budget=6500000, least=1, renderClouds,span,start,last=0,size={w:1,h:1};
  function setQuality(pixels,floor) { budget=pixels; least=floor; }
  function setScene(w,h) {
    size={w,h:.8*h};
    ink=null;
    if(!renderClouds) renderClouds=cloudRenderer();
    const ratio=Math.min(Math.max(1,devicePixelRatio||1),2,Math.max(least,Math.sqrt(budget/(w*h))));
    const W=weather.width=ridges.width=Math.round(w*ratio);
    const fullHeight=h*ratio;
    weather.height=Math.max(1,Math.round(.8*fullHeight));
    const crop=Math.max(.48,Math.min(1,w/h*.92));
    span=crop/period;
    start=(1-crop)*.64/period;
    const top=Math.min(weather.height-1,Math.floor(.62*fullHeight));
    ridges.height=weather.height-top;
    ridges.style.top=(80*top/weather.height)+'%';
    ridges.style.height=(80*ridges.height/weather.height)+'%';
    const ctx=ridges.getContext('2d');
    const hills=ctx.createImageData(W,ridges.height);
    const perspective=Math.min(1,w/h), lift=.019*Math.min(1,w/h*.64);
    for(let x=0;x<W;x++) {
      const u=x/W;
      const far=.71-lift-perspective*(.012+.016*Math.sin(u*15-1.4)+.009*Math.cos(u*23)+.018*noise(u*13,3)
                +.009*noise(u*25,1)+.002*noise(u*102,3));
      const near=.722-lift-perspective*(.014+.014*Math.cos(u*17+.8)+.012*noise(u*17,9));
      const light=smooth(.3,1,u);
      for(let j=Math.max(0,Math.floor(fullHeight*(far-.007))-top);j<hills.height;j++) {
        const y=(j+top)/fullHeight;
        const k=(x+j*W)*4;
        const cloud=noise(23*u,y*17)*.47+noise(u*80,y*90)*.22+noise(u*250,y*200)*.1;
        const f=smooth(near-.004,near+.003,y);
        const t=cloud*38+.33*(bayer(x,j)-32);
        hills.data[k]=92+.5*t-f*22+light*34;
        hills.data[k+1]=160+.5*t-f*12+light*28;
        hills.data[k+2]=222+.4*t-24*f+light*10;
        hills.data[k+3]=193*smooth(far-.005,far+.004,y);
      }
    }
    ctx.putImageData(hills,0,0);
  }

  function setInk(data) { ink=data; stale=true; }
  // New glow values are ready. The next draw uploads them.
  function touch(time) { beat=time*6.5; stale=true; }
  // Fade the characters in, or most of the way out behind the projects.
  function reveal(amount,instant) { goal=amount; if(instant) shown=amount; }
  function draw(time) {
    shown+=(goal-shown)*-Math.expm1(-Math.max(0,time-last)/.16);
    if(Math.abs(goal-shown)<.01) shown=goal;
    last=time;
    const distance=9*time+21.78*(1-Math.cos(time/11))+7.884*(Math.cos(1.3)-Math.cos(time/7.3+1.3));
    const travel=distance/2560;
    const at=(start+travel)%1;
    renderClouds(at,span,.53+.26*Math.sin(time*.49),(.41+start+.42*travel)%1,time);
  }
  weather.addEventListener('webglcontextlost',event=>event.preventDefault());
  weather.addEventListener('webglcontextrestored',()=>{
    renderClouds=cloudRenderer();
    draw(last);
  });
  return {load,setScene,setQuality,setInk,touch,reveal,draw,gpu:!!weather.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false})};
}
