(async function(){
'use strict';
if(!window.THREE || !window.gsap) throw new Error('Faltan las librerías 3D');
// datos de la maqueta: el ?v= cambia cuando cambian los archivos (ver sw.js)
const DV='?v=9';
const getData = (f,kind='json') => fetch('maqueta/'+f+DV).then(r=>{ if(!r.ok) throw new Error(f+': '+r.status); return r[kind](); });
const [D,CIRC,RD,NAV,SAMPLE] = await Promise.all([getData('campus.json'),getData('circulacion.json'),getData('aulas.json'),getData('pasillos.json'),getData('ejemplo.txt','text')]);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DUR = reduce ? 0.001 : 1;
try{
  await Promise.race([
    Promise.all([document.fonts.load('600 64px "Barlow Semi Condensed"'),document.fonts.load('500 12px "Barlow"')]),
    new Promise(r=>setTimeout(r,1500))
  ]);
}catch(e){}

/* ---------- pintar solo cuando algo cambia (ahorra batería) ---------- */
let wakeUntil=0;
const wake=(ms=400)=>{ wakeUntil=Math.max(wakeUntil,performance.now()+ms); };
['pointerdown','pointerup','wheel','click','input','change','keydown','resize','popstate'].forEach(t=>addEventListener(t,()=>wake(600),{capture:true,passive:true}));
document.addEventListener('visibilitychange',()=>wake());

/* ---------- constants ---------- */
const FH = 3.8;       // altura de planta (m)
const GAP = 7;        // separación máxima entre plantas (m)
const LIFT = 1.6*FH;  // elevación extra para sacar el sótano en la vista explosionada
const FNAME = {S1:'Sótano','00':'Planta baja','01':'Planta primera','02':'Planta segunda','03':'Planta tercera','04':'Planta cuarta','05':'Planta quinta',CU:'Cubierta'};
const META = {
  ab:{code:'AB',short:'Ada Byron',name:'Edificio Ada Byron',tint:0xE3E8EC,
      about:'Planta en L. El ala norte, junto a Mariano Esquillor, sube hasta la planta 04 con los núcleos de escalera en la 05; el ala este, con fachada en diente de sierra, llega a la 02.'},
  tq:{code:'TQ',short:'Torres Quevedo',name:'Edificio Torres Quevedo',tint:0xEEE5DC,
      about:'Cuatro bloques en peine unidos por un núcleo central y un pabellón sur. Las plantas 00 a 02 ocupan casi toda la huella; la 03 solo los bloques en peine.'},
  bt:{code:'BT',short:'Betancourt',name:'Edificio Agustín de Betancourt',tint:0xE4EADF,
      about:'El conjunto más extenso: Biblioteca Hypatia al oeste, patio con estanque en el centro y laboratorios al este. Solo la planta 00 cubre toda la huella.'}
};
const hex = c => '#'+c.toString(16).padStart(6,'0');
const fmtArea = a => a.toLocaleString('es-ES') + ' m²';

/* ground classes: 0 fuera,1 suelo,2 césped,3 vial,4 pavimento,5 aparcamiento,6 avenida,7 peatonal,8 andén/vía,9 otro edificio,10 agua,11 huella */
const GPAL = {
  light:[0xE3E4DC,0xE9E9E1,0xC6D5AE,0xA9AFB2,0xE2E1DA,0xD2D4D1,0x9CA3A7,0xF1EFE9,0x8A9194,0xD6D6CE,0xA9CBD8,0xD9DAD3],
  dark: [0x191F21,0x1D2426,0x24332A,0x0F1315,0x262D2E,0x2A3032,0x0C0F11,0x2E3434,0x3A4245,0x2C3333,0x1E3A45,0x252C2D]
};
const PAL = {
  light:{bg:0xE7EAE6,far:0xE3E4DC,text:0xFFFFFF,plazaText:0x8A938F,tree:0x93AD7D,tree2:0x7F9E6E,trunk:0x7A6D60,ctx:0xDCDDD6,pav:0xB6C4CB,slab:0xB9BDB8,
    hemiSky:0xFFFFFF,hemiGnd:0xB5B1A5,hemiI:0.58,sunI:0.5,accent:0x0B6E6A,plan:0xFFFFFF},
  dark:{bg:0x111618,far:0x191F21,text:0x6F7B80,plazaText:0x7F8B87,tree:0x4D6A48,tree2:0x445F40,trunk:0x4A4038,ctx:0x3A403F,pav:0x46545C,slab:0x51575A,
    hemiSky:0xC9D6E0,hemiGnd:0x20262A,hemiI:0.55,sunI:0.62,accent:0x3FC0B6,plan:0xC9CCC8}
};
const isDark = () => { const a=document.documentElement.getAttribute('data-theme'); return a ? a==='dark' : matchMedia('(prefers-color-scheme: dark)').matches; };

/* ---------- helpers ---------- */
let seed = 11;
const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const TMP = new THREE.Color();
function ringToPath(r, P){ for(let i=0;i<r.length;i+=2){ const x=r[i], y=-r[i+1]; i? P.lineTo(x,y) : P.moveTo(x,y); } return P; }
function toShapes(shapes){ // [[outer, hole, ...], ...] en coordenadas (x,z)
  return shapes.map(rs=>{ const s=ringToPath(rs[0], new THREE.Shape()); for(let h=1;h<rs.length;h++) s.holes.push(ringToPath(rs[h], new THREE.Path())); return s; });
}
function flatGeo(shapes, y){ const g=new THREE.ShapeGeometry(toShapes(shapes)); g.rotateX(-Math.PI/2); g.translate(0,y,0); return g; }
function extrudeGeo(shapes, y0, d){ const g=new THREE.ExtrudeGeometry(toShapes(shapes),{depth:d,bevelEnabled:false}); g.rotateX(-Math.PI/2); g.translate(0,y0,0); return g; }
function setUV(g, rect){
  const p=g.attributes.position, uv=new Float32Array(p.count*2);
  for(let i=0;i<p.count;i++){ uv[i*2]=(p.getX(i)-rect[0])/rect[2]; uv[i*2+1]=1-(p.getZ(i)-rect[1])/rect[3]; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv,2)); return g;
}
function wallGeo(shapes, bands){ // bands: [[y0,y1],...]
  const pos=[], nor=[];
  const quad=(x0,z0,x1,z1,ya,yb)=>{
    const dx=x1-x0, dz=z1-z0, L=Math.hypot(dx,dz); if(L<0.25) return;
    const nx=dz/L, nz=-dx/L;
    pos.push(x0,ya,z0, x1,ya,z1, x1,yb,z1,  x0,ya,z0, x1,yb,z1, x0,yb,z0);
    for(let k=0;k<6;k++) nor.push(nx,0,nz);
  };
  shapes.forEach(rs=>rs.forEach(r=>{
    const n=r.length/2;
    for(let i=0;i<n;i++){ const j=(i+1)%n; bands.forEach(([a,b])=>quad(r[i*2],r[i*2+1],r[j*2],r[j*2+1],a,b)); }
  }));
  const g=new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor,3));
  return g;
}
function edgeGeo(shapes, ys){
  const pos=[];
  shapes.forEach(rs=>rs.forEach(r=>{ const n=r.length/2; for(let i=0;i<n;i++){ const j=(i+1)%n; ys.forEach(y=>pos.push(r[i*2],y,r[i*2+1], r[j*2],y,r[j*2+1])); } }));
  const g=new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos,3)); return g;
}
function bboxOf(shapes){
  let x0=1e9,x1=-1e9,z0=1e9,z1=-1e9;
  shapes.forEach(rs=>{ const r=rs[0]; for(let i=0;i<r.length;i+=2){ x0=Math.min(x0,r[i]); x1=Math.max(x1,r[i]); z0=Math.min(z0,r[i+1]); z1=Math.max(z1,r[i+1]); } });
  return {x0,x1,z0,z1};
}
const loadImg = src => new Promise((res,rej)=>{ const im=new Image(); im.onload=()=>res(im); im.onerror=rej; im.src=src; });
const maxAniso = () => renderer.capabilities.getMaxAnisotropy();
function texFrom(src){
  const t=new THREE.Texture(); t.anisotropy=Math.min(8,maxAniso());
  loadImg(src).then(im=>{ t.image=im; t.needsUpdate=true; wake(); }).catch(()=>{});
  return t;
}

/* ---------- renderer / scene ---------- */
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({canvas, antialias:true});
const LOWP = matchMedia('(pointer:coarse)').matches || innerWidth<=720;
renderer.setPixelRatio(Math.min(devicePixelRatio, LOWP?1.75:2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;   // las sombras se recalculan solo si se mueve o se oculta algo
const shadowsDirty = () => { renderer.shadowMap.needsUpdate = true; wake(); };
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xE7EAE6, 900, 2400);
const camera = new THREE.PerspectiveCamera(35, 1, 1, 6000);
const controls = new THREE.OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI/2.1; controls.minDistance = 15; controls.maxDistance = 1600;
controls.screenSpacePanning = false;

const hemi = new THREE.HemisphereLight(0xffffff, 0xb5b1a5, .66); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, .7);
sun.position.set(-160, 300, 190); sun.target.position.set(-30,0,0);
sun.castShadow = true;
sun.shadow.mapSize.set(LOWP?2048:4096, LOWP?2048:4096);
Object.assign(sun.shadow.camera,{left:-380,right:380,top:260,bottom:-260,near:20,far:1000});
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.5;
scene.add(sun); scene.add(sun.target);

/* ---------- ground ---------- */
const env = {};
const envMat = (key, opts={}) => (env[key] = env[key] || new THREE.MeshLambertMaterial(Object.assign({color:0xffffff}, opts)));
{
  const g=new THREE.PlaneGeometry(5000,5000); g.rotateX(-Math.PI/2); g.translate(0,-0.15,0);
  const m=new THREE.Mesh(g, envMat('far')); m.receiveShadow=true; scene.add(m);
}
const G = D.ground;
const gCanvas=document.createElement('canvas'); gCanvas.width=G.w; gCanvas.height=G.h;
const gCtx=gCanvas.getContext('2d');
let gClasses=null;
const gTex=new THREE.CanvasTexture(gCanvas); gTex.anisotropy=8;
{
  const W=G.w*G.mpp, H=G.h*G.mpp;
  const g=new THREE.PlaneGeometry(W,H); g.rotateX(-Math.PI/2); g.translate(G.x0+W/2,0,G.z0+H/2);
  const m=new THREE.Mesh(g, new THREE.MeshLambertMaterial({map:gTex})); m.receiveShadow=true; scene.add(m);
  env.groundMap=m.material;
  const im=await loadImg(G.png);
  gCtx.drawImage(im,0,0);
  const d=gCtx.getImageData(0,0,G.w,G.h).data; gClasses=new Uint8Array(G.w*G.h);
  for(let i=0;i<gClasses.length;i++) gClasses[i]=d[i*4];
}
function paintGround(dark){
  const pal=GPAL[dark?'dark':'light'].map(c=>[c>>16&255,c>>8&255,c&255]);
  const img=gCtx.createImageData(G.w,G.h), a=img.data;
  for(let i=0;i<gClasses.length;i++){ const c=pal[gClasses[i]]||pal[0]; a[i*4]=c[0]; a[i*4+1]=c[1]; a[i*4+2]=c[2]; a[i*4+3]=255; }
  gCtx.putImageData(img,0,0); gTex.needsUpdate=true;
}

// volúmenes de contexto y pabellones
{
  const list=D.ctx.map(c=>extrudeGeo([[c.p]],0.02,c.h));
  const m=new THREE.Mesh(THREE.BufferGeometryUtils.mergeBufferGeometries(list,false), envMat('ctx'));
  m.castShadow=m.receiveShadow=true; scene.add(m);
  const pv=D.pav.map(p=>extrudeGeo([[p]],0.02,4.4));
  const pm=new THREE.Mesh(THREE.BufferGeometryUtils.mergeBufferGeometries(pv,false), envMat('pav'));
  pm.castShadow=pm.receiveShadow=true; scene.add(pm);
}
// arbolado
{
  const T=D.trees;
  const trunkG=new THREE.CylinderGeometry(.28,.4,1,6); trunkG.translate(0,.5,0);
  const canG=new THREE.IcosahedronGeometry(1,0);
  const trunks=new THREE.InstancedMesh(trunkG, envMat('trunk'), T.length);
  const halves=[T.filter((_,i)=>i%2===0), T.filter((_,i)=>i%2===1)];
  const cans=halves.map((arr,i)=>new THREE.InstancedMesh(canG, envMat(i?'tree2':'tree'), arr.length));
  const M=new THREE.Matrix4(), Q=new THREE.Quaternion(), P=new THREE.Vector3(), Sc=new THREE.Vector3(), E=new THREE.Euler();
  T.forEach(([x,z,s],i)=>{ M.compose(P.set(x,0,z),Q.identity(),Sc.set(1,2+s*.45,1)); trunks.setMatrixAt(i,M); });
  halves.forEach((arr,h)=>arr.forEach(([x,z,s],i)=>{
    E.set(rnd()*.4,rnd()*Math.PI*2,0); Q.setFromEuler(E);
    M.compose(P.set(x,2+s*.45+s*.8,z),Q,Sc.set(s,s*1.1,s)); cans[h].setMatrixAt(i,M);
  }));
  [trunks,...cans].forEach(m=>{ m.castShadow=true; m.receiveShadow=true; scene.add(m); });
}
// rótulos en el suelo
function groundText(txt, x, z, rot, h, key){
  const c=document.createElement('canvas'), ctx=c.getContext('2d'); const fs=110;
  const font=`600 ${fs}px "Barlow Semi Condensed","Arial Narrow",sans-serif`;
  ctx.font=font; const w=Math.ceil(ctx.measureText(txt).width + txt.length*14)+40;
  c.width=w; c.height=Math.round(fs*1.35);
  ctx.font=font; ctx.fillStyle='#fff'; ctx.textBaseline='middle';
  if('letterSpacing' in ctx) ctx.letterSpacing='14px';
  ctx.fillText(txt,20,c.height/2+4);
  const tex=new THREE.CanvasTexture(c); tex.anisotropy=8;
  const mat=new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,color:0xffffff});
  (env['txt_'+key] = env['txt_'+key] || []).push(mat);
  const m=new THREE.Mesh(new THREE.PlaneGeometry(h*c.width/c.height,h),mat);
  m.rotation.x=-Math.PI/2; m.rotation.z=rot; m.position.set(x,0.08,z); m.renderOrder=2; scene.add(m);
}
groundText('C/ MARIANO ESQUILLOR GÓMEZ', -150, -60.3, 0, 2.6, 'road');
groundText('C/ MARIANO ESQUILLOR GÓMEZ', 0, -60.3, 0, 2.6, 'road');
groundText('C/ POETA LUCIANO GRACIA', -333.5, 20, Math.PI/2, 3.2, 'road');
groundText('C/ MARÍA DE LUNA', -129, 66, 0, 3.2, 'plaza');
groundText('PLAZA DE LAS INGENIERÍAS', -2, 8, 0, 4.2, 'plaza');

