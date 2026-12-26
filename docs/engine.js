// HDR renderer: lensed black hole, ray-traced desert and pyramids,
// GPU particles, bloom and a filmic grade. WebGL2, no dependencies.
(() => {
'use strict';
const canvas = document.getElementById('c');
const capture = new URLSearchParams(location.search).has('capture');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LOOP = 6; // every animation repeats after this many seconds

const HEAD = `#version 300 es
precision highp float;
#define TAU 6.28318530718
#define LOOP ${LOOP}.0
`;

const QUAD = HEAD + `
out vec2 vUv;
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);vUv=p;gl_Position=vec4(p*2.-1.,0,1);}`;

const COMMON = `
uniform vec2 res, holeC;
uniform float time, dist, yaw, pitch;
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
void holeCam(out vec3 ro,out vec3 f,out vec3 r,out vec3 u){
  ro=dist*vec3(cos(pitch)*sin(yaw),sin(pitch),cos(pitch)*cos(yaw));
  f=normalize(-ro);r=normalize(cross(f,vec3(0,1,0)));u=cross(r,f);
}
mat2 roll(float a){return mat2(cos(a),-sin(a),sin(a),cos(a));}
`;

const SCENE_BODY = COMMON + `
uniform float horizon, camX;
uniform sampler2D land;
uniform float stride;
in vec2 vUv; out vec4 o;

float noise(vec3 x){
  vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*noise(p);p=p*2.03+1.7;a*=.5;}return s;}

vec3 blackbody(float k){
  float t=clamp(k,1000.,20000.)/100.;
  vec3 c;
  c.r=t<=66.?1.:clamp(1.292936*pow(t-60.,-.1332047),0.,1.);
  c.g=t<=66.?clamp(.3900816*log(t)-.6318414,0.,1.):clamp(1.1298909*pow(t-60.,-.0755148),0.,1.);
  c.b=t>=66.?1.:(t<=19.?0.:clamp(.5432068*log(t-10.)-1.1962541,0.,1.));
  return pow(c,vec3(2.2));
}

vec3 sky(vec3 d){
  vec3 c=vec3(0);
  for(int k=0;k<3;k++){
    float sc=70.+float(k)*95.;
    vec3 g=d*sc,id=floor(g);
    float h=hash(id+float(k)*31.);
    if(h>.972){
      vec3 off=vec3(hash(id+1.),hash(id+2.),hash(id+3.))-.5;
      float l=length(fract(g)-.5-off*.5);
      float m=pow(hash(id+4.),5.);
      float tw=.8+.2*sin(TAU*time/LOOP*(1.+floor(h*4.))+h*90.);
      c+=blackbody(3000.+hash(id+5.)*9000.)*smoothstep(.22,0.,l)*(.3+m*7.)*tw;
    }
  }
  float band=exp(-pow(dot(d,normalize(vec3(.35,.9,-.25)))*3.2,2.));
  float dust=fbm(d*9.);
  c+=vec3(.03,.016,.011)*band*pow(fbm(d*3.5),2.)*3.*smoothstep(.75,.35,dust);
  c+=vec3(.006,.008,.018)*pow(fbm(d*2.+4.),3.)*4.;
  return c;
}

// Flow-mapped turbulence: two phases cross-fade so the pattern never winds up.
float streaks(float r,float a,float w){
  float n=0.,total=0.;
  for(int k=0;k<2;k++){
    float ph=fract(time/LOOP+float(k)*.5);
    float wt=1.-abs(2.*ph-1.);
    float an=a+w*(ph-.5)*LOOP+float(k)*2.4;
    vec3 q=vec3(cos(an)*2.6,sin(an)*2.6,r*3.4);
    q+=noise(q*1.7)*.9;
    n+=wt*fbm(q);total+=wt;
  }
  return n/total;
}

vec4 disk(vec3 p,vec3 v){
  float r=length(p.xz);
  if(r<2.4||r>12.5)return vec4(0);
  float a=atan(p.z,p.x)+r*.55;
  float n=streaks(r,a,5.5/pow(r,1.5));
  float fine=noise(vec3(r*14.,cos(a)*3.,sin(a)*3.));
  float fil=smoothstep(.3,.78,n)*(.55+.9*fine);
  float fade=smoothstep(2.4,3.1,r)*smoothstep(12.5,5.5,r);
  float beta=clamp(sqrt(.5/(r-1.)),0.,.62);
  vec3 orbit=normalize(vec3(-p.z,0.,p.x));
  float dop=sqrt(1.-beta*beta)/(1.-beta*dot(orbit,-normalize(v)));
  float g=dop*sqrt(max(1.-1./r,0.));
  float temp=4900.*pow(3./r,.75)*g;
  float flux=pow(3./r,2.3)*pow(g,3.2)*2.3;
  return vec4(blackbody(temp)*flux*(.25+fil*1.6),clamp(fade*(fil*1.25+.08),0.,1.));
}

vec3 blackHole(vec2 uv){
  vec2 q=roll(-.14)*(uv-holeC);
  vec3 ro,f,r,u;holeCam(ro,f,r,u);
  vec3 v=normalize(f*1.6+r*q.x+u*q.y);
  vec3 p=ro,h=cross(p,v);
  float h2=dot(h,h),alpha=0.,glow=0.;
  vec3 col=vec3(0);bool fell=false;
  // Rays that pass far from the hole only need a weak deflection.
  float b=sqrt(h2);
  if(b>18.)return sky(normalize(v-(ro-v*dot(ro,v))*2./h2));
  for(int i=0;i<260;i++){
    if(float(i)*stride>=260.)break;
    float d=length(p);
    if(d<1.){fell=true;break;}
    if(d>max(32.,dist+8.)&&dot(p,v)>0.)break;
    float dt=clamp(.075*d,.04,1.1)*stride;
    if(i==0)dt*=hash(vec3(gl_FragCoord.xy,1.));
    v+=-1.5*h2*p/pow(d,5.)*dt;
    vec3 n=p+v*dt;
    if(p.y*n.y<0.){
      vec3 x=mix(p,n,p.y/(p.y-n.y));
      vec4 s=disk(x,v);
      col+=(1.-alpha)*s.a*s.rgb;
      alpha+=(1.-alpha)*s.a;
    }
    float rr=length(p.xz);
    float haze=exp(-abs(p.y)*4.)*smoothstep(2.6,3.4,rr)*smoothstep(11.,4.,rr);
    col+=(1.-alpha)*haze*dt*vec3(1.,.42,.1)*.025;
    glow+=dt*.004/(d*d*d)*(1.-alpha);
    p=n;
    if(alpha>.995)break;
  }
  if(!fell)col+=(1.-alpha)*sky(normalize(v));
  return col+glow*vec3(1.,.6,.28);
}

// Desert ------------------------------------------------------------
const vec4 PYR[4]=vec4[4](vec4(-9.5,22.,6.4,8.),vec4(10.5,27.,6.8,8.6),vec4(17.,52.,8.,10.),vec4(-21.,60.,9.,11.));
const vec3 KEY=vec3(-.707,.424,-.566);

float dunes(vec2 p){
  float a=noise(vec3(p*.09,0.)),b=noise(vec3(p*.23+7.,1.));
  float ridge=1.-abs(2.*noise(vec3(p*.14+a*1.5,2.))-1.);
  return (ridge*ridge*.9+a*.5+b*.18-1.05)*smoothstep(3.,14.,length(p));
}

// Exact ray / square pyramid: clip the ray against five planes.
float pyramid(vec3 ro,vec3 rd,vec4 P,out vec3 nor){
  vec3 o=ro-vec3(P.x,-.55,P.y);
  float b=P.z,h=P.w,tn=-1e9,tf=1e9;
  vec3 N[5]=vec3[5](vec3(h,b,0),vec3(-h,b,0),vec3(0,b,h),vec3(0,b,-h),vec3(0,-1,0));
  for(int i=0;i<5;i++){
    float dv=dot(N[i],rd),dist0=dot(N[i],o)-(i<4?b*h:0.);
    if(abs(dv)<1e-6){if(dist0>0.)return -1.;continue;}
    float t=-dist0/dv;
    if(dv<0.){if(t>tn){tn=t;nor=normalize(N[i]);}}else tf=min(tf,t);
  }
  return (tn<tf&&tn>0.)?tn:-1.;
}

float shadow(vec3 p){
  vec3 n;
  for(int i=0;i<4;i++)if(pyramid(p,KEY,PYR[i],n)>0.)return 0.;
  return 1.;
}

vec3 haze(vec3 rd){
  float side=pow(max(dot(normalize(rd.xz),vec2(0,1)),0.),4.);
  return mix(vec3(.006,.006,.012),vec3(.07,.028,.01),side);
}

vec4 desert(vec3 ro,vec3 rd){
  float best=1e9;int hit=-1;vec3 nor=vec3(0),n;
  for(int i=0;i<4;i++){float t=pyramid(ro,rd,PYR[i],n);if(t>0.&&t<best){best=t;nor=n;hit=i;}}
  float tg=1e9;
  if(rd.y<.08){
    float t=.5,prev=0.;
    for(int i=0;i<110;i++){
      vec3 p=ro+rd*t;
      float h=p.y-dunes(p.xz);
      if(h<.002*t){tg=mix(prev,t,.75);break;}
      prev=t;t+=max(h*.55,.02+t*.008);
      if(t>110.||t>best)break;
    }
  }
  float t=min(best,tg);
  if(t>1e8)return vec4(0);
  vec3 p=ro+rd*t,col;
  if(tg<best){
    float e=.03+t*.002,h=dunes(p.xz);
    vec3 N=normalize(vec3(h-dunes(p.xz+vec2(e,0)),e,h-dunes(p.xz+vec2(0,e))));
    float warp=noise(vec3(p.xz*.7,3.))*5.;
    float rip=cos((p.x*.55+p.z)*11.+warp)*exp(-t*.07);
    N=normalize(N+vec3(.55,0,1.)*rip*.16);
    float grain=noise(vec3(p.xz*38.,0.));
    vec3 alb=vec3(.42,.23,.095)*(.78+.3*noise(vec3(p.xz*1.3,5.))+.16*grain*exp(-t*.05));
    float dif=max(dot(N,KEY),0.)*shadow(p+vec3(0,.02,0));
    col=alb*(dif*vec3(.95,.5,.22)+vec3(.018,.022,.055)*(.6+.4*N.y));
    float spark=step(.9965,hash(floor(vec3(p.xz*60.,1.))));
    col+=spark*dif*vec3(1.6,1.1,.6)*exp(-t*.09);
    col+=vec3(.5,.2,.06)*pow(1.-max(dot(N,-rd),0.),4.)*.12;
  }else{
    vec4 P=PYR[hit];
    float u=abs(nor.x)>abs(nor.z)?p.z-P.y:p.x-P.x;
    float course=(p.y+.55)/.3,row=floor(course);
    float bx=u/.62+hash(vec3(row,float(hit),0.))*7.;
    vec3 id=vec3(floor(bx),row,float(hit));
    float fy=fract(course),fx=fract(bx);
    float mortar=smoothstep(0.,.14,fy)*smoothstep(0.,.06,fx)*smoothstep(1.,.94,fx);
    float rough=fbm(p*5.);
    vec3 N=normalize(nor+vec3(0,(fy-.68)*.9,0)+(vec3(noise(p*7.),noise(p*7.+9.),noise(p*7.+17.))-.5)*.55);
    vec3 alb=vec3(.36,.2,.085)*(.55+.6*hash(id))*(.6+.75*rough)*mix(.3,1.,mortar);
    float dif=max(dot(N,KEY),0.)*shadow(p+nor*.02);
    col=alb*(dif*vec3(1.15,.62,.26)+vec3(.016,.02,.05));
    vec3 back=normalize(vec3(0,.35,1.));
    col+=alb*vec3(1.,.45,.14)*max(dot(N,back),0.)*.4;
    col+=vec3(1.,.45,.12)*pow(1.-abs(dot(nor,-rd)),3.)*.09;
    float cap=smoothstep(P.w-.95,P.w-.55,p.y+.55);
    col=mix(col,vec3(3.2,2.,.7)*(.7+.3*rough),cap);
  }
  float fog=1.-exp(-pow(t*.017,1.5));
  return vec4(mix(col,haze(rd),fog),1.);
}

void main(){
  float m=min(res.x,res.y);
  vec2 uv=(2.*gl_FragCoord.xy-res)/m;
  vec3 ro=vec3(camX,1.5,0.);
  vec3 rd=normalize(vec3(uv.x,uv.y-horizon,1.55));
#ifdef LAND
  o=desert(ro,rd);
#else
  vec4 ground=texelFetch(land,ivec2(gl_FragCoord.xy),0);
  vec3 col=ground.rgb;
  if(ground.a<.5){
    col=blackHole(uv);
    float above=max(rd.y,0.);
    col+=haze(rd)*exp(-above*13.)*.7;
    // Beams rising from the two near capstones.
    for(int i=0;i<2;i++){
      vec3 apex=vec3(PYR[i].x,PYR[i].w-.55,PYR[i].y);
      vec2 s=1.55*(apex.xy-ro.xy)/apex.z+vec2(0,horizon);
      float dx=abs(uv.x-s.x),up=uv.y-s.y;
      col+=vec3(1.,.6,.2)*(exp(-dx*220.)*.3+exp(-dx*28.)*.03)*step(0.,up)*exp(-up*2.6);
      col+=vec3(1.,.72,.35)*exp(-length(uv-s)*44.)*.8;
    }
  }
  o=vec4(col,ground.a);
#endif
}`;

const PARTICLE_VS = HEAD + COMMON + `
uniform sampler2D scene;
out vec3 vCol; out float vSoft;
float h(float i,float k){return hash(vec3(mod(i,97.),floor(i/97.),k));}
void main(){
  float i=float(gl_VertexID);
  float m=min(res.x,res.y),px=m/900.;
  float cyc=time/LOOP;
  vec2 ndc;float size,bright;vec3 col;
  if(i<9000.){
    float life=fract(h(i,1.)+cyc*(1.+floor(h(i,2.)*2.)));
    float r=mix(12.,1.7,pow(life,1.3))+(h(i,3.)-.5)*1.2;
    float a=h(i,4.)*TAU+life*life*11.;
    vec3 p=vec3(cos(a)*r,(h(i,5.)-.5)*.35*r*.25,sin(a)*r);
    vec3 ro,f,rt,u;holeCam(ro,f,rt,u);
    vec3 d=p-ro;float z=dot(d,f);
    vec2 q=1.6*vec2(dot(d,rt),dot(d,u))/z;
    bool hidden=z>dist&&length(q)*dist/1.6<2.5;
    vec2 uv=roll(.14)*q+holeC;
    ndc=uv*m/res;
    if(hidden||texture(scene,ndc*.5+.5).a>.5)ndc=vec2(9);
    size=(1.+pow(h(i,6.),6.)*3.5)*px*18./z;
    bright=smoothstep(0.,.12,life)*smoothstep(1.,.85,life)*(.25+pow(h(i,7.),4.)*2.5);
    col=mix(vec3(1.,.28,.04),vec3(1.,.82,.55),life*life);
    vSoft=0.;
  }else{
    float z=pow(h(i,1.),2.);
    float speed=1.+floor(h(i,2.)*2.);
    float x=fract(h(i,3.)+cyc*speed*.5)*2.4-1.2;
    if(speed<1.5)x=fract(h(i,3.)+cyc)*2.4-1.2;
    float y=-1.+pow(h(i,4.),1.8)*1.25+.035*sin(TAU*cyc*2.+h(i,5.)*TAU)-max(0.,-holeC.y)*.0;
    ndc=vec2(x,y);
    bool bokeh=h(i,6.)>.992;
    size=(bokeh?14.+z*26.:1.2+z*3.)*px;
    bright=(bokeh?.09:.22+z*.5)*smoothstep(1.2,.9,abs(x));
    col=vec3(1.,.55,.2);
    vSoft=bokeh?1.:0.;
  }
  gl_Position=vec4(ndc,0,1);
  gl_PointSize=max(size,1.);
  vCol=col*bright*min(size,1.);
}`;

const PARTICLE_FS = HEAD + `
in vec3 vCol; in float vSoft; out vec4 o;
void main(){
  float d=length(gl_PointCoord-.5)*2.;
  float a=vSoft>.5?smoothstep(1.,.75,d)*(.6+.4*d):exp(-d*d*3.5);
  o=vec4(vCol*a,0.);
}`;

const DOWN = HEAD + `
uniform sampler2D tex; uniform vec2 texel; uniform float cut;
in vec2 vUv; out vec4 o;
void main(){
  vec3 c=texture(tex,vUv).rgb*4.;
  c+=texture(tex,vUv+texel*vec2(1,1)).rgb+texture(tex,vUv+texel*vec2(-1,1)).rgb;
  c+=texture(tex,vUv+texel*vec2(1,-1)).rgb+texture(tex,vUv+texel*vec2(-1,-1)).rgb;
  c/=8.;
  float l=max(c.r,max(c.g,c.b));
  o=vec4(c*max(l-cut,0.)/max(l,1e-4),1.);
}`;

const UP = HEAD + `
uniform sampler2D tex; uniform vec2 texel;
in vec2 vUv; out vec4 o;
void main(){
  vec3 c=vec3(0);
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)
    c+=texture(tex,vUv+texel*vec2(x,y)).rgb*float((2-abs(x))*(2-abs(y)));
  o=vec4(c/16.,1.);
}`;

const GRADE = HEAD + `
uniform sampler2D scene, bloom, streak; uniform float time, fade;
in vec2 vUv; out vec4 o;
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){
  vec2 c=vUv-.5;
  float ca=dot(c,c)*.006;
  vec3 col=vec3(texture(scene,vUv-c*ca).r,texture(scene,vUv).g,texture(scene,vUv+c*ca).b);
  col+=texture(bloom,vUv).rgb*.2;
  vec3 s=vec3(0);
  for(int i=-12;i<=12;i++){float w=1.-abs(float(i))/13.;s+=texture(streak,vUv+vec2(float(i)*.016,0)).rgb*w*w;}
  col+=s*vec3(.5,.45,.8)*.01;
  col=aces(col*.95);
  col=pow(col,vec3(1./2.2));
  col*=1.-dot(c,c)*.55;
  float n=fract(sin(dot(gl_FragCoord.xy+fract(time*7.)*91.,vec2(12.9898,78.233)))*43758.5453);
  col+=(n-.5)*.028;
  o=vec4(col*fade,1.);
}`;

function fallback(err) {
  if (err) console.error(err);
  canvas.remove(); // the poster behind it remains
}

const gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: capture });

