// The same world geometry feeds the WebGL renderer and its Canvas fallback.
// All elevations are projected fractions of the viewport, measured from the top.
const MeadowLand = (() => {
  'use strict';
  function random(seed) {
    return () => (seed = (Math.imul(seed,1664525)+1013904223)>>>0) / 4294967296;
  }
  const clamp = x => Math.max(0, Math.min(1,x));
  const mix = (a,b,t) => a+(b-a)*t;
  const smooth = (lo,hi,x) => {
    const t=clamp((x-lo)/(hi-lo));
    return t*t*(3-2*t);
  };
  const rand = random(2944);
  const values = Float32Array.from({length:65536},rand);
  function noise(x,y) {
    const a=Math.floor(x), b=Math.floor(y);
    let u=x-a, v=y-b;
    u=u*u*(3-2*u);
    v=v*v*(3-2*v);
    const i=a&255, j=(a+1)&255, k=(b&255)<<8, l=((b+1)&255)<<8;
    return mix(mix(values[k+i],values[k+j],u),mix(values[l+i],values[l+j],u),v);
  }
  function curve(knots, u) {
    const t=clamp(u)*(knots.length-1);
    const i=Math.floor(t), f=t-i;
    const a=knots[Math.max(0,i-1)], b=knots[i];
    const c=knots[Math.min(knots.length-1,i+1)], d=knots[Math.min(knots.length-1,i+2)];
    return b+.5*f*(c-a+f*(2*a-5*b+4*c-d+f*(3*(b-c)+d-a)));
  }
  function canvas(w,h) {
    const c=document.createElement('canvas');
    c.width=Math.floor(w);
    c.height=Math.floor(h);
    return c;
  }
  const skyline=[.722,.731,.705,.693,.708,.77,.744,.683,.653,.669,.702,.708];
  const knoll=[.734,.752,.81,.837,.846,.826,.803,.785,.8,.814,.828,.8];
  const foreground=[.904,.913,.934,.95,.951,.949,.934,.909,.877,.847,.825,.784];

  // Hilltop ridge profile in normalized texture coordinates.
  const sourceRidge=[.585,.591,.590,.596,.601,.602,.600,.602,.606,.604,
                     .601,.600,.601,.613,.627,.625,.628,.630,.629,.627,
                     .626,.628,.634,.636,.633,.630,.627,.626,.626,.625,
                     .622,.618,.611,.603,.599,.596,.593,.590,.590,.590,.591];
  // WebGL paints its own blades. Only the Canvas fallback loads the photograph
  // and the stalks traced from it.
  const photo=new Image();
  let stalks, gpu;
  async function load(webgl) {
    gpu=webgl;
    if(gpu) return;
    const url="blades-v2.bin";
    async function model() {
      if(url.startsWith('data:')) return Uint8Array.from(atob(url.slice(url.indexOf(',')+1)),c=>c.charCodeAt(0));
      const response=await fetch(url);
      if(!response.ok) throw Error('Could not load grass model');
      return new Uint8Array(await response.arrayBuffer());
    }
    async function texture() {
      try {
        photo.src='grass-v5-2560.avif';
        await photo.decode();
      } catch {
        photo.src='grass-v3-1280.webp';
        await photo.decode();
      }
    }
    const [bytes]=await Promise.all([model(),texture()]);
    // Decode 10-byte blade records into six rest-pose segments per stalk.
    const count=bytes.length/10;
    stalks=new Float32Array(count*16);
    for(let i=0;i<count;i++) {
      const j=i*10, k=i*16;
      let u=(bytes[j]+256*bytes[j+1])/65535;
      let v=(bytes[j+2]+256*bytes[j+3])/65535;
      const theta=bytes[j+4]*Math.PI/128;
      const curl=(bytes[j+5]<<24>>24)*2/127;
      const length=bytes[j+6]*2;
      stalks[k]=u;
      stalks[k+1]=v;
      stalks[k+2]=bytes[j+7]*20/255;
      stalks[k+3]=bytes[j+8]/255;
      for(let n=0;n<6;n++) {
        const a=theta+curl*(n+.5)/6;
        u+=Math.cos(a)*length/(2448*6);
        v+=Math.sin(a)*length/(1728*6);
        stalks[k+4+2*n]=u;
        stalks[k+5+2*n]=v;
      }
    }
  }

  // Falloff table for the bank shading, indexed by distance / width.
  const falloff=new Float32Array(4097);
  for(let i=0;i<4096;i++) falloff[i]=Math.exp(-i/256);
  const decay=d=>falloff[Math.min(4096,d*256+.5|0)];

  const paint=[[18,77,51],[41,128,46],[107,189,33],[171,230,46],[222,250,117]];

  function create(w,h) {
    // Keep a full device-pixel grid on phones and at least a CSS pixel
    // per sample on wide displays. Bound the animated pass on large HiDPI screens.
    const ratio=Math.min(2,Math.max(1,window.devicePixelRatio||1),Math.max(1,Math.sqrt(5400000/(w*h))));
    const relief=clamp(w/h*.64), baseline=.733-.014*relief;
    const crest=u=>.735+relief*(curve(skyline,u)-.754+.004*(noise(u*56,2)-.5));
    if(gpu) return {w,h,baseline,ridge:Float32Array.from({length:1280},(_,x)=>crest((x+.5)/1280))};
    const source=u=>curve(sourceRidge,u)+.005;
    const project=(u,v)=>1-(1-v)*(1-crest(u))/(1-source(u));
    const W=Math.max(1,Math.round(w*ratio)), H=Math.max(1,Math.round(h*.42*ratio));
    // The texture belongs to the terrain and never moves under the roots.
    // Only the bottom part of the photograph contributes to the scene.
    // Sample the source band before projection. A separate height matters
    // for the taller bank, where the old intermediate lost the fine tips.
    const SH=Math.max(2,Math.min(Math.round(photo.naturalHeight*.46),Math.ceil(H*1.22)));
    const base=canvas(W,SH);
    const ctx=base.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(photo,0,photo.naturalHeight*.54,photo.naturalWidth,photo.naturalHeight*.46,0,0,W,SH);
    const src=ctx.getImageData(0,0,W,SH).data;
    base.height=H;
    const pixels=ctx.createImageData(W,H), out=pixels.data;
    const ridge=new Float32Array(W);
    for(let x=0;x<W;x++) {
      const u=(x+.5)/W, top=crest(u), origin=source(u);
      ridge[x]=top;
      const brow=curve(knoll,u), front=curve(foreground,u);
      const start=Math.max(0,Math.floor((top-.58-.026)*H/.42));
      for(let j=start;j<H;j++) {
        const y=.58+(j+.5)*.42/H;
        const height=y-top;
        const v=origin+height*(1-origin)/(1-top);
        const row=Math.min(SH-1.001,Math.max(0,(v-.54)*SH/.46-.5));
        const lo=row|0, f=row-lo, i=4*(x+lo*W), k=4*(x+j*W);
        let r=mix(src[i],src[i+4*W],f);
        let g=mix(src[i+1],src[i+4*W+1],f);
        let b=mix(src[i+2],src[i+4*W+2],f);
        // Mask sky pixels above the ridge crest while preserving silhouette tips.
        let alpha=1;
        if(height<.016) {
          const leaf=smooth(7,55,g-b);
          alpha=Math.max(smooth(-.004,.012,height),leaf*smooth(-.023,.006,height));
          const mist=(1-smooth(-.004,.016,height))*(1-leaf);
          r=mix(r,107, .52*mist);
          g=mix(g,129, .52*mist);
          b=mix(b,65,  .78*mist);
        }
        const sun=smooth(95,203,g);
        const bank=.14*decay(Math.abs(y-brow)/.025)+.17*decay(Math.abs(y-front)/.023);
        const shade=1+bank*(1-.86*sun)-.012*sun
          -.065*smooth(.008,.04,y-brow)*(1-smooth(-.065,0,y-front));
        // Lift the green reflected light in the understory without washing
        // out the black point. Let the sunlit tips keep their amber hue.
        const bounce=(1-sun)*smooth(4,26,g);
        // Repaint the photograph in the lime and teal of the WebGL field.
        const tone=Math.min(1,.10+1.25*(.3*r+.6*g+.1*b)*shade/255+.05*bounce);
        for(let c=0;c<3;c++) {
          const n=Math.min(3,Math.floor(tone*4));
          out[k+c]=mix(paint[n][c],paint[n+1][c],tone*4-n);
        }
        out[k+3]=255*alpha;
      }
    }
    ctx.putImageData(pixels,0,0);
    // Texture coordinates and joints share one projection. Store each rest
    // vector in screen space so rotation preserves the projected length.
    const blades=new Float32Array(stalks.length);
    for(let k=0;k<blades.length;k+=16) {
      const u=stalks[k],v=stalks[k+1];
      let x=u*w,y=project(u,v)*h;
      blades[k]=x;
      blades[k+1]=y;
      blades[k+2]=stalks[k+2]*Math.sqrt(w*h*(1-crest(u))/((1-source(u))*2448*1728));
      blades[k+3]=stalks[k+3];
      for(let j=k+4;j<k+16;j+=2) {
        const px=stalks[j]*w, py=project(stalks[j],stalks[j+1])*h;
        blades[j]=px-x;
        blades[j+1]=py-y;
        x=px; y=py;
      }
    }
    return {w,h,ratio,baseline,base,ridge,blades,count:blades.length/16};
  }

  return {load,create,random,smooth,noise};
})();