/* ---------- buildings ---------- */
const pickables=[];
function makeLayer(b, group, extra){
  const L=Object.assign({group,b,mats:[],meshes:[],vis:1,hl:0,line:null},extra);
  L.add=(geo,mat,base,cast)=>{
    L.mats.push({m:mat,base}); const mesh=new THREE.Mesh(geo,mat);
    mesh.castShadow=cast; mesh.receiveShadow=true; mesh.userData={layer:L,cast};
    group.add(mesh); L.meshes.push(mesh); pickables.push(mesh); return mesh;
  };
  return L;
}
const buildings = D.buildings.map(def=>{
  const meta=META[def.id];
  const b=Object.assign({id:def.id,rect:def.rect},meta,{group:new THREE.Group(),floorObjs:[],capObjs:[]});
  scene.add(b.group);
  b.floors=def.floors.map(f=>f.code);
  b.base=b.floors.indexOf('00');
  const wallC=meta.tint, trimC=TMP.setHex(meta.tint).multiplyScalar(.9).getHex();
  def.floors.forEach((f,i)=>{
    const y0=(i-b.base)*FH, basement=i<b.base;
    const group=new THREE.Group(); b.group.add(group);
    const L=makeLayer(b,group,{k:i,code:f.code,area:f.area,zones:f.zones,isCap:false,y0,bbox:bboxOf(f.shapes)});
    const slabM=new THREE.MeshLambertMaterial({color:0xB9BDB8});
    L.slabMat=slabM;
    L.add(extrudeGeo(f.shapes,y0,0.3),slabM,1,true);
    const planTex=texFrom(f.tex);
    const planM=new THREE.MeshLambertMaterial({map:planTex,color:0xffffff,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
    L.planMat=planM;
    L.add(setUV(flatGeo(f.shapes,y0+0.31),def.rect),planM,1,false);
    const wallM=new THREE.MeshLambertMaterial({color:wallC,side:THREE.DoubleSide});
    if(basement) L.add(wallGeo(f.shapes,[[y0+0.3,y0+FH]]),wallM,1,true);
    else{
      L.add(wallGeo(f.shapes,[[y0+0.3,y0+1.1],[y0+2.95,y0+FH]]),wallM,1,true);
      L.add(wallGeo(f.shapes,[[y0+1.1,y0+2.95]]),(()=>{ const g=new THREE.MeshLambertMaterial({color:0x9FB9C4,transparent:true,opacity:.28,depthWrite:false,side:THREE.DoubleSide}); g.userData.glass=true; return g; })(),.28,false);
    }
    L.line=new THREE.LineSegments(edgeGeo(f.shapes,[y0+0.36,y0+FH]), new THREE.LineBasicMaterial({color:0x0B6E6A,transparent:true,opacity:0}));
    L.line.visible=false; group.add(L.line);
    b.floorObjs.push(L);
  });
  const cuTex=texFrom(def.cuTex);
  def.caps.forEach(c=>{
    const F=b.floorObjs[c.i], yT=F.y0+FH;
    const group=new THREE.Group(); b.group.add(group);
    const L=makeLayer(b,group,{k:c.i,isCap:true});
    L.add(extrudeGeo(c.shapes,yT,0.45),new THREE.MeshLambertMaterial({color:trimC}),1,true);
    const m=new THREE.MeshLambertMaterial({map:cuTex,color:0xffffff,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}); L.roofMat=m;
    L.add(setUV(flatGeo(c.shapes,yT+0.46),def.rect),m,1,false);
    b.capObjs.push(L);
  });
  // ancla de la etiqueta: planta alta con superficie relevante
  let top=b.floorObjs.length-1; while(top>b.base && b.floorObjs[top].area<800) top--;
  const bb=b.floorObjs[top].bbox; b.anchor=[(bb.x0+bb.x1)/2,(bb.z0+bb.z1)/2];
  b.topIdx=b.floorObjs.length-1; b.hTop=(b.topIdx-b.base+1)*FH+1;
  const all=b.floorObjs.slice(b.base).map(L=>L.bbox);
  b.box={x0:Math.min(...all.map(q=>q.x0)),x1:Math.max(...all.map(q=>q.x1)),z0:Math.min(...all.map(q=>q.z0)),z1:Math.max(...all.map(q=>q.z1))};
  b.center=new THREE.Vector3((b.box.x0+b.box.x1)/2,0,(b.box.z0+b.box.z1)/2);
  b.radius=.5*Math.hypot(b.box.x1-b.box.x0,b.box.z1-b.box.z0)*.7+8;
  b.w=Math.round(b.box.x1-b.box.x0); b.d=Math.round(b.box.z1-b.box.z0);
  return b;
});

/* ---------- theme ---------- */
function applyTheme(){
  const dark=isDark(), p=dark?PAL.dark:PAL.light;
  scene.background=new THREE.Color(p.bg); scene.fog.color.setHex(p.bg);
  ['far','tree','tree2','trunk','ctx','pav'].forEach(k=>env[k]&&env[k].color.setHex(p[k]));
  (env.txt_road||[]).forEach(m=>m.color.setHex(p.text));
  (env.txt_plaza||[]).forEach(m=>m.color.setHex(p.plazaText));
  hemi.color.setHex(p.hemiSky); hemi.groundColor.setHex(p.hemiGnd); hemi.intensity=p.hemiI; sun.intensity=p.sunI;
  buildings.forEach(b=>{
    b.floorObjs.forEach(L=>{ L.line.material.color.setHex(p.accent); L.planMat.color.setHex(p.plan); L.slabMat.color.setHex(p.slab); });
    b.capObjs.forEach(L=>L.roofMat.color.setHex(p.plan));
  });
  paintGround(dark); shadowsDirty();
}
applyTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',applyTheme);
new MutationObserver(applyTheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});

/* ---------- state & visibility ---------- */
const S={b:null,k:null,t:0,room:null};   // k: índice de planta, 'CU' o null
const clamp01=v=>Math.max(0,Math.min(1,v));
function setVis(L){
  shadowsDirty();
  let v=L.vis;
  if(L.isCap && S.k!=='CU') v*=clamp01(1-S.t*3);
  L.meshes.forEach(ms=>{
    const mt=ms.material, detail = mt===L.planMat || mt===L.roofMat || mt.userData.glass;
    // en capas semitransparentes solo se dibujan los volúmenes: los planos y cristales
    // superpuestos parpadean al ordenarse de forma distinta en cada fotograma
    ms.visible = detail ? v>.9 : v>.08;
    ms.castShadow=ms.userData.cast&&v>.6;
  });
  L.mats.forEach(({m,base})=>{
    const o=base*v, tr=o<.999;
    if(m.transparent!==tr){ m.transparent=tr; m.needsUpdate=true; }
    m.opacity=o; m.depthWrite = base<1 ? false : v>.55;
  });
  if(L.line){ L.line.material.opacity=L.hl; L.line.visible=L.hl>.01; }
}
function targetVis(b,L){
  let v=1;
  if(S.b && S.b!==b) v=.13;
  else if(S.b===b && typeof S.k==='number'){
    if(L.isCap) v = L.k<S.k ? .28 : 0;
    else v = L.k===S.k ? 1 : (L.k>S.k ? .04 : .28);
  }
  return v;
}
function refreshVis(){
  buildings.forEach(b=>[...b.floorObjs,...b.capObjs].forEach(L=>{
    const hl=(S.b===b && ((!L.isCap && S.k===L.k))) ? 1 : 0;
    gsap.to(L,{vis:targetVis(b,L),hl,duration:.6*DUR,ease:'power2.out',overwrite:true,onUpdate:()=>setVis(L)});
  }));
}

/* ---------- camera ---------- */
const CAMPUS_T=new THREE.Vector3(-32,0,-4), CAMPUS_R=315;
const VIEW_DIR=new THREE.Vector3(-.22,.72,1).normalize();
function fitPos(target,radius,dir){
  const vf0=camera.fov*Math.PI/180, vf=2*Math.atan(Math.tan(vf0/2)*viewH/(canvas.clientHeight||1)), hf=2*Math.atan(Math.tan(vf0/2)*viewW/(canvas.clientHeight||1));
  return target.clone().add(dir.clone().multiplyScalar(radius/Math.sin(Math.min(vf,hf)/2)));
}
function dirFromCamera(el){
  const d=camera.position.clone().sub(controls.target); d.y=0;
  if(d.lengthSq()<1) d.set(VIEW_DIR.x,0,VIEW_DIR.z);
  d.normalize().multiplyScalar(Math.cos(el)); d.y=Math.sin(el); return d;
}
function flyTo(pos,target,dur=1.3){
  const o={duration:dur*DUR,ease:'power3.inOut',overwrite:true};
  gsap.to(camera.position,Object.assign({x:pos.x,y:pos.y,z:pos.z},o));
  gsap.to(controls.target,Object.assign({x:target.x,y:target.y,z:target.z},o));
}
const tFinal=()=>+slider.value/100;
const offOf=(i,t=S.t)=>t*(LIFT+i*GAP);
function focusBuilding(b){
  const h=b.hTop+offOf(b.topIdx,tFinal());
  const t=new THREE.Vector3(b.center.x,h*.35,b.center.z);
  flyTo(fitPos(t,b.radius,dirFromCamera(.62)),t);
}
function focusFloor(dur=1.2){
  const b=S.b;
  if(S.k==='CU'){ const t=new THREE.Vector3(b.center.x,b.hTop*.6,b.center.z); flyTo(fitPos(t,b.radius*.95,dirFromCamera(1.05)),t,dur); return; }
  const L=b.floorObjs[S.k], q=L.bbox;
  const y=L.y0+.4+offOf(S.k,tFinal());
  const t=new THREE.Vector3((q.x0+q.x1)/2,y,(q.z0+q.z1)/2);
  flyTo(fitPos(t,.5*Math.hypot(q.x1-q.x0,q.z1-q.z0)*.66+6,dirFromCamera(1.0)),t,dur);
}
function campusPos(){
  const vf0=camera.fov*Math.PI/180, vf=2*Math.atan(Math.tan(vf0/2)*viewH/(canvas.clientHeight||1)), hf=2*Math.atan(Math.tan(vf0/2)*viewW/(canvas.clientHeight||1));
  const dist=Math.max(335/Math.tan(hf/2), 120/Math.tan(vf/2));
  return CAMPUS_T.clone().add(VIEW_DIR.clone().multiplyScalar(dist*1.02));
}
function campusView(dur=1.4){ flyTo(campusPos(),CAMPUS_T,dur); }

/* ---------- explode ---------- */
const slider=document.getElementById('explode'), out=document.getElementById('explodeOut'), exBtn=document.getElementById('explodeBtn');
function onExplode(){
  shadowsDirty();
  buildings.forEach(b=>{
    b.floorObjs.forEach(L=>L.group.position.y=offOf(L.k));
    b.capObjs.forEach(L=>{ L.group.position.y=offOf(L.k); setVis(L); });
  });
  out.textContent=(S.t*GAP).toFixed(1).replace('.',',')+' m';
}
function setExplode(v,dur=.8){
  slider.value=Math.round(v*100);
  exBtn.textContent=v>.5?'Unir plantas':'Explosionar plantas';
  gsap.to(S,{t:v,duration:dur*DUR,ease:'power2.inOut',overwrite:true,onUpdate:onExplode});
}
slider.addEventListener('input',()=>{ setExplode(+slider.value/100,.35); if(S.k!==null) focusFloor(.6); });
exBtn.addEventListener('click',()=>{
  if(S.k==='CU'){ S.k=null; refreshVis(); renderUI(); }
  setExplode(tFinal()>.5?0:1);
  if(S.k!==null) focusFloor(.9); else if(S.b) focusBuilding(S.b);
});

/* ---------- labels ---------- */
const labelsEl=document.getElementById('labels');
const labels=[];
buildings.forEach(b=>{
  const el=document.createElement('div'); el.className='blabel';
  el.innerHTML=`<div class="tag"><b>${b.short}</b><small>${b.floors[0]}–${b.floors[b.floors.length-1]} · ${b.floors.length} niveles</small></div><div class="stem"></div>`;
  el.addEventListener('click',()=>selectBuilding(b.id));
  labelsEl.appendChild(el); b.labelEl=el;
  labels.push({el,off:'translate(-50%,-100%)',pos:()=>[b.anchor[0],b.hTop+offOf(b.topIdx)+4,b.anchor[1]]});
});
[['Reloj solar',-269.6,3,7.8,'translate(0,-100%)'],['Tranvía Campus Río Ebro',-307.7,4,-3.3,'translate(-100%,-100%)'],['CEQMA',191.8,13,-74.7,'translate(-50%,-100%)']].forEach(([t,x,y,z,off])=>{
  const el=document.createElement('div'); el.className='clabel'; el.textContent=t; labelsEl.appendChild(el);
  labels.push({el,off,ctx:true,pos:()=>[x,y,z]});
});
let modLabels=[];
function clearModuleLabels(){ modLabels.forEach(l=>{ l.el.remove(); labels.splice(labels.indexOf(l),1); }); modLabels=[]; }
function buildModuleLabels(){
  clearModuleLabels();
  if(typeof S.k!=='number') return;
  const L=S.b.floorObjs[S.k];
  L.zones.forEach(zn=>{
    const el=document.createElement('div'); el.className='mlabel';
    el.textContent=zn.n; labelsEl.appendChild(el);
    const l={el,off:'translate(-50%,-50%)',pos:()=>[zn.x,L.y0+offOf(S.k)+2.4,zn.z]};
    labels.push(l); modLabels.push(l);
  });
}
const V=new THREE.Vector3();
function placeLabels(){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  labels.forEach(l=>{
    const [x,y,z]=l.pos(); V.set(x,y,z).project(camera);
    if(V.z>1||V.z<-1){ l.el.style.visibility='hidden'; return; }
    l.el.style.visibility='';
    l.el.style.transform=`translate(${((V.x*.5+.5)*w).toFixed(1)}px,${((-V.y*.5+.5)*h).toFixed(1)}px) ${l.off}`;
  });
}

/* ---------- UI ---------- */
const seg=document.getElementById('seg'), floorsEl=document.getElementById('floors'), flist=document.getElementById('flist');
seg.innerHTML=buildings.map(b=>`<button type="button" class="bbtn" data-b="${b.id}" aria-pressed="false"><span class="code">${b.code}</span><span class="nm">${b.short}</span></button>`).join('');
seg.addEventListener('click',e=>{ const btn=e.target.closest('.bbtn'); if(btn) selectBuilding(btn.dataset.b); });
flist.addEventListener('click',e=>{
  const btn=e.target.closest('.fbtn'); if(!btn) return;
  const k=btn.dataset.k; k==='all'?clearFloor():selectFloor(k==='CU'?'CU':+k);
});
document.getElementById('reset').addEventListener('click',reset);

function renderUI(){
  seg.querySelectorAll('.bbtn').forEach(x=>x.setAttribute('aria-pressed',String(!!S.b&&S.b.id===x.dataset.b)));
  buildings.forEach(b=>{ b.labelEl.classList.toggle('active',S.b===b); b.labelEl.classList.toggle('dim',!!S.b&&S.b!==b); });
  labels.forEach(l=>{ if(l.ctx) l.el.style.opacity=S.b?0:1; });
  const b=S.b, was=floorsEl.hidden; floorsEl.hidden=!b; if(was!==floorsEl.hidden) resize(); if(typeof renderStrip==='function' && window.__mobileReady) renderStrip(); if(!b) return;
  const total=b.floorObjs.reduce((s,L)=>s+L.area,0);
  document.getElementById('fname').textContent=b.name;
  document.getElementById('fmeta').textContent=`${b.floors.length} niveles · ${b.floors[0]} a ${b.floors[b.floors.length-1]} · huella ≈ ${b.w} × ${b.d} m · ≈ ${fmtArea(Math.round(total/100)*100)} construidos`;
  document.getElementById('fdesc').textContent=b.about;
  const row=(k,code,name,sub)=>`<button type="button" class="fbtn" data-k="${k}" aria-pressed="${S.k===(k==='CU'?'CU':(k==='all'?null:+k))}"><span class="fc">${code}</span><span><b>${name}</b>${sub?`<small>${sub}</small>`:''}</span></button>`;
  const rows=[row('CU','CU','Cubierta','planos de cubierta')];
  [...b.floorObjs].reverse().forEach(L=>rows.push(row(String(L.k),L.code,FNAME[L.code],`≈ ${fmtArea(Math.round(L.area/10)*10)}`)));
  rows.push(row('all','∗','Todas las plantas',''));
  flist.innerHTML=rows.join('');
}

function selectBuilding(id){
  const b=buildings.find(x=>x.id===id);
  if(S.b===b&&S.k===null){ focusBuilding(b); return; }
  clearRoom(); S.b=b; S.k=null; clearModuleLabels(); refreshVis(); renderUI(); focusBuilding(b);
}
function selectFloor(k){
  if(!S.b) return;
  if(S.k===k && !S.room){ clearFloor(); return; }
  clearRoom(); S.k=k;
  if(k==='CU') setExplode(0,.6);
  else if(k<S.b.base && tFinal()<.7) setExplode(.7,.7);   // el sótano sale a la superficie
  refreshVis(); renderUI(); buildModuleLabels(); focusFloor();
  onExplode();
}
function clearFloor(){ clearRoom(); S.k=null; clearModuleLabels(); refreshVis(); renderUI(); onExplode(); if(S.b) focusBuilding(S.b); }
function reset(){ clearRoom(); S.b=null; S.k=null; clearModuleLabels(); refreshVis(); renderUI(); setExplode(0); campusView(); }
addEventListener('keydown',e=>{ if(e.key!=='Escape' || !setupEl.hidden || !$('free').hidden) return; if(!isMobile() && UI.guide){ endGuide(); setMode('map'); return; } S.k!==null?clearFloor():reset(); });

/* ---------- picking ---------- */
const ray=new THREE.Raycaster(), ptr=new THREE.Vector2(); let down=null;
function pick(e){
  if(window.__fpOn) return;
  const r=canvas.getBoundingClientRect();
  ptr.set(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1);
  ray.setFromCamera(ptr,camera);
  return ray.intersectObjects(pickables,false).find(h=>h.object.visible&&h.object.userData.layer.vis>.1&&!(h.object.material.opacity<.1));
}
canvas.addEventListener('pointerdown',e=>{ down={x:e.clientX,y:e.clientY}; });
canvas.addEventListener('pointerup',e=>{
  if(!down) return; const moved=Math.hypot(e.clientX-down.x,e.clientY-down.y); down=null;
  if(moved>6) return;
  if(circPick(e)) return;
  if(window.__mobileReady && UI.mode==='guide' && isMobile()) return;
  const hit=pick(e); if(!hit) return;
  const L=hit.object.userData.layer;
  if(S.b!==L.b) selectBuilding(L.b.id);
  else if(L.isCap) selectFloor('CU');
  else if(S.k===L.k){
    const p=hit.point.clone(); L.group.worldToLocal(p);
    const code=Object.keys(ROOMS).find(c=>{ const r=ROOMS[c]; return r[0]===L.b.id && r[1]===L.k && Math.abs(p.x-r[2])<r[4]/2 && Math.abs(p.z-r[3])<r[5]/2; });
    if(code) openRoom(code,null,null,true); else if(S.room && !UI.guide) selectFloor(L.k);
  }
  else selectFloor(L.k);
});
let hoverT=0;
canvas.addEventListener('pointermove',e=>{
  if(e.buttons) return; const now=performance.now(); if(now-hoverT<60) return; hoverT=now;
  canvas.style.cursor=pick(e)?'pointer':'grab';
});

/* ---------- entradas, escaleras y ascensores ---------- */
const CCOL = {E:0xE39B2D, M:0x2E9E5B, A:0x3A78D6, I:0xE0482B};
const CNAME = {E:'Escalera', M:'Escalera de emergencia', A:'Ascensor', I:'Entrada'};
const SHOW = {I:true, E:true, A:true};
function iconTex(kind){
  const c=document.createElement('canvas'); c.width=c.height=128; const g=c.getContext('2d');
  const col='#'+CCOL[kind].toString(16).padStart(6,'0');
  g.fillStyle='rgba(0,0,0,.28)'; g.beginPath(); g.roundRect(8,12,112,112,26); g.fill();
  g.fillStyle=col; g.beginPath(); g.roundRect(6,6,112,112,26); g.fill();
  g.strokeStyle='#fff'; g.fillStyle='#fff'; g.lineWidth=11; g.lineJoin='round'; g.lineCap='round';
  if(kind==='E'||kind==='M'){
    g.beginPath(); g.moveTo(26,94); g.lineTo(46,94); g.lineTo(46,76); g.lineTo(64,76); g.lineTo(64,58); g.lineTo(82,58); g.lineTo(82,40); g.lineTo(98,40); g.stroke();
    if(kind==='M'){ g.lineWidth=8; g.beginPath(); g.moveTo(34,34); g.lineTo(58,34); g.moveTo(48,24); g.lineTo(58,34); g.lineTo(48,44); g.stroke(); }
  } else if(kind==='A'){
    g.beginPath(); g.moveTo(40,54); g.lineTo(62,28); g.lineTo(84,54); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(40,70); g.lineTo(62,96); g.lineTo(84,70); g.closePath(); g.fill();
  } else {
    g.lineWidth=9; g.beginPath(); g.moveTo(64,28); g.lineTo(94,28); g.lineTo(94,96); g.lineTo(64,96); g.stroke();
    g.lineWidth=11; g.beginPath(); g.moveTo(24,62); g.lineTo(74,62); g.moveTo(56,44); g.lineTo(76,62); g.lineTo(56,80); g.stroke();
  }
  const t=new THREE.CanvasTexture(c); t.anisotropy=4; return t;
}
const ICON={E:iconTex('E'),M:iconTex('M'),A:iconTex('A'),I:iconTex('I')};
const spriteMats={};
function spriteMat(kind,top){ const k=kind+(top?'t':''); return spriteMats[k]||(spriteMats[k]=new THREE.SpriteMaterial({map:ICON[kind],depthTest:!top,transparent:true})); }
const tileMats={}, edgeMats={};
function tileMat(kind){ return tileMats[kind]||(tileMats[kind]=new THREE.MeshLambertMaterial({color:CCOL[kind],transparent:true,opacity:.85})); }
function edgeMat(kind){ return edgeMats[kind]||(edgeMats[kind]=new THREE.LineBasicMaterial({color:TMP.setHex(CCOL[kind]).multiplyScalar(.7).getHex()})); }
const circRecs=[], circTops=[], circEntr=[];
buildings.forEach(b=>{
  const recs=CIRC.stairs.filter(r=>r.b===b.id && b.floorObjs[r.fi]);
  recs.forEach(r=>{
    const F=b.floorObjs[r.fi];
    const g=new THREE.BoxGeometry(Math.max(r.w,1.2),.5,Math.max(r.h,1.2));
    const tile=new THREE.Mesh(g,tileMat(r.c)); tile.position.set(r.x,F.y0+.6,r.z); tile.rotation.y=-CIRC.rot;
    tile.add(new THREE.LineSegments(new THREE.EdgesGeometry(g),edgeMat(r.c)));
    tile.userData.circ=r; F.group.add(tile);
    const sp=new THREE.Sprite(spriteMat(r.c,false)); const s=r.c==='A'?1.9:2.4; sp.scale.set(s,s,1);
    sp.position.set(r.x,F.y0+2.6,r.z); sp.renderOrder=5; F.group.add(sp);
    circRecs.push({r,b,tile,sp,F});
  });
  // núcleos: agrupa por posición y muestra un icono sobre la planta más alta
  const cores=[];
  recs.forEach(r=>{
    const cls=r.c==='A'?'A':'S';
    let c=cores.find(q=>q.cls===cls && Math.hypot(q.x-r.x,q.z-r.z)<4);
    if(!c){ c={cls,x:r.x,z:r.z,top:r,kind:r.c}; cores.push(c); }
    if(r.fi>c.top.fi) c.top=r;
    if(r.c==='M') c.kind='M';
  });
  cores.forEach(c=>{
    const F=b.floorObjs[c.top.fi];
    let topY=F.y0+FH;  // si hay plantas por encima en ese punto, sube el icono
    b.floorObjs.forEach(L=>{ if(L.k>c.top.fi && L.k>=b.base){ const q=L.bbox; if(c.x>q.x0&&c.x<q.x1&&c.z>q.z0&&c.z<q.z1) topY=Math.max(topY,L.y0+FH); } });
    const sp=new THREE.Sprite(spriteMat(c.kind,true)); const s=c.cls==='A'?3:4; sp.scale.set(s,s,1);
    sp.position.set(c.x,topY+2.6+s/2,c.z); sp.renderOrder=6; b.group.add(sp);
    circTops.push({c,b,sp,topFi:b.floorObjs.length-1});
  });
});
// entradas: flecha en el suelo hacia dentro + icono
{
  const sh=new THREE.Shape(); sh.moveTo(-1,0); sh.lineTo(1,0); sh.lineTo(1,3.6); sh.lineTo(2.4,3.6); sh.lineTo(0,6.4); sh.lineTo(-2.4,3.6); sh.lineTo(-1,3.6); sh.closePath();
  const ag=new THREE.ExtrudeGeometry(sh,{depth:.22,bevelEnabled:false}); ag.rotateX(-Math.PI/2);
  const am=new THREE.MeshLambertMaterial({color:CCOL.I});
  CIRC.entr.forEach(e=>{
    const grp=new THREE.Group();
    const big=e.kind==='P'?1.35:1;
    const arrow=new THREE.Mesh(ag,am); arrow.scale.set(big,1,big); arrow.receiveShadow=true;
    // la flecha empieza fuera del edificio y apunta hacia la puerta
    arrow.rotation.y=Math.atan2(-e.dx,-e.dz);
    arrow.position.set(e.x-e.dx*7.6*big,.04,e.z-e.dz*7.6*big);
    grp.add(arrow);
    const sp=new THREE.Sprite(spriteMat('I',false)); const s=e.kind==='P'?4.6:3.2; sp.scale.set(s,s,1);
    sp.position.set(e.x-e.dx*3.2,s/2+2.4,e.z-e.dz*3.2); grp.add(sp);
    scene.add(grp);
    const rec={e,grp,sp,arrow,b:buildings.find(b=>b.id===e.b)};
    if(e.kind==='P'){
      const el=document.createElement('div'); el.className='elabel';
      el.innerHTML=`<b>Entrada principal</b><small>${rec.b.short}</small>`;
      labelsEl.appendChild(el);
      rec.label={el,off:'translate(-50%,-100%)',pos:()=>[sp.position.x,sp.position.y+s/2+.6,sp.position.z]};
      labels.push(rec.label);
    }
    circEntr.push(rec);
  });
}
let circFocus=null;
function updateCirc(){
  const floorMode = S.b && typeof S.k==='number';
  const f=circFocus;
  circRecs.forEach(o=>{
    const kind=o.r.c==='A'?'A':'E';
    const v = floorMode && S.b===o.b && o.r.fi===S.k && (f&&f.recs ? f.recs.has(o) : SHOW[kind] && (!f || o===f.st || o===f.lf));
    o.tile.visible=v; o.sp.visible=v;
  });
  circTops.forEach(o=>{ o.sp.visible=false; });
  circEntr.forEach(o=>{
    const v = f&&f.recs ? (o===f.ent && S.k===o.b.base) : SHOW.I && (f ? o===f.ent : (floorMode && S.b===o.b && S.k===o.b.base));
    o.grp.visible=v; o.sp.visible=!(f&&f.recs);
    if(o.label) o.label.el.style.display = v ? '' : 'none';
  });
}
// pistas para llegar a un aula
let circPulse=[];
function circClear(){ circFocus=null; circPulse.forEach(p=>{ p.tw&&p.tw.kill(); p.obj.scale.copy(p.base); p.obj.userData.force=false; }); circPulse=[]; }
function pulse(obj,k=1.6){ const base=obj.scale.clone(); obj.userData.force=true; const tw=reduce?null:gsap.to(obj.scale,{x:base.x*k,y:base.y*k,duration:.6,repeat:7,yoyo:true,ease:'sine.inOut'}); circPulse.push({tw,obj,base}); }
function circHint(b,fi,x,z){
  circClear();
  const parts=[];
  const ents=circEntr.filter(o=>o.b===b);
  const ent=ents.sort((p,q)=>(p.e.kind==='P'?0:1)-(q.e.kind==='P'?0:1)||Math.hypot(p.e.x-x,p.e.z-z)-Math.hypot(q.e.x-x,q.e.z-z))[0];
  if(ent){ parts.push(`Entra por: ${ent.e.kind==='P'?'la entrada principal':ent.e.n.toLowerCase()}`); pulse(ent.sp,1.4); }
  if(fi!==b.base){
    const same=circRecs.filter(o=>o.b===b && o.r.fi===fi);
    const near=(c)=>same.filter(o=>c.includes(o.r.c)).sort((p,q)=>Math.hypot(p.r.x-x,p.r.z-z)-Math.hypot(q.r.x-x,q.r.z-z))[0];
    const st=near(['E'])||near(['M']), lf=near(['A']);
    const verb=fi<b.base?'Baja':'Sube';
    if(st){ parts.push(`${verb} por: ${st.r.n.toLowerCase()}`); pulse(st.sp); }
    if(lf){ parts.push(`Ascensor: ${lf.r.n.toLowerCase()}`); pulse(lf.sp); }
    circFocus={ent,st,lf};
  } else circFocus={ent,st:null,lf:null};
  return parts;
}
// leyenda con interruptores
function circLegend(host){
  host.innerHTML=[['I','Entradas'],['E','Escaleras'],['A','Ascensores']].map(([k,t])=>`<label class="lg"><input type="checkbox" data-k="${k}" ${SHOW[k]?'checked':''}><span><i style="background:#${CCOL[k].toString(16).padStart(6,'0')}"></i>${t}</span></label>`).join('')+`<span class="lg-note"><i style="background:#${CCOL.M.toString(16)}"></i>verde: emergencia</span>`;
  host.addEventListener('change',e=>{ const c=e.target.closest('input'); if(!c) return; SHOW[c.dataset.k]=c.checked; updateCirc(); });
}
circLegend(document.getElementById('legendCirc'));
// clic en una escalera o ascensor
function circPick(e){
  if(window.__fpOn) return false;
  const r=canvas.getBoundingClientRect();
  ptr.set(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1);
  ray.setFromCamera(ptr,camera);
  const objs=[...circRecs.filter(o=>o.tile.visible).map(o=>o.tile), ...circEntr.filter(o=>o.grp.visible).map(o=>o.arrow)];
  const h=ray.intersectObjects(objs,false)[0];
  if(!h) return false;
  const rec=h.object.userData.circ;
  if(rec) tip(`${CNAME[rec.c]} · ${rec.n}`,`${BNAMES[rec.b]} · planta ${rec.code.split('.')[1]} · ${rec.code}`);
  else { const o=circEntr.find(q=>q.arrow===h.object); tip(o.e.kind==='P'?'Entrada principal':o.e.n,`${o.b.name}`); }
  return true;
}
const BNAMES={tq:'Torres Quevedo',ab:'Ada Byron',bt:'Betancourt'};
let tipT=0;
function tip(a,b){ const t=document.getElementById('ctip'); t.innerHTML=`<b>${a}</b><small>${b}</small>`; t.hidden=false; clearTimeout(tipT); tipT=setTimeout(()=>t.hidden=true,3500); }

/* ---------- aulas y horario ---------- */
const ROOMS = RD.rooms, ROT = RD.rot;
const BMAP = {'1065':'tq','1200':'ab','1201':'bt'};
const BNAME = {tq:'Torres Quevedo',ab:'Ada Byron',bt:'Betancourt'};
const TZ = 'Europe/Madrid';
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store = {
  get(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } },
  set(k,v){ try{ v==null?localStorage.removeItem(k):localStorage.setItem(k,v); }catch(e){} }
};