const parallel = gl && gl.getExtension('KHR_parallel_shader_compile');
function program(vs, fs) {
  const p = gl.createProgram();
  const shaders = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, src]) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    gl.attachShader(p, sh);
    return sh;
  });
  gl.linkProgram(p);
  return { p, shaders, u: {} };
}

async function ready(prog) {
  while (parallel && !gl.getProgramParameter(prog.p, parallel.COMPLETION_STATUS_KHR)) {
    await new Promise(r => setTimeout(r, 30));
  }
  if (!gl.getProgramParameter(prog.p, gl.LINK_STATUS)) {
    throw new Error(prog.shaders.map(sh => gl.getShaderInfoLog(sh)).join() + gl.getProgramInfoLog(prog.p));
  }
  for (let i = 0; i < gl.getProgramParameter(prog.p, gl.ACTIVE_UNIFORMS); i++) {
    const name = gl.getActiveUniform(prog.p, i).name;
    prog.u[name] = gl.getUniformLocation(prog.p, name);
  }
}

let P, targets = [], size = '', landKey = '', hdr, stride = 1;
function target(w, h) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, hdr ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  return { t, fb, w, h };
}

function allocate(w, h, sw, sh) {
  const key = [w, h, sw].join();
  if (key === size) return;
  size = key;
  targets.forEach(x => { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.fb); });
  canvas.width = w; canvas.height = h;
  // [0] scene, [1] scene plus particles, [2] cached desert, [3..] bloom chain
  landKey = '';
  targets = [target(sw, sh), target(sw, sh), target(sw, sh)];
  for (let i = 1; i <= 6; i++) targets.push(target(Math.max(sw >> i, 2), Math.max(sh >> i, 2)));
}

