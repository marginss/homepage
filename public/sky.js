// Clouds move behind the sky characters and the two distant ridges.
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
      out vec4 pixel;
      vec4 layer(float x,float v,vec2 reach,vec2 rows) {
        float k=(v-reach.x)/(reach.y-reach.x);
        if(k<0. || k>1.) return vec4(0.);
        return texture(clouds,vec2(x,mix(rows.x+.0008,rows.y-.0008,k)));
      }
      void main() {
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
        vec3 t=texelFetch(bayer,ivec2(gl_FragCoord.xy)&7,0).rgb;
        pixel=vec4(18./255.*floor(c*255./18.+t),1.);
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
    const drift=gl.getUniformLocation(program,'drift');
    return (at,span,sun,offset)=>{
      gl.viewport(0,0,weather.width,weather.height);
      gl.uniform4f(drift,at,span,sun,offset);
      gl.drawArrays(gl.TRIANGLES,0,3);
    };
  }
  function canvasClouds() {
    const ctx=weather.getContext('2d',{alpha:false});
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
    };
  }

  let budget=6500000, least=1, renderClouds,span,start,last=0;
  function setQuality(pixels,floor) { budget=pixels; least=floor; }
  function setScene(w,h) {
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

  function draw(time) {
    last=time;
    const distance=9*time+21.78*(1-Math.cos(time/11))+7.884*(Math.cos(1.3)-Math.cos(time/7.3+1.3));
    const travel=distance/2560;
    const at=(start+travel)%1;
    renderClouds(at,span,.53+.26*Math.sin(time*.49),(.41+start+.42*travel)%1);
  }
  weather.addEventListener('webglcontextlost',event=>event.preventDefault());
  weather.addEventListener('webglcontextrestored',()=>{
    renderClouds=cloudRenderer();
    draw(last);
  });
  return {load,setScene,setQuality,draw};
}