// --- marcador de aula
let marker=null, roomLabel=null;
const markerMat=new THREE.MeshBasicMaterial({color:0x0B6E6A,transparent:true,opacity:.32,depthWrite:false});
const markerEdge=new THREE.LineBasicMaterial({color:0x0B6E6A});
function clearRoom(){
  circClear(); routeClear();
  if(UI.guide && !isMobile()){ endGuide(); setMode('map'); }
  if(marker){ marker.parent.remove(marker); marker=null; }
  if(roomLabel){ roomLabel.el.remove(); labels.splice(labels.indexOf(roomLabel),1); roomLabel=null; }
  S.room=null;
  { const fb=document.getElementById('fpGo'); if(fb) fb.hidden=true; }
}
function roomInfo(code){
  const m=/^(\d{4})\.([0-9A-Z]{2})\.([0-9A-Z]{3})$/.exec(code||''); if(!m) return null;
  const bid=BMAP[m[1]]; if(!bid) return {code,outside:true};
  const b=buildings.find(x=>x.id===bid);
  const fi=b.floors.indexOf(m[2]);
  const r=ROOMS[code];
  return {code,bid,b,fi,floor:m[2],room:m[3],r};
}
function codeFrom(text){
  const m=/CRE\.?\s*(\d{4})\.([0-9A-Z]{2})\.([0-9A-Z]{3})/i.exec(text||'');
  return m ? `${m[1]}.${m[2].toUpperCase()}.${m[3].toUpperCase()}` : null;
}
function goToRoom(code, title, opts={}){
  const info=roomInfo(code);
  if(!info || info.outside || info.fi<0){ toast(info&&info.outside?'Esa sala está en otro edificio, fuera de la maqueta.':'No encuentro esa sala en la maqueta.'); return; }
  const b=info.b;
  clearModuleLabels(); clearRoom();
  S.b=b; S.k=info.fi; S.room=code;
  if(info.fi<b.base && tFinal()<.7) setExplode(.7,.7);
  refreshVis(); renderUI(); onExplode();
  const F=b.floorObjs[info.fi];
  let x,z,w,h;
  if(info.r){ [, , x, z, w, h] = info.r; }
  else { const q=F.bbox; x=(q.x0+q.x1)/2; z=(q.z0+q.z1)/2; w=h=0; }
  if(w){
    const g=new THREE.BoxGeometry(w-.3,FH-.6,h-.3);
    marker=new THREE.Mesh(g,markerMat);
    const e=new THREE.LineSegments(new THREE.EdgesGeometry(g),markerEdge); marker.add(e);
    marker.position.set(x,F.y0+.35+(FH-.6)/2,z); marker.rotation.y=-ROT;
    F.group.add(marker);
    if(!reduce) gsap.fromTo(marker.scale,{y:.05},{y:1,duration:.7,ease:'power2.out'});
  }
  const el=document.createElement('div'); el.className='rlabel';
  const nm=info.r?info.r[6]:`Sala ${info.room}`;
  const hints=opts.guided?[]:circHint(b,info.fi,x,z);
  el.innerHTML=`<b>${esc(title||nm)}</b><small>${esc(nm!==title?nm+' · ':'')}${BNAME[b.id]} · planta ${info.floor} · ${code}</small>${hints.map(h=>`<span class="hint">${esc(h)}</span>`).join('')}`;
  labelsEl.appendChild(el);
  roomLabel={el,off:'translate(-50%,-100%)',pos:()=>[x,F.y0+offOf(info.fi)+FH+2,z]};
  labels.push(roomLabel);
  { const fb=$('fpGo'); if(fb){ fb.dataset.fp=code; fb.dataset.title=title||nm; fb.hidden=false; } }
  const y=F.y0+offOf(info.fi,tFinal());
  const target=new THREE.Vector3(x,y+1,z);
  if(!opts.noFly) flyTo(fitPos(target, w?26:.5*Math.hypot(F.bbox.x1-F.bbox.x0,F.bbox.z1-F.bbox.z0)*.6, dirFromCamera(isMobile()?1.15:1.0)), target, 1.4);
}
let toastT=0;
function toast(msg){ const t=$('toast'); t.textContent=msg; t.hidden=false; clearTimeout(toastT); toastT=setTimeout(()=>t.hidden=true,3800); }

// --- ICS
function unfold(t){ return t.replace(/\r\n/g,'\n').replace(/\n[ \t]/g,''); }
function unesc(v){ return v.replace(/\\n/gi,'\n').replace(/\\([,;\\])/g,'$1'); }
const tzOffset=(ms)=>{ // minutos que Madrid va por delante de UTC en ese instante
  const p=new Intl.DateTimeFormat('en-US',{timeZone:TZ,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).formatToParts(new Date(ms));
  const g=k=>+p.find(q=>q.type===k).value;
  return (Date.UTC(g('year'),g('month')-1,g('day'),g('hour'),g('minute'))-ms)/60000;
};
function parseDT(params,val){
  const m=/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?(Z)?$/.exec(val.trim()); if(!m) return null;
  const [_,Y,M,D,h='00',mi='00',s='00',Z]=m;
  const asUTC=Date.UTC(+Y,+M-1,+D,+h,+mi,+s);
  if(Z) return asUTC;
  let ms=asUTC-tzOffset(asUTC)*60000; ms=asUTC-tzOffset(ms)*60000; // hora local de Madrid
  return ms;
}
function parseICS(text){
  const lines=unfold(text).split('\n'); const evs=[]; let cur=null;
  for(const line of lines){
    if(line==='BEGIN:VEVENT'){ cur={}; continue; }
    if(line==='END:VEVENT'){ if(cur&&cur.s) evs.push(cur); cur=null; continue; }
    if(!cur) continue;
    const i=line.indexOf(':'); if(i<0) continue;
    const head=line.slice(0,i), val=line.slice(i+1), name=head.split(';')[0].toUpperCase();
    if(name==='DTSTART') cur.s=parseDT(head,val);
    else if(name==='DTEND') cur.e=parseDT(head,val);
    else if(name==='SUMMARY') cur.sum=unesc(val);
    else if(name==='LOCATION') cur.loc=unesc(val);
    else if(name==='DESCRIPTION') cur.desc=unesc(val);
  }
  return evs.map(normalize);
}
function normalize(e){
  const sum=(e.sum||'').trim();
  const m=/^(\d+)\s*-\s*(.*?)\s+Grupo:?\s*(\S+)\s*-\s*(.+)$/.exec(sum);
  const code=codeFrom(e.loc)||codeFrom(e.desc)||codeFrom(sum);
  return {
    s:e.s, e:e.e||e.s+3600000,
    subj:m?m[1]:'', name:m?m[2]:sum||'Sin título', group:m?m[3]:'', type:m?m[4].trim():'',
    loc:(e.loc||'').trim(), room:code
  };
}
const wall=ms=>ms+tzOffset(ms)*60000;                                    // hora de reloj en Madrid
const unwall=w=>{ let ms=w-tzOffset(w)*60000; return w-tzOffset(ms)*60000; };
function parseSample(text){
  const evs=parseSampleRaw(text), now=Date.now();
  // terminado el cuatrimestre del ejemplo, se repite semana a semana a la misma hora de reloj
  const last=Math.max(...evs.map(e=>e.e));
  if(last>now+7*86400000) return evs;
  const n=Math.ceil((now+28*86400000-last)/(7*86400000))*7*86400000;
  return evs.map(e=>Object.assign(e,{s:unwall(wall(e.s)+n),e:unwall(wall(e.e)+n)}));
}
function parseSampleRaw(text){
  return text.trim().split('\n').map(l=>{
    const [st,en,sm,loc]=l.split('~'); const [subj,name,group,type]=sm.split('|');
    const s=Date.UTC(+st.slice(0,4),+st.slice(4,6)-1,+st.slice(6,8),+st.slice(9,11),+st.slice(11,13));
    const e=Date.UTC(+st.slice(0,4),+st.slice(4,6)-1,+st.slice(6,8),+en.slice(0,2),+en.slice(2,4));
    const room=loc?codeFrom(loc):null;
    return {s,e,subj,name,group,type,loc:room?(ROOMS[room]?ROOMS[room][6]:'')+` (CRE.${room})`:'',room};
  });
}

// --- estado del horario
const FP_ENABLED=false;   // recorrido en primera persona: oculto de momento (poner true para activarlo)
if(!FP_ENABLED) document.documentElement.classList.add('no-fp');
const FPICO='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="4.5" r="2"/><path d="M10 21l1.2-6.5L9 12.5V9.5l3-1.5 3 2 2 3M11.2 14.5 14 17v4M9 9.5l-2.5 3"/></svg>';
const H={events:[],source:'sample',label:'',groups:new Set(),week:null};
const gkey=e=>`${e.subj}|${e.group}`;
function allGroups(){
  const m=new Map();
  H.events.forEach(e=>{ if(!e.group) return; const k=gkey(e); if(!m.has(k)) m.set(k,{k,subj:e.subj,name:e.name,group:e.group,type:e.type,n:0}); m.get(k).n++; });
  return [...m.values()];
}
function needsChoice(){
  const per=new Map(); allGroups().forEach(g=>{ const k=g.subj+'|'+g.type; per.set(k,(per.get(k)||0)+1); });
  return [...per.values()].some(n=>n>1);
}
const visibleEvents=()=>H.events.filter(e=>!e.group || H.groups.has(gkey(e)));

function loadEvents(evs, source, label){
  H.events=evs.filter(e=>e.s).sort((a,b)=>a.s-b.s); H.source=source; H.label=label;
  const saved=source==='file'?store.get('miaula.groups'):null;
  const gs=allGroups();
  if(source==='sample'||source==='config') H.groups=new Set(gs.map(g=>g.k));
  else if(saved){ const set=new Set(JSON.parse(saved)); H.groups=new Set(gs.filter(g=>set.has(g.k)).map(g=>g.k)); if(!H.groups.size && !needsChoice()) H.groups=new Set(gs.map(g=>g.k)); }
  else H.groups = needsChoice() ? new Set() : new Set(gs.map(g=>g.k));
  H.week=null;
  renderSchedule();
  $('groupsBox').open = source==='file' && H.groups.size===0;
}

// --- fechas en hora de Madrid
const fmt=(o)=>new Intl.DateTimeFormat('es-ES',Object.assign({timeZone:TZ},o));
const fTime=fmt({hour:'2-digit',minute:'2-digit'});
const fDay=fmt({weekday:'long',day:'numeric',month:'long'});
const fShort=fmt({weekday:'short',day:'numeric',month:'short'});
const fDM=fmt({day:'numeric',month:'short'});
function localDayKey(ms){ const off=tzOffset(ms); const d=new Date(ms+off*60000); return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()); }
function weekStart(ms){ const k=localDayKey(ms); const dow=(new Date(k).getUTCDay()+6)%7; return k-dow*86400000; }
function evDayKey(e){ return localDayKey(e.s); }
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);

function typeTag(t){
  if(/magistral|teor/i.test(t)) return ['T','Teoría'];
  if(/problem/i.test(t)) return ['P','Problemas'];
  if(/laborator|práctic/i.test(t)) return ['L','Prácticas'];
  return ['·',t||'Sesión'];
}
function roomText(e){
  if(e.room && ROOMS[e.room]){ const r=ROOMS[e.room]; return `${r[6]} · ${BNAME[r[0]]} ${e.room.split('.')[1]}`; }
  if(e.room){ const info=roomInfo(e.room); if(info&&!info.outside) return `Sala ${info.room} · ${BNAME[info.bid]} ${info.floor}`; }
  return e.loc ? e.loc.replace(/\s*\(CRE.*\)$/,'') : 'Sin aula asignada';
}

let weekEvents=[];
function renderSchedule(){
  const evs=visibleEvents(), now=Date.now();
  // origen
  $('srcline').innerHTML = H.source==='sample'
    ? `<span class="pill">Ejemplo</span> Ing. Informática 1º · grupos 411 y 4112. <button type="button" class="link" data-act="setup">Configura el tuyo</button>`
    : H.source==='config'
    ? `<span class="pill ok">Tu horario</span> ${esc(H.label)} · <button type="button" class="link" data-act="setup">Cambiar</button> · <button type="button" class="link" id="forget">Quitar</button>`
    : `<span class="pill ok">Tu horario</span> ${esc(H.label)} · ${H.events.length} sesiones <button type="button" class="link" id="forget">Quitar</button>`;
  { const box=$('loadBox'), own=H.source!=='sample', at=own?$('loadEnd'):$('srcline'); if(box.nextElementSibling!==at) at.before(box); }
  const fb=$('forget'); if(fb) fb.onclick=()=>{ store.set('miaula.ics',null); store.set('miaula.name',null); store.set('miaula.groups',null); store.set('eina3d.config',null); W.cfg=null; loadEvents(parseSample(SAMPLE),'sample',''); };
  // siguiente clase
  const cur=evs.find(e=>e.e>now);
  const nx=$('next');
  if(!cur){ nx.innerHTML=`<div class="nx-empty">${H.events.length? (H.groups.size?'No quedan clases en este horario.':'Marca tus grupos para ver tus clases.') : H.source==='config' ? esc(H.label) : 'Sube tu horario para empezar.'}</div>`; }
  else{
    const live=cur.s<=now;
    const [tg,tl]=typeTag(cur.type);
    nx.innerHTML=`<div class="nx-k">${live?'Ahora':'Siguiente clase'} · ${cap(fShort.format(cur.s))} · ${fTime.format(cur.s)}–${fTime.format(cur.e)}</div>
      <div class="nx-t">${esc(cur.name)}</div>
      <div class="nx-m"><span class="tg" title="${esc(tl)}">${tg}</span>${cur.group?`Grupo ${esc(cur.group)} · `:''}${esc(roomText(cur))}</div>
      ${cur.room?`<div class="nx-go"><button type="button" class="go" data-room="${cur.room}" data-title="${esc(cur.name)}">Llévame al aula</button><button type="button" class="go fpb" data-fp="${cur.room}" data-title="${esc(cur.name)}" title="Recorrido en primera persona desde la entrada">${FPICO}1ª persona</button></div>`:''}`;
  }
  // grupos
  const gs=allGroups();
  $('gcount').textContent = gs.length ? `${H.groups.size} de ${gs.length}` : '—';
  const bySubj=new Map(); gs.forEach(g=>{ if(!bySubj.has(g.subj)) bySubj.set(g.subj,{name:g.name,list:[]}); bySubj.get(g.subj).list.push(g); });
  $('glist').innerHTML = gs.length ? [...bySubj.values()].map(s=>`<div class="gsub"><div class="gname">${esc(s.name)}</div><div class="chips">${
      s.list.sort((a,b)=>a.type.localeCompare(b.type)||a.group.localeCompare(b.group,undefined,{numeric:true})).map(g=>{ const [tg,tl]=typeTag(g.type); return `<label class="chip" title="${esc(tl)} · ${g.n} sesiones"><input type="checkbox" data-k="${esc(g.k)}" ${H.groups.has(g.k)?'checked':''}><span><i>${tg}</i>${esc(g.group)}</span></label>`; }).join('')
    }</div></div>`).join('') : '<p class="muted">Este horario no trae grupos.</p>';
  // semana
  if(H.week==null){
    const ref=cur?cur.s:(evs.length?evs[evs.length-1].s:now);
    const wkend=((new Date(localDayKey(now)).getUTCDay()+6)%7)>=5;
    H.week = weekStart(wkend&&cur ? cur.s : (evs.some(e=>weekStart(e.s)===weekStart(now))?now:ref));
  }
  const w0=H.week, w1=w0+7*86400000;
  $('wlabel').textContent=`${fDM.format(w0+43200000)} – ${fDM.format(w0+4*86400000+43200000)}`;
  const wk=evs.filter(e=>{ const k=evDayKey(e); return k>=w0 && k<w1; });
  const days=new Map(); wk.forEach(e=>{ const k=evDayKey(e); if(!days.has(k)) days.set(k,[]); days.get(k).push(e); });
  const todayK=localDayKey(now);
  weekEvents=wk;
  $('wlist').innerHTML = wk.length ? [...days.entries()].map(([k,list])=>`<section class="day${k===todayK?' today':''}"><h3>${cap(fDay.format(list[0].s))}${k===todayK?' <em>hoy</em>':''}</h3>${
      list.map(e=>{ const [tg,tl]=typeTag(e.type); const past=e.e<now; return `<button type="button" class="ev${past?' past':''}${e===cur?' cur':''}" ${e.room?`data-room="${e.room}" data-ev="${wk.indexOf(e)}"`:'disabled'} data-title="${esc(e.name)}">
        <span class="tm">${fTime.format(e.s)}<small>${fTime.format(e.e)}</small></span>
        <span class="bd"><b>${esc(e.name)}</b><small><span class="tg" title="${esc(tl)}">${tg}</span>${e.group?esc(e.group)+' · ':''}${esc(roomText(e))}</small></span></button>`; }).join('')
    }</section>`).join('') : `<p class="muted">${H.groups.size||!H.events.length?'No hay clases esta semana.':'Marca tus grupos arriba.'}</p>`;
  const nWeek=wk.length;
  const sh=document.querySelector('#sheetHead span'); if(sh) sh.textContent = H.events.length ? `${nWeek} clases esta semana · grupos, buscador y subir horario` : 'Sube tu horario para ver tus clases';
  if(window.__mobileReady) renderHome();
}

// eventos de interfaz del horario
$('side').addEventListener('click',e=>{
  const b=e.target.closest('[data-room]'); if(b && !b.disabled){ const ev=b.dataset.ev!==undefined?weekEvents[+b.dataset.ev]:null; openRoom(b.dataset.room,b.dataset.title,ev,!b.classList.contains('go')); }
});
$('glist').addEventListener('change',e=>{
  const c=e.target.closest('input[type=checkbox]'); if(!c) return;
  c.checked?H.groups.add(c.dataset.k):H.groups.delete(c.dataset.k);
  if(H.source==='file') store.set('miaula.groups',JSON.stringify([...H.groups]));
  H.week=null; renderSchedule(); $('groupsBox').open=true;
});
$('gall').addEventListener('click',()=>{ H.groups=new Set(allGroups().map(g=>g.k)); if(H.source==='file') store.set('miaula.groups',JSON.stringify([...H.groups])); renderSchedule(); $('groupsBox').open=true; });
$('gnone').addEventListener('click',()=>{ H.groups=new Set(); if(H.source==='file') store.set('miaula.groups','[]'); renderSchedule(); $('groupsBox').open=true; });
$('wprev').addEventListener('click',()=>{ H.week-=7*86400000; renderSchedule(); });
$('wnext').addEventListener('click',()=>{ H.week+=7*86400000; renderSchedule(); });
$('wtoday').addEventListener('click',()=>{ H.week=weekStart(Date.now()); renderSchedule(); });

async function readFile(f){
  if(!f) return;
  if(!/\.ics$/i.test(f.name) && !/calendar/.test(f.type)){ toast('Ese archivo no es un .ics. Descarga el horario en formato ICS.'); return; }
  const text=await f.text();
  const evs=parseICS(text);
  if(!evs.length){ toast('No he encontrado clases en ese archivo .ics.'); return; }
  store.set('miaula.ics',text.length<2500000?text:null); store.set('miaula.name',f.name); store.set('miaula.groups',null); store.set('eina3d.config',null); W.cfg=null; if(!setupEl.hidden) closeSetup();
  loadEvents(evs,'file',f.name);
  const withRoom=evs.filter(e=>e.room).length;
  toast(`${evs.length} sesiones cargadas${withRoom<evs.length?` · ${evs.length-withRoom} sin aula`:''}.`);
}
$('ics').addEventListener('change',e=>{ readFile(e.target.files[0]); e.target.value=''; });
const drop=$('drop');
['dragenter','dragover'].forEach(t=>addEventListener(t,e=>{ if([...(e.dataTransfer?.types||[])].includes('Files')){ e.preventDefault(); drop.classList.add('over'); } }));
['dragleave','drop'].forEach(t=>addEventListener(t,e=>{ if(t==='dragleave' && e.relatedTarget) return; drop.classList.remove('over'); }));
addEventListener('drop',e=>{ if(e.dataTransfer?.files?.length){ e.preventDefault(); readFile(e.dataTransfer.files[0]); } });

// --- buscador de aulas
const norm=s=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const ROOMLIST=Object.entries(ROOMS).map(([c,r])=>({c,r,nm:norm(r[6]),key:norm(`${r[6]} ${c} cre.${c} ${BNAME[r[0]]}`)}));
function searchRooms(qraw,limit){
  const q=norm(qraw.trim()); if(q.length<2) return null;
  const terms=q.split(/\s+/);
  const wb=t=>new RegExp('(^|[^a-z0-9])'+t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'($|[^a-z0-9])');
  const score=x=>{ if(x.nm===q) return 0; if(terms.every(t=>wb(t).test(x.nm))) return 1; if(terms.every(t=>x.nm.includes(t))) return 2; return 3; };
  return ROOMLIST.filter(x=>terms.every(t=>x.key.includes(t))).map(x=>({x,s:score(x)}))
    .sort((a,b)=>a.s-b.s||(a.x.r[7]-b.x.r[7])||a.x.r[6].localeCompare(b.x.r[6],undefined,{numeric:true})).slice(0,limit).map(o=>o.x);
}
$('q').addEventListener('input',()=>{
  const out=$('qres'); const hits=searchRooms($('q').value,8);
  if(!hits){ out.innerHTML=''; return; }
  out.innerHTML = hits.length ? hits.map(x=>`<button type="button" class="hit" data-room="${x.c}" data-title="${esc(x.r[6])}"><b>${esc(x.r[6])}</b><small>${BNAME[x.r[0]]} · planta ${x.c.split('.')[1]} · ${x.c}</small></button>`).join('') : '<p class="muted">Sin resultados.</p>';
});

