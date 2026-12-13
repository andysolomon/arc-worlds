/**
 * Shading for the surface view.
 *
 * Every material shares one light: the sky table from `atmosphere.ts`, the sun
 * colour that came through it, and the same haze on everything by distance.
 * That is what makes a rock, a mountain and the horizon look like one place.
 */

/** Uniforms and functions common to the sky, the ground and what stands on it. */
export const COMMON = /* glsl */ `
#include <common>
#include <dithering_pars_fragment>
uniform sampler2D uSky;
uniform sampler2D uSoil;
uniform vec3 uSunDir;
uniform vec3 uSun;
uniform vec3 uSkyLight;
uniform vec3 uHaze;
uniform vec3 uDust;
uniform float uExposure;
uniform float uSunAt;
uniform float uCurve;
uniform float uDark;

float phaseOf(float nu, float g) {
  return .0795775*(1.-g*g)/pow(max(1e-4,1.+g*g-2.*g*nu),1.5);
}
// Radiance of the open sky in a direction, with its opacity.
vec4 skyAt(vec3 v) {
  float el = asin(clamp(v.y,0.,1.));
  vec2 h = normalize(v.xz+vec2(1e-5,0.)), s = normalize(uSunDir.xz+vec2(1e-5,0.));
  float az = acos(clamp(dot(h,s),-1.,1.))/PI;
  vec2 uv = vec2(az, sqrt(el/(PI*.5)));
  uv = (uv*vec2(47.,47.)+.5)/vec2(48.,96.);
  vec4 air = texture2D(uSky,uv);
  vec3 dust = texture2D(uSky,uv+vec2(0.,.5)).rgb;
  float nu = dot(v,uSunDir);
  return vec4(air.rgb+dust*vec3(phaseOf(nu,uDust.r),phaseOf(nu,uDust.g),phaseOf(nu,uDust.b)), air.a);
}
// Air between here and there: what it hides, and what it glows with instead.
vec3 throughAir(vec3 color, vec3 view, float dist) {
  vec3 t = exp(-uHaze*dist);
  vec3 v = normalize(vec3(view.x,max(.012,view.y),view.z));
  return color*t + skyAt(v).rgb*(1.-t);
}
// ACES fit (Hill): bright things wash out the way film and eyes wash out.
vec3 develop(vec3 c) {
  c *= uExposure;
  c = mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*c;
  c = (c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081);
  c = clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c,0.,1.);
  // Eyes lose colour in the dark, all but what is bright enough to see it by.
  float dim = uDark*(1.-smoothstep(.12,.4,max(c.r,max(c.g,c.b))));
  return mix(c,dot(c,vec3(.2126,.7152,.0722))*vec3(.78,.96,1.3),dim*.78);
}
float grainAt(vec2 p) { return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))))-.5; }
vec4 finish(vec3 c, float a) {
  vec4 o = linearToOutputTexel(vec4(develop(c),a));
  o.rgb += grainAt(gl_FragCoord.xy)/255.;
  return o;
}
`

export const DOME_VERT = /* glsl */ `
varying vec3 vRay;
void main() {
  vRay = position;
  gl_Position = projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
  // On the far plane, so it fills only what the ground leaves open.
  gl_Position.z = gl_Position.w;
}
`