function pass(prog, out, textures, set) {
  gl.useProgram(prog.p);
  gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.fb : null);
  gl.viewport(0, 0, out ? out.w : canvas.width, out ? out.h : canvas.height);
  Object.entries(textures).forEach(([name, tx], unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tx.t);
    gl.uniform1i(prog.u[name], unit);
  });
  if (set) set(prog.u);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.activeTexture(gl.TEXTURE0);
}

function render(v) {
  const [scene, lit, land, ...mips] = targets;
  const common = u => {
    gl.uniform2f(u.res, scene.w, scene.h);
    gl.uniform2f(u.holeC, v.holeX, v.holeY);
    gl.uniform1f(u.time, v.time);
    gl.uniform1f(u.dist, v.dist);
    gl.uniform1f(u.yaw, v.yaw);
    gl.uniform1f(u.pitch, v.pitch);
  };
  const view3d = u => { gl.uniform1f(u.horizon, v.horizon); gl.uniform1f(u.camX, v.camX); };
  const key = v.horizon.toFixed(3) + v.camX.toFixed(2);
  if (key !== landKey) {
    landKey = key;
    pass(P.land, land, {}, u => { gl.uniform2f(u.res, land.w, land.h); view3d(u); });
  }
  pass(P.scene, scene, { land }, u => { common(u); view3d(u); gl.uniform1f(u.stride, stride); });

  // Copy the scene, then add particles on top with additive blending.
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scene.fb);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, lit.fb);
  gl.blitFramebuffer(0, 0, scene.w, scene.h, 0, 0, lit.w, lit.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.useProgram(P.dust.p);
  gl.bindFramebuffer(gl.FRAMEBUFFER, lit.fb);
  gl.viewport(0, 0, lit.w, lit.h);
  gl.bindTexture(gl.TEXTURE_2D, scene.t);
  gl.uniform1i(P.dust.u.scene, 0);
  common(P.dust.u);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.drawArrays(gl.POINTS, 0, 9800);
  gl.disable(gl.BLEND);

  let src = lit;
  mips.forEach((m, i) => {
    pass(P.down, m, { tex: src }, u => { gl.uniform2f(u.texel, 1 / src.w, 1 / src.h); gl.uniform1f(u.cut, i ? 0 : 1.2); });
    src = m;
  });
  gl.enable(gl.BLEND);
  for (let i = mips.length - 1; i > 0; i--) {
    pass(P.up, mips[i - 1], { tex: mips[i] }, u => gl.uniform2f(u.texel, 1 / mips[i].w, 1 / mips[i].h));
  }
  gl.disable(gl.BLEND);
  pass(P.grade, null, { scene: lit, bloom: mips[0], streak: mips[2] }, u => { gl.uniform1f(u.time, v.time); gl.uniform1f(u.fade, v.fade); });
}