// --- hoja inferior en móvil
const sheet=$('side');


// arranque del horario
/* ---------- configurar mi horario: grado → cursos → asignaturas → grupos ---------- */
const KNAME={T:'Teoría',P:'Problemas',L:'Prácticas',O:'Otras actividades',E:'Exámenes'};
const KQ={T:'¿En qué grupo de teoría estás?',P:'¿Y de problemas?',L:'¿Y de prácticas?',O:'¿Y para el resto de actividades?'};
function kindOf(block,type){
  const b=(block+' '+type).toLowerCase();
  if(/ordinaria|extraordinaria|evaluaci/.test(b)) return 'E';
  if(/\bcm\b|magistral|teor/.test(b)) return 'T';
  if(/prob/.test(b)) return 'P';
  if(/pr[aá]ctic|laborat|\bprac/.test(b)) return 'L';
  return 'O';
}
const numSort=(a,b)=>a.localeCompare(b,undefined,{numeric:true});
const planCache={};
async function fetchJSON(url){ const r=await fetch(url,{cache:'no-cache'}); if(!r.ok) throw new Error(r.status); return r.json(); }
async function loadPlans(){ return planCache.index || (planCache.index = await fetchJSON('data/plans.json')); }
async function loadPlan(id){
  if(planCache[id]) return planCache[id];
  const P=await fetchJSON(`data/p${id}.json`);
  // índice por asignatura y tipo de sesión
  P.sg={};
  P.s.forEach(r=>{ const k=kindOf(P.blocks[r[2]],P.types[r[3]]); const g=P.sg[r[0]]||(P.sg[r[0]]={}); (g[k]||(g[k]=new Set())).add(r[1]); });
  Object.values(P.sg).forEach(g=>Object.keys(g).forEach(k=>g[k]=[...g[k]].filter(Boolean).sort(numSort)));
  return planCache[id]=P;
}
// hora local de Madrid → instante (con caché por día)
const offCache={};
function madridMs(y,m,d,hh,mm){
  const key=y*10000+m*100+d; let off=offCache[key];
  if(off===undefined){ off=offCache[key]=tzOffset(Date.UTC(y,m-1,d,12,0)); }
  return Date.UTC(y,m-1,d,hh,mm)-off*60000;
}
// grupo que corresponde a una asignatura y tipo según lo elegido
// curso al que pertenece una asignatura para este alumno (las optativas pueden estar en varios)
function subjCurso(P,cfg,x){ const cs=(P.subjects[x]||{}).c||[]; return cs.find(c=>(cfg.cursos||[]).includes(c)) ?? cs[0] ?? 0; }
function resolveGroup(P,cfg,subj,kind){
  const gs=(P.sg[subj]||{})[kind]||[];
  if(!gs.length) return null;
  const per=(cfg.per||{})[subj]||{};
  if(per[kind]==='-') return null;               // «no voy»
  if(per[kind] && gs.includes(per[kind])) return per[kind];
  if(gs.length===1) return gs[0];
  const cc=(((cfg.cc||{})[subjCurso(P,cfg,subj)])||{})[kind];
  if(cc && gs.includes(cc)) return cc;
  const c=(cfg.choice||{})[kind];
  if(c && gs.includes(c)) return c;
  if(kind!=='T'){ // problemas/prácticas con el mismo prefijo que el grupo de teoría
    const t=resolveGroup(P,cfg,subj,'T');
    if(t && kind==='P'){ const m=gs.filter(g=>g.startsWith(t)); if(m.length===1) return m[0]; }
  }
  return null;
}
function eventsFromConfig(P,cfg){
  const subj=new Set(cfg.subjects), out=[];
  const [y0,m0,d0]=P.d0.split('-').map(Number);
  const base=Date.UTC(y0,m0-1,d0);
  const memo={};
  const want=(s,k)=>{ const key=s+k; if(!(key in memo)) memo[key]=resolveGroup(P,cfg,s,k); return memo[key]; };
  for(const r of P.s){
    const [s,g,bi,ti,ri,hs,he,days]=r;
    if(!subj.has(s)) continue;
    const k=kindOf(P.blocks[bi],P.types[ti]);
    if(k==='E'){ const t=want(s,'T'); if(g && t && g!==t) continue; }
    else if(g){ const w=want(s,k); if(w!==g) continue; }
    const name=(P.subjects[s]||{}).n||s, aula=P.rooms[ri]||'', type=P.types[ti]||KNAME[k];
    const room=codeFrom(aula);
    for(const dd of days){
      const dt_=new Date(base+dd*86400000);
      const Y=dt_.getUTCFullYear(), M=dt_.getUTCMonth()+1, D=dt_.getUTCDate();
      out.push({s:madridMs(Y,M,D,+hs.slice(0,2),+hs.slice(2)), e:madridMs(Y,M,D,+he.slice(0,2),+he.slice(2)), subj:s, name, group:g, type, loc:aula, room, kind:k});
    }
  }
  return out.sort((a,b)=>a.s-b.s);
}
function configLabel(P,cfg){
  const short=P.name.replace(/^Graduado en /,'').replace(/^Máster Universitario en /,'Máster en ');
  const cs=[...cfg.cursos].sort().map(c=>c+'º').join(', ');
  const cc=cfg.cc||{};
  let gs=Object.keys(cc).sort().map(c=>cc[c].T).filter(Boolean).join(' · ');
  if(!gs) gs=['T','P'].map(k=>cfg.choice&&cfg.choice[k]).filter(Boolean).join(' · ');
  return `${short} · ${cs}${gs?' · '+gs:''}`;
}
async function applyConfig(cfg, quiet){
  const P=await loadPlan(cfg.plan);
  const evs=eventsFromConfig(P,cfg);
  loadEvents(evs,'config',configLabel(P,cfg));
  H.planUpdated=P.updated; H.failed=false;
  if(!quiet) toast(`Horario listo: ${evs.length} sesiones.`);
  return evs;
}

/* ---- descargar .ics ---- */
function icsEscape(t){ return String(t||'').replace(/\\/g,'\\\\').replace(/\n/g,'\\n').replace(/([,;])/g,'\\$1'); }
function icsFold(line){ // máximo 75 octetos por línea, sin partir caracteres
  const enc=new TextEncoder(); let out='', n=0;
  for(const ch of line){ const w=enc.encode(ch).length; if(n+w>74){ out+='\r\n '; n=1; } out+=ch; n+=w; }
  return out;
}
function icsDate(ms){ return new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,''); }
function buildICS(evs){
  const now=icsDate(Date.now());
  const L=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Eina 3D//Horario EINA//ES','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:Mi horario EINA','X-WR-TIMEZONE:Europe/Madrid'];
  const used={};
  evs.forEach(e=>{
    const id=`${e.subj||'x'}-${e.group||'g'}-${e.s}`, n=used[id]=(used[id]||0)+1;
    L.push('BEGIN:VEVENT',`UID:${id}${n>1?'-'+n:''}@eina3d`,`DTSTAMP:${now}`,`DTSTART:${icsDate(e.s)}`,`DTEND:${icsDate(e.e)}`,
      icsFold('SUMMARY:'+icsEscape(e.subj?`${e.subj} - ${e.name} Grupo: ${e.group||'-'} - ${e.type}`:e.name)),
      icsFold('LOCATION:'+icsEscape(e.loc||'')),
      icsFold('DESCRIPTION:'+icsEscape(`Creado con Eina 3D · ${e.type}${e.group?' · grupo '+e.group:''}`)),'END:VEVENT');
  });
  L.push('END:VCALENDAR');
  return L.join('\r\n')+'\r\n';
}
function downloadICS(){
  const evs=visibleEvents();
  if(!evs.length){ toast('Primero configura o sube tu horario.'); return; }
  saveICS(buildICS(evs));
}
function saveICS(txt){
  if(window.claude && typeof window.claude.use==='function'){ toast('Aquí no se pueden descargar archivos .ics. Hazlo desde 0xeriic.github.io/eina-3d'); return; }
  const blob=new Blob([txt],{type:'text/calendar;charset=utf-8'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='horario-eina.ics';
  document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },1500);
  toast('Descargando horario-eina.ics');
}

/* ---- asistente ---- */
const W={step:0, P:null, plans:null, cfg:null};
const setupEl=$('setup');
let focusBack=null;
function dialogOpen(el){ focusBack=document.activeElement; [...$('app').children].forEach(x=>{ if(x!==el && x.id!=='toast') x.inert=true; }); const c=el.querySelector('button'); if(c) c.focus({preventScroll:true}); }
function dialogClose(){ [...$('app').children].forEach(x=>{ x.inert=false; }); if(focusBack&&focusBack.isConnected) focusBack.focus({preventScroll:true}); focusBack=null; }
function openSetup(step){
  W.step = step ?? (store.get('eina3d.config') ? 1 : 0);
  if(!W.cfg){ try{ W.cfg=JSON.parse(store.get('eina3d.config')||'null'); }catch(e){ W.cfg=null; } }
  if(!W.cfg) W.cfg={plan:null,cursos:[],subjects:[],choice:{},cc:{},per:{}};
  if(setupEl.hidden){ setupEl.hidden=false; dialogOpen(setupEl); }
  document.body.classList.add('setup-open');
  renderSetup();
}
function closeSetup(){ if(!setupEl.hidden){ setupEl.hidden=true; dialogClose(); } document.body.classList.remove('setup-open'); store.set('eina3d.welcomed','1'); }
$('setupClose').addEventListener('click',closeSetup);
setupEl.addEventListener('click',e=>{ if(e.target===setupEl) closeSetup(); });
addEventListener('keydown',e=>{ if(e.key==='Escape' && !setupEl.hidden){ e.stopImmediatePropagation(); closeSetup(); } },true);