export const DOME_FRAG = /* glsl */ `
${COMMON}
uniform float uSunRadius;
uniform vec3 uDisc;
uniform float uCover;
uniform float uVeil;
uniform vec2 uCloudAt;
varying vec3 vRay;

float cloudField(vec2 p) {
  float shape = texture2D(uSoil,p*.021).a*.62 + texture2D(uSoil,p*.067+.31).a*.38;
  float puff = texture2D(uSoil,p*.19+.17).a*.5 + texture2D(uSoil,p*.47+.7).r*.3 + texture2D(uSoil,p*1.3).r*.2;
  return shape + (puff-.5)*.34;
}
// Opacity of the deck at one level. Higher levels keep only the cores, which
// is what turns a flat pattern into something with a base and a top.
float cloudAt(vec2 p, float level) {
  float edge = mix(.74,.3,uCover) + level*.13;
  return smoothstep(edge,edge+.2,cloudField(p));
}
void main() {
  vec3 v = normalize(vRay);
  vec4 sky = skyAt(v);
  float nu = dot(v,uSunDir);
  float ang = acos(clamp(nu,-1.,1.));
  vec3 c = sky.rgb;
  float a = sky.a;

  // The disc, a little soft at the limb and darker there, as real stars are.
  float px = max(fwidth(ang),.0002);
  float r = max(uSunRadius,px*.9);
  float disc = 1.-smoothstep(r-px,r+px,ang);
  float limb = sqrt(max(0.,1.-min(1.,ang/r)*min(1.,ang/r)*.82));
  vec3 star = uDisc*disc*limb*min(1.,uSunRadius*uSunRadius/(r*r)*3.)*60.;
  star += uDisc*(.05*exp(-ang*38.)+.5*exp(-ang/r*1.1)*.22);
  star *= 1.-uVeil;

  if (uCover > .03 && v.y > .004) {
    // A curved deck, so the far clouds sink toward the horizon.
    float reach = 1./(v.y+.055);
    vec2 p = v.xz*reach*1.9+uCloudAt;
    vec2 tilt = v.xz*.055*min(reach,7.);
    vec2 toSun = uSunDir.xz/(max(.12,uSunDir.y)+.25);
    float dens = 0., bright = 0.;
    for (int i=0;i<5;i++) {
      float level = float(i)/4.;
      vec2 q = p+tilt*level;
      float d = cloudAt(q,level);
      float shade = cloudAt(q+toSun*.11,level+.1)*.55+cloudAt(q+toSun*.28,level+.25)*.45;
      float w = d*(1.-dens)*.6;
      bright += w*(exp(-shade*1.7)+.1+level*.12);
      dens += w;
    }
    bright /= max(.001,dens);
    float edge = 1.-dens;
    float silver = phaseOf(nu,.78)*(.35+edge*1.6)+.09;
    // After dark there is nothing up there to light them.
    vec3 cloud = uSun*(bright*silver*1.9) + uSkyLight*(.2+.1*bright)*mix(.1,1.,smoothstep(-.2,.0,uSunDir.y));
    float far = exp(-reach*.055);
    dens = smoothstep(0.,.85,dens)*far;
    c = mix(c,cloud,dens);
    star *= 1.-smoothstep(0.,.7,dens);
    a = max(a,dens);
  }
  c += star;
  vec4 o = finish(c,1.);
  // Daylight is in front of everything beyond the air, and a moon or a planet
  // bright enough still shows through it.
  float glare = max(o.r,max(o.g,o.b));
  o.a = clamp(max(a,glare*.7),0.,1.);
  gl_FragColor = o;
}
`

const LIT_PARS = /* glsl */ `
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
uniform vec3 uSoilA;
uniform vec3 uSoilB;
uniform vec3 uRockA;
uniform vec3 uRockB;
uniform vec3 uSnow;
uniform vec3 uGrass;
uniform vec3 uWood;
uniform float uLunar;
uniform float uGloss;
uniform float uSnowline;
uniform float uLife;
uniform vec3 uBounce;

// Light a surface. ground is its large-scale normal, n the detailed one.
vec3 shade(vec3 albedo, vec3 n, vec3 ground, vec3 toEye, float open, float direct, float gloss) {
  float facing = dot(n,uSunDir);
  float mu = max(0.,facing);
  float eye = max(.06,dot(n,toEye));
  // Dust with no air over it has no limb darkening and flares at full phase.
  float back = dot(toEye,uSunDir);
  float surge = 1.+.55*exp(-acos(clamp(back,-1.,1.))*5.);
  float regolith = min(1.25,1.7*mu/(mu+eye))*(.62+.38*back)*surge;
  float lit = mix(mu, regolith*smoothstep(0.,.1,mu), uLunar*.75);
  lit *= direct*smoothstep(-.06,.07,dot(ground,uSunDir));
  vec3 around = (1.-.4*uDark)*(uSkyLight*(.5+.5*n.y)*open + uBounce*(.5-.35*n.y)*open);
  vec3 c = albedo*RECIPROCAL_PI*(uSun*lit + around);
  if (gloss > .01) {
    vec3 h = normalize(uSunDir+toEye);
    float nh = max(0.,dot(n,h));
    float rough = mix(.5,.2,gloss), a2 = rough*rough*rough*rough;
    float d = nh*nh*(a2-1.)+1.;
    float f = .035+.965*pow(1.-max(0.,dot(toEye,h)),5.);
    c += uSun*lit*f*a2/(PI*d*d)*.25*gloss/max(.1,eye);
    float rim = pow(1.-eye,5.);
    c += skyAt(reflect(-toEye,n)).rgb*(.03+.5*rim)*gloss*open;
  }
  return c;
}
`

