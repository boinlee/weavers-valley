// Walking on the *_COL.glb collision meshes. "Floating capsule": the feet follow the floor through a
// downward ray (so ramps and small steps are smooth), and a capsule that starts above step height
// is pushed out of walls sideways only (so slopes never make the player creep).
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const BODY = { radius: 0.28, height: 1.7, step: 0.34, gravity: 14 };
const box = new THREE.Box3(), seg = new THREE.Line3(), triP = new THREE.Vector3(), capP = new THREE.Vector3(), dir = new THREE.Vector3();
const ray = new THREE.Ray(), DOWN = new THREE.Vector3(0, -1, 0), inv = new THREE.Matrix4();

function plain(mesh) {
  const g = new THREE.BufferGeometry();
  const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
  g.setAttribute('position', src.getAttribute('position').clone());
  return g;
}

export class Collision {
  constructor() { this.movers = []; }
  setStatic(meshes) {
    const parts = meshes.map(m => { m.updateWorldMatrix(true, false); return plain(m).applyMatrix4(m.matrixWorld); });
    this.geometry = mergeGeometries(parts);
    this.bvh = new MeshBVH(this.geometry);
  }
  addMover(mesh, pivot, { camera=false, deform=false } = {}) {
    // Deforming meshes refit this same indexed surface after a pose change.
    const m = { bvh: new MeshBVH(deform ? mesh.geometry : plain(mesh)), pivot, camera };
    this.movers.push(m);
    return m;
  }
  floor(x, y, z, reach) { // highest floor below (x,y,z), or null
    ray.origin.set(x, y, z); ray.direction.copy(DOWN);
    const h = this.bvh.raycastFirst(ray, THREE.DoubleSide, 0, reach);
    return h ? { y: h.point.y, n: h.face.normal } : null;
  }
  blocked(from, to) {
    ray.origin.copy(from); ray.direction.subVectors(to, from);
    const len = ray.direction.length(); ray.direction.normalize();
    let hit = this.bvh.raycastFirst(ray, THREE.DoubleSide, 0, len);
    for (const m of this.movers) {
      if (!m.camera) continue;
      m.pivot.updateWorldMatrix(true, false);
      const local = ray.clone().applyMatrix4(inv.copy(m.pivot.matrixWorld).invert());
      const h = m.bvh.raycastFirst(local, THREE.DoubleSide);
      if (!h) continue;
      h.point.applyMatrix4(m.pivot.matrixWorld);
      h.distance = from.distanceTo(h.point);
      if (h.distance < (hit?.distance ?? len)) hit = h;
    }
    return hit;
  }
  _push(bvh, matrix, pos, r, h, step, probe=false) {
    seg.start.set(pos.x, pos.y + step + r, pos.z); seg.end.set(pos.x, pos.y + h - r, pos.z);
    if (matrix) { inv.copy(matrix).invert(); seg.applyMatrix4(inv); }
    let hit = false;
    for (let it = 0; it < 4; it++) {
      let best = 0, bx = 0, bz = 0;
      box.makeEmpty().expandByPoint(seg.start).expandByPoint(seg.end); box.min.addScalar(-r); box.max.addScalar(r);
      const found=bvh.shapecast({
        intersectsBounds: b => b.intersectsBox(box),
        intersectsTriangle: tri => {
          const d = tri.closestPointToSegment(seg, triP, capP);
          if (d >= r) return;
          dir.subVectors(capP, triP); dir.y = 0;
          let l = dir.length();
          if (l < 1e-5) { tri.getNormal(dir); dir.y = 0; l = dir.length(); if (l < .3) return; } // floor or ceiling
          const need = Math.sqrt(Math.max(0, r * r - (capP.y - triP.y) ** 2)) - (d < 1e-5 ? 0 : l);
          if (probe) return need > 1e-5;
          if (need > best) { best = need; bx = dir.x / l; bz = dir.z / l; }
        },
      });
      if (probe) return found;
      if (best <= 1e-5) break;
      hit = true; best += 1e-4;
      seg.start.x += bx * best; seg.end.x += bx * best; seg.start.z += bz * best; seg.end.z += bz * best;
    }
    if (hit) { const p = seg.start.clone(); if (matrix) p.applyMatrix4(matrix); pos.x = p.x; pos.z = p.z; }
    return hit;
  }
  // Navigation tests many positions without moving anything. Stop at the
  // first triangle that would require a correction. Use exactly the same
  // low-wire, step-height and moving geometry rules as physical motion.
  occupied(pos, body=BODY) { return this.resolve(pos,body,true); }
  nearStones(x,z,margin){
    return this.ankleStones?.some(({min,max})=>
      x>=min.x-margin && x<=max.x+margin && z>=min.z-margin && z<=max.z+margin);
  }
  resolve(pos, { radius: r, height: h, step, shortSteps } = BODY, probe=false) {
    // Reach the actual triangles of a low dish with the toe of the
    // capsule. The footprint selects a step height, never a solid disc.
    const prop=this.lowProp;
    if(prop && Math.hypot(pos.x-prop.x,pos.z-prop.z)<prop.r+r+.08)step=Math.min(step,.002);
    // The swinging toe extends beyond the torso. Select the ankle
    // clearance near a rock or a low cable, then resolve against the
    // actual triangles. Never close the space between wires for a ray
    // or a camera sphere. Keep paths and the walking body in agreement.
    let ankle=0;
    if((this.ledges || this.lowStrands || this.ankleStones) && h>2*r+.1 && step>0){
      const margin=r+.16;
      let low=this.ledges?.some(({min,max})=>
        pos.x>=min.x-margin && pos.x<=max.x+margin &&
        pos.z>=min.z-margin && pos.z<=max.z+margin);
      if(!low && this.lowStrands)for(const {a,b,pad} of this.lowStrands){
        const dx=b.x-a.x,dz=b.z-a.z,x=pos.x-a.x,z=pos.z-a.z;
        const t=THREE.MathUtils.clamp((x*dx+z*dz)/(dx*dx+dz*dz || 1),0,1);
        if((x-dx*t)**2+(z-dz*t)**2<=(margin+pad)**2){low=true;break;}
      }
      // The ankle probe reaches the same solid triangles at boot height.
      // A rig that can shorten its stride only needs body clearance here.
      if(!low && this.nearStones(pos.x,pos.z,margin)){
        if(shortSteps)ankle=Math.max(.15,r-.054);
        else low=true;
      }
      if(low){
        r+=Math.min(.12,.45*r);
        step=Math.min(step,.11-r);
      }
    }
    let any = false;
    for (let i = 0; i < 3; i++) {
      let hit = this._push(this.bvh, null, pos, r, h, step, probe);
      if (probe && hit) return true;
      if(ankle){
        // Preserve the normal torso/shoulder sweep above step height.
        // This second, lower capsule only protects the stance of the boots.
        const lowHit=this._push(this.bvh,null,pos,ankle,ankle+.092,.052-ankle,probe);
        if(probe && lowHit)return true;
        hit=lowHit || hit;
      }
      for (const m of this.movers) {
        m.pivot.updateWorldMatrix(true, false);
        hit = this._push(m.bvh, m.pivot.matrixWorld, pos, r, h, step, probe) || hit;
        if (probe && hit) return true;
      }
      any = any || hit;
      if (!hit) break;
    }
    return any;
  }
  overlaps(pos, mover, r = BODY.radius, height = BODY.height, step = .05) { // would this mover touch a body standing at pos?
    const p = pos.clone(); mover.pivot.updateWorldMatrix(true, false);
    return this._push(mover.bvh, mover.pivot.matrixWorld, p, r, height, step);
  }
}