// Interaction --------------------------------------------------------
let running = !still, dirty = true, time = 2, last = 0, born = 0;
let drag = null, tyaw = 0, tpitch = .1, yaw = 0, pitch = .1, mx = 0, smx = 0, depth = 0;
const net = navigator.connection || {};
const saver = net.saveData || /2g/.test(net.effectiveType || '');
const weak = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
const budget = weak ? 6e5 : 1.5e6;
let scale = 1, spent = 0, frames = 0;
const sharpness = () => Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(budget / (innerWidth * innerHeight))) * scale;

const view = () => {
  const narrow = innerWidth < innerHeight;
  const e = depth * depth * (3 - 2 * depth);
  return {
    time, yaw, fade: 1,
    pitch: pitch + e * .24,
    dist: (narrow ? 27 : 22) - 13 * e,
    holeX: 0,
    holeY: (narrow ? .42 : .3) * Math.max(0, 1 - depth * 2.5),
    horizon: (narrow ? -.7 : -.64) - e * 3.2,
    camX: still ? 0 : smx * 1.6,
  };
};

function frame(ms) {
  requestAnimationFrame(frame);
  if (!born) born = ms;
  const gap = ms - last;
  last = ms;
  const max = document.documentElement.scrollHeight - innerHeight;
  const goal = max > 0 ? Math.min(scrollY / max, 1) : 0;
  const moving = Math.abs(goal - depth) + Math.abs(tyaw - yaw) + Math.abs(tpitch - pitch) + Math.abs(mx - smx) > .002;
  if (!running && !moving && !dirty) return;
  dirty = false;
  const ease = still ? 1 : .06;
  depth += (goal - depth) * ease;
  yaw += (tyaw - yaw) * ease;
  pitch += (tpitch - pitch) * ease;
  smx += (mx - smx) * ease;
  if (running) {
    time += Math.min(gap / 1000, .05);
    // Ignore long gaps: they come from hidden tabs, not from a slow GPU.
    if (gap < 250) { spent += gap; frames++; }
    if (frames >= 40) {
      const average = spent / frames;
      if (average > 26) {
        if (stride < 1.6) stride += .3; else scale = Math.max(scale * .87, .6);
      } else if (average < 18) {
        if (scale < 1) scale = Math.min(scale * 1.08, 1); else stride = Math.max(stride - .15, 1);
      }
      spent = frames = 0;
    }
  }
  const q = sharpness();
  const w = Math.round(innerWidth * q), h = Math.round(innerHeight * q);
  allocate(w, h, w, h);
  const v = view();
  v.fade = still ? 1 : Math.min((ms - born) / 1800, 1);
  if (v.fade < 1) dirty = true;
  render(v);
  canvas.classList.add('live');
  document.getElementById('alt').textContent = 'DISTANCE ' + v.dist.toFixed(1) + ' Rs';
}