const LIT_VERT_PARS = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
uniform float uCurve;
`

export const GROUND_VERT = /* glsl */ `
${LIT_VERT_PARS}
attribute vec4 mark;
attribute vec2 sun;
varying vec3 vP;
varying vec3 vN;
varying vec2 vMark;
varying vec2 vSunAt;
varying float vUp;
void main() {
  vP = position;
  vN = normal;
  vMark = mark.xy;
  vSunAt = sun;
  // Height above the site's own level, with the planet's curve put back.
  vUp = position.y+dot(position.xz,position.xz)*uCurve;
  vec4 worldPosition = vec4(position,1.);
  vec3 transformedNormal = normalMatrix*normal;
  gl_Position = projectionMatrix*viewMatrix*worldPosition;
  #include <shadowmap_vertex>
}
`

export const GROUND_FRAG = /* glsl */ `
${COMMON}
${LIT_PARS}
uniform sampler2D uRock;
uniform vec3 uStain;
uniform vec3 uGlow;
uniform float uStrata;
uniform float uRipples;
uniform float uPlates;
uniform float uWater;
uniform vec3 uWaterColor;
uniform vec3 uEye;
varying vec3 vP;
varying vec3 vN;
varying vec2 vMark;
varying vec2 vSunAt;
varying float vUp;

vec2 slope(vec4 t) { return (t.gb-.5)*2.; }

