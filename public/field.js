// Every blade is its own ribbon, painted from the ridge toward the viewer.
// Flat, stepped colour and drifting cloud shadows give it a painted look.
function MeadowField(canvas) {
  'use strict';
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:false,depth:false,stencil:false});
  if (!gl) return canvasField(canvas);

  const STEM=5, STRIDE=8, SLICES=28;
  const common=`#version 300 es
    precision highp float;
    precision highp sampler2D;
    uniform vec2 screen, grid;
    uniform sampler2D ridge, brush, air;
    uniform float t;
    vec3 touch(vec2 p) { return (texture(brush,p/grid).rgb*255.-128.)/127.; }
    float crest(float u) { return texture(ridge,vec2(u,.5)).r; }
    float hash(float n) { return fract(sin(n*91.17)*43758.5453); }
    // Wind now, gust, wind a moment ago and sunlight at one spot of the hill.
    vec4 weather(vec2 q) {
      return (texture(air,(q-vec2(-.06,.54))/vec2(1.12,.64))-.5)*3.;
    }
    // Five gouache tones, from the wet teal shade to the pale lit tips.
    vec3 gouache(float v) {
      vec3 c=mix(vec3(.05,.29,.21),vec3(.14,.50,.19),smoothstep(0.,.25,v));
      c=mix(c,vec3(.40,.74,.13),smoothstep(.22,.50,v));
      c=mix(c,vec3(.67,.91,.18),smoothstep(.46,.74,v));
      return mix(c,vec3(.89,.98,.50),smoothstep(.72,1.,v));
    }
    vec3 haze(vec3 c,float near) {
      return mix(c,vec3(.68,.90,.56),.62*(1.-smoothstep(0.,.26,near)));
    }
`;
  const palette=`
    void pigment(float species,out vec3 pale,out vec3 deep) {
      if(species<1.5)      { pale=vec3(1.,1.,.985); deep=vec3(.76,.83,.97); }
      else if(species<2.5) { pale=vec3(1.,.93,.22); deep=vec3(.98,.70,.07); }
      else if(species<3.5) { pale=vec3(1.,.70,.86); deep=vec3(.93,.42,.68); }
      else if(species<4.5) { pale=vec3(1.,.60,.47); deep=vec3(.98,.38,.36); }
      else                 { pale=vec3(.79,.67,1.); deep=vec3(.52,.40,.88); }
    }
`;
  const groundVertex=common+`
    out vec2 uv;
    void main() {
      vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
      uv=p;
      gl_Position=vec4(2.*p-1.,0.,1.);
    }`;
  // Wind and light change slowly across the hill. Solving them once per frame
  // on a coarse grid saves every blade from repeating the same arithmetic.
  const airFragment=common+`
    in vec2 uv;
    out vec4 pixel;
    vec2 breeze(vec2 q,float time) {
      float lane=q.y-.7;
      float arc=.84*sin(5.3*q.x+9.2*lane-.17*time)+.42*sin(8.7*q.x-6.1*lane+.29*time);
      float wave=12.2*q.x+11.5*lane+.78*time+arc;
      float crosswind=18.8*q.x-10.4*lane+1.12*time+.87*sin(.46*wave+1.9);
      float ripple=35.*q.x+24.*lane+1.94*time+1.35*arc;
      float gust=sin(6.05*q.x+9.1*lane+.39*time+.5*sin(.12*time+11.*lane));
      float swell=.69*sin(wave)+.30*sin(crosswind)+.16*sin(ripple);
      return vec2(swell*(1.+.21*gust),gust);
    }
    float value(vec2 p) {
      vec2 i=floor(p), f=fract(p);
      f=f*f*(3.-2.*f);
      vec4 h=fract(sin(vec4(0.,1.,57.,58.)+dot(i,vec2(1.,57.)))*43758.5453);
      return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
    }
    // Cloud shadows cross the meadow in perspective, so the patches are wide
    // and thin near the ridge and open up toward the viewer.
    float sunlight(vec2 q,float near) {
      float z=1./(near+.16);
      vec2 p=vec2((q.x-.5)*screen.x/screen.y*z*.80-.045*t,z*1.25);
      float n=.60*value(p*vec2(1.,1.7)+11.)+.28*value(p*vec2(2.3,4.1)+3.)+.12*value(p*vec2(6.,9.)+7.);
      float corner=smoothstep(.50,1.05,near)*(.02+.26*abs(q.x-.5));
      return smoothstep(.32,.58,n-corner+.09);
    }
    void main() {
      vec2 q=vec2(-.06,.54)+uv*vec2(1.12,.64);
      float top=crest(clamp(q.x,0.,1.));
      float near=clamp((q.y-top-.004)/(1.13-top),0.,1.);
      pixel=vec4(breeze(q,t),breeze(q,t-.34).x,sunlight(q,near))/3.+.5;
    }`;
  // The thatch between the stems. It is only seen through gaps.
  const groundFragment=common+`
    in vec2 uv;
    out vec4 pixel;
    void main() {
      vec2 q=vec2(uv.x,1.-uv.y*.42);
      float d=(q.y-crest(q.x))*screen.y;
      float cover=smoothstep(1.,4.,d);
      float near=clamp(d/screen.y/(1.13-crest(q.x)),0.,1.);
      vec3 c=haze(gouache(.12+.40*weather(q).w),near);
      pixel=vec4(c*cover,cover);
    }`;
  const bladeVertex=common+`
    layout(location=0) in vec4 plant; // root (CSS px), length, half width
    layout(location=1) in vec4 habit; // lean, droop, seed, nearness
    uniform float pixels;
    uniform int last;
    uniform bool stirred;
    out float tone;
    out vec2 leaf;      // height along the blade, distance from the midrib
    out vec4 wash;      // haze and cool light to add, share of the paint to keep
    out float halfWidth, rim, roll;
    void main() {
      int joint=gl_VertexID/2;
      float edge=float(gl_VertexID%2)*2.-1.;
      float along=float(joint)/float(last);
      float seed=habit.z, near=habit.w;
      vec2 root=plant.xy, q=root/screen;

      vec4 now=weather(q);
      float lag=now.z-now.x;
      vec2 wind=now.xy+vec2(lag*hash(seed+1.7),0.);
      vec2 reach=plant.z*.55*vec2(sin(habit.x),-cos(habit.x));
      vec3 press=stirred ? .45*touch(root+reach)+.55*touch(root+1.6*reach) : vec3(0.);
      float push=mix(press.x,press.z,.34);
      float flutter=sin(t*(2.1+2.4*hash(seed+5.))+seed*40.)*(.018+.030*abs(wind.x));
      float sway=-(.23*wind.x+.08*wind.y)*(1.-.7*abs(push));
      float whip=-.20*lag+flutter;
      float length_=plant.z*(1.-.30*abs(press.y));

      vec2 p=root, dir=vec2(0.,-1.);
      for(int j=0;j<=joint;j++) {
        float s=float(j)/float(last);
        float angle=habit.x+habit.y*s*s
          +(sway+1.32*push)*(.30+.70*s)+whip*s*s;
        dir=vec2(sin(angle),-cos(angle));
        if(j<joint) p+=dir*length_/float(last);
      }

      // A ribbon turns about its own axis, so its visible width changes.
      float spin=6.2832*hash(seed+7.7)+(hash(seed+9.2)-.5)*2.6*along+.35*wind.x*along;
      float facing=abs(cos(spin));
      float profile=pow(max(0.,1.-along),.62)*(.80+.75*along);
      halfWidth=plant.w*profile*mix(.34,1.,facing);
      // Nearest blades sit just in front of the plane of focus.
      rim=(.55+.65*smoothstep(.85,1.,near)*screen.y/1000.*pixels)/pixels;
      float side=(halfWidth+rim)*edge;
      p+=vec2(-dir.y,dir.x)*side;

      // Blades share the light of their patch, then vary a little like
      // neighbouring brush strokes. The root sinks into the mass below.
      float sun=now.w;
      float a=hash(seed+11.), b=hash(seed+13.);
      tone=.13+.47*sun+.34*(b-.5)*mix(.6,1.,near)+(.12+.16*sun)*(along*1.5-.5)
        +.07*wind.x*along-.12*abs(push);
      vec2 mirror=normalize(vec2(-.62,-.78));
      float cross_=dir.x*mirror.y-dir.y*mirror.x;
      tone+=.17*exp(-cross_*cross_*16.)*facing*along*(.35+.65*sun);
      float cool=step(.80,a)*(1.-.55*sun);
      roll=sin(spin);
      leaf=vec2(along,side);
      float air=.62*(1.-smoothstep(0.,.26,near)), chill=.55*cool;
      wash=vec4(mix(vec3(.36,.73,.60)*(.45+.95*tone)*chill,vec3(.68,.90,.56),air),(1.-chill)*(1.-air));
      gl_Position=vec4(2.*p.x/screen.x-1.,1.-(p.y/screen.y-.58)*(2./.42),0.,1.);
    }`;
  const bladeFragment=`#version 300 es
    precision mediump float;
    uniform sampler2D ramp;
    in float tone;
    in vec2 leaf;
    in vec4 wash;
    in highp float halfWidth, rim;
    in float roll;
    out vec4 pixel;
    void main() {
      // Share of the pixel that lies on the ribbon. A tip thinner than a pixel
      // fades smoothly instead of flickering.
      highp float side=leaf.y;
      float cover=clamp((min(side+rim,halfWidth)-max(side-rim,-halfWidth))/(2.*rim),0.,1.);
      // A folded leaf is two flat tones that meet at the midrib.
      float across=side/max(halfWidth,.01)*(roll>=0.?1.:-1.)+.5*roll;
      float fold=clamp(across*2.8,-.5,.5);
      pixel=vec4(texture(ramp,vec2(tone+fold*.13,.5)).rgb*wash.a+wash.rgb,cover);
    }`;
  // The paint ramp in short steps, as if laid down in single strokes.
  const rampFragment=common+`
    in vec2 uv;
    out vec4 pixel;
    void main() {
      float level=uv.x*7.;
      float v=mix(uv.x,(floor(level)+smoothstep(.30,.70,fract(level)))/7.,.75);
      pixel=vec4(gouache(clamp(v,0.,1.)),1.);
    }`;

  // A flower is a bending stem and a tilted disc in one strip. It follows the
  // same wind and the same pointer contact as the blades around it.
  const flowerVertex=common+`
    layout(location=0) in vec4 plant; // root (CSS px), stem length, head radius
    layout(location=1) in vec4 habit; // lean, species, seed, nearness
    uniform float pixels;
    uniform bool stirred;
    out vec2 at;
    out float unit, lit;
    flat out vec4 kind; // species, seed, nearness, head
    void main() {
      const int joints=${STEM};
      int id=gl_VertexID;
      bool head=id>2*joints+2;
      float seed=habit.z, near=habit.w;
      vec2 root=plant.xy, q=root/screen;
      vec4 now=weather(q);
      float lag=now.z-now.x;
      vec2 wind=now.xy+vec2(lag*hash(seed+1.7),0.);
      vec2 reach=plant.z*.55*vec2(sin(habit.x),-cos(habit.x));
      vec3 press=stirred ? .45*touch(root+reach)+.55*touch(root+1.6*reach) : vec3(0.);
      float push=mix(press.x,press.z,.34);
      float nod=sin(t*(1.5+1.1*hash(seed+5.))+seed*40.)*(.02+.04*abs(wind.x));
      float sway=-(.20*wind.x+.07*wind.y)*(1.-.7*abs(push));
      float whip=-.18*lag+nod;

      int joint=head?joints:min(id,2*joints+1)/2;
      vec2 p=root, dir=vec2(0.,-1.);
      float angle=habit.x;
      for(int j=0;j<=joint;j++) {
        float s=float(j)/float(joints);
        angle=habit.x*(1.+.8*s*s)+(sway+1.25*push)*(.30+.70*s)+whip*s*s;
        dir=vec2(sin(angle),-cos(angle));
        if(j<joint) p+=dir*plant.z*(1.-.30*abs(press.y))/float(joints);
      }
      lit=now.w;
      kind=vec4(habit.y,seed,near,head?1.:0.);
      if(head) {
        int corner=max(id-2*joints-4,0);
        at=vec2(corner%2==0?-1.:1.,corner<2?-1.:1.)*1.12;
        // Most heads look up at the sun, so the disc is seen at an angle.
        float open=mix(.50,.95,hash(seed+21.));
        float turn=angle*.8+(hash(seed+23.)-.5)*.5;
        vec2 e=at*plant.w*vec2(1.,open);
        p+=vec2(e.x*cos(turn)-e.y*sin(turn),e.x*sin(turn)+e.y*cos(turn));
        unit=plant.w*pixels*mix(open,1.,.4);
      } else {
        float edge=float(min(id,2*joints+1)%2)*2.-1.;
        float wide=max(.45,plant.w*.075);
        at=vec2(edge*(wide+.6/pixels),wide);
        unit=pixels;
        p+=vec2(-dir.y,dir.x)*at.x;
      }
      gl_Position=vec4(2.*p.x/screen.x-1.,1.-(p.y/screen.y-.58)*(2./.42),0.,1.);
    }`;
  const flowerFragment=common+palette+`
    in vec2 at;
    in float unit, lit;
    flat in vec4 kind;
    out vec4 pixel;
    void main() {
      float species=kind.x, near=kind.z;
      if(kind.w<.5) {
        float cover=1.-smoothstep(-.6,.6,(abs(at.x)-at.y)*unit);
        pixel=vec4(haze(gouache(.20+.36*lit),near),cover);
        return;
      }
      float soft=.9/unit, r=length(at), a=atan(at.y,at.x)+kind.y*6.2832;
      // 0 daisy, 1 white blossom, 2 yellow, 3 pink cosmos, 4 coral, 5 violet
      bool daisy=species<.5;
      float count=daisy?13.:species>2.5&&species<3.5?8.:5.;
      float wave=abs(cos(.5*count*a));
      float rim=daisy?.60+.38*pow(wave,.55):.66+.31*pow(wave,.42);
      // Every petal has its own length.
      float leaf=floor(count*a/6.2832+.5);
      rim*=.93+.09*hash(mod(leaf,count)+kind.y*17.);
      float cover=1.-smoothstep(rim-soft,rim+soft,r);

      vec3 pale, deep;
      pigment(species,pale,deep);
      // Two flat tones: shade near the heart, on the far petals and in folds.
      float fold=1.-smoothstep(.10,.34,wave);
      float shade=max(1.-smoothstep(.40,.48,r+.10*wave),fold*(1.-smoothstep(.62,.95,r)));
      shade=max(shade,.65*smoothstep(-.02,.06,at.y-.28+.10*cos(a*count)));
      vec3 c=mix(pale,deep,shade*smoothstep(3.,8.,unit)*.85);
      float heart=daisy?.29:.21;
      vec3 pollen=mix(vec3(1.,.82,.12),vec3(.93,.52,.05),smoothstep(-.03,.03,at.y-.05));
      if(species>1.5 && species<2.5) pollen*=vec3(.93,.70,.55);
      c=mix(c,pollen,(1.-smoothstep(heart-soft,heart+soft,r))*smoothstep(1.5,4.,unit));
      c*=mix(vec3(.84,.84,.95),vec3(1.),lit);
      pixel=vec4(mix(c,haze(c,near),.45),cover);
    }`;

  // Loose petals tumble in the air. Turning edge-on makes them flicker.
  const petalVertex=common+`
    layout(location=0) in vec4 plant; // centre (CSS px), radius, angle
    layout(location=1) in vec4 habit; // species, tumble, opacity
    out vec2 at;
    flat out vec3 kind;
    void main() {
      at=vec2(gl_VertexID%2==0?-1.:1.,gl_VertexID<2?-1.:1.);
      vec2 e=at*plant.z*vec2(1.,max(.16,abs(cos(habit.y)))*.72);
      vec2 p=plant.xy+vec2(e.x*cos(plant.w)-e.y*sin(plant.w),e.x*sin(plant.w)+e.y*cos(plant.w));
      kind=habit.xyz;
      gl_Position=vec4(2.*p.x/screen.x-1.,1.-(p.y/screen.y-.58)*(2./.42),0.,1.);
    }`;
  const petalFragment=common+palette+`
    in vec2 at;
    flat in vec3 kind;
    out vec4 pixel;
    void main() {
      // Broad at the outside with a narrow foot, like a cosmos petal.
      float rim=.92-.42*smoothstep(.2,-1.,at.x);
      float d=length(vec2(at.x,at.y/rim));
      float cover=1.-smoothstep(.84,1.,d);
      vec3 pale, deep;
      pigment(kind.x,pale,deep);
      vec3 c=mix(pale,deep,step(cos(kind.y),0.)*.55+.45*(1.-smoothstep(-.75,-.35,at.x)));
      pixel=vec4(c,cover*kind.z);
    }`;

  // Soften the finished grass slightly, then set it in the same ordered
  // grain as the sky. Colours are premultiplied throughout.
  const finishFragment=`#version 300 es
    precision highp float;
    uniform sampler2D scene;
    uniform vec2 texel;
    in vec2 uv;
    out vec4 pixel;
    float bayer(ivec2 p) {
      int x=p.x, a=x^p.y;
      return float(((a&1)<<5)|((x&1)<<4)|((a&2)<<2)|((x&2)<<1)|((a&4)>>1)|((x&4)>>2));
    }
    void main() {
      vec4 c=.25*texture(scene,uv);
      for(int i=-1;i<2;i+=2) {
        float d=float(i);
        c+=.125*(texture(scene,uv+vec2(d,0.)*texel)+texture(scene,uv+vec2(0.,d)*texel));
        c+=.0625*(texture(scene,uv+vec2(d,d)*texel)+texture(scene,uv+vec2(d,-d)*texel));
      }
      if(c.a<.004) { pixel=vec4(0.); return; }
      ivec2 p=ivec2(gl_FragCoord.xy);
      float l=dot(c.rgb,vec3(.2126,.7152,.0722));
      vec3 rank=(vec3(bayer(p),bayer(p+ivec2(5,3)),bayer(p+ivec2(3,5)))-31.5)/64.;
      rank=mix(rank,vec3(rank.x),.6);
      c.rgb+=rank*c.a*mix(.05,.11,smoothstep(.02,.45,l));
      pixel=vec4(clamp(c.rgb,vec3(0.),vec3(c.a)),c.a);
    }`;

  function program(vert,frag) {
    const p=gl.createProgram();
    for(const [type,source] of [[gl.VERTEX_SHADER,vert],[gl.FRAGMENT_SHADER,frag]]) {
      const shader=gl.createShader(type);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS) && !gl.isContextLost()) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(p,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS) && !gl.isContextLost()) throw Error(gl.getProgramInfoLog(p));
    const args={p};
    for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i++) {
      const name=gl.getActiveUniform(p,i).name;
      args[name]=gl.getUniformLocation(p,name);
    }
    return args;
  }
  function texture(unit) {
    const id=gl.createTexture();
    gl.activeTexture(gl.TEXTURE0+unit);
    gl.bindTexture(gl.TEXTURE_2D,id);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    return id;
  }

  let sky,skyMap,bg,mesh,bloom,petal,finish,scene,buffer,loose,plants,slices=[],blooms=[],petals=[],land,brush,clock=null,count=0;
  let quality=1, samples=2900000, least=1, detail=1, inner=[1,1];
  const BRUSH=0, RIDGE=1, SCENE=2, AIR=3, RAMP=4, MAP=[256,128];

  // Sow the hill. Blades shrink and crowd together with distance. Low
  // frequency noise gives neighbours a shared height and direction.
  function sow() {
    const {w,h,ridge}=land, {random,noise,smooth}=MeadowLand;
    const next=random(7);
    const full=Math.round(Math.min(90000,Math.max(12000,36000*w/h)));
    count=Math.round(full*quality);
    let order=new Array(full);
    const far=.15, span=1-far, broad=1/Math.sqrt(quality);
    for(let i=0;i<full;i++) {
      // Inverse sampling keeps the density in step with the blade size.
      const r=next(), s=far*r/(1-r*span);
      const near=.55*s+.45*Math.min(1,r*r*1.02);
      const x=(next()*1.08-.04)*w;
      const top=ridge[Math.min(ridge.length-1,Math.max(0,Math.floor(x/w*ridge.length)))];
      const y=(top+.004+(1.13-top)*near)*h;
      const scale=far+span*1.12*near**.86;
      const u=x/h/scale, v=y/h/scale;
      const tuft=noise(u*5.2+40,v*5.2+9), sweep=noise(x/h*2.6+3,near*4.2+1);
      const length=.172*h*scale*(.50+.62*tuft+.44*next());
      const width=Math.max(.42,h*.0036*scale*(.5+.95*next()))*broad;
      const stray=next()-.5;
      const lean=-.34+1.15*(sweep-.5)+.75*(tuft-.5)+1.9*stray*Math.abs(stray)+.34*stray;
      const droop=(lean<0?-1:1)*(.25+1.25*next()*next()+.45*tuft);
      order[i]=[x,y,length,width,lean,droop,next(),near];
    }
    // Thinning keeps the first plants, so the hill does not rearrange itself.
    order=order.slice(0,count).sort((a,b)=>a[1]-b[1]);
    const flowers=blooms=scatter(next);
    petals=[];
    // Blades and flowers use different programs. Alternating them in thin
    // slices from back to front lets the near grass overlap a flower.
    const total=count+flowers.length;
    const data=new Float32Array(total*STRIDE);
    order.concat(flowers).forEach((plant,i)=>data.set(plant,i*STRIDE));
    slices=[];
    for(let n=0,i=0,j=0;n<SLICES;n++) {
      const end=n+1===SLICES ? count : Math.round(count*(n+1)/SLICES);
      const y=end<count ? order[end][1] : Infinity;
      let k=j;
      while(k<flowers.length && flowers[k][1]<y) k++;
      // Short distant blades look the same with fewer joints.
      let tall=0;
      for(let m=i;m<end;m++) tall=Math.max(tall,order[m][2]);
      slices.push([i,end-i,count+j,k-j,Math.min(7,Math.max(3,Math.round(1.6+tall/22)))]);
      i=end; j=k;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    canvas.dataset.flowers=flowers.length;
    canvas.dataset.blades=count;
  }
  // Flowers grow in loose drifts, each with a dominant species.
  function scatter(next) {
    const {w,h,ridge}=land, {noise}=MeadowLand;
    const list=[], wanted=Math.round(Math.min(1700,Math.max(260,820*w/h)));
    for(let tries=0;list.length<wanted && tries<wanted*12;tries++) {
      const r=next(), s=.15*r/(1-r*.85), near=.02+.96*(.6*s+.4*r*r);
      const x=next()*w;
      const top=ridge[Math.min(ridge.length-1,Math.floor(x/w*ridge.length))];
      const scale=.15+.95*near**.86;
      const u=(x/h-.5*w/h)/(near+.16), v=1.6/(near+.16);
      const drift=noise(u*1.5+60,v*2.1+20);
      if(next()>Math.max(.05,(drift-.42)*3.4)) continue;
      const patch=noise(u*.9+15,v*1.3+90)+.34*(next()-.5);
      const species=next()<.05 ? 5 : patch<.36 ? 3 : patch<.50 ? 1 : patch<.68 ? 0 : patch<.80 ? 2 : 4;
      const size=[.0150,.0165,.0135,.0175,.0145,.0115][species];
      const y=(top+.004+(1.13-top)*near)*h, stem=h*.158*scale*(.72+.42*next());
      // Leave the footer text and icons on plain grass.
      if(y-stem>h-95 && (x<215 || x>w-185)) continue;
      list.push([x,y,stem,
        Math.max(1.5,h*size*scale*(.78+.45*next())),.75*(next()-.5),species,next(),near]);
    }
    return list.sort((a,b)=>a[1]-b[1]);
  }
  function setup() {
    sky=program(groundVertex,airFragment);
    bg=program(groundVertex,groundFragment);
    mesh=program(bladeVertex,bladeFragment);
    bloom=program(flowerVertex,flowerFragment);
    petal=program(petalVertex,petalFragment);
    finish=program(groundVertex,finishFragment);
    buffer=gl.createBuffer();
    loose=gl.createBuffer();
    plants=gl.createVertexArray();
    gl.bindVertexArray(plants);
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    for(let i=0;i<2;i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i,1);
    }
    gl.bindVertexArray(null);
    texture(BRUSH);
    texture(RIDGE);
    const target=texture(SCENE);
    scene=gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER,scene);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target,0);
    // Half floats keep the slow sway free of steps where they are supported.
    const fine=gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    const map=texture(AIR);
    gl.texImage2D(gl.TEXTURE_2D,0,fine ? gl.RGBA16F : gl.RGBA8,MAP[0],MAP[1],0,gl.RGBA,fine ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,null);
    skyMap=gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER,skyMap);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,map,0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    const strip=texture(RAMP);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,512,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    const once=gl.createFramebuffer(), paint=program(groundVertex,rampFragment);
    gl.bindFramebuffer(gl.FRAMEBUFFER,once);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,strip,0);
    gl.viewport(0,0,512,1);
    gl.useProgram(paint.p);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.deleteFramebuffer(once);
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    for(const pass of [sky,bg,mesh,bloom,petal,finish]) {
      gl.useProgram(pass.p);
      for(const [name,unit] of [['brush',BRUSH],['ridge',RIDGE],['scene',SCENE],['air',AIR],['ramp',RAMP]]) {
        if(pass[name]) gl.uniform1i(pass[name],unit);
      }
    }
  }
  function setScene(map,b) {
    land=map; brush=b;
    const {w,h}=land;
    // The grass is softened anyway, so samples beyond this budget show nothing.
    const ratio=Math.min(2,Math.max(1,devicePixelRatio||1),Math.max(least,Math.sqrt(samples/(w*h))));
    canvas.width=Math.round(w*ratio);
    canvas.height=Math.round(h*.42*ratio);
    // Blades may be drawn smaller than the canvas. The finishing pass blurs
    // and dithers at full size, which hides the difference.
    inner=[Math.round(canvas.width*detail),Math.round(canvas.height*detail)];
    gl.activeTexture(gl.TEXTURE0+RIDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.R16F,land.ridge.length,1,0,gl.RED,gl.FLOAT,land.ridge);
    for(const pass of [sky,bg,mesh,bloom,petal]) {
      gl.useProgram(pass.p);
      gl.uniform2f(pass.screen,w,h);
      if(pass.grid) gl.uniform2f(pass.grid,b.cols*b.pitch,b.rows*b.pitch);
      if(pass.pixels) gl.uniform1f(pass.pixels,ratio*detail);
    }
    gl.activeTexture(gl.TEXTURE0+SCENE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,inner[0],inner[1],0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.useProgram(finish.p);
    // Just under one CSS pixel on a desktop and half of that on a phone.
    const blur=ratio*Math.min(.85,Math.max(.4,w/1700));
    gl.uniform2f(finish.texel,blur/canvas.width,blur/canvas.height);
    sow();
    b.dirty=true;
    clock=null;
    canvas.dataset.renderer='webgl2';
  }
  // Lighter settings for slower hardware. Fewer blades grow a little wider, so
  // the hill stays closed.
  function setQuality(density,budget,floor,share) {
    quality=density;
    samples=budget;
    least=floor;
    detail=share;
    if(land) setScene(land,brush);
  }
  // Integrated and mobile graphics share memory with the rest of the machine.
  function modest() {
    const info=gl.getExtension('WEBGL_debug_renderer_info');
    const name=String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    if(/nvidia|geforce|quadro|radeon (rx|pro)|\barc\b/i.test(name)) return false;
    return /intel|radeon|vega|mesa|llvmpipe|swiftshader|basic render|mali|adreno|powervr/i.test(name);
  }
  // A hard swipe knocks petals off the flowers it actually hits.
  const PETALS=70;
  function shed(x,y,dx,dy,power) {
    const reach=brush.radius*.6, length=Math.hypot(dx,dy)||1;
    let left=Math.random()<(power-.45)*.9 ? 1+(power>.85) : 0;
    for(let n=0;left && n<60 && petals.length<PETALS && blooms.length;n++) {
      const [rx,ry,stem,size,lean,species]=blooms[Math.floor(Math.random()*blooms.length)];
      const hx=rx+Math.sin(lean*1.3)*stem, hy=ry-Math.cos(lean*1.3)*stem;
      if(Math.hypot(hx-x,hy-y)>reach) continue;
      const kick=power*land.h*(.10+.16*Math.random());
      petals.push({x:hx,y:hy,vx:dx/length*kick,vy:dy/length*kick*.35-land.h*(.13+.15*Math.random()),
        size:Math.max(3.4,size*(.5+.22*Math.random())),species,age:0,life:2.2+1.8*Math.random(),
        angle:6.28*Math.random(),spin:(Math.random()-.5)*5,tumble:6.28*Math.random(),rate:3+4*Math.random()});
      left--;
    }
  }
  function drift(dt) {
    const {h}=land, drag=Math.exp(-1.5*dt);
    for(const p of petals) {
      p.age+=dt;
      p.tumble+=p.rate*dt;
      p.angle+=p.spin*dt;
      p.vx=p.vx*drag+(Math.sin(p.tumble*.6)*.05-.012)*h*dt;
      // They fall slowly and slip sideways, faster while edge-on.
      p.vy=p.vy*drag+(.05+.05*Math.abs(Math.sin(p.tumble)))*h*dt;
      p.x+=p.vx*dt;
      p.y+=p.vy*dt;
    }
    petals=petals.filter(p=>p.age<p.life && p.y<1.02*h);
    if(!petals.length) return;
    const data=new Float32Array(petals.length*STRIDE);
    petals.forEach((p,i)=>{
      const fade=Math.min(1,p.age*12,(p.life-p.age)*1.8,Math.max(0,(p.y/h-.59)*22));
      data.set([p.x,p.y,p.size,p.angle,p.species,p.tumble,fade,0],i*STRIDE);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER,loose);
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);
    pass(petal,4,0,petals.length);
  }
  function pass(program,vertices,first,amount) {
    if(!amount) return;
    gl.useProgram(program.p);
    for(let i=0;i<2;i++) gl.vertexAttribPointer(i,4,gl.FLOAT,false,4*STRIDE,first*4*STRIDE+i*16);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,vertices,amount);
  }
  function draw(time) {
    if(gl.isContextLost()) return;
    const dt=clock===null ? 0 : Math.min(.1,Math.max(0,time-clock));
    clock=time;
    if(brush.dirty) {
      gl.activeTexture(gl.TEXTURE0+BRUSH);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,brush.cols,brush.rows,0,gl.RGB,gl.UNSIGNED_BYTE,brush.texture);
      brush.dirty=false;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,skyMap);
    gl.viewport(0,0,MAP[0],MAP[1]);
    gl.useProgram(sky.p);
    gl.uniform1f(sky.t,time);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.viewport(0,0,inner[0],inner[1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER,scene);
    gl.useProgram(bg.p);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.enable(gl.BLEND);
    for(const {p,t,stirred} of [mesh,bloom]) {
      gl.useProgram(p);
      gl.uniform1f(t,time);
      gl.uniform1i(stirred,brush.active ? 1 : 0);
    }
    gl.bindVertexArray(plants);
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    for(const [blade,blades,flower,flowers,joints] of slices) {
      gl.useProgram(mesh.p);
      gl.uniform1i(mesh.last,joints);
      pass(mesh,2*joints+2,blade,blades);
      pass(bloom,2*STEM+8,flower,flowers);
    }
    drift(dt);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.useProgram(finish.p);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  setup();
  canvas.addEventListener('webglcontextlost',event=>event.preventDefault());
  canvas.addEventListener('webglcontextrestored',()=>{
    const time=clock;
    setup();
    setScene(land,brush);
    draw(time||0);
  });
  return {gpu:true,modest:modest(),setScene,setQuality,draw,shed};
}

