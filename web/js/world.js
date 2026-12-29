// Loads the packed world, dresses materials (wind, water, sky, evening) and exposes the collision meshes.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export const b2t = (x, y, z = 0) => new THREE.Vector3(x, z, -y); // Blender (+Z up, +Y to the tower) -> three/glTF
export const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
export async function loadPacked(url) { // {"glb": base64} written by tools/pack_web.mjs
  const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status);
  const s = atob((await r.json()).glb), u = new Uint8Array(s.length); for (let i = 0; i < u.length; i++) u[i] = s.charCodeAt(i);
  return gltf.parseAsync(u.buffer, '');
}
export const time = { value: 0 }, evening = { value: 0 };

const NOISE = `
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return vn(p)*.55+vn(p*2.1+3.7)*.28+vn(p*4.3+9.1)*.17;}`;

function sway(mat, kind) {
  mat.onBeforeCompile = s => {
    s.uniforms.uT = time;
    s.vertexShader = 'uniform float uT;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 wp=(modelMatrix*vec4(transformed,1.)).xyz; float mS=length(modelMatrix[0].xyz); /* packed meshes store scaled positions */ float ph=uv.x*6.283, w=uv.y;
      ${kind === 'cloth'
        ? 'float a=sin(uT*1.7+ph*2.+wp.x*.9+wp.z*.7)+.5*sin(uT*3.1+wp.y*2.+ph); transformed+=vec3(.09,.02,.13)*a*w/mS;'
        : 'float g=sin(uT*.9+wp.x*.12+wp.z*.1)*.5+.6; transformed.x+=(sin(uT*1.6+ph)*.07+.05)*w*w*g/mS; transformed.z+=sin(uT*1.3+ph*1.7)*.06*w*w*g/mS;'}`);
  };
  mat.defines = { ...mat.defines, USE_UV: '' };
  mat.customProgramCacheKey = () => kind;
}

export function sunDir() { return new THREE.Vector3(-.62, .52 - .3 * evening.value, .35).normalize(); }

function makeMaterials() {
  const base = { vertexColors: true, flatShading: true };
  const m = {
    Solid: new THREE.MeshLambertMaterial(base), Ground: new THREE.MeshLambertMaterial(base),
    Foliage: new THREE.MeshLambertMaterial({ ...base, side: THREE.DoubleSide }), Cloth: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    Glass: new THREE.MeshLambertMaterial({ color: '#6d7f86', emissive: '#ffb75a', emissiveIntensity: .12, side: THREE.DoubleSide }),
  };
  sway(m.Foliage, 'leaf'); sway(m.Cloth, 'cloth');
  m.Water = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uSun: { value: new THREE.Vector3() } }]),
    vertexShader: `varying vec3 vP; #include <fog_pars_vertex>
      void main(){vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;vec4 mvPosition=viewMatrix*w;gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
      }`.replace('varying vec3 vP;', 'varying vec3 vP;\n'),
    fragmentShader: `uniform float uT,uE;uniform vec3 uSun;varying vec3 vP;
      #include <common>
      #include <fog_pars_fragment>
      ${NOISE}
      float H(vec2 p){return fbm(p*vec2(.55,1.1)+vec2(uT*.55,0.))+.5*fbm(p*2.3+vec2(uT*.9,uT*.1));}
      void main(){
        vec2 p=vP.xz;float e=.12,h=H(p),far=1./(1.+distance(cameraPosition,vP)*.045);
        vec3 n=normalize(vec3((h-H(p+vec2(e,0)))*.6*far,e*1.7,(h-H(p+vec2(0,e)))*.6*far));
        vec3 v=normalize(cameraPosition-vP);
        float f=.04+.96*pow(1.-max(dot(n,v),0.),4.);
        vec3 sky=mix(vec3(.62,.76,.84),vec3(.62,.36,.30),uE), deep=mix(vec3(.035,.20,.23),vec3(.02,.06,.11),uE);
        float edge=smoothstep(6.4,7.0,abs(p.y));
        vec3 c=mix(deep,sky,f*.85);
        c+=smoothstep(1.02,1.2,h+edge*.3)*mix(vec3(.5),vec3(.12,.09,.12),uE)*(.35+.65*far);
        c+=pow(max(dot(reflect(-uSun,n),v),0.),160.)*mix(vec3(1.6,1.4,1.1),vec3(1.6,.7,.35),uE);
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  m.Water.uniforms.uT = time; m.Water.uniforms.uE = evening;
  return m;
}

export class World {
  constructor(scene) { this.scene = scene; this.nodes = {}; this.mats = makeMaterials(); }

  async load(onProgress) {
    const j = u => fetch(u).then(r => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); });
    const names = ['Village', 'Forest', 'Tower', 'Vista', 'Village_COL', 'Forest_COL', 'Tower_COL'];
    const weight = { Village: 40, Forest: 41, Tower: 10, Vista: 6 }; let done = 0;
    const one = n => loadPacked(`assets/${n}.json`).then(g => { done += weight[n] || 1; onProgress(Math.min(.97, done / 100)); return g; });
    const [L, scatter, ...g] = await Promise.all([j('data/layout.json'), j('data/scatter.json'), ...names.map(one)]);
    this.L = L;
    g.slice(0, 4).forEach(x => this.addVisual(x.scene));
    this.col = [];
    g.slice(4).forEach(x => { x.scene.updateMatrixWorld(true); x.scene.traverse(o => { if (o.isMesh) o.name.startsWith('UCX_Tower_DoorLeaf') ? this.doorCol = o : this.col.push(o); }); });
    this.lights(); this.sky(); this.grass(scatter); this.lampGlow(); this.birds();
    return this;
  }

  addVisual(root) {
    root.traverse(o => {
      if (!o.isMesh) return;
      const k = (o.material.name || '').replace('GB_', '');
      if (this.mats[k]) o.material = this.mats[k];
      o.castShadow = !['Water', 'Glass'].includes(k) && !o.name.startsWith('Vista') && k !== 'Ground'; o.receiveShadow = k !== 'Water';
      this.nodes[o.name] = o;
    });
    for (const o of root.children) this.nodes[o.name] = o;
    this.scene.add(root);
  }

  lights() {
    this.sun = new THREE.DirectionalLight('#fff', 3);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    const c = this.sun.shadow.camera; c.left = c.bottom = -42; c.right = c.top = 42; c.near = 1; c.far = 190;
    this.sun.shadow.bias = -.0006; this.sun.shadow.normalBias = .05;
    this.hemi = new THREE.HemisphereLight('#fff', '#777', 1);
    this.scene.add(this.sun, this.sun.target, this.hemi);
    const L = this.L;
    this.inside = [b2t(L.cx, L.cy, L.z0 + 3), b2t(L.cx, L.cy, L.z0 + 9), b2t(L.cx, L.cy - .5, L.bal + 2.9)].map(p => {
      const l = new THREE.PointLight('#ffcf8f', 16, 9, 1.4); l.position.copy(p); this.scene.add(l); return l;
    });
    this.near = [0, 1, 2].map(() => { const l = new THREE.PointLight('#ffb25e', 0, 13, 1.5); this.scene.add(l); return l; });
    this.scene.fog = new THREE.Fog('#fff', 60, 330);
  }

  sky() {
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uT: time, uE: evening, uSun: { value: new THREE.Vector3() } },
      vertexShader: 'varying vec3 vD;void main(){vD=position;vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.);gl_Position=p.xyww;}',
      fragmentShader: `varying vec3 vD;uniform float uT,uE;uniform vec3 uSun;${NOISE}
        void main(){vec3 d=normalize(vD);float y=max(d.y,0.),s=max(dot(d,uSun),0.);
        vec3 top=mix(vec3(.20,.42,.68),vec3(.055,.075,.20),uE),low=mix(vec3(.86,.80,.66),vec3(.93,.45,.26),uE);
        vec3 c=mix(low,top,pow(y,mix(.52,.42,uE)));
        c+=mix(vec3(1.,.8,.5),vec3(1.,.45,.2),uE)*(pow(s,7.)*.28+pow(s,900.)*6.);
        vec2 q=d.xz/(d.y+.16);float n=fbm(q*1.1+uT*.006);float k=smoothstep(.5,.78,n)*smoothstep(.02,.22,d.y);
        c=mix(c,mix(vec3(1.,.96,.88),vec3(.95,.48,.38),uE)*(1.-.22*fbm(q*3.)),k*.8);
        float st=step(.9975,h21(floor(d.xz/(d.y+.3)*170.)));c+=st*uE*smoothstep(.25,.6,d.y)*(1.-k)*.8;
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), m);
    this.dome.frustumCulled = false; this.dome.renderOrder = -10; this.scene.add(this.dome);
  }

  grass(list) {
    const blade = (n, w, h, flower) => {
      const p = [], c = [], u = [];
      for (let i = 0; i < n; i++) {
        const a = i / n * 6.28 + i, r = .05 + .1 * (i % 3) / 2, x = Math.cos(a) * r, z = Math.sin(a) * r, dx = Math.sin(a) * w, dz = -Math.cos(a) * w, H = h * (.7 + .3 * ((i * 7) % 5) / 4);
        p.push(x - dx, 0, z - dz, x + dx, 0, z + dz, x * 2.4, H, z * 2.4); c.push(.09, .17, .04, .09, .17, .04, .36, .45, .11); u.push(a, 0, a, 0, a, 1);
        if (flower && i < 4) { const X = x * 2.4, Z = z * 2.4, s = .045; for (const [q, t] of [[1, 0], [0, 1]]) { p.push(X - s * q, H, Z - s * t, X + s * q, H, Z + s * t, X, H + s * 1.7, Z); for (let k = 0; k < 3; k++) { c.push(2, 2, 2); u.push(a, 1); } } }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
      const nn = new Float32Array(p.length); for (let i = 1; i < nn.length; i += 3) nn[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); return g;
    };
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }); sway(mat, 'leaf');
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tint = ['#ffffff', '#e8f0c0', '#cfe8a8'], pet = ['#ffe07a', '#f7a8b8', '#ffffff', '#c9b0ff'];
    for (const kind of [0, 1]) {
      const a = list.filter(s => s[5] === kind), im = new THREE.InstancedMesh(blade(kind ? 6 : 9, .02, kind ? .34 : .3, kind), mat, a.length);
      a.forEach((s, i) => { im.setMatrixAt(i, M.compose(b2t(s[0], s[1], s[2]), q.setFromAxisAngle(up, s[3]), new THREE.Vector3(s[4], s[4], s[4]))); im.setColorAt(i, new THREE.Color((kind ? pet : tint)[i % (kind ? 4 : 3)])); });
      im.receiveShadow = true; im.frustumCulled = false; this.scene.add(im);
    }
  }

  lampGlow() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,214,140,1)'); g.addColorStop(.25, 'rgba(255,170,80,.45)'); g.addColorStop(1, 'rgba(255,140,60,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    this.lampPos = this.L.lamps.map(l => b2t(...l));
    const geo = new THREE.BufferGeometry().setFromPoints(this.lampPos);
    this.glow = new THREE.Points(geo, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(cv), size: 2.2, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.scene.add(this.glow);
  }

  birds() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, .22, 0, 0, -.18, .62, 0, -.05, 0, 0, .22, -.62, 0, -.05, 0, 0, -.18], 3));
    const m = new THREE.MeshBasicMaterial({ color: '#4b4650', side: THREE.DoubleSide });
    m.onBeforeCompile = s => { s.uniforms.uT = time; s.vertexShader = 'uniform float uT;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.y+=abs(position.x)*sin(uT*9.+float(gl_InstanceID)*1.7)*.75;'); };
    this.flock = new THREE.InstancedMesh(g, m, 13); this.flock.frustumCulled = false; this.scene.add(this.flock);
  }

  setEvening(e) {
    evening.value = e;
    const mix = (a, b) => new THREE.Color(a).lerp(new THREE.Color(b), e);
    this.sun.color.copy(mix('#ffe2b0', '#ff8a52')); this.sun.intensity = 3.5 - 1.7 * e;
    this.hemi.color.copy(mix('#bcd6ee', '#8f8ac8')); this.hemi.groundColor.copy(mix('#a08c62', '#6a4c50')); this.hemi.intensity = 1.8 - .1 * e;
    this.scene.fog.color.copy(mix('#dfd2b2', '#a5604c'));
    this.mats.Glass.emissiveIntensity = .12 + 1.5 * e; this.glow.material.opacity = .15 + .85 * e;
  }

  update(dt, focus) {
    time.value += dt;
    const d = sunDir(), t = time.value;
    this.dome.material.uniforms.uSun.value.copy(d); this.mats.Water.uniforms.uSun.value.copy(d);
    // shadow box follows the player in whole texels, so edges do not shimmer
    const cam = this.sun.shadow.camera, texel = 84 / 2048;
    this.sun.target.position.copy(focus); this.sun.position.copy(focus).addScaledVector(d, 95); this.sun.updateMatrixWorld(); this.sun.target.updateMatrixWorld();
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), d).normalize(), upv = new THREE.Vector3().crossVectors(d, right);
    const a = focus.dot(right), b = focus.dot(upv), off = right.multiplyScalar(Math.round(a / texel) * texel - a).addScaledVector(upv, Math.round(b / texel) * texel - b);
    this.sun.position.add(off); this.sun.target.position.add(off); cam.updateProjectionMatrix();
    if (this.nodes.Village_MillWheel) this.nodes.Village_MillWheel.rotation.x = -t * .55;
    const boat = this.nodes.Forest_Boat; if (boat) { this.boatY ??= boat.position.y; boat.rotation.set(Math.sin(t * .9) * .04, .15 + Math.sin(t * .3) * .06, Math.sin(t * 1.2) * .035); boat.position.y = this.boatY + Math.sin(t * 1.1) * .03; }
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 13; i++) { const w = t * .11 + i * .09, R = 30 + (i % 5) * 1.6, p = b2t(4, 30, 27 + Math.sin(t * .4 + i) * 1.4); p.x += Math.cos(w) * R; p.z += Math.sin(w) * R * .8; this.flock.setMatrixAt(i, M.compose(p, q.setFromAxisAngle(up, -w), S)); }
    this.flock.instanceMatrix.needsUpdate = true;
    const e = evening.value, near = this.lampPos.map(p => [p.distanceToSquared(focus), p]).sort((x, y) => x[0] - y[0]);
    this.near.forEach((l, i) => { l.position.copy(near[i][1]); l.intensity = 14 * e; });
    const inT = Math.hypot(focus.x - this.L.cx, focus.z + this.L.cy) < this.L.R + 3; this.inside.forEach(l => { l.intensity = inT ? 14 : 0; });
  }
}