try {
  if (!gl) throw new Error('WebGL2 unavailable');
  if (saver && !capture) throw null; // data saver: the poster image stays
  hdr = !!gl.getExtension('EXT_color_buffer_float');
  P = {
    land: program(QUAD, HEAD + '#define LAND\n' + SCENE_BODY), scene: program(QUAD, HEAD + SCENE_BODY), dust: program(PARTICLE_VS, PARTICLE_FS),
    down: program(QUAD, DOWN), up: program(QUAD, UP), grade: program(QUAD, GRADE),
  };
  Promise.all(Object.values(P).map(ready)).then(begin, fallback);
} catch (e) { fallback(e); }

function begin() {
  if (capture) {
    // Still frames for the page poster.
    window.still = (w, h) => {
      allocate(w, h, w, h);
      const narrow = w < h;
      render({ time: 2, yaw: 0, pitch: .1, dist: narrow ? 27 : 22, holeX: 0, holeY: narrow ? .42 : .3, horizon: narrow ? -.7 : -.64, camX: 0, fade: 1 });
      return new Promise(r => canvas.toBlob(r, 'image/webp', .72));
    };
    // Offline renderer for the README banner: window.renderAt(seconds).
    window.renderAt = t => {
      allocate(1200, 480, 1800, 720);
      render({ time: t, yaw: 0, pitch: .1, dist: 19, holeX: 0, holeY: .27, horizon: -.66, camX: 0, fade: 1 });
    };
  } else requestAnimationFrame(frame);
}