const STEPS=['Empezar','Grado','Cursos','Asignaturas','Grupos','Listo'];
async function renderSetup(){
  const b=$('setupBody'), f=$('setupFoot'), s=W.step;
  $('setupStep').textContent = s===0 ? '' : `Paso ${s} de 5 · ${STEPS[s]}`;
  $('setupBar').style.setProperty('--p', `${Math.max(0,s)/5*100}%`);
  f.innerHTML='';
  const next=(label,fn,dis)=>{ const x=document.createElement('button'); x.type='button'; x.className='su-next'; x.textContent=label; x.disabled=!!dis; x.onclick=fn; f.appendChild(x); return x; };
  const back=()=>{ const x=document.createElement('button'); x.type='button'; x.className='su-back'; x.textContent='Atrás'; x.onclick=()=>{ W.step--; renderSetup(); }; f.prepend(x); };
  if(s===0){
    b.innerHTML=`<h2 id="setupTitle">¿Cómo quieres cargar tu horario?</h2>
      <p class="su-lead">Eina 3D te enseña cada día tu próxima clase y te lleva al aula. Solo necesita saber tu horario.</p>
      <div class="su-choices">
        <button type="button" class="su-choice primary" data-go="1"><b>Configurarlo aquí</b><span>Elige grado, curso, asignaturas y grupos. Un minuto.</span></button>
        <label class="su-choice" for="ics"><b>Ya tengo mi .ics</b><span>El que se descarga en la Consulta pública de horarios.</span></label>
        <button type="button" class="su-choice ghosty" data-go="close"><b>Ver un ejemplo</b><span>Horario de muestra de Informática 1º.</span></button>
      </div>
      <p class="su-note">Todo se guarda en este navegador. No se envía a ningún sitio.</p>`;
    b.querySelectorAll('[data-go]').forEach(x=>x.onclick=()=>{ if(x.dataset.go==='close') closeSetup(); else { W.step=1; renderSetup(); } });
    b.querySelector('label[for="ics"]').addEventListener('click',()=>setTimeout(closeSetup,300));
    return;
  }
  if(s===1){
    b.innerHTML=`<h2 id="setupTitle">¿Qué estudias?</h2><input type="search" class="su-search" id="suQ" placeholder="Buscar grado o máster" autocomplete="off"><div class="su-list" id="suPlans"><p class="muted">Cargando grados…</p></div>`;
    try{ W.plans=(await loadPlans()).plans; }catch(err){ $('suPlans').innerHTML='<p class="su-err">No he podido cargar la lista de grados. Comprueba la conexión y vuelve a intentarlo.</p>'; return; }
    const grp=p=>/^Graduado/.test(p.name)?0:/^Programa/.test(p.name)?1:/^Máster/.test(p.name)?2:3;
    const label=p=>p.name.replace(/^Graduado en /,'').replace(/^Máster Universitario en /,'');
    const kinds=['Grados','Dobles titulaciones','Másteres','Otros'];
    const draw=()=>{
      const q=norm($('suQ').value.trim());
      const list=W.plans.filter(p=>!q||norm(p.name).includes(q)).sort((a,c)=>grp(a)-grp(c)||label(a).localeCompare(label(c)));
      let html='', last=-1;
      list.forEach(p=>{ const g=grp(p); if(g!==last){ html+=`<h3>${kinds[g]}</h3>`; last=g; }
        html+=`<button type="button" class="su-row${W.cfg.plan===p.plan?' on':''}" data-plan="${p.plan}"><b>${esc(label(p))}</b><span>${p.cursos.length} curso${p.cursos.length>1?'s':''} · plan ${p.plan}</span></button>`; });
      $('suPlans').innerHTML=html||'<p class="muted">Sin resultados.</p>';
    };
    $('suQ').oninput=draw; draw();
    $('suPlans').onclick=async e=>{
      const t=e.target.closest('[data-plan]'); if(!t) return;
      const id=+t.dataset.plan;
      if(W.cfg.plan!==id) W.cfg={plan:id,cursos:[],subjects:[],choice:{},cc:{},per:{}};
      t.classList.add('loading');
      try{ W.P=await loadPlan(id); }catch(err){ toast('No he podido cargar ese grado.'); t.classList.remove('loading'); return; }
      W.step=2; renderSetup();
    };
    return;
  }
  if((!W.P || W.P.plan!==W.cfg.plan) && W.cfg.plan){
    try{ W.P=await loadPlan(W.cfg.plan); }catch(err){ b.innerHTML='<p class="su-err">No he podido cargar ese grado. Comprueba la conexión.</p>'; back(); return; }
  }
  const P=W.P;
  if(s===2){
    const cursos=Object.keys(P.cursos).map(Number).sort();
    b.innerHTML=`<h2 id="setupTitle">¿De qué curso o cursos tienes asignaturas?</h2><p class="su-lead">${esc(P.name)}</p>
      <div class="su-chips">${cursos.map(c=>`<label class="su-chip"><input type="checkbox" value="${c}" ${W.cfg.cursos.includes(c)?'checked':''}><span>${c}º curso</span></label>`).join('')}</div>
      <p class="su-note">Puedes marcar varios si llevas asignaturas de distintos cursos.</p>`;
    back();
    const nx=next('Siguiente',()=>{ const sel=[...b.querySelectorAll('input:checked')].map(i=>+i.value);
      const prev=new Set(W.cfg.cursos); W.cfg.cursos=sel;
      // al cambiar de cursos, marca sus asignaturas
      const subs=new Set(W.cfg.subjects.filter(x=>sel.some(c=>(P.cursos[c]||{subjects:[]}).subjects.includes(x))));
      sel.filter(c=>!prev.has(c)||!W.cfg.subjects.length).forEach(c=>P.cursos[c].subjects.forEach(x=>subs.add(x)));
      W.cfg.subjects=[...subs]; W.step=3; renderSetup(); }, !W.cfg.cursos.length);
    b.onchange=()=>{ nx.disabled=!b.querySelector('input:checked'); };
    return;
  }
  if(s===3){
    const cursos=Object.keys(P.cursos).map(Number).sort();
    const mine=cursos.filter(c=>W.cfg.cursos.includes(c)), others=cursos.filter(c=>!W.cfg.cursos.includes(c));
    const sel=new Set(W.cfg.subjects);
    const block=c=>`<section class="su-sub"><h3>${c}º curso</h3>${P.cursos[c].subjects.map(x=>`<label class="su-check"><input type="checkbox" value="${x}" ${sel.has(x)?'checked':''}><span>${esc((P.subjects[x]||{}).n||x)}</span><small>${x}</small></label>`).join('')}</section>`;
    b.innerHTML=`<h2 id="setupTitle">¿Qué asignaturas cursas?</h2><p class="su-lead">Quita las que no tengas este año.</p>
      ${mine.map(block).join('')}
      ${others.length?`<details class="su-more"><summary>Añadir asignaturas de otros cursos</summary>${others.map(block).join('')}</details>`:''}`;
    back();
    const nx=next('Siguiente',()=>{ W.cfg.subjects=[...new Set([...b.querySelectorAll('input:checked')].map(i=>i.value))]; W.step=4; renderSetup(); }, !sel.size);
    b.onchange=()=>{ nx.disabled=!b.querySelector('input:checked'); };
    return;
  }
  if(s===4){
    const subs=W.cfg.subjects;
    const name=x=>(P.subjects[x]||{}).n||x;
    // teoría y problemas: un grupo para todas; prácticas: cada asignatura el suyo
    const byCurso={}; subs.forEach(x=>{ const c=subjCurso(P,W.cfg,x); (byCurso[c]||(byCurso[c]=[])).push(x); });
    const cursos=Object.keys(byCurso).map(Number).sort((p,q)=>p-q);
    const kindsOf=c=>['T','P','O'].filter(k=>byCurso[c].some(x=>((P.sg[x]||{})[k]||[]).length>1));
    const labSubs=subs.filter(x=>((P.sg[x]||{}).L||[]).length>1).sort((p,q)=>name(p).localeCompare(name(q)));
    const union=(c,k)=>[...new Set(byCurso[c].flatMap(x=>(P.sg[x]||{})[k]||[]))].sort(numSort);
    // horarios guardados con la versión anterior: pasa su elección al curso que le corresponde
    const cfg0=W.cfg; cfg0.cc=cfg0.cc||{};
    cursos.forEach(c=>{ const o=cfg0.cc[c]||(cfg0.cc[c]={}); ['T','P','O'].forEach(k=>{ const v=(cfg0.choice||{})[k]; if(!o[k] && v && union(c,k).includes(v)) o[k]=v; }); });
    const draw=()=>{
      const cfg=W.cfg;
      let html=`<h2 id="setupTitle">¿En qué grupos estás?</h2>`;
      const multi=cursos.length>1;
      if(multi) html+=`<p class="su-lead">Tienes asignaturas de ${cursos.length} cursos: elige tu grupo de teoría y de problemas en cada uno.</p>`;
      if(!cursos.some(c=>kindsOf(c).length) && !labSubs.length) html+=`<p class="su-lead">Tus asignaturas tienen un único grupo cada una. No hace falta elegir nada.</p>`;
      cursos.forEach(c=>{
        const ks=kindsOf(c); if(!ks.length) return;
        const o=cfg.cc[c]||(cfg.cc[c]={});
        let inner='';
        ks.forEach(k=>{
          const opts=union(c,k), t=o.T;
          const pref = k==='P' && t ? opts.filter(g=>g.startsWith(t)) : [];
          const rest=pref.length?opts.filter(g=>!pref.includes(g)):opts;
          const chip=g=>`<label class="su-chip grp"><input type="radio" name="c${c}:${k}" value="${g}" ${o[k]===g?'checked':''}><span>${esc(g)}</span></label>`;
          const q = k==='T' ? (multi?'Grupo de teoría':KQ.T) : k==='P' ? (multi?'Grupo de problemas':KQ.P) : KQ[k];
          inner+=`<div class="su-q"><h4>${q}</h4>${pref.length?`<div class="su-chips">${pref.map(chip).join('')}</div>${rest.length?`<details class="su-more"${rest.includes(o[k])?' open':''}><summary>Otros grupos</summary><div class="su-chips">${rest.map(chip).join('')}</div></details>`:''}`:`<div class="su-chips">${rest.map(chip).join('')}</div>`}</div>`;
        });
        html+= multi ? `<section class="su-grp su-curso"><h3>${c}º curso <small>${byCurso[c].length} asignatura${byCurso[c].length>1?'s':''}</small></h3>${inner}</section>`
                     : `<section class="su-grp">${inner}</section>`;
      });
      if(!multi && cursos.some(c=>kindsOf(c).includes('P'))) html=html.replace('<h4>'+KQ.P+'</h4>','<h4>'+KQ.P+'</h4><p class="su-note">El mismo para todas tus asignaturas.</p>');
      const labLeft=labSubs.filter(x=>!(cfg.per[x]&&cfg.per[x].L) && !resolveGroup(P,cfg,x,'L')).length;
      if(labSubs.length){
        html+=`<section class="su-grp"><h3>¿Y de prácticas?</h3><p class="su-note">Cada asignatura tiene sus propios grupos de prácticas.${labLeft?` <b class="su-left">Faltan ${labLeft}.</b>`:''}</p><div class="su-labs">${labSubs.map(x=>{
          const gs=P.sg[x].L.slice().sort(numSort), cur=(cfg.per[x]||{}).L==='-'?'-':resolveGroup(P,cfg,x,'L');
          const chip=(v,l)=>`<label class="su-chip grp${v==='-'?' none':''}"><input type="radio" name="L:${x}" value="${v}" ${cur===v?'checked':''}><span>${esc(l)}</span></label>`;
          const t=resolveGroup(P,cfg,x,'T')||'';
          const pref=t?gs.filter(g=>g.length<=2&&g[0]===t.slice(-1)):[], rest=pref.length?gs.filter(g=>!pref.includes(g)):gs;
          const main=pref.length?pref:rest, open=pref.length&&rest.includes(cur);
          return `<div class="su-lab${cur?' done':''}"><b>${esc(name(x))}</b><div class="su-chips">${main.map(g=>chip(g,g)).join('')}${chip('-','No voy')}</div>${pref.length?`<details class="su-more"${open?' open':''}><summary>Otros grupos</summary><div class="su-chips">${rest.map(g=>chip(g,g)).join('')}</div></details>`:''}</div>`; }).join('')}</div></section>`;
      }
      // excepciones de teoría o problemas en alguna asignatura
      const missing=[];
      subs.forEach(x=>['T','P','O'].forEach(k=>{ const gs=(P.sg[x]||{})[k]||[]; if(gs.length>1 && !resolveGroup(P,cfg,x,k)) missing.push([x,k,gs]); }));
      const rows=subs.map(x=>{ const g=P.sg[x]||{}; const ks=['T','P','O'].filter(k=>(g[k]||[]).length>1); if(!ks.length) return '';
          return `<div class="su-trow"><b>${esc(name(x))}</b>${ks.map(k=>{ const cur=resolveGroup(P,cfg,x,k)||''; return `<label><span>${KNAME[k]}</span><select data-s="${x}" data-k="${k}"><option value="">—</option>${g[k].map(v=>`<option ${v===cur?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`; }).join('')}</div>`; }).join('');
      const allChosen=cursos.every(c=>kindsOf(c).every(k=>(cfg.cc[c]||{})[k]));
      if(rows) html+=`<details class="su-more su-per" ${missing.length&&allChosen?'open':''}><summary>Teoría o problemas distintos en alguna asignatura${missing.length?` <em>${missing.length} sin grupo</em>`:''}</summary><div class="su-table">${rows}</div></details>`;
      const top=b.scrollTop; b.innerHTML=html; b.scrollTop=top;
      nx.disabled = missing.length>0 || labLeft>0;
    };
    back();
    const nx=next('Siguiente',()=>{ W.step=5; renderSetup(); });
    b.onchange=e=>{
      const t=e.target;
      if(t.type==='radio' && t.name.startsWith('L:')){ const x=t.name.slice(2); (W.cfg.per[x]||(W.cfg.per[x]={})).L=t.value; draw(); return; }
      if(t.type==='radio' && t.name[0]==='c'){ const [c,k]=t.name.slice(1).split(':'); (W.cfg.cc[c]||(W.cfg.cc[c]={}))[k]=t.value; draw(); }
      if(t.tagName==='SELECT'){ const per=W.cfg.per[t.dataset.s]||(W.cfg.per[t.dataset.s]={}); if(t.value) per[t.dataset.k]=t.value; else delete per[t.dataset.k]; draw(); }
    };
    draw();
    return;
  }
  if(s===5){
    const evs=eventsFromConfig(P,W.cfg);
    const now=Date.now();
    const nxt=evs.find(e=>e.e>now);
    const weeks=new Set(evs.filter(e=>e.kind!=='E').map(e=>weekStart(e.s))).size||1;
    const perWeek=Math.round(evs.filter(e=>e.kind!=='E').length/weeks);
    const exams=evs.filter(e=>e.kind==='E').length;
    const noRoom=evs.filter(e=>!e.room).length;
    b.innerHTML=`<h2 id="setupTitle">Tu horario está listo</h2>
      <div class="su-sum">
        <div><b>${W.cfg.subjects.length}</b><span>asignaturas</span></div>
        <div><b>${perWeek}</b><span>clases por semana</span></div>
        <div><b>${exams}</b><span>exámenes</span></div>
      </div>
      ${nxt?`<p class="su-lead">Tu próxima clase: <b>${esc(nxt.name)}</b>, ${cap(fShort.format(nxt.s))} a las ${fTime.format(nxt.s)}.</p>`:''}
      ${noRoom?`<p class="su-note">${noRoom} sesiones no tienen aula asignada todavía en la web de la Universidad.</p>`:''}
      <p class="su-note">Se guarda en este navegador y se actualiza solo cuando la Universidad cambia algo. Datos de la Consulta pública de horarios de Unizar${P.updated?`, revisados el ${fDM.format(Date.parse(P.updated))}`:''}.</p>
      <button type="button" class="su-dl" id="suDl">Descargar también en .ics</button>`;
    back();
    next('Guardar y ver mi horario',async()=>{
      store.set('eina3d.config',JSON.stringify(W.cfg)); store.set('miaula.ics',null); store.set('miaula.name',null);
      await applyConfig(W.cfg,true); closeSetup();
      if(window.__mobileReady && isMobile()) setMode('home',false);
      toast('Horario guardado en este navegador.');
    });
    $('suDl').onclick=()=>saveICS(buildICS(evs));
  }
}
// botones repartidos por la página
document.addEventListener('click',e=>{
  const t=e.target.closest('[data-act="setup"],[data-act="ics-dl"]'); if(!t) return;
  e.preventDefault(); e.stopPropagation();
  if(t.dataset.act==='setup') openSetup(); else downloadICS();
},true);

{
  let cfg=null; try{ cfg=JSON.parse(store.get('eina3d.config')||'null'); }catch(e){}
  const saved=store.get('miaula.ics');
  if(cfg && cfg.plan){
    loadEvents([], 'config', 'Cargando tu horario…');
    const tryLoad=()=>applyConfig(cfg,true).catch(()=>{ H.failed=true; loadEvents([],'config','No he podido cargarlo: revisa la conexión'); });
    tryLoad();
    addEventListener('online',()=>{ if(H.failed){ H.failed=false; tryLoad(); } });
  }
  else if(saved){ const evs=parseICS(saved); if(evs.length) loadEvents(evs,'file',store.get('miaula.name')||'horario.ics'); else loadEvents(parseSample(SAMPLE),'sample',''); }
  else { loadEvents(parseSample(SAMPLE),'sample',''); if(!store.get('eina3d.welcomed')) setTimeout(()=>openSetup(0),700); }
}
setInterval(renderSchedule,60000);

/* ---------- móvil: inicio, guía «Llévame», hoja inferior y tira de plantas ---------- */
const appEl=$('app');
const isMobile=()=>innerWidth<=720;
const UI={mode:'home', guide:null, sheet:'peek'};
const SHEET_PEEK=76;

function setMode(m, push=true){
  const prev=UI.mode; UI.mode=m;
  ['home','map','guide'].forEach(k=>appEl.classList.toggle('m-'+k, m===k));
  $('guide').hidden = m!=='guide';
  if(m!=='guide') UI.guide=null;
  if(m==='map') setSheet(UI.sheet==='full'?'full':UI.sheet, false);
  if(push && isMobile() && prev==='home' && m!=='home'){ try{ history.pushState({miaula:m},''); }catch(e){} }
  applyControls();
  requestAnimationFrame(resize);
}
addEventListener('popstate',()=>{ if(window.__fpIgnorePop){ window.__fpIgnorePop=false; return; } if(window.__fpOn){ exitFP(true); return; } if(isMobile() && UI.mode!=='home'){ endGuide(); setMode('home',false); } });
function goHome(){ endGuide(); if(history.state&&history.state.miaula){ try{ history.back(); return; }catch(e){} } setMode('home',false); }

function applyControls(){
  if(isMobile()){
    controls.touches={ONE:THREE.TOUCH.PAN, TWO:THREE.TOUCH.DOLLY_ROTATE};
    controls.maxPolarAngle=1.05; controls.minDistance=10;
  } else {
    controls.touches={ONE:THREE.TOUCH.ROTATE, TWO:THREE.TOUCH.DOLLY_PAN};
    controls.maxPolarAngle=Math.PI/2.1; controls.minDistance=15;
  }
}

// abre un aula: en móvil con la guía paso a paso, en ordenador como antes
function openRoom(code,title,ev,direct){ startGuide(code,title,ev,direct && !isMobile()); }

/* ---- ruta hasta el aula ---- */
function routeFor(b,fi,x,z){
  const d=(ax,az)=>Math.hypot(ax-x,az-z);
  const ents=circEntr.filter(o=>o.b===b).sort((p,q)=>(p.e.kind==='P'?0:1)-(q.e.kind==='P'?0:1)||d(p.e.x,p.e.z)-d(q.e.x,q.e.z));
  const ent=ents[0]||null;
  let st=null, lf=null;
  if(fi!==b.base){
    const same=circRecs.filter(o=>o.b===b && o.r.fi===fi);
    const near=(c)=>same.filter(o=>c.includes(o.r.c)).sort((p,q)=>d(p.r.x,p.r.z)-d(q.r.x,q.r.z))[0]||null;
    st=near(['E'])||near(['M']); lf=near(['A']);
  }
  return {ent,st,lf};
}
const lc=s=>s.charAt(0).toLowerCase()+s.slice(1);
const sentence=s=>{ const t=String(s).toLowerCase(); return t.charAt(0).toUpperCase()+t.slice(1); };
const floorPhrase=(code)=>({S1:'el sótano','00':'la planta baja','01':'la planta 1','02':'la planta 2','03':'la planta 3','04':'la planta 4','05':'la planta 5'}[code]||`la planta ${code}`);

/* La guía usa la ruta calculada por los pasillos (navRoute). Si una sala no está conectada
   en los datos de pasillos, se queda con la escalera y el ascensor más cercanos (routeFor). */
const PACE=1.15, STAIR_S=22, LIFT_S=45;      // m/s andando y segundos por planta / por viaje en ascensor
let routeMeshes=[], stepFree=store.get('eina3d.stepFree')==='1';
const ROUTE_C=0xF0502E;
const routeMat=new THREE.MeshBasicMaterial({color:ROUTE_C,depthTest:false,transparent:true});
const casingMat=new THREE.MeshBasicMaterial({color:0xffffff,depthTest:false,transparent:true});
const chevMat=new THREE.MeshBasicMaterial({color:0xffffff,depthTest:false,transparent:true,side:THREE.DoubleSide});
const routeDot=new THREE.CircleGeometry(1,24); routeDot.rotateX(-Math.PI/2);
const routeChev=(()=>{ const h=new THREE.Shape(); h.moveTo(-.28,-.32); h.lineTo(.12,0); h.lineTo(-.28,.32); h.lineTo(-.04,.32); h.lineTo(.36,0); h.lineTo(-.04,-.32); h.closePath(); const g=new THREE.ShapeGeometry(h); g.rotateX(-Math.PI/2); return g; })();
function routeClear(){ routeMeshes.forEach(g=>{ g.parent.remove(g); g.traverse(o=>{ if(o.userData.own) o.geometry.dispose(); }); }); routeMeshes=[]; }
function bandGeo(pts,y,W){ // banda plana de ancho 2W con las esquinas redondeadas
  const pos=[];
  for(let i=0;i<pts.length-1;i++){
    const [ax,az]=pts[i],[bx,bz]=pts[i+1],L=Math.hypot(bx-ax,bz-az); if(L<.01) continue;
    const nx=-(bz-az)/L*W, nz=(bx-ax)/L*W;
    pos.push(ax+nx,y,az+nz, bx+nx,y,bz+nz, bx-nx,y,bz-nz, ax+nx,y,az+nz, bx-nx,y,bz-nz, ax-nx,y,az-nz);
  }
  pts.forEach(([x,z])=>{ for(let k=0;k<12;k++){ const a=k*Math.PI/6,c=a+Math.PI/6; pos.push(x,y,z, x+Math.cos(c)*W,y,z+Math.sin(c)*W, x+Math.cos(a)*W,y,z+Math.sin(a)*W); } });
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); return g;
}
function routeDraw(b,legs){
  routeClear();
  legs.forEach(L=>{
    if(L.pts.length<2) return;
    const F=b.floorObjs[L.fi], y=F.y0+.45, g=new THREE.Group(); g.userData.fi=L.fi;
    [[.62,casingMat,20],[.42,routeMat,21]].forEach(([w,m,o])=>{ const q=new THREE.Mesh(bandGeo(L.pts,y,w),m); q.material.side=THREE.DoubleSide; q.renderOrder=o; q.userData.own=true; g.add(q); });
    const len=legLen(L), n=Math.floor(len/3.2);
    for(let i=1;i<=n;i++){ const s=(i-.5)*len/n, p=alongLeg(L,s), q=alongLeg(L,Math.min(len,s+.3)); const c=new THREE.Mesh(routeChev,chevMat); c.position.set(p[0],y,p[1]); c.rotation.y=-Math.atan2(q[1]-p[1],q[0]-p[0]); c.renderOrder=22; g.add(c); }
    [L.pts[0],L.pts[L.pts.length-1]].forEach(p=>{ [[.95,casingMat,23],[.65,routeMat,24]].forEach(([r,m,o])=>{ const d=new THREE.Mesh(routeDot,m); d.scale.setScalar(r); d.position.set(p[0],y,p[1]); d.renderOrder=o; g.add(d); }); });
    F.group.add(g); routeMeshes.push(g);
  });
}
function legLen(L){ let d=0; for(let i=1;i<L.pts.length;i++) d+=Math.hypot(L.pts[i][0]-L.pts[i-1][0],L.pts[i][1]-L.pts[i-1][1]); return d; }
function alongLeg(L,s){ const P=L.pts; for(let i=1;i<P.length;i++){ const d=Math.hypot(P[i][0]-P[i-1][0],P[i][1]-P[i-1][1]); if(s<=d||i===P.length-1){ const t=d?Math.min(1,s/d):0; return [P[i-1][0]+(P[i][0]-P[i-1][0])*t,P[i-1][1]+(P[i][1]-P[i-1][1])*t]; } s-=d; } return P[0]; }
const metres=d=>d<8?`${Math.max(1,Math.round(d))} m`:`${Math.round(d/5)*5} m`;
// giros de un tramo contados como lo haría una persona: los quiebros pequeños no cuentan
function legTurns(L){
  const P=[L.pts[0]]; L.pts.slice(1).forEach((p,i,a)=>{ const q=P[P.length-1]; if(i===a.length-1 || Math.hypot(p[0]-q[0],p[1]-q[1])>3) P.push(p); });
  const out=[]; let run=0;
  for(let i=1;i<P.length;i++){
    run+=Math.hypot(P[i][0]-P[i-1][0],P[i][1]-P[i-1][1]);
    if(i===P.length-1) break;
    let d=Math.atan2(P[i+1][1]-P[i][1],P[i+1][0]-P[i][0])-Math.atan2(P[i][1]-P[i-1][1],P[i][0]-P[i-1][0]);
    while(d>Math.PI) d-=2*Math.PI; while(d<-Math.PI) d+=2*Math.PI;
    if(Math.abs(d)>.75){ out.push({run,dir:d>0?'derecha':'izquierda'}); run=0; }   // x este, z sur: positivo = derecha
  }
  return {turns:out,rest:run};
}
function legText(L,to){
  const {turns,rest}=legTurns(L), len=legLen(L);
  if(len<3) return `${cap(to)} está justo ahí.`;
  if(turns.length>3) return `Sigue la línea naranja ${metres(len)} hasta ${to}.`;
  if(!turns.length) return `Sigue recto ${metres(rest)} hasta ${to}.`;
  return turns.map((t,i)=>`${i?'':'Avanza '}${metres(t.run)}${i?' más':''} y gira a la ${t.dir}`).join('; ')+`. ${to[0]==='t'?'Tu aula está':cap(to)+' queda'} a ${metres(rest)}.`;
}
function doorSide(r){
  const P=r.legs[r.legs.length-1].pts, d=r.door; if(!d||P.length<2) return '';
  const hx=P[P.length-1][0]-P[P.length-2][0], hz=P[P.length-1][1]-P[P.length-2][1], L=Math.hypot(hx,hz)||1;
  if((hx*d.nx+hz*d.nz)/L>.6) return 'La puerta queda de frente.';
  return `La puerta queda a tu ${hx*d.nz-hz*d.nx>0?'derecha':'izquierda'}.`;
}
function planRoute(code){
  let r=null; try{ r=navRoute(code,{lift:stepFree}); }catch(err){ console.error(err); }
  if(!r) return null;
  r.moves=[]; r.legs.forEach((L,i)=>{ if(i && L.via) r.moves.push({leg:i,core:L.via.core,from:L.fromFi,to:L.fi}); });
  r.dist=r.legs.reduce((t,L)=>t+legLen(L),0);
  r.secs=r.dist/PACE+r.moves.reduce((t,m)=>t+(m.core.cls==='A'?LIFT_S:STAIR_S*Math.abs(m.to-m.from)),0);
  return r;
}
const coreName=(core,fi)=>core.per[fi]?core.per[fi].n.replace(/^(Ascensor|Escalera)e?s\b/i,'$1'):(core.cls==='A'?'Ascensor':'Escalera');

function startGuide(code,title,ev,direct){
  const info=roomInfo(code);
  if(!info || info.outside || info.fi<0){ toast(info&&info.outside?'Esa sala está en otro edificio, fuera de la maqueta.':'No encuentro esa sala en la maqueta.'); return; }
  goToRoom(code,title,{noFly:true,guided:true});
  const b=info.b, F=b.floorObjs[info.fi];
  let x,z,w=0,h=0;
  if(info.r){ x=info.r[2]; z=info.r[3]; w=info.r[4]; h=info.r[5]; } else { const q=F.bbox; x=(q.x0+q.x1)/2; z=(q.z0+q.z1)/2; }
  const name=info.r?info.r[6]:`Sala ${info.room}`;
  UI.guide={code,title:title||name,name,info,b,F,x,z,w,h,i:0,ev:ev||null,direct:!!direct};
  guideRoute();
  setSheet('peek');
  setMode('guide');
  showStep(direct?UI.guide.steps.length-1:0);
}
function guideRoute(){ // calcula (o recalcula, al cambiar escalera/ascensor) la ruta y sus pasos
  const G=UI.guide, {b,info}=G;
  G.path=planRoute(G.code); circClear();
  if(G.path){
    const r=G.path, recs=new Set();
    r.moves.forEach(m=>[m.from,m.to].forEach(fi=>{ const o=circRecs.find(q=>q.r===m.core.per[fi]); if(o) recs.add(o); }));
    circFocus={ent:circEntr.find(o=>o.e===r.ent.e)||null,recs};
    G.route=null;
    G.steps=[{t:'ent',leg:0},...r.moves.map(m=>({t:'up',leg:m.leg,m})),{t:'room',leg:r.legs.length-1}];
    routeDraw(b,r.legs);
  } else {
    routeClear();
    G.route=routeFor(b,info.fi,G.x,G.z); circFocus=G.route;
    G.steps=[];
    if(G.route.ent) G.steps.push({t:'ent'});
    if(info.fi!==b.base && (G.route.st||G.route.lf)) G.steps.push({t:'up'});
    G.steps.push({t:'room'});
  }
  const p=G.path, hasLift=info.fi!==b.base;
  $('gLift').hidden=!hasLift; $('gLiftC').checked=stepFree;
  $('gEta').textContent=p?`≈ ${Math.max(1,Math.round(p.secs/60))} min · ${metres(p.dist)}`:'';
  $('gWarn').hidden=!(stepFree && p && p.moves.some(m=>m.core.cls!=='A'));
}
function endGuide(){ if(UI.guide){ UI.guide=null; circClear(); routeClear(); wake(); } }
function showStep(i){
  const G=UI.guide; if(!G) return;
  G.i=Math.max(0,Math.min(G.steps.length-1,i));
  const st=G.steps[G.i], s=st.t, b=G.b, info=G.info, n=G.steps.length, P=G.path;
  const bn=BNAME[b.id], last=G.i===n-1;
  const leg=P?P.legs[st.leg]:null, nextMove=P?P.moves.find(m=>m.leg===(st.leg||0)+1):null;
  const goalText=nextMove?lc(coreName(nextMove.core,nextMove.from)).replace(/^(ascensor)/,'el $1').replace(/^(escalera)/,'la $1'):'tu aula';
  // estado de la maqueta para el paso
  const fi = leg ? leg.fi : s==='ent' ? b.base : info.fi;
  if(S.k!==fi){ S.k=fi; refreshVis(); renderUI(); onExplode(); }
  routeMeshes.forEach(g=>{ g.visible=g.userData.fi===fi; });
  let target, radius, dir, K, T, Sub;
  const L=b.floorObjs[fi], y=L.y0+offOf(fi,tFinal());
  if(s==='ent'){
    const e=(P?P.ent:G.route.ent).e, el=1.05;
    dir=new THREE.Vector3(-e.dx*Math.cos(el),Math.sin(el),-e.dz*Math.cos(el)).normalize();
    target=new THREE.Vector3(e.x-e.dx*2,y,e.z-e.dz*2); radius=24;
    K='Entra al edificio';
    T=e.kind==='P'?'Entrada principal':sentence(e.n);
    Sub = P ? `${bn}. ${legText(leg,goalText)}` : `${bn}. ` + (info.fi===b.base ? 'Tu aula está en esta misma planta.' : `Tu aula está en ${floorPhrase(info.floor)}.`);
  } else if(s==='up'){
    const from=P?st.m.from:b.base;
    K=`${fi<from?'Baja':'Sube'} a ${floorPhrase(b.floors[fi])}`; dir=dirFromCamera(1.12);
    if(P){ T=sentence(coreName(st.m.core,st.m.from)); Sub=`Al salir: ${lc(legText(leg,goalText))}`; target=new THREE.Vector3(st.m.core.x,y,st.m.core.z); }
    else {
      const o=G.route.st||G.route.lf;
      target=new THREE.Vector3(o.r.x,y,o.r.z); T=sentence(o.r.n);
      Sub=G.route.st && G.route.lf ? `O en ascensor: ${lc(G.route.lf.r.n)}.` : '';
    }
    radius=20;
  } else {
    target=new THREE.Vector3(G.x,y+1,G.z);
    radius=G.w?Math.max(G.w,G.h)*1.1+9:.5*Math.hypot(L.bbox.x1-L.bbox.x0,L.bbox.z1-L.bbox.z0)*.6;
    dir=dirFromCamera(1.18);
    K=G.title!==G.name?G.title:'Tu aula';
    T=G.name;
    const when = G.ev ? ` · ${fTime.format(G.ev.s)}–${fTime.format(G.ev.e)}` : '';
    Sub=`${FNAME[info.floor]} · ${bn}${when}. ${P?doorSide(P):''}`;
  }
  if(leg && s!=='room' && legLen(leg)>4){ // encuadra el tramo entero
    const xs=leg.pts.map(p=>p[0]), zs=leg.pts.map(p=>p[1]), x0=Math.min(...xs),x1=Math.max(...xs),z0=Math.min(...zs),z1=Math.max(...zs);
    target=new THREE.Vector3((x0+x1)/2,y,(z0+z1)/2); radius=Math.max(15,.5*Math.hypot(x1-x0,z1-z0)+5);
  }
  $('gK').textContent=K; $('gT').textContent=T; $('gS').textContent=Sub;
  $('gStep').textContent=`Paso ${G.i+1} de ${n}`;
  $('gDots').innerHTML=G.steps.map((_,j)=>`<i class="${j===G.i?'on':j<G.i?'done':''}"></i>`).join('');
  $('gPrev').disabled=G.i===0;
  $('gNext').textContent= last ? (G.direct&&n>1 ? 'Ruta desde la entrada' : 'Ya estoy') : 'Siguiente';
  $('gNext').classList.toggle('done',last && !G.direct);
  resize();
  flyTo(fitPos(target,radius,dir),target,1.2);
}
$('gPrev').addEventListener('click',()=>{ if(UI.guide){ UI.guide.direct=false; showStep(UI.guide.i-1); } });
$('gNext').addEventListener('click',()=>{ const G=UI.guide; if(!G) return;
  if(G.i<G.steps.length-1) showStep(G.i+1);
  else if(G.direct && G.steps.length>1){ G.direct=false; showStep(0); }
  else if(isMobile()) goHome(); else { endGuide(); setMode('map'); } });
$('gClose').addEventListener('click',()=>{ endGuide(); setMode('map'); });
$('gLiftC').addEventListener('change',e=>{ stepFree=e.target.checked; store.set('eina3d.stepFree',stepFree?'1':null); if(UI.guide){ UI.guide.direct=false; guideRoute(); showStep(Math.min(UI.guide.i,UI.guide.steps.length-1)); } });

/* ---- aulas libres: cruza los horarios de todos los grados y másteres ---- */
const FREE={idx:null,b:'',day:null,hh:null};
async function loadBusy(){
  if(FREE.idx) return FREE.idx;
  const {plans}=await loadPlans(), all=await Promise.all(plans.map(p=>loadPlan(p.plan)));
  const idx=new Map();         // aula → día (UTC a medianoche) → [[inicio, fin] en HHMM]
  all.forEach(P=>{
    const [y,m,d]=P.d0.split('-').map(Number), base=Date.UTC(y,m-1,d), codes=P.rooms.map(codeFrom);
    P.s.forEach(r=>{ const c=codes[r[4]]; if(!c||!ROOMS[c]||!/^AULA/.test(ROOMS[c][6])) return;
      let R=idx.get(c); if(!R) idx.set(c,R=new Map());
      r[7].forEach(dd=>{ const k=base+dd*86400000; if(!R.has(k)) R.set(k,[]); R.get(k).push([r[5],r[6]]); }); });
  });
  return FREE.idx=idx;
}
function freeRooms(idx,day,t){ // aulas sin clase a la hora t (HHMM) y hasta cuándo
  const out=[]; let any=false;
  idx.forEach((R,c)=>{ const L=R.get(day)||[]; if(L.length) any=true;
    if(L.some(([a,z])=>a<=t && z>t)) return;
    const nx=L.map(q=>q[0]).filter(a=>a>t).sort()[0]||null;
    out.push({c,r:ROOMS[c],until:nx}); });
  out.sort((p,q)=>(q.until||'9999').localeCompare(p.until||'9999')||p.r[6].localeCompare(q.r[6],undefined,{numeric:true}));
  return {out,any};
}
const freeEl=$('free');
function openFree(){
  const w=new Date(wall(Date.now())); let day=localDayKey(Date.now()), hh=w.getUTCHours();
  FREE.now=hh>=8&&hh<21;
  if(hh>=21){ day+=86400000; hh=8; } else if(hh<8) hh=8;
  FREE.day=day; FREE.hh=FREE.now?'now':String(hh).padStart(2,'0')+'00';
  $('frDay').value=new Date(day).toISOString().slice(0,10);
  $('frHour').innerHTML=(FREE.now?'<option value="now">Ahora</option>':'')+Array.from({length:13},(_,i)=>{ const h=String(i+8).padStart(2,'0'); return `<option value="${h}00">${h}:00</option>`; }).join('');
  $('frHour').value=FREE.hh;
  freeEl.hidden=false; dialogOpen(freeEl); renderFree();
}
function closeFree(){ if(freeEl.hidden) return; freeEl.hidden=true; dialogClose(); }
async function renderFree(){
  const list=$('frList');
  if(!FREE.idx) list.innerHTML='<p class="muted">Cruzando los horarios de todos los grados…</p>';
  let idx; try{ idx=await loadBusy(); }catch(err){ list.innerHTML='<p class="su-err">No he podido cargar los horarios. Comprueba la conexión.</p>'; return; }
  const today=localDayKey(Date.now());
  if(FREE.hh==='now' && FREE.day!==today){ FREE.hh='0800'; $('frHour').value='0800'; }
  const t=FREE.hh==='now'?new Date(wall(Date.now())).toISOString().slice(11,16).replace(':',''):FREE.hh;
  const {out,any}=freeRooms(idx,FREE.day,t), hits=out.filter(x=>!FREE.b||x.r[0]===FREE.b);
  const hm=x=>x.slice(0,2)+':'+x.slice(2);
  if(!any){ list.innerHTML='<p class="su-lead">Ese día no hay clases programadas en ninguna aula. Puede que los edificios estén cerrados.</p>'; return; }
  list.innerHTML=`<p class="su-note">${hits.length} aula${hits.length===1?'':'s'} sin clase a las ${hm(t)}</p>`+hits.map(x=>`<button type="button" class="su-row fr-row" data-room="${x.c}"><b>${esc(x.r[6])}</b><em>${x.until?`hasta las ${hm(x.until)}`:'el resto del día'}</em><span>${BNAME[x.r[0]]} · ${FNAME[x.c.split('.')[1]]}</span></button>`).join('');
}
$('frDay').addEventListener('change',e=>{ if(!e.target.value) return; FREE.day=Date.parse(e.target.value+'T00:00:00Z'); renderFree(); });
$('frHour').addEventListener('change',e=>{ FREE.hh=e.target.value; renderFree(); });
$('frB').innerHTML=[['','Todos'],['tq','Torres Quevedo'],['ab','Ada Byron'],['bt','Betancourt']].map(([v,t])=>`<label class="su-chip"><input type="radio" name="frb" value="${v}" ${v?'':'checked'}><span>${t}</span></label>`).join('');
$('frB').addEventListener('change',e=>{ FREE.b=e.target.value; renderFree(); });
$('frList').addEventListener('click',e=>{ const t=e.target.closest('[data-room]'); if(!t) return; closeFree(); openRoom(t.dataset.room); });
$('freeClose').addEventListener('click',closeFree);
freeEl.addEventListener('click',e=>{ if(e.target===freeEl) closeFree(); });
addEventListener('keydown',e=>{ if(e.key==='Escape' && !freeEl.hidden){ e.stopImmediatePropagation(); closeFree(); } },true);
document.addEventListener('click',e=>{ if(e.target.closest('[data-act="free"]')) openFree(); });

/* ---- pantalla de inicio ---- */
function relTime(ms,now){
  const m=Math.round((ms-now)/60000);
  if(m<=0) return 'ahora';
  if(m<60) return `en ${m} min`;
  const h=Math.floor(m/60), r=m%60;
  if(h<12 && localDayKey(ms)===localDayKey(now)) return `en ${h} h${r?` ${r} min`:''}`;
  const dd=(localDayKey(ms)-localDayKey(now))/86400000;
  if(dd===1) return 'mañana';
  if(dd<7) return `el ${fmt({weekday:'long'}).format(ms)}`;
  return `el ${fDM.format(ms)}`;
}
function shortRoom(e){
  if(e.room && ROOMS[e.room]){ const r=ROOMS[e.room]; return {room:r[6], where:`${BNAME[r[0]]} · ${FNAME[e.room.split('.')[1]]}`}; }
  if(e.room){ const i=roomInfo(e.room); if(i&&!i.outside) return {room:`Sala ${i.room}`, where:`${BNAME[i.bid]} · ${FNAME[i.floor]||'planta '+i.floor}`}; }
  return {room:e.loc?e.loc.replace(/\s*\(CRE.*\)$/,''):'Sin aula asignada', where:''};
}
let homeEvents=[];
function renderHome(){
  const evs=visibleEvents(), now=Date.now();
  $('hmSrc').innerHTML = H.source==='sample'
    ? `<span class="pill">Ejemplo</span> Horario de muestra: Informática 1º, grupos 411 y 4112. <button type="button" class="link" data-act="setup">Configura el tuyo</button>`
    : H.source==='config' ? `<span class="pill ok">Tu horario</span> ${esc(H.label)} · <button type="button" class="link" data-act="setup">Cambiar</button>`
    : (H.groups.size ? `<span class="pill ok">Tu horario</span> ${esc(H.label)}` : `<span class="pill warn">Falta un paso</span> Marca tus grupos en <button type="button" class="link" data-act="week">Mi semana y grupos</button>`);
  const cur=evs.find(e=>e.e>now);
  const card=$('hmNext');
  homeEvents=[];
  if(!cur){
    if(H.source==='config' && !H.events.length) card.innerHTML=`<div class="hc-k">${H.failed?'Sin conexión':'Tu horario'}</div><div class="hc-t">${esc(H.label)}</div>${H.failed?'<div class="hc-actions"><button type="button" class="hc-go" onclick="location.reload()">Reintentar</button></div>':''}`;
    else card.innerHTML=`<div class="hc-k">Sin clases pendientes</div><div class="hc-t">${H.events.length?(H.groups.size?'No te quedan clases en este horario':'Elige tus grupos para ver tus clases'):'Sube tu horario para empezar'}</div>
      <div class="hc-actions">${H.events.length&&!H.groups.size?`<button type="button" class="hc-go" data-act="week">Elegir mis grupos</button>`:`<label for="ics" class="hc-go">Subir mi horario (.ics)</label>`}</div>`;
  } else {
    const live=cur.s<=now; const [tg,tl]=typeTag(cur.type); const r=shortRoom(cur);
    homeEvents.push(cur);
    const left=Math.max(1,Math.round((cur.e-now)/60000));
    card.innerHTML=`<div class="hc-k">${live?'Ahora mismo':'Tu próxima clase'}</div>
      <div class="hc-when"><b>${fTime.format(cur.s)}</b><span>${live?`termina en ${left} min`:relTime(cur.s,now)}</span></div>
      <div class="hc-t">${esc(cur.name)}</div>
      <div class="hc-meta"><span class="tg" title="${esc(tl)}">${tg}</span>${esc(tl)}${cur.group?` · grupo ${esc(cur.group)}`:''}</div>
      <div class="hc-room"><b>${esc(r.room)}</b><span>${esc(r.where)}</span></div>
      <div class="hc-actions">${cur.room?`<button type="button" class="hc-go" data-ev="0">Llévame</button>`:`<span class="muted">Esta clase no tiene aula asignada.</span>`}</div>`;
  }
  // resto de hoy
  const todayK=localDayKey(now);
  const rest=evs.filter(e=>e!==cur && e.e>now && localDayKey(e.s)===(cur?localDayKey(cur.s):todayK)).slice(0,5);
  const dayLabel = cur && localDayKey(cur.s)!==todayK ? cap(fDay.format(cur.s)) : 'Hoy';
  $('hmToday').innerHTML = rest.length ? `<h2>Después · ${dayLabel.toLowerCase()==='hoy'?'hoy':dayLabel}</h2>`+rest.map(e=>{ homeEvents.push(e); const r=shortRoom(e); return `<button type="button" class="hrow" ${e.room?`data-ev="${homeEvents.length-1}"`:'disabled'}>
      <span class="tm">${fTime.format(e.s)}</span><span class="bd"><b>${esc(e.name)}</b><small>${esc(r.room)}${r.where?' · '+esc(r.where):''}</small></span><span class="chev" aria-hidden="true">›</span></button>`; }).join('') : '';
}
$('home').addEventListener('click',e=>{
  const t=e.target.closest('[data-ev],[data-act],[data-room]'); if(!t) return;
  if(t.dataset.ev!==undefined){ const ev=homeEvents[+t.dataset.ev]; if(ev) startGuide(ev.room,ev.name,ev); return; }
  if(t.dataset.room){ startGuide(t.dataset.room,t.dataset.title); return; }
  const a=t.dataset.act;
  if(a==='week'){ UI.sheet='full'; setMode('map'); sheetTo('full'); }
  if(a==='campus'){ UI.sheet='peek'; setMode('map'); reset(); sheetTo('peek'); }
});
// buscador de inicio
$('hq').addEventListener('input',()=>{
  const out=$('hqres'); const hits=searchRooms($('hq').value,6);
  if(!hits){ out.innerHTML=''; return; }
  out.innerHTML = hits.length ? hits.map(x=>`<button type="button" class="hrow" data-room="${x.c}" data-title="${esc(x.r[6])}"><span class="bd"><b>${esc(x.r[6])}</b><small>${BNAME[x.r[0]]} · ${FNAME[x.c.split('.')[1]]}</small></span><span class="chev" aria-hidden="true">›</span></button>`).join('') : '<p class="muted">No encuentro esa aula. Prueba con «aula 24» o «lab 0.01».</p>';
});
$('mBack').addEventListener('click',goHome);

/* ---- hoja inferior arrastrable ---- */
function sheetVisible(state){ const H_=innerHeight; return state==='full'?Math.round(H_*.86):state==='half'?Math.round(H_*.5):SHEET_PEEK; }
function sheetTo(state,anim=true){
  UI.sheet=state;
  const el=sheet; const full=Math.round(innerHeight*.86);
  el.style.height=full+'px';
  el.style.transition=anim?'transform .28s cubic-bezier(.2,.8,.2,1)':'none';
  el.style.transform=`translateY(${full-sheetVisible(state)}px)`;
  el.classList.toggle('open',state!=='peek');
  $('grab').setAttribute('aria-expanded',String(state!=='peek'));
  requestAnimationFrame(resize);
}
function setSheet(s,anim){ if(isMobile()) sheetTo(s,anim); }
{
  let y0=null, t0=0, start=0;
  const hdr=$('sheetHead');
  const onDown=e=>{ if(!isMobile()) return; y0=e.clientY; t0=performance.now(); const full=Math.round(innerHeight*.86); start=full-sheetVisible(UI.sheet); sheet.style.transition='none'; hdr.setPointerCapture(e.pointerId); };
  const onMove=e=>{ if(y0==null) return; const full=Math.round(innerHeight*.86); const y=Math.max(0,Math.min(full-SHEET_PEEK,start+(e.clientY-y0))); sheet.style.transform=`translateY(${y}px)`; };
  const onUp=e=>{
    if(y0==null) return; const dy=e.clientY-y0, dt=performance.now()-t0; y0=null;
    if(Math.abs(dy)<6){ sheetTo(UI.sheet==='peek'?'half':'peek'); return; }
    const full=Math.round(innerHeight*.86); const cur=full-(start+dy); const v=dy/dt;
    let s; if(v<-.5) s=UI.sheet==='peek'?'half':'full'; else if(v>.5) s=UI.sheet==='full'?'half':'peek';
    else { const opts=['peek','half','full']; s=opts.sort((a,b)=>Math.abs(sheetVisible(a)-cur)-Math.abs(sheetVisible(b)-cur))[0]; }
    sheetTo(s);
  };
  hdr.addEventListener('pointerdown',onDown); hdr.addEventListener('pointermove',onMove); hdr.addEventListener('pointerup',onUp); hdr.addEventListener('pointercancel',onUp);
}

/* ---- tira de plantas ---- */
function renderStrip(){
  const el=$('fstrip'); if(!el) return;
  const b=S.b;
  if(!b){ el.innerHTML=buildings.map(x=>`<button type="button" class="fs-b" data-b="${x.id}">${x.code}</button>`).join(''); el.dataset.state='bld'; return; }
  el.dataset.state='floors';
  el.innerHTML=`<button type="button" class="fs-b on" data-b="${b.id}" aria-label="${esc(b.name)}">${b.code}</button>`+
    [...b.floorObjs].reverse().map(L=>`<button type="button" class="fs-f${S.k===L.k?' on':''}" data-k="${L.k}" aria-pressed="${S.k===L.k}" aria-label="${FNAME[L.code]}">${L.code}</button>`).join('')+
    `<button type="button" class="fs-x" data-x="1" aria-label="Ver todo el campus">✕</button>`;
}
$('fstrip').addEventListener('click',e=>{
  const t=e.target.closest('button'); if(!t) return;
  if(UI.mode==='guide') setMode('map');
  if(t.dataset.x){ reset(); return; }
  if(t.dataset.k!==undefined){ selectFloor(+t.dataset.k); return; }
  if(t.dataset.b){ if(S.b&&S.b.id===t.dataset.b&&S.k===null) return; selectBuilding(t.dataset.b); }
});

/* ---- instalar como app ---- */
let installEvt=null;
addEventListener('beforeinstallprompt',e=>{ e.preventDefault(); installEvt=e; $('hmInstall').hidden=false; });
$('hmInstall').addEventListener('click',async()=>{
  if(installEvt){ installEvt.prompt(); try{ await installEvt.userChoice; }catch(e){} installEvt=null; $('hmInstall').hidden=true; return; }
  toast('En iPhone: pulsa Compartir y luego «Añadir a pantalla de inicio».');
});
{
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios=/iphone|ipad|ipod/i.test(navigator.userAgent);
  const hasManifest=!!document.querySelector('link[rel="manifest"]');
  if(hasManifest && ios && !standalone) $('hmInstall').hidden=false;
  if(hasManifest && 'serviceWorker' in navigator){ try{ navigator.serviceWorker.register('sw.js').catch(()=>{}); }catch(e){} }
}
setInterval(()=>{ if(UI.mode==='home') renderHome(); },30000);

window.__mobileReady=true;
$('sheetHead').addEventListener('keydown',e=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); sheetTo(UI.sheet==='peek'?'half':'peek'); } });

/* ---------- loop ---------- */
const north=document.getElementById('north');
let viewW=1, viewH=1;
const viewOff={x:0,y:0,set:false};
function applyOffset(){ camera.setViewOffset(canvas.clientWidth,canvas.clientHeight,viewOff.x,viewOff.y,canvas.clientWidth,canvas.clientHeight); }
function resize(){
  wake();
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h) return;
  const pr=renderer.getPixelRatio();
  if(canvas.width!==Math.floor(w*pr)||canvas.height!==Math.floor(h*pr)) renderer.setSize(w,h,false);   // solo si cambia: vaciar el lienzo provoca parpadeos
  camera.aspect=w/h;
  const side=document.getElementById('side');
  const mobile=w<=720;
  let dx=0, dxR=0, dyB=0, dyT=0;
  if(window.__fpOn){}
  else if(!mobile){ dx=Math.min(side.getBoundingClientRect().right, w*.45); if(!floorsEl.hidden && w>1000) dxR=w-floorsEl.getBoundingClientRect().left; if(window.__mobileReady && UI.mode==='guide') dyB=Math.min($('guide').getBoundingClientRect().height+16,h*.4); }
  else if(window.__mobileReady){
    dyT = UI.mode==='home' ? 0 : ($('mtop').getBoundingClientRect().bottom||0);
    dyB = UI.mode==='guide' ? $('guide').getBoundingClientRect().height : UI.mode==='map' ? sheetVisible(UI.sheet==='full'?'half':UI.sheet) : 0;
    dyB=Math.min(dyB,h*.6);
  }
  viewW=Math.max(200,w-dx-dxR); viewH=Math.max(200,h-dyB-dyT);
  if(mobile){ const fs=$('fstrip'); if(fs) fs.style.maxHeight=Math.max(120,h-dyB-66-12)+'px'; }
  // el centro de la vista se desplaza con suavidad cuando aparecen o se van los paneles
  const to={x:(dxR-dx)/2,y:(dyB-dyT)/2};
  if(!viewOff.set || window.__fpOn){ gsap.killTweensOf(viewOff); Object.assign(viewOff,to,{set:true}); }
  else gsap.to(viewOff,Object.assign({duration:.5*DUR,ease:'power2.out',overwrite:true,onUpdate:applyOffset},to));
  applyOffset();
  camera.updateProjectionMatrix();
}
let wasMobile=isMobile();
addEventListener('resize',()=>{ const m=isMobile(); if(m!==wasMobile){ wasMobile=m; applyControls(); if(m){ setMode('home',false); } else { sheet.style.transform=''; sheet.style.height=''; } } else if(m && UI.mode==='map') sheetTo(UI.sheet,false); resize(); });
applyControls();
if(isMobile()){ setMode('home',false); sheetTo('peek',false); }
renderHome();
resize();
refreshVis(); renderUI(); onExplode();

const start=fitPos(CAMPUS_T,CAMPUS_R*1.6,new THREE.Vector3(-.7,.95,.55).normalize());
camera.position.copy(reduce?campusPos():start); controls.target.copy(CAMPUS_T);
campusView(2.4);
document.getElementById('loading').classList.add('done');


/* ================= navegación: rejilla de pasillos, rutas y recorrido en primera persona ================= */
const NRES = 0.4;                         // tamaño de celda (m)
const EYE = 1.62;                         // altura de los ojos (m)
const FLOOR_UP = 0.31;                    // grosor del forjado bajo el plano
const decRing = r => { const a=new Float32Array(r.length); for(let i=0;i<r.length;i++) a[i]=r[i]/10; return a; };
function navFloor(bid, code){
  const f=NAV.b[bid]&&NAV.b[bid][code]; if(!f) return null;
  if(!f._dec){ f._walk=f.walk.map(P=>P.map(decRing)); f._mass=f.mass?f.mass.map(P=>P.map(decRing)):null; f._dec=true; }
  return f;
}

/* ---------- rejilla por planta ---------- */
const gridCache={};
function navGrid(b, fi){
  const key=b.id+':'+fi; if(gridCache[key]!==undefined) return gridCache[key];
  const code=b.floors[fi], f=navFloor(b.id,code);
  if(!f||!f._walk.length) return gridCache[key]=null;
  const ground = code==='00' && !!f._mass;
  let x0=1e9,z0=1e9,x1=-1e9,z1=-1e9;
  (f._mass||f._walk).forEach(P=>P.forEach(r=>{ for(let i=0;i<r.length;i+=2){ if(r[i]<x0)x0=r[i]; if(r[i]>x1)x1=r[i]; if(r[i+1]<z0)z0=r[i+1]; if(r[i+1]>z1)z1=r[i+1]; } }));
  const M=ground?26:3; x0-=M; z0-=M; x1+=M; z1+=M;
  const W=Math.ceil((x1-x0)/NRES), H=Math.ceil((z1-z0)/NRES);
  const cv=document.createElement('canvas'); cv.width=W; cv.height=H;
  const c=cv.getContext('2d',{willReadFrequently:true});
  const path=polys=>{ c.beginPath(); polys.forEach(P=>P.forEach(r=>{ for(let i=0;i<r.length;i+=2){ const X=(r[i]-x0)/NRES, Y=(r[i+1]-z0)/NRES; i?c.lineTo(X,Y):c.moveTo(X,Y); } c.closePath(); })); };
  c.fillStyle='#000'; c.fillRect(0,0,W,H);
  if(ground){ c.fillStyle='#00f'; c.fillRect(0,0,W,H); c.fillStyle='#000'; path(f._mass); c.fill('evenodd'); }
  c.fillStyle='#0f0'; path(f._walk); c.fill('evenodd');
  const px=c.getImageData(0,0,W,H).data;
  const cell=new Uint8Array(W*H);                  // 0 bloqueado · 1 interior · 2 exterior
  for(let i=0,n=W*H;i<n;i++){ cell[i]= px[i*4+1]>127 ? 1 : (px[i*4+2]>127 ? 2 : 0); }
  const G={b,fi,code,x0,z0,W,H,cell,ground,y0:b.floorObjs[fi].y0,entr:[],openings:[]};
  G.idx=(x,z)=>{ const i=Math.floor((x-x0)/NRES), j=Math.floor((z-z0)/NRES); return (i<0||j<0||i>=W||j>=H)?-1:j*W+i; };
  G.cx=i=>x0+((i%W)+.5)*NRES; G.cz=i=>z0+(Math.floor(i/W)+.5)*NRES;
  // entradas: se abre un paso desde fuera hasta el primer pasillo
  if(ground) CIRC.entr.filter(e=>e.b===b.id).forEach(e=>{
    let hit=null; const pts=[];
    for(let s=-7;s<=26;s+=NRES/2){
      const x=e.x+e.dx*s, z=e.z+e.dz*s, i=G.idx(x,z); if(i<0) continue;
      pts.push([x,z]);
      if(s>-1 && cell[i]===1){ hit=[x,z]; break; }
    }
    if(!hit){ // la puerta no da de frente al pasillo: se une con el interior más cercano
      let k=-1, bd=6;
      for(let i=0;i<W*H;i++) if(cell[i]===1){ const dd=Math.hypot(G.cx(i)-e.x,G.cz(i)-e.z); if(dd<bd){ bd=dd; k=i; } }
      if(k<0) return;
      hit=[G.cx(k),G.cz(k)]; pts.length=0;
      for(let s=-7;s<=0;s+=NRES/2) pts.push([e.x+e.dx*s,e.z+e.dz*s]);
      for(let t=0;t<=1;t+=.05) pts.push([e.x+(hit[0]-e.x)*t,e.z+(hit[1]-e.z)*t]);
    }
    const r=Math.ceil(.75/NRES);
    pts.forEach(([x,z])=>{ const ci=Math.floor((x-x0)/NRES), cj=Math.floor((z-z0)/NRES);
      for(let dj=-r;dj<=r;dj++) for(let di=-r;di<=r;di++){ if(di*di+dj*dj>r*r) continue; const i=ci+di,j=cj+dj; if(i<0||j<0||i>=W||j>=H) continue; const k=j*W+i; if(cell[k]===0) cell[k]=1; } });
    G.entr.push({e, out:[e.x-e.dx*4,e.z-e.dz*4], hit});
    G.openings.push({x:hit[0],z:hit[1],r:1.0});
  });
  // distancia a la pared más cercana (en celdas), para ir por el centro de los pasillos
  const d=new Float32Array(W*H);
  for(let i=0;i<W*H;i++) d[i]=cell[i]?1e6:0;
  const D2=1.4142;
  for(let j=0;j<H;j++) for(let i=0;i<W;i++){ const k=j*W+i; if(!d[k]) continue; let v=d[k];
    if(i>0) v=Math.min(v,d[k-1]+1); if(j>0){ v=Math.min(v,d[k-W]+1); if(i>0) v=Math.min(v,d[k-W-1]+D2); if(i<W-1) v=Math.min(v,d[k-W+1]+D2); } d[k]=v; }
  for(let j=H-1;j>=0;j--) for(let i=W-1;i>=0;i--){ const k=j*W+i; if(!d[k]) continue; let v=d[k];
    if(i<W-1) v=Math.min(v,d[k+1]+1); if(j<H-1){ v=Math.min(v,d[k+W]+1); if(i<W-1) v=Math.min(v,d[k+W+1]+D2); if(i>0) v=Math.min(v,d[k+W-1]+D2); } d[k]=v; }
  if(ground) for(let i=0;i<W*H;i++) if(cell[i]===2) d[i]=Math.max(d[i],6);   // fuera no hace falta centrarse
  G.dist=d;
  return gridCache[key]=G;
}
// celda transitable más cercana a un punto (búsqueda en anillos)
function nearestCell(G,x,z,maxR=4,want=0){
  const ci=Math.floor((x-G.x0)/NRES), cj=Math.floor((z-G.z0)/NRES), R=Math.ceil(maxR/NRES);
  let best=-1,bd=1e9;
  for(let dj=-R;dj<=R;dj++) for(let di=-R;di<=R;di++){
    const i=ci+di,j=cj+dj; if(i<0||j<0||i>=G.W||j>=G.H) continue;
    const k=j*G.W+i, c=G.cell[k]; if(!c || (want&&c!==want)) continue;
    const dd=di*di+dj*dj - Math.min(G.dist[k],3)*.3;   // prefiere celdas algo despejadas
    if(dd<bd){ bd=dd; best=k; }
  }
  return best;
}

/* ---------- núcleos de escaleras y ascensores ---------- */
function navCores(b){
  if(b._cores) return b._cores;
  const cores=[];
  CIRC.stairs.filter(r=>r.b===b.id).forEach(r=>{
    const cls=r.c==='A'?'A':'S';
    let c=cores.find(q=>q.cls===cls && Math.hypot(q.x-r.x,q.z-r.z)<4);
    if(!c){ c={cls,x:r.x,z:r.z,kind:r.c,per:{}}; cores.push(c); }
    c.per[r.fi]=r; if(r.c==='M'&&c.kind!=='E') c.kind='M'; if(r.c==='E') c.kind='E';
  });
  return b._cores=cores;
}

/* ---------- ruta: A* sobre varias plantas ---------- */
function roomDoor(code){
  const m=/^(\d{4})\.([0-9A-Z]{2})\./.exec(code); if(!m) return null;
  const f=NAV.b[BMAP[m[1]]]&&NAV.b[BMAP[m[1]]][m[2]]; const d=f&&f.doors[code];
  return d?{x:d[0]/10,z:d[1]/10,nx:d[2]/100,nz:d[3]/100,len:d[4]/10}:null;
}
function navRoute(code, opts={}){
  const info=roomInfo(code); if(!info||info.outside||info.fi<0) return null;
  const b=info.b, tfi=info.fi;
  const lo=Math.min(b.base,tfi), hi=Math.max(b.base,tfi);
  const Gs={}, off={}; let N=0;
  for(let fi=lo;fi<=hi;fi++){ const G=navGrid(b,fi); if(!G) return null; Gs[fi]=G; off[fi]=N; N+=G.W*G.H; }
  const G0=Gs[b.base], GT=Gs[tfi];
  // destino: delante de la puerta del aula (o lo más cerca posible de su centro)
  const door=roomDoor(code);
  let gx,gz;
  if(door){ gx=door.x-door.nx*2.6; gz=door.z-door.nz*2.6; }
  else if(info.r){ gx=info.r[2]; gz=info.r[3]; } else return null;
  const gc=nearestCell(GT,gx,gz,door?3:14,1); if(gc<0) return null;
  // salida: delante de la entrada principal del edificio
  const ents=G0.entr.slice().sort((p,q)=>(p.e.kind==='P'?0:1)-(q.e.kind==='P'?0:1));
  if(!ents.length) return null;
  const ent=ents[0];
  const sc=nearestCell(G0,ent.out[0],ent.out[1],6);
  if(sc<0) return null;
  // enlaces verticales
  const vert=new Map(), addV=(a,bn,cost,core,dir)=>{ if(!vert.has(a)) vert.set(a,[]); vert.get(a).push([bn,cost,core,dir]); };
  navCores(b).forEach(core=>{
    const cost = core.cls==='A' ? (opts.lift?8:60) : (opts.lift?2000:core.kind==='M'?36:10);
    for(let fi=lo;fi<hi;fi++){
      const r1=core.per[fi], r2=core.per[fi+1]; if(!r1||!r2) continue;
      const a=nearestCell(Gs[fi],r1.x,r1.z,3.2,1), c=nearestCell(Gs[fi+1],r2.x,r2.z,3.2,1); if(a<0||c<0) continue;
      addV(off[fi]+a, off[fi+1]+c, cost, core, 1); addV(off[fi+1]+c, off[fi]+a, cost, core, -1);
    }
  });
  const floorOf=id=>{ for(let fi=hi;fi>=lo;fi--) if(id>=off[fi]) return fi; return lo; };
  const g=new Float32Array(N).fill(Infinity), par=new Int32Array(N).fill(-1), closed=new Uint8Array(N);
  const tx=GT.cx(gc), tz=GT.cz(gc), goal=off[tfi]+gc;
  const h=(fi,k)=>{ const G=Gs[fi]; return Math.hypot(G.cx(k)-tx,G.cz(k)-tz)+Math.abs(fi-tfi)*8; };
  // montículo binario
  const heap=[], fv=new Float32Array(N);
  const push=id=>{ heap.push(id); let i=heap.length-1; while(i>0){ const p=(i-1)>>1; if(fv[heap[p]]<=fv[id]) break; heap[i]=heap[p]; i=p; } heap[i]=id; };
  const pop=()=>{ const top=heap[0], last=heap.pop(), n=heap.length; if(n){ let i=0; for(;;){ const l=2*i+1; if(l>=n) break; const r=l+1, m=(r<n&&fv[heap[r]]<fv[heap[l]])?r:l; if(fv[heap[m]]>=fv[last]) break; heap[i]=heap[m]; i=m; } heap[i]=last; } return top; };
  const s0=off[b.base]+sc; g[s0]=0; fv[s0]=h(b.base,sc); push(s0);
  const NB=[[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[1,1,1.4142],[1,-1,1.4142],[-1,1,1.4142],[-1,-1,1.4142]];
  let found=false, iter=0;
  while(heap.length){
    const id=pop(); if(closed[id]) continue; closed[id]=1;
    if(id===goal){ found=true; break; }
    if(++iter>2.5e6) break;
    const fi=floorOf(id), G=Gs[fi], k=id-off[fi], i=k%G.W, j=(k-i)/G.W;
    for(const [di,dj,len] of NB){
      const ni=i+di, nj=j+dj; if(ni<0||nj<0||ni>=G.W||nj>=G.H) continue;
      const nk=nj*G.W+ni; const c=G.cell[nk]; if(!c) continue;
      if(di&&dj && (!G.cell[k+di] || !G.cell[k+dj*G.W])) continue;
      const cl=G.dist[nk]*NRES;
      const mult=1+2.2*Math.max(0,1-cl/1.1)+(c===2?.7:0);
      const nid=off[fi]+nk, ng=g[id]+len*NRES*mult;
      if(ng<g[nid]){ g[nid]=ng; par[nid]=id; fv[nid]=ng+h(fi,nk); push(nid); }
    }
    const vs=vert.get(id);
    if(vs) for(const [nid,cost] of vs){ const ng=g[id]+cost; if(ng<g[nid]){ g[nid]=ng; par[nid]=id; fv[nid]=ng+h(floorOf(nid),nid-off[floorOf(nid)]); push(nid); } }
  }
  if(!found) return null;
  // reconstruye y parte en tramos por planta
  const ids=[]; for(let v=goal; v!==-1; v=par[v]) ids.push(v); ids.reverse();
  const legs=[]; let cur=null;
  ids.forEach((id,n)=>{
    const fi=floorOf(id), G=Gs[fi], k=id-off[fi];
    if(!cur || cur.fi!==fi){
      let via=null;
      if(cur){ const vs=vert.get(ids[n-1])||[]; const e=vs.find(v=>v[0]===id); if(e) via={core:e[2],dir:e[3]}; }
      cur={fi,G,cells:[],via}; legs.push(cur);
    }
    cur.cells.push(k);
  });
  // tramos de una sola celda entre dos cambios de planta: se funden (subir dos plantas seguidas)
  const merged=[];
  legs.forEach(L=>{
    const last=merged[merged.length-1];
    if(last && last.cells.length===1 && last.via && L.via && L.via.core===last.via.core) merged[merged.length-1]=L;
    else merged.push(L);
  });
  merged.forEach((L,n)=>{ L.fromFi = n ? merged[n-1].fi : null; });
  merged.forEach(L=>{ L.pts=smoothCells(L.G,L.cells); });
  return {code,info,b,door,legs:merged,ent};
}
// suaviza una lista de celdas con líneas de visión que no rocen las paredes
function smoothCells(G,cells){
  const P=cells.map(k=>[G.cx(k),G.cz(k)]);
  if(P.length<3) return P;
  const clear=(ax,az,bx,bz)=>{
    const L=Math.hypot(bx-ax,bz-az), n=Math.max(1,Math.ceil(L/(NRES*.5)));
    for(let s=1;s<n;s++){ const x=ax+(bx-ax)*s/n, z=az+(bz-az)*s/n, k=G.idx(x,z); if(k<0||!G.cell[k]) return false;
      const edge=Math.min(s,n-s)*NRES*.5; if(G.dist[k]*NRES<Math.min(.55,.25+edge*.3)) return false; }
    return true;
  };
  const out=[P[0]]; let i=0;
  while(i<P.length-1){
    let j=i+1;
    while(j+1<P.length && j-i<260 && clear(P[i][0],P[i][1],P[j+1][0],P[j+1][1])) j++;
    out.push(P[j]); i=j;
  }
  return out;
}


/* ---------- decorado de cada planta: paredes de pasillo, puertas y rótulos ---------- */
const fpMats={
  wall:new THREE.MeshLambertMaterial({color:0xECE8E1,side:THREE.DoubleSide}),
  skirt:new THREE.MeshLambertMaterial({color:0x7E8583,side:THREE.DoubleSide}),
  door:new THREE.MeshLambertMaterial({color:0x7A6552,side:THREE.DoubleSide}),
  frame:new THREE.MeshLambertMaterial({color:0xB9B4AB,side:THREE.DoubleSide}),
  goal:new THREE.MeshBasicMaterial({color:0x0FA39C,side:THREE.DoubleSide}),
  ceil:new THREE.MeshLambertMaterial({color:0xF4F2EE,side:THREE.BackSide}),
};
fpMats.floor=(()=>{ const cv=document.createElement('canvas'); cv.width=cv.height=128; const c=cv.getContext('2d');
  c.fillStyle='#DEDAD2'; c.fillRect(0,0,128,128);
  for(let i=0;i<260;i++){ c.fillStyle=`rgba(${Math.random()<.5?'255,255,255':'120,112,100'},${.05+Math.random()*.08})`; c.fillRect(Math.random()*128,Math.random()*128,1.5,1.5); }
  c.strokeStyle='rgba(95,90,80,.28)'; c.lineWidth=2; c.strokeRect(0,0,128,128);
  const t=new THREE.CanvasTexture(cv); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(1/.6,1/.6); t.anisotropy=8;
  return new THREE.MeshLambertMaterial({map:t,polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-3}); })();
function roomShort(code){
  const r=ROOMS[code]; if(!r) return null;
  return r[6].replace(/^LABORATORIO\b/i,'Lab.').replace(/^SALA INFORMÁTICA/i,'Sala inf.').replace(/\s+/g,' ').trim();
}
function wallSegs(f){ // aristas de los contornos de pasillo
  const segs=[];
  f._walk.forEach(P=>P.forEach(r=>{ const n=r.length/2; for(let i=0;i<n;i++){ const j=(i+1)%n; segs.push([r[2*i],r[2*i+1],r[2*j],r[2*j+1]]); } }));
  return segs;
}
function quad(pos,ax,az,bx,bz,y0,y1){ pos.push(ax,y0,az, bx,y0,bz, bx,y1,bz, ax,y0,az, bx,y1,bz, ax,y1,az); }
function geoFrom(pos,uv){ const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); if(uv) g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2)); g.computeVertexNormals(); return g; }
function buildFloorDecor(G, goalCode){
  const f=navFloor(G.b.id,G.code), y=G.y0+FLOOR_UP, top=G.y0+FH-.02;
  const grp=new THREE.Group(); grp.name='fp-decor';
  const segs=wallSegs(f);
  const wall=[], skirt=[];
  segs.forEach(([ax,az,bx,bz])=>{
    const L=Math.hypot(bx-ax,bz-az); if(L<.02) return;
    // huecos de las entradas
    let cuts=[];
    G.openings.forEach(o=>{
      const t=((o.x-ax)*(bx-ax)+(o.z-az)*(bz-az))/(L*L), px=ax+(bx-ax)*t, pz=az+(bz-az)*t;
      if(Math.hypot(o.x-px,o.z-pz)<.9){ const h=o.r/L; cuts.push([t-h,t+h]); }
    });
    let parts=[[0,1]];
    cuts.forEach(([c0,c1])=>{ const nx=[]; parts.forEach(([p0,p1])=>{ if(c1<=p0||c0>=p1) nx.push([p0,p1]); else { if(c0>p0) nx.push([p0,c0]); if(c1<p1) nx.push([c1,p1]); } }); parts=nx; });
    parts.forEach(([t0,t1])=>{
      const x0=ax+(bx-ax)*t0, z0=az+(bz-az)*t0, x1=ax+(bx-ax)*t1, z1=az+(bz-az)*t1;
      quad(wall,x0,z0,x1,z1,y+.12,top); quad(skirt,x0,z0,x1,z1,y,y+.12);
    });
  });
  const wm=new THREE.Mesh(geoFrom(wall),fpMats.wall); wm.receiveShadow=true; grp.add(wm);
  // suelo y techo de los pasillos (tapan el plano de colores, que de cerca se ve borroso)
  const fl=new THREE.Mesh(flatGeo(f._walk,y+.01),fpMats.floor); fl.receiveShadow=true; grp.add(fl);
  grp.add(new THREE.Mesh(flatGeo(f._walk,top-.01),fpMats.ceil));
  grp.add(new THREE.Mesh(geoFrom(skirt),fpMats.skirt));
  // puertas: sobre la pared de pasillo más cercana
  const door=[], frame=[], signs=[];
  let goalDoor=null;
  Object.entries(f.doors).forEach(([code,d])=>{
    const dx=d[0]/10, dz=d[1]/10, nx=d[2]/100, nz=d[3]/100, len=d[4]/10;
    let best=null, bd=1.3;
    segs.forEach(s=>{
      const [ax,az,bx,bz]=s, L2=(bx-ax)**2+(bz-az)**2; if(L2<.5) return;
      const t=Math.max(0,Math.min(1,((dx-ax)*(bx-ax)+(dz-az)*(bz-az))/L2)), px=ax+(bx-ax)*t, pz=az+(bz-az)*t;
      const dd=Math.hypot(dx-px,dz-pz); if(dd>=bd) return;
      const ux=(bx-ax)/Math.sqrt(L2), uz=(bz-az)/Math.sqrt(L2);
      if(Math.abs(ux*nx+uz*nz)>.5) return;     // la pared debe ir en paralelo a la puerta
      bd=dd; best={px,pz,ux,uz,L:Math.sqrt(L2),t};
    });
    if(!best) return;
    const w = code===goalCode ? 1.5 : (len>6?1.5:.92), hw=w/2;
    const ox=-nx*.035, oz=-nz*.035;      // un poco hacia el pasillo
    const cx=best.px+ox, cz=best.pz+oz;
    const q=(arr,half,y0,y1,push)=>quad(arr,cx-best.ux*half-nx*push,cz-best.uz*half-nz*push,cx+best.ux*half-nx*push,cz+best.uz*half-nz*push,y0,y1);
    if(code===goalCode){ goalDoor={x:cx,z:cz,nx,nz,ux:best.ux,uz:best.uz,w}; }
    else q(door,hw,y,y+2.1,.012);
    q(frame,hw+.08,y,y+2.18,0);
    const nm=roomShort(code);
    if(nm && code!==goalCode) signs.push({nm,x:cx+best.ux*(hw+.45),z:cz+best.uz*(hw+.45),ux:best.ux,uz:best.uz,nx,nz});
  });
  grp.add(new THREE.Mesh(geoFrom(door),fpMats.door));
  grp.add(new THREE.Mesh(geoFrom(frame),fpMats.frame));
  // rótulos junto a las puertas (una sola textura por planta)
  if(signs.length){
    const cols=4, SW=256, SH=64, rows=Math.ceil(signs.length/cols);
    const cv=document.createElement('canvas'); cv.width=SW*cols; cv.height=SH*rows;
    const c=cv.getContext('2d');
    signs.forEach((s,i)=>{
      const X=(i%cols)*SW, Y=Math.floor(i/cols)*SH;
      c.fillStyle='#24413F'; c.fillRect(X,Y,SW,SH);
      c.fillStyle='#fff'; c.textAlign='center'; c.textBaseline='middle';
      let fs=30; c.font=`600 ${fs}px system-ui,sans-serif`;
      while(c.measureText(s.nm).width>SW-20 && fs>14){ fs-=2; c.font=`600 ${fs}px system-ui,sans-serif`; }
      c.fillText(s.nm,X+SW/2,Y+SH/2+1);
    });
    const tex=new THREE.CanvasTexture(cv); tex.anisotropy=4;
    const pos=[], uv=[];
    signs.forEach((s,i)=>{
      const u0=(i%cols)/cols, u1=u0+1/cols, v1=1-Math.floor(i/cols)/rows, v0=v1-1/rows;
      const hw=.28, y0=y+1.45, y1=y+1.59, px=-s.nx*.05, pz=-s.nz*.05;
      // el texto se lee desde el pasillo: orienta la placa hacia -n
      const ax=s.x+px+s.ux*hw*(s.nz*s.ux-s.nx*s.uz>0?-1:1), az=s.z+pz+s.uz*hw*(s.nz*s.ux-s.nx*s.uz>0?-1:1);
      const bx=2*(s.x+px)-ax, bz=2*(s.z+pz)-az;
      pos.push(ax,y0,az, bx,y0,bz, bx,y1,bz, ax,y0,az, bx,y1,bz, ax,y1,az);
      uv.push(u0,v0, u1,v0, u1,v1, u0,v0, u1,v1, u0,v1);
    });
    const m=new THREE.Mesh(geoFrom(pos,uv),new THREE.MeshBasicMaterial({map:tex,side:THREE.DoubleSide}));
    grp.add(m);
  }
  // la puerta del aula destino
  if(goalDoor){
    const g=goalDoor, arr=[];
    quad(arr,g.x-g.ux*g.w/2-g.nx*.02,g.z-g.uz*g.w/2-g.nz*.02,g.x+g.ux*g.w/2-g.nx*.02,g.z+g.uz*g.w/2-g.nz*.02,y,y+2.1);
    const m=new THREE.Mesh(geoFrom(arr),fpMats.goal); grp.add(m);
    grp.userData.goal={x:g.x,z:g.z,y,nx:g.nx,nz:g.nz,ux:g.ux,uz:g.uz,mesh:m};
  }
  return grp;
}
function textSprite(txt,sub){
  const cv=document.createElement('canvas'), c=cv.getContext('2d');
  cv.width=512; cv.height=sub?176:128;
  c.fillStyle='#0B6E6A'; const r=28, W=cv.width, Hh=cv.height-24;
  c.beginPath(); c.moveTo(r,0); c.arcTo(W,0,W,Hh,r); c.arcTo(W,Hh,0,Hh,r); c.arcTo(0,Hh,0,0,r); c.arcTo(0,0,W,0,r); c.fill();
  c.beginPath(); c.moveTo(W/2-22,Hh); c.lineTo(W/2+22,Hh); c.lineTo(W/2,cv.height); c.fill();
  c.fillStyle='#fff'; c.textAlign='center'; c.textBaseline='middle';
  let fs=56; c.font=`700 ${fs}px system-ui,sans-serif`; while(c.measureText(txt).width>W-40&&fs>24){ fs-=2; c.font=`700 ${fs}px system-ui,sans-serif`; }
  c.fillText(txt,W/2,sub?Hh*.38:Hh/2);
  if(sub){ c.font='500 30px system-ui,sans-serif'; c.globalAlpha=.9; c.fillText(sub,W/2,Hh*.76); }
  const tex=new THREE.CanvasTexture(cv);
  const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:tex,depthTest:false,transparent:true}));
  sp.scale.set(1.6,1.6*cv.height/cv.width,1); sp.renderOrder=10;
  return sp;
}
// cinta con flechas en el suelo
const fpArrowTex=(()=>{ const cv=document.createElement('canvas'); cv.width=64; cv.height=64; const c=cv.getContext('2d');
  c.fillStyle='rgba(255,255,255,.28)'; c.fillRect(0,0,64,64);
  c.strokeStyle='#fff'; c.lineWidth=9; c.lineCap='round'; c.lineJoin='round';
  c.beginPath(); c.moveTo(20,14); c.lineTo(42,32); c.lineTo(20,50); c.stroke();
  const t=new THREE.CanvasTexture(cv); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.anisotropy=8; return t; })();
const fpRibbonMat=new THREE.MeshBasicMaterial({map:fpArrowTex,color:0x13B5AC,transparent:true,opacity:.92,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4});
function ribbon(pts, yAt){
  const pos=[], uv=[], W=.3;
  let u=0;
  for(let i=0;i<pts.length-1;i++){
    const [ax,az]=pts[i], [bx,bz]=pts[i+1], L=Math.hypot(bx-ax,bz-az); if(L<.01) continue;
    const nx=-(bz-az)/L*W, nz=(bx-ax)/L*W, ya=yAt(ax,az)+.02, yb=yAt(bx,bz)+.02;
    pos.push(ax+nx,ya,az+nz, bx+nx,yb,bz+nz, bx-nx,yb,bz-nz, ax+nx,ya,az+nz, bx-nx,yb,bz-nz, ax-nx,ya,az-nz);
    const u1=u+L/.9;
    uv.push(u,1, u1,1, u1,0, u,1, u1,0, u,0);
    u=u1;
  }
  const m=new THREE.Mesh(geoFrom(pos,uv),fpRibbonMat); m.renderOrder=3; return m;
}

/* ---------- recorrido ---------- */
const FPV={on:false};
window.__fpOn=false;
const fpLight=new THREE.HemisphereLight(0xffffff,0xd8d2c4,0); scene.add(fpLight);
function densify(pts,step=.8){ const out=[pts[0]]; for(let i=1;i<pts.length;i++){ const [ax,az]=pts[i-1],[bx,bz]=pts[i], n=Math.max(1,Math.ceil(Math.hypot(bx-ax,bz-az)/step)); for(let s=1;s<=n;s++) out.push([ax+(bx-ax)*s/n, az+(bz-az)*s/n]); } return out; }
const floorWord=code=>({S1:'el sótano','00':'la planta baja','01':'la planta 1','02':'la planta 2','03':'la planta 3','04':'la planta 4','05':'la planta 5'}[code]||'la planta '+code);
function buildPlan(route, title){
  const b=route.b;
  const legs=route.legs.map(L=>{
    const G=L.G; const pts=L.pts.slice();
    const yAt=(x,z)=>{ if(!G.ground) return G.y0+FLOOR_UP; const k=G.idx(x,z); return (k>=0&&G.cell[k]===2)?0:G.y0+FLOOR_UP; };
    const cum=[0]; for(let i=1;i<pts.length;i++) cum.push(cum[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
    return {L,G,pts,cum,len:cum[cum.length-1],yAt,fi:L.fi};
  });
  // maniobras
  const man=[]; let S0=0;
  const bn=BNAME[b.id], ent=route.ent.e;
  man.push({s:0,k:'enter',t:ent.kind==='P'?`Entra por la entrada principal`:`Entra por ${lc(ent.n)}`,sub:bn});
  legs.forEach((lg,li)=>{
    if(li>0){
      const via=lg.L.via, core=via&&via.core, from=legs[li-1].fi, up=lg.fi>from;
      const n=Math.abs(lg.fi-from), code=b.floors[lg.fi];
      const t = core&&core.cls==='A' ? `Coge el ascensor hasta ${floorWord(code)}` : `${up?'Sube':'Baja'} por la escalera hasta ${floorWord(code)}`;
      man.push({s:S0,k:core&&core.cls==='A'?'lift':(up?'up':'down'),t,sub:n>1?`${n} plantas`:'',leg:li,trans:true});
    }
    const P=lg.pts;
    for(let i=1;i<P.length-1;i++){
      const a=Math.atan2(P[i][1]-P[i-1][1],P[i][0]-P[i-1][0]), c=Math.atan2(P[i+1][1]-P[i][1],P[i+1][0]-P[i][0]);
      let d=c-a; while(d>Math.PI) d-=2*Math.PI; while(d<-Math.PI) d+=2*Math.PI;
      if(Math.abs(d)<.62) continue;
      if(lg.cum[i]<1.5 || lg.len-lg.cum[i]<1.2) continue;
      // en planta (x,z) con y hacia arriba: ángulo positivo = giro a la derecha
      man.push({s:S0+lg.cum[i],k:d>0?'right':'left',t:Math.abs(d)>2.4?'Da la vuelta':`Gira a la ${d>0?'derecha':'izquierda'}`,leg:li});
    }
    if(G_entered(lg)) man.push({s:S0+G_entered(lg),k:'door',t:'Entra en el edificio',leg:li});
    S0+=lg.len;
  });
  man.sort((p,q)=>p.s-q.s);
  const total=S0;
  // lado de la puerta al llegar
  const last=legs[legs.length-1], P=last.pts, goal=route.door;
  let side='delante';
  if(goal && P.length>1){
    const hx=P[P.length-1][0]-P[P.length-2][0], hz=P[P.length-1][1]-P[P.length-2][1];
    const cr=hx*goal.nz-hz*goal.nx;   // puerta hacia n: >0 = derecha
    const dot=(hx*goal.nx+hz*goal.nz)/Math.hypot(hx,hz);
    side = dot>.6 ? 'delante' : (cr>0?'a tu derecha':'a tu izquierda');
  }
  man.push({s:total,k:'arrive',t:`Has llegado: ${title}`,sub:side==='delante'?'La puerta está delante de ti':`La puerta está ${side}`});
  return {legs,man,total};
}
function G_entered(lg){ // distancia a la que se cruza del exterior al interior
  if(!lg.G.ground) return 0;
  const P=densify(lg.pts,.5); let s=0;
  for(let i=1;i<P.length;i++){ s+=Math.hypot(P[i][0]-P[i-1][0],P[i][1]-P[i-1][1]); const a=lg.G.cell[lg.G.idx(P[i-1][0],P[i-1][1])], b=lg.G.cell[lg.G.idx(P[i][0],P[i][1])]; if(a===2&&b===1) return s; }
  return 0;
}
function pointAt(lg,s){
  s=Math.max(0,Math.min(lg.len,s));
  let i=1; while(i<lg.cum.length-1 && lg.cum[i]<s) i++;
  const a=lg.pts[i-1], b=lg.pts[i], L=lg.cum[i]-lg.cum[i-1]||1, t=(s-lg.cum[i-1])/L;
  return [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t];
}
const ICONS={
  enter:'<path d="M4 20V5a1 1 0 0 1 1-1h8v16M13 12h7m0 0-3-3m3 3-3 3"/>',
  door:'<path d="M5 20V4h10v16M3 20h18M12 12h.01"/>',
  straight:'<path d="M12 20V5m0 0-5 5m5-5 5 5"/>',
  left:'<path d="M17 20v-7a4 4 0 0 0-4-4H6m0 0 4-4M6 9l4 4"/>',
  right:'<path d="M7 20v-7a4 4 0 0 1 4-4h7m0 0-4-4m4 4-4 4"/>',
  up:'<path d="M4 20h4v-4h4v-4h4V8h4M14 4h6v6"/>',
  down:'<path d="M4 8h4v4h4v4h4v4h4M14 20h6v-6"/>',
  lift:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="m9 9 3-3 3 3M9 15l3 3 3-3"/>',
  arrive:'<path d="M12 21s-6-5.3-6-11a6 6 0 0 1 12 0c0 5.7-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>'
};
const ico=k=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]||ICONS.straight}</svg>`;

function startFP(code,title){
  if(!FP_ENABLED || FPV.on) return;
  let route=null;
  try{ route=navRoute(code); }catch(err){ console.error(err); }
  if(!route){ toast('Todavía no puedo hacer el recorrido hasta esta sala.'); return; }
  const nm=title|| (ROOMS[code]?ROOMS[code][6]:code);
  const plan=buildPlan(route, ROOMS[code]?roomShort(code):nm);
  // estado para volver
  const back={pos:camera.position.clone(),target:controls.target.clone(),b:S.b,k:S.k,t:tFinal(),fov:camera.fov,near:camera.near};
  gsap.killTweensOf(camera.position); gsap.killTweensOf(controls.target);
  S.b=null; S.k=null; setExplode(0,.01); refreshVis(); clearModuleLabels();
  controls.enabled=false;
  if(marker) marker.visible=false;
  circEntr.forEach(o=>o.grp.visible=false); circTops.forEach(o=>o.sp.visible=false); circRecs.forEach(o=>{ o.tile.visible=false; o.sp.visible=false; });
  // decorado
  const decor=[], seen=new Set();
  plan.legs.forEach(lg=>{ if(seen.has(lg.fi)) return; seen.add(lg.fi);
    const g=buildFloorDecor(lg.G, lg.fi===route.info.fi?code:null); scene.add(g); decor.push(g); });
  const rib=plan.legs.map(lg=>{ const m=ribbon(densify(lg.pts,.6),lg.yAt); m.visible=false; scene.add(m); return m; });
  const goalG=decor.find(g=>g.userData.goal);
  let tag=null;
  if(goalG){ const q=goalG.userData.goal; tag=textSprite(ROOMS[code]?roomShort(code):nm,title&&title!==nm?title.slice(0,34):BNAME[route.b.id]); tag.position.set(q.x-q.nx*.3,q.y+2.5,q.z-q.nz*.3); tag.scale.multiplyScalar(.7); scene.add(tag); }
  Object.assign(FPV,{on:true,code,title:nm,route,plan,back,decor,rib,tag,leg:0,s:0,state:'intro',speed:+(store.get('eina3d.fpSpeed')||2),playing:true,
    yaw:0,pitch:-.06,yawOff:0,pitchOff:0,ey:0,fade:0,hold:0,drag:null,t:0});
  window.__fpOn=true;
  document.body.classList.add('fp-on');
  $('fp').hidden=false;
  $('fpRoom').textContent=ROOMS[code]?roomShort(code):nm;
  $('fpMeta').textContent=`${BNAME[route.b.id]} · ${FNAME[route.info.floor]||''} · ${Math.round(plan.total)} m`;
  fpSpeedLabel(); fpPlayLabel();
  camera.clearViewOffset(); camera.near=.05; camera.fov=isMobile()?74:66; camera.updateProjectionMatrix();
  fpLight.intensity=.38;
  resize();
  // entrada: de la vista actual a la puerta
  const lg=plan.legs[0], p0=pointAt(lg,0), p1=pointAt(lg,4);
  FPV.yaw=Math.atan2(p1[0]-p0[0],p1[1]-p0[1]); FPV.ey=lg.yAt(p0[0],p0[1])+EYE;
  const endPos=new THREE.Vector3(p0[0],FPV.ey,p0[1]);
  const look=new THREE.Vector3(p0[0]+Math.sin(FPV.yaw)*4,FPV.ey-.25,p0[1]+Math.cos(FPV.yaw)*4);
  const from=camera.position.clone(), lookFrom=controls.target.clone();
  const tw={t:0};
  fpShow(plan.man[0],0);
  gsap.to(tw,{t:1,duration:reduce?.01:1.8,ease:'power2.inOut',onUpdate:()=>{
    camera.position.lerpVectors(from,endPos,tw.t);
    const L=lookFrom.clone().lerp(look,Math.min(1,tw.t*1.2)); camera.lookAt(L);
  },onComplete:()=>{ if(!FPV.on) return; FPV.state='walk'; rib.forEach((m,i)=>m.visible=i===0); }});
  try{ history.pushState({miaula:'fp'},''); }catch(e){}
}
function exitFP(viaHistory){
  if(!FPV.on) return;
  const B=FPV.back;
  FPV.decor.forEach(g=>{ scene.remove(g); g.traverse(o=>{ if(o.geometry) o.geometry.dispose(); if(o.material&&o.material.map&&o.material.map!==fpArrowTex) o.material.map.dispose(); }); });
  FPV.rib.forEach(m=>{ scene.remove(m); m.geometry.dispose(); });
  if(FPV.tag){ scene.remove(FPV.tag); FPV.tag.material.map.dispose(); }
  FPV.on=false; window.__fpOn=false;
  document.body.classList.remove('fp-on'); $('fp').hidden=true; $('fpFade').style.opacity=0;
  fpLight.intensity=0;
  camera.near=B.near; camera.fov=B.fov; camera.updateProjectionMatrix();
  controls.enabled=true;
  if(marker) marker.visible=true;
  updateCirc();
  S.b=B.b; S.k=B.k; refreshVis(); renderUI(); if(B.t) setExplode(B.t,.01);
  camera.position.copy(B.pos); controls.target.copy(B.target); controls.update();
  resize();
  if(isMobile() && UI.guide) setTimeout(()=>showStep(UI.guide.i),30);
  if(!viaHistory && history.state && history.state.miaula==='fp'){ window.__fpIgnorePop=true; try{ history.back(); }catch(e){ window.__fpIgnorePop=false; } }
}
function fpShow(m,dist){
  if(!m) return;
  let k=m.k, t=m.t, sub=m.sub||'';
  if(k!=='arrive' && k!=='enter' && dist>(m.trans?9:7)){ sub=t; t=`Sigue recto ${Math.round(dist/5)*5||5} m`; k='straight'; sub='Después: '+lc(sub); }
  else if(m.trans && dist>1.5){ sub=`En ${Math.round(dist)} m`; }
  else if(!m.trans && (k==='left'||k==='right'||k==='door') && dist>1) sub = `En ${Math.max(1,Math.round(dist))} m`;
  if(k==='arrive' && dist>4){ t=`Sigue recto ${Math.round(dist/5)*5||5} m`; sub='Hasta tu aula'; k='straight'; }
  const key=k+t+sub; if(FPV._last===key) return; FPV._last=key;
  $('fpIco').innerHTML=ico(k); $('fpT').textContent=t; $('fpS').textContent=sub;
  $('fpCard').classList.toggle('arrive',m.k==='arrive'&&dist<=4);
}
function fpSpeedLabel(){ $('fpSpeed').textContent=FPV.speed+'×'; }
function fpPlayLabel(){ const p=FPV.playing && FPV.state!=='done'; $('fpPlay').innerHTML=p?'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>':'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>'; $('fpPlay').setAttribute('aria-label',p?'Pausa':(FPV.state==='done'?'Repetir':'Seguir')); }
function fpRestart(){
  if(!FPV.on) return;
  FPV.leg=0; FPV.s=0; FPV.state='walk'; FPV.playing=true; FPV.hold=0; FPV._last=null;
  const lg=FPV.plan.legs[0], p0=pointAt(lg,0), p1=pointAt(lg,4); FPV.yaw=Math.atan2(p1[0]-p0[0],p1[1]-p0[1]); FPV.ey=lg.yAt(p0[0],p0[1])+EYE;
  FPV.rib.forEach((m,i)=>m.visible=i===0); fpPlayLabel();
}
function globalS(){ let s=0; for(let i=0;i<FPV.leg;i++) s+=FPV.plan.legs[i].len; return s+FPV.s; }
function fpTick(dt){
  const V=FPV, plan=V.plan;
  if(V.state==='intro') return;
  dt=Math.min(dt,.05);
  const lg=plan.legs[V.leg];
  if(V.state==='walk' && V.playing){
    V.s+=dt*1.35*V.speed;
    if(V.s>=lg.len){
      V.s=lg.len;
      if(V.leg<plan.legs.length-1){ V.state='trans'; V.fade=0; V.hold=0; const m=plan.man.find(q=>q.trans&&q.leg===V.leg+1); $('fpFadeT').textContent=m?m.t:''; }
      else { V.state='done'; V.playing=false; fpPlayLabel(); }
    }
  }
  if(V.state==='trans'){
    const F=$('fpFade');
    if(V.hold===0){ V.fade=Math.min(1,V.fade+dt/.45); if(V.fade>=1){ V.hold=.001; } }
    else if(V.hold<1.1){ V.hold+=dt*(V.playing?1:0); if(V.hold>=1.1){
        V.leg++; V.s=0; const L2=plan.legs[V.leg], p0=pointAt(L2,0), p1=pointAt(L2,3.5);
        V.yaw=Math.atan2(p1[0]-p0[0],p1[1]-p0[1]); V.ey=L2.yAt(p0[0],p0[1])+EYE;
        V.rib.forEach((m,i)=>m.visible=i===V.leg);
      } }
    else { V.fade=Math.max(0,V.fade-dt/.45); if(V.fade<=0){ V.state='walk'; V.hold=0; } }
    F.style.opacity=V.fade;
  }
  const L=plan.legs[V.leg];
  const p=pointAt(L,V.s);
  // hacia dónde mirar: un poco más adelante en el camino; al final, a la puerta
  let lx,lz;
  const ahead=V.s+3.2;
  const lastLeg=V.leg===plan.legs.length-1;
  const goal=FPV.decor.find(g=>g.userData.goal); const gq=goal&&goal.userData.goal;
  if(lastLeg && gq && L.len-V.s<3.5){ lx=gq.x; lz=gq.z; }
  else if(ahead<=L.len){ [lx,lz]=pointAt(L,ahead); }
  else { const q=pointAt(L,L.len), r=pointAt(L,Math.max(0,L.len-1)); lx=q[0]+(q[0]-r[0])*3; lz=q[1]+(q[1]-r[1])*3; }
  if(Math.hypot(lx-p[0],lz-p[1])>.05){
    const want=Math.atan2(lx-p[0],lz-p[1]);
    let d=want-V.yaw; while(d>Math.PI) d-=2*Math.PI; while(d<-Math.PI) d+=2*Math.PI;
    V.yaw+=d*Math.min(1,dt*(V.state==='done'?2.5:3.2));
  }
  const ey=L.yAt(p[0],p[1])+EYE; V.ey+=(ey-V.ey)*Math.min(1,dt*5);
  if(!V.drag && V.playing){ V.yawOff*=Math.exp(-dt*1.2); V.pitchOff*=Math.exp(-dt*1.2); }
  V.t+=dt;
  const bob = V.state==='walk'&&V.playing ? Math.sin(V.t*7.5)*.018 : 0;
  const yaw=V.yaw+V.yawOff, pitch=Math.max(-1.1,Math.min(1.1,V.pitch+V.pitchOff));
  camera.position.set(p[0],V.ey+bob,p[1]);
  camera.lookAt(p[0]+Math.sin(yaw)*Math.cos(pitch)*5, V.ey+bob+Math.sin(pitch)*5, p[1]+Math.cos(yaw)*Math.cos(pitch)*5);
  fpArrowTex.offset.x-=dt*1.1;
  if(FPV.tag) FPV.tag.material.opacity=lastLeg?1:0;
  if(goal) goal.userData.goal.mesh.material.color.setHSL(.49,.8,.32+.08*Math.sin(V.t*4));
  // instrucción
  const gs=globalS();
  $('fpProg').style.width=(Math.min(1,gs/plan.total)*100)+'%';
  if(V.state!=='trans'){
    const next=plan.man.find(m=>m.s>gs+.4 && !(m.trans&&m.leg<=V.leg)) || plan.man[plan.man.length-1];
    if(gs<.5 && V.leg===0) fpShow(plan.man[0],0);
    else fpShow(next,next.s-gs);
  }
  north.style.transform=`rotate(${yaw-Math.PI}rad)`;
}
// mirar alrededor arrastrando
(()=>{
  const c=canvas;
  c.addEventListener('pointerdown',e=>{ if(!FPV.on) return; FPV.drag={x:e.clientX,y:e.clientY,yo:FPV.yawOff,po:FPV.pitchOff}; },true);
  addEventListener('pointermove',e=>{ if(!FPV.on||!FPV.drag) return; const k=isMobile()?.006:.004; FPV.yawOff=FPV.drag.yo-(e.clientX-FPV.drag.x)*k; FPV.pitchOff=FPV.drag.po+(e.clientY-FPV.drag.y)*k*.8; });
  addEventListener('pointerup',()=>{ if(FPV.on) FPV.drag=null; });
  addEventListener('pointercancel',()=>{ if(FPV.on) FPV.drag=null; });
  addEventListener('keydown',e=>{ if(!FPV.on) return;
    if(e.key==='Escape'){ e.preventDefault(); e.stopImmediatePropagation(); exitFP(); }
    else if(e.key===' '){ e.preventDefault(); e.stopImmediatePropagation(); $('fpPlay').click(); }
    else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){ e.stopImmediatePropagation(); FPV.yawOff+=(e.key==='ArrowLeft'?.25:-.25); } },true);
})();
$('fpClose').addEventListener('click',()=>exitFP());
$('fpPlay').addEventListener('click',()=>{ if(!FPV.on) return; if(FPV.state==='done'){ fpRestart(); return; } FPV.playing=!FPV.playing; fpPlayLabel(); });
$('fpRestart').addEventListener('click',fpRestart);
$('fpSpeed').addEventListener('click',()=>{ const s=[1,2,4]; FPV.speed=s[(s.indexOf(FPV.speed)+1)%s.length]; store.set('eina3d.fpSpeed',String(FPV.speed)); fpSpeedLabel(); });
$('gFp').addEventListener('click',()=>{ if(UI.guide) startFP(UI.guide.code, UI.guide.title); });
document.addEventListener('click',e=>{ const t=e.target.closest('[data-fp]'); if(!t) return; e.preventDefault(); startFP(t.dataset.fp,t.dataset.title||''); });

window.__eina={navRoute,startFP,exitFP,goToRoom,ROOMS,roomInfo,FPV,store,navGrid};
const clock=new THREE.Clock();
const homeEl=$('home');
window.__eina.frames=0;
(function loop(){
  requestAnimationFrame(loop);
  const dt=clock.getDelta();
  if(FPV.on) fpTick(dt);
  else {
    if(UI.mode==='home' && isMobile()) return;            // la portada del móvil tapa el mapa entero
    const moved=controls.update();
    if(!moved && performance.now()>wakeUntil && !gsap.globalTimeline.getChildren(false,true,true).length) return;
    updateCirc();
  }
  window.__eina.frames++;
  renderer.render(scene,camera);
  if(!FPV.on){ placeLabels(); north.style.transform=`rotate(${controls.getAzimuthalAngle()}rad)`; }
})();
})().catch(err=>{
  console.error(err);
  const l=document.getElementById('loading'); l.classList.remove('done'); l.classList.add('fail');
  l.innerHTML='<div><b>No se ha podido abrir la maqueta</b><p>Comprueba la conexión y que el navegador tenga activado WebGL.</p><button type="button" onclick="location.reload()">Reintentar</button></div>';
});