// Canvas 2D keeps the projected stems and the brush.
function canvasField(canvas) {
  const ctx=canvas.getContext('2d');
  const {smooth}=MeadowLand;
  let land,brush,ground,strands,share=1;
  function setQuality(density) {
    share=density;
    if(land) setScene(land,brush);
  }
  function setScene(map,b) {
    land=map;brush=b;
    const {w,h,blades,base}=map;
    const scale=Math.min(map.ratio,Math.max(1,780/w));
    const W=canvas.width=base.width,H=canvas.height=base.height;
    ctx.setTransform(W/w,0,0,H/(h*.42),0,0);
    ground=document.createElement('canvas');
    ground.width=Math.max(1,Math.round(w*scale));
    ground.height=Math.max(1,Math.round(h*.42*scale));
    const ctx2=ground.getContext('2d',{willReadFrequently:true});
    ctx2.drawImage(base,0,0,ground.width,ground.height);
    const data=ctx2.getImageData(0,0,ground.width,ground.height);
    strands=[];
    const skip=16*Math.round(1/share);
    for(let k=0;k<blades.length;k+=skip) {
      const x=blades[k],y=blades[k+1];
      const cx=x+blades[k+4]+blades[k+6]+blades[k+8];
      const cy=y+blades[k+5]+blades[k+7]+blades[k+9];
      const tx=cx+blades[k+10]+blades[k+12]+blades[k+14];
      const ty=cy+blades[k+11]+blades[k+13]+blades[k+15];
      if(cx<0 || cx>=w)continue;
      const sy=Math.max(cy,(map.ridge[Math.floor(cx*map.ratio)]+.019)*h);
      const i=(Math.floor((sy-h*.58)*scale)*ground.width+Math.floor(cx*scale))*4;
      if(!data.data[i+3])continue;
      const depth=y/h-map.ridge[Math.floor(x*map.ratio)];
      const spread=smooth(.001,.043,depth);
      const tint='rgb('+data.data[i]+','+data.data[i+1]+','+data.data[i+2]+')';
      const width=Math.min(1.04,blades[k+2])*(1-spread)+blades[k+2]*spread;
      strands.push({k,x,y,cx,cy,tx,ty,spread,tint,width,visibility:smooth(-.002,.011,depth)});
    }
    canvas.dataset.renderer='canvas';
    canvas.dataset.blades=map.count;
  }
  function wave(x,y,time) {
    const u=x/land.w, v=y/land.h-.7;
    const arc=.84*Math.sin(5.3*u+9.2*v-.17*time)+.42*Math.sin(8.7*u-6.1*v+.29*time);
    const phase=12.2*u+11.5*v+.78*time+arc;
    const gust=Math.sin(6.05*u+9.1*v+.39*time+.5*Math.sin(.12*time+11*v));
    return (.69*Math.sin(phase)+.30*Math.sin(18.8*u-10.4*v+1.12*time+.87*Math.sin(.46*phase+1.9))
          +.16*Math.sin(35*u+24*v+1.94*time+1.35*arc))*(1+.21*gust)+.14*gust;
  }
  function draw(time) {
    const {w,h,blades}=land;
    ctx.clearRect(0,0,w,h);
    ctx.drawImage(ground,0,0,w,h*.42);
    const top=h*.58;
    for(const {k,x,y,cx,cy,tx,ty,spread,tint,width,visibility} of strands) {
      const press=brush.active ? .60*brush.sample(brush.leanX,cx,cy)+.40*brush.sample(brush.leanX,tx,ty) : 0;
      const turn=brush.active ? .60*brush.sample(brush.turn,cx,cy)+.40*brush.sample(brush.turn,tx,ty) : 0;
      const drive=(-.9*wave(x,y,time)*(1-.73*Math.abs(press))+1.46*press+.78*turn)*(.78+.22*spread);
      const lag=.67*(turn-press)+.078*Math.sin(k*.15+1.92*time);
      let px=x,py=y-top,mx=x,my=py;
      for(let n=0;n<6;n++) {
        const s=(n+.5)/6,theta=(drive+lag*s)*s*(.38+.62*s);
        const c=Math.cos(theta),r=Math.sin(theta);
        const dx=blades[k+4+2*n],dy=blades[k+5+2*n];
        px+=c*dx-r*dy;py+=r*dx+c*dy;
        if(n===2){mx=px;my=py;}
      }
      const dx=px-x,dy=py-y+top;
      const reach=width/Math.max(1,Math.hypot(dx,dy));
      const nx=-dy*reach,ny=dx*reach;
      const ridge=land.ridge[Math.max(0,Math.min(land.ridge.length-1,Math.floor(px*land.ratio)))];
      ctx.globalAlpha=(.44+.32*Math.abs(press))*visibility*smooth(-.033,-.006,(py+top)/h-ridge);
      ctx.fillStyle=tint;
      ctx.beginPath();
      ctx.moveTo(x-nx,y-top-ny);
      ctx.quadraticCurveTo(2*mx-(x+px)*.5-nx,2*my-(y-top+py)*.5-ny,px,py);
      ctx.quadraticCurveTo(2*mx-(x+px)*.5+nx,2*my-(y-top+py)*.5+ny,x+nx,y-top+ny);
      ctx.fill();
    }
    ctx.globalAlpha=1;
  }
  return {modest:true,setScene,setQuality,draw};
}