addEventListener('resize', () => dirty = true);
addEventListener('pointerdown', e => { if (!e.target.closest('a,button')) drag = [e.clientX, e.clientY, tyaw, tpitch]; });
addEventListener('pointerup', () => drag = null);
addEventListener('pointercancel', () => drag = null);
addEventListener('pointermove', e => {
  mx = e.clientX / innerWidth - .5;
  if (!drag) return;
  tyaw = drag[2] - (e.clientX - drag[0]) * .006;
  tpitch = Math.max(-.6, Math.min(.9, drag[3] + (e.clientY - drag[1]) * .004));
});

for (const card of document.querySelectorAll('.card')) {
  card.addEventListener('pointermove', e => {
    if (still) return;
    const r = card.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    card.style.setProperty('--gx', `${(x + .5) * 100}%`);
    card.style.setProperty('--gy', `${(y + .5) * 100}%`);
    card.style.transform = `rotateY(${x * 18}deg) rotateX(${-y * 18}deg) translateZ(24px)`;
  });
  card.addEventListener('pointerleave', () => card.style.transform = '');
}

const motion = document.getElementById('mot');
motion.textContent = running ? 'PAUSE' : 'PLAY';
motion.onclick = () => { running = !running; motion.textContent = running ? 'PAUSE' : 'PLAY'; };