export class Walker {
  constructor(col) { this.col = col; this.pos = new THREE.Vector3(); this.vy = 0; this.grounded = true; this.safe = new THREE.Vector3(); }
  place(p) { this.pos.copy(p); this.vy = 0; this.safe.copy(p); }
  // vx,vz: wished horizontal velocity (m/s)
  step(dt, vx, vz) {
    if (this.free) { // inside a photo space: flat floor, kept near where the photo was taken and out of the hills and walls around it
      const { center: c, r } = this.free, q = this.pos; q.x += vx * dt; q.z += vz * dt;
      const d = Math.hypot(q.x - c.x, q.z - c.z); if (d > r) { q.x = c.x + (q.x - c.x) / d * r; q.z = c.z + (q.z - c.z) / d * r; }
      q.y = Math.min(c.y + (this.free.top || 0), Math.max(c.y - (this.free.top || 0) * .5, q.y + (this.free.lift || 0) * 1.4 * dt)); const k = this.free.wall?.(q.x - c.x, q.y - c.y, q.z - c.z) ?? 1; if (k < 1) q.sub(c).multiplyScalar(k).add(c); this.vy = 0; this.grounded = true; return;
    }
    const p = this.pos, n = Math.max(1, Math.ceil(Math.hypot(vx, vz) * dt / 0.06), Math.ceil(dt / 0.034)), h = dt / n;
    for (let i = 0; i < n; i++) {
      const ox = p.x, oz = p.z;
      p.x += vx * h; p.z += vz * h;
      this.col.resolve(p);
      const up = BODY.step + .05;
      let f = this.col.floor(p.x, p.y + up, p.z, up + (this.grounded ? .36 : .02 + Math.max(0, -this.vy * h)));
      if (this.grounded && (!f || f.n.y < .6)) { // never walk off into nothing: stay on the last good spot
        const deep = this.col.floor(p.x, p.y + up, p.z, 60);
        if (!deep || deep.n.y < .6) { p.x = ox; p.z = oz; f = this.col.floor(p.x, p.y + up, p.z, up + .36); }
      }
      if (f && f.n.y >= .6) { p.y = this.grounded ? f.y : Math.max(f.y, p.y); if (!this.grounded) p.y = f.y; this.vy = 0; this.grounded = true; this.safe.copy(p); }
      else { this.grounded = false; this.vy -= BODY.gravity * h; p.y += this.vy * h; }
      if (p.y < -8) this.place(this.safe);
    }
  }
}