void main() {
  vec3 away = vP-uEye;
  float dist = length(away);
  vec3 view = away/dist;
  vec3 ground = normalize(vN);
  vec2 p = vP.xz;

  // The same map at four sizes, turned each time so the repeats never line up.
  vec4 t0 = texture2D(uSoil,p/1.35);
  vec2 q1 = mat2(.8,.6,-.6,.8)*p;
  vec4 t1 = texture2D(uSoil,q1/11.7);
  vec2 q2 = mat2(.28,.96,-.96,.28)*p;
  vec4 t2 = texture2D(uSoil,q2/103.);
  vec4 t3 = texture2D(uSoil,p/1170.);
  vec4 t4 = texture2D(uSoil,q1/7900.);
  vec2 bump = slope(t0)*.62 + (slope(t1)*mat2(.8,.6,-.6,.8))*.36 + (slope(t2)*mat2(.28,.96,-.96,.28))*.26 + slope(t3)*.18;

  // Rock is mapped from three sides, or cliffs would smear.
  vec3 w = pow(abs(ground),vec3(4.)); w /= w.x+w.y+w.z;
  vec4 rx = texture2D(uRock,vP.zy/vec2(23.,17.));
  vec4 ry = texture2D(uRock,p/21.);
  vec4 rz = texture2D(uRock,vP.xy/vec2(23.,17.));
  vec4 bx = texture2D(uRock,vP.zy/vec2(1430.,990.));
  vec4 by = texture2D(uRock,p/1510.);
  vec4 bz = texture2D(uRock,vP.xy/vec2(1430.,990.));
  float rockH = rx.r*w.x+ry.r*w.y+rz.r*w.z;
  float bigH = bx.r*w.x+by.r*w.y+bz.r*w.z;
  vec3 rockBump = vec3(0.,slope(rx).y,slope(rx).x)*w.x + vec3(slope(ry).x,0.,slope(ry).y)*w.y + vec3(slope(rz),0.)*w.z;
  rockBump += 1.25*(vec3(0.,slope(bx).y,slope(bx).x)*w.x + vec3(slope(by).x,0.,slope(by).y)*w.y + vec3(slope(bz),0.)*w.z);

  float steep = 1.-ground.y;
  float mottle = t3.a*.5+t2.a*.3+t1.a*.2;
  // Far off, a short repeat shows up as a grid of dots. Hand over to a long one.
  float patchy = mix(t2.a,t3.a*.6+t4.a*.4,smoothstep(1200.,4500.,dist))-.5;
  float rocky = smoothstep(.16,.36,steep+patchy*.2+(bigH-.5)*.2);

  // Loose ground.
  vec3 soil = mix(uSoilA,uSoilB,smoothstep(.3,.72,mottle*.6+t4.a*.4));
  soil *= .72+.4*t0.r*smoothstep(30.,2.,dist)+.28*t1.r+.16*t2.r;
  if (uRipples > .01) {
    float calm = uRipples*smoothstep(.2,.05,steep)*smoothstep(.36,.6,t2.a*.6+t3.a*.4);
    float warp = t1.a*2.6+t2.a*9.;
    float ph = dot(p,vec2(.35,.94))*TAU_/.17+warp*3.;
    float fade = smoothstep(26.,5.,dist);
    bump += vec2(.35,.94)*cos(ph)*.3*calm*fade;
    soil *= 1.+.1*sin(ph)*calm*fade;
    float ph2 = dot(p,vec2(.2,.98))*TAU_/4.6+warp*4.;
    bump += vec2(.2,.98)*cos(ph2)*.13*calm*smoothstep(420.,70.,dist);
  }
  float slab = 0.;
  if (uPlates > .01) {
    vec4 k = texture2D(uRock,q1/6.3);
    vec4 k2 = texture2D(uRock,p/27.+.4);
    slab = smoothstep(.04,.17,min(k.a,k2.a*1.3));
    vec3 stone = mix(uRockB,uRockA,.3+.7*k.r)*(.78+.4*t1.a+.2*(k2.r-.5));
    soil = mix(soil*.55,stone,slab*uPlates);
    bump = mix(bump,slope(k)*.5+slope(t0)*.16,slab*uPlates);
  }

  // Bare rock, in beds where it was laid down in beds.
  vec3 rock = mix(uRockB,uRockA,smoothstep(.2,.8,rockH*.55+bigH*.45));
  rock *= .75+.5*rockH;
  if (uStrata > .01) {
    float y = vUp+(t3.a-.5)*34.+(bigH-.5)*9.;
    float bed = texture2D(uSoil,vec2(y/410.,.37)).a*.6+texture2D(uSoil,vec2(y/67.,.81)).r*.4;
    rock *= mix(1.,.45+1.15*smoothstep(.25,.75,bed),uStrata);
    rock = mix(rock,uSoilA*.9,uStrata*.3*smoothstep(.5,.75,bed));
  }

  vec3 albedo = mix(soil,rock,rocky);
  vec3 n = normalize(ground+mix(vec3(-bump.x,0.,-bump.y)*.8,-rockBump*.62,rocky));
  float gloss = uGloss;

  if (uLife > .01) {
    // Turf, then woods, thinning with height and giving up on cliffs.
    float alive = uLife*(1.-smoothstep(.2,.36,steep+patchy*.14))*(1.-smoothstep(.62,1.,vUp/uSnowline+(t3.a-.5)*.4));
    alive *= smoothstep(.5,2.4,vUp-uWater+(t1.a-.5)*2.5);
    alive *= .62+.38*smoothstep(.22,.42,t2.a*.5+t1.a*.5);
    vec3 turf = uGrass*(.5+.45*t1.r+.4*t0.r)*mix(vec3(1.),vec3(1.2,1.04,.62),smoothstep(.4,.75,t2.a)*.55);
    float canopy = texture2D(uRock,p/47.).r;
    float forest = smoothstep(.47,.56,t3.a*.55+t2.a*.2+t4.a*.25)*smoothstep(160.,900.,dist);
    turf = mix(turf,uWood*(.35+.95*canopy),forest);
    n = normalize(mix(n,normalize(ground+vec3(-slope(texture2D(uRock,p/47.)),0.).xzy*1.2),forest*alive));
    albedo = mix(albedo,turf,alive);
    gloss *= 1.-alive;
  }

  float stained = vMark.x;
  // Melt runs along the plains. High ground has drained and crusted over.
  if (uGlow.r > 0.) stained *= 1.-smoothstep(25.,170.,vUp+(t3.a-.5)*120.);
  albedo = mix(albedo,uStain*(.6+.8*t1.r),stained*(1.-smoothstep(.5,1.,uGlow.r)));

  // Snow gathers on ledges and slides off faces.
  float line = vUp+(mottle-.5)*uSnowline*.5+(bigH-.5)*260.;
  float snow = uSnowline > 90000. ? 0. : smoothstep(0.,max(30.,abs(uSnowline)*.2),line-uSnowline);
  snow *= 1.-smoothstep(.2,.42,steep+(rockH-.5)*.3*smoothstep(4000.,900.,dist)+(bigH-.5)*.34);
  albedo = mix(albedo,uSnow*(.86+.16*t1.r),snow);
  n = normalize(mix(n,normalize(ground+vec3(-bump.x,0.,-bump.y)*.35),snow));
  gloss = mix(gloss,.14,snow);

  float direct = getShadowMask();
  float soft = .006+.02*fwidth(vSunAt.x);
  direct *= smoothstep(-soft,soft,uSunAt-vSunAt.x)*smoothstep(-soft,soft,vSunAt.y-uSunAt);

  // Wet margin, then the bed of the lake fading with the light that reaches it.
  float depth = uWater-vUp;
  if (depth > -1.2) {
    float damp = smoothstep(1.1,.05,-depth+(t1.a-.5)*.7);
    albedo *= 1.-.5*damp;
    gloss = max(gloss,damp*.35);
  }
  float open = vMark.y*(.82+.18*t1.r);
  vec3 c = shade(albedo,n,ground,-view,open,direct,gloss);
  if (depth > 0.) {
    float path = depth*(1.+1./max(.08,-view.y));
    vec3 clear = exp(-path*vec3(.42,.13,.1)*(1.1-uWaterColor));
    c = c*clear+uWaterColor*RECIPROCAL_PI*(uSun*max(0.,uSunDir.y)*.5+uSkyLight)*.3*(1.-clear);
  }
  // Molten seams: hottest in the middle, crusted over at the edges.
  float heat = stained*smoothstep(.2,.8,stained+(t1.a-.5)*.5+(t0.a-.5)*.4);
  c += uGlow*heat*heat*(.35+1.1*t1.r)/uExposure*.4;
  c += uGlow*vec3(.02,.016,.0)*smoothstep(0.,.6,stained)/uExposure;
  gl_FragColor = finish(throughAir(c,view,dist),1.);
}
`.replaceAll('TAU_', '6.2831853')

/**
 * Anything planted on the ground: stones, tufts, trees. One program, because
 * they differ by a few numbers and the light on them is the same.
 */
export const THING_VERT = /* glsl */ `
${LIT_VERT_PARS}
attribute float tint;
varying vec3 vP;
varying vec3 vN;
varying vec3 vO;
varying vec3 vBase;
varying float vTint;
void main() {
  vec4 worldPosition = modelMatrix*instanceMatrix*vec4(position,1.);
  mat3 m = mat3(instanceMatrix);
  vec3 stretch = vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
  vN = normalize(m*(normal/stretch));
  vP = worldPosition.xyz;
  vO = position;
  vBase = instanceMatrix[3].xyz;
  vTint = tint;
  vec3 transformedNormal = normalMatrix*vN;
  gl_Position = projectionMatrix*viewMatrix*worldPosition;
  #include <shadowmap_vertex>
}
`

export const THING_FRAG = /* glsl */ `
${COMMON}
${LIT_PARS}
uniform sampler2D uRock;
uniform vec3 uEye;
// 0 stone, 1 grass, 2 tree.
uniform float uKind;
uniform float uBroad;
uniform float uRound;
varying vec3 vP;
varying vec3 vN;
varying vec3 vO;
varying vec3 vBase;
varying float vTint;
vec2 slope(vec4 t) { return (t.gb-.5)*2.; }
void main() {
  vec3 away = vP-uEye;
  float dist = length(away);
  vec3 view = away/dist;
  vec3 n = normalize(vN);
  vec3 albedo;
  float open = 1., gloss = uGloss, direct = getShadowMask();
  vec3 ground = n;
  float through = 0.;
  if (uKind < .5) {
    // Mapped in the stone's own space, so the grain turns with the stone.
    vec3 w = pow(abs(n),vec3(4.)); w /= w.x+w.y+w.z;
    vec3 q = vP*.9+vTint*31.;
    vec4 a = texture2D(uRock,q.zy), b = texture2D(uRock,q.xz), c = texture2D(uRock,q.xy);
    vec4 f = texture2D(uSoil,q.zy*2.3)*w.x+texture2D(uSoil,q.xz*2.3)*w.y+texture2D(uSoil,q.xy*2.3)*w.z;
    vec3 bump = vec3(0.,slope(a).y,slope(a).x)*w.x+vec3(slope(b).x,0.,slope(b).y)*w.y+vec3(slope(c),0.)*w.z;
    float h = a.r*w.x+b.r*w.y+c.r*w.z;
    n = normalize(n-bump*mix(.55,.2,uRound)-vec3(f.g-.5,0.,f.b-.5)*.35);
    albedo = mix(uRockB,uRockA,clamp(h*.8+(vTint-.5)*.9+.2,0.,1.))*(.72+.5*f.r);
    // Dust settles on top and is splashed up the sides.
    float dust = smoothstep(.35,.9,n.y+(f.a-.5)*.5)*.55+smoothstep(.22,-.1,vO.y)*.6;
    albedo = mix(albedo,mix(uSoilA,uSoilB,.5)*.85,clamp(dust,0.,.85)*(1.-.6*uRound));
    float snow = uSnowline < 0. ? smoothstep(.35,.7,n.y+(f.r-.5)*.4) : 0.;
    albedo = mix(albedo,uSnow*.92,snow);
    albedo = mix(albedo,uGrass*.55,uLife*.45*smoothstep(.45,.8,f.a+n.y*.2));
    open = smoothstep(-.35,.45,vO.y)*.7+.3;
  } else if (uKind < 1.5) {
    float up = clamp(vO.y,0.,1.);
    n = normalize(mix(vec3(0.,1.,0.),n,.35));
    albedo = uGrass*mix(.34,1.15,up)*(.75+.5*vTint)*mix(vec3(1.),vec3(1.3,1.08,.6),smoothstep(.6,1.,vTint)*.7);
    open = .35+.65*up;
    // Blades glow when the sun is behind them.
    direct *= 1.+1.1*up*pow(max(0.,dot(view,uSunDir)),3.);
    ground = vec3(0.,1.,0.);
    gloss = 0.;
  } else {
    float f = texture2D(uRock,vP.xy*.31+vTint*7.).r*.5+texture2D(uRock,vP.zy*.27+vTint*3.).r*.5;
    // Needles near the trunk are old, brown and in the dark.
    float tip = smoothstep(.0,1.,length(vO.xz)/(.03+.2*pow(max(0.,1.-vO.y),.8)));
    tip = mix(tip,smoothstep(.12,.33,length(vO-vec3(0.,.58,0.))),uBroad);
    albedo = uWood*(.3+1.1*f)*(.6+.5*vTint)*mix(.45,1.15,tip);
    if (length(vO.xz) < .02 && vO.y < mix(.9,.5,uBroad)) albedo = vec3(.05,.036,.026);
    n = normalize(n+vec3(f-.5,f-.35,.5-f)*1.3);
    open = (.25+.75*tip)*(.45+.55*smoothstep(.05,.9,vO.y));
    direct *= .35+.65*tip;
    gloss = 0.;
    // A wood seen against the sun is dark, not black: light leaks through it.
    through = direct*tip*(.1+.3*pow(.5+.5*dot(view,uSunDir),4.));
  }
  vec3 c = shade(albedo,n,ground,-view,open,direct,gloss);
  c += albedo*uSun*(through*RECIPROCAL_PI);
  gl_FragColor = finish(throughAir(c,view,dist),1.);
}
`

export const WATER_VERT = /* glsl */ `
varying vec3 vP;
uniform float uCurve;
void main() {
  vP = position;
  vP.y -= dot(position.xz,position.xz)*uCurve;
  gl_Position = projectionMatrix*viewMatrix*vec4(vP,1.);
}
`

export const WATER_FRAG = /* glsl */ `
${COMMON}
uniform sampler2D uSkyline;
uniform vec3 uEye;
uniform vec3 uShore;
uniform vec3 uWaterColor;
uniform float uFrozen;
varying vec3 vP;
vec2 slope(vec4 t) { return (t.gb-.5)*2.; }
void main() {
  vec3 away = vP-uEye;
  float dist = length(away);
  vec3 view = away/dist;
  vec2 p = vP.xz;
  vec2 q = mat2(.8,.6,-.6,.8)*p;
  // Wavelets on swells. Distance turns them into roughness, not noise.
  vec2 wave = slope(texture2D(uSoil,p/vec2(5.3,2.9)))*.16+slope(texture2D(uSoil,q/vec2(19.,9.)))*.13+slope(texture2D(uSoil,p/83.))*.07;
  float gust = smoothstep(.35,.7,texture2D(uSoil,p/900.).a);
  wave *= mix(.22,.75,gust);
  vec3 n = normalize(vec3(-wave.x,1.,-wave.y));
  if (uFrozen > .5) n = normalize(vec3(-slope(texture2D(uSoil,p/9.))*.05,1.).xzy);
  float eye = max(.02,dot(n,-view));
  float fresnel = .02+.98*pow(1.-eye,5.);
  fresnel *= mix(1.,.72,gust*smoothstep(50.,1500.,dist));
  vec3 r = reflect(view,n);
  r.y = abs(r.y);
  vec3 sky = skyAt(normalize(r)).rgb;
  // Hills stand between the water and the sky it would otherwise mirror.
  float az = atan(r.x,-r.z)/6.2831853;
  float ridge = texture2D(uSkyline,vec2(fract(az),.5)).r;
  float behind = smoothstep(-.012,.02,ridge-r.y/length(r.xz));
  vec3 land = throughAir(uShore,normalize(vec3(r.x,.02,r.z)),6000.);
  sky = mix(sky,land,behind);
  vec3 h = normalize(uSunDir-view);
  float rough = mix(.0035,.014,gust);
  float nh = max(0.,dot(n,h)), d = nh*nh*(rough-1.)+1.;
  vec3 glint = uSun*min(90.,rough/(3.14159*d*d))*step(0.,uSunDir.y)*.25*(1.-behind);
  vec3 c = sky+glint;
  float a = fresnel;
  if (uFrozen > .5) {
    float crack = 1.-smoothstep(0.,.07,texture2D(uSoil,q/37.).a-.3);
    vec3 ice = mix(vec3(.5,.66,.76),vec3(.78,.87,.92),texture2D(uSoil,p/61.).a+crack*.2);
    c = mix(ice*.3183*(uSun*max(0.,uSunDir.y)+uSkyLight),sky,fresnel*.6)+glint*.04;
    a = .97;
  }
  gl_FragColor = finish(throughAir(c,view,dist),clamp(max(a,1.-exp(-dist*uHaze.b)),0.,1.));
}
`