// Sound: deep drone, desert wind with slow gusts.
let audio = null;
const sound = document.getElementById('snd');
function buildAudio() {
  const ctx = new AudioContext(), master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  const drone = ctx.createBiquadFilter();
  drone.type = 'lowpass'; drone.frequency.value = 190;
  drone.connect(master);
  for (const f of [36.7, 37.1, 55, 73.7]) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = f; g.gain.value = .5;
    o.connect(g).connect(drone); o.start();
  }
  const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const wind = ctx.createBufferSource(), band = ctx.createBiquadFilter(), gust = ctx.createGain();
  wind.buffer = noiseBuffer; wind.loop = true;
  band.type = 'bandpass'; band.frequency.value = 420; band.Q.value = .8;
  gust.gain.value = .5;
  wind.connect(band).connect(gust).connect(master); wind.start();
  for (const [rate, amount, param] of [[.09, 220, band.frequency], [.13, .3, gust.gain]]) {
    const lfo = ctx.createOscillator(), depthGain = ctx.createGain();
    lfo.frequency.value = rate; depthGain.gain.value = amount;
    lfo.connect(depthGain).connect(param); lfo.start();
  }
  return { ctx, master };
}
sound.onclick = () => {
  const on = sound.getAttribute('aria-pressed') !== 'true';
  audio = audio || buildAudio();
  audio.ctx.resume();
  audio.master.gain.setTargetAtTime(on ? .11 : 0, audio.ctx.currentTime, .7);
  sound.setAttribute('aria-pressed', on);
  sound.textContent = on ? 'SOUND ON' : 'SOUND OFF';
};

const glyphs = [0x13080, 0x13171, 0x13193, 0x132F9, 0x131A3, 0x13146, 0x13153, 0x13191, 0x130ED, 0x13216, 0x133CF, 0x13000, 0x1309D, 0x13250];
document.querySelectorAll('.pillar').forEach((el, side) => {
  el.textContent = Array.from({ length: 60 }, (_, i) => String.fromCodePoint(glyphs[(i * 5 + side * 3) % glyphs.length])).join('');
});
})();
