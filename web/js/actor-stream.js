// One transfer per survey, even when it occurs in several cells of the
// walking window. Distances and velocities are in the same XZ map as the
// collision meshes. The independent request never owns terrain or sky.
const radius=37.5;

export class ActorStream {
  constructor(span,length){
    this.span=span;this.length=length;
    this.jobs=new Set();
    this.seconds=0;this.megabits=0;
    this.vx=this.vz=0;
  }

  // A sudden drop can take effect between two downloads. The browser
  // estimate is coarse, so it may add at most 1.2 seconds to the usual
  // lead. Only a completed transfer can justify the full 5.8 seconds.
  // That includes time to fit the rig and draw its first shadow.
  lead(){
    const rate=navigator.connection?.downlink;
    // A steady estimate can severely understate a fast local server.
    // Without a link estimate, budget a full-sized rig at 5 Mbps.
    // A small model or a cache-only visit needs no extra lead.
    const budget=rate>0 ? (rate===this.rate ? Infinity : rate) : 5;
    const hint=Math.min(3.7,this.megabits/budget+.45);
    return Math.min(5.8,Math.max(2.5,hint,this.seconds+.45));
  }

  // Overlap only the bytes of the approaching rig with slow ground
  // preparation. Do not speculate on previews, diagonal rows or a fast
  // local connection. A repeated survey still has just one owner in load().
  approach(trail,data,signal,ground){
    if(!data.info.actor?.file || this.seconds<3 || trail.releaseActors ||
       !trail.flank || navigator.connection?.saveData ||
       trail.stop(trail.index,trail.column+trail.flank).id!==data.id)return;
    const flight=this.receive(trail,data,signal,ground);
    // A failed download must not prevent the walkable surface from
    // mounting. load() observes the original result after installation.
    flight.catch(()=>{});
    return flight;
  }

  // Predict the row reached at the next saddle, not the direction of the
  // camera. A sideways look or walking backwards must not change priority.
  measure(trail,job){
    const {x,z}=trail.walker.pos;
    let distance=Infinity,ahead=false;
    const consider=(col,px,pz)=>{
      const dx=px-x,dz=pz-z;
      distance=Math.min(distance,Math.hypot(dx,dz));
      if(col===trail.column || dx*this.vx<=0)return;
      const eta=(Math.abs(dx)-this.span/2)/Math.abs(this.vx);
      if(eta>=0 && eta<this.lead() &&
          Math.abs(dz-this.vz*eta)<this.length/2)ahead=true;
    };
    if(trail.cells.has(job.id)){
      for(const {cell,col,group} of trail.allSlots()){
        if(cell.id===job.id)consider(col,group.position.x,group.position.z);
      }
    }else{
      // No temporary scene node or collider. Recheck the route each
      // frame, including a turn while the ground is still being built.
      const col=trail.column+trail.flank;
      if(trail.flank && trail.stop(trail.index,col).id===job.id)
        consider(col,trail.zero.x+col*this.span,trail.zero.z-trail.index*this.length);
    }
    job.d=distance;
    job.ahead=ahead;
  }

  eligible(trail,job,now){
    if(now<job.retryAt)return false;
    if(job.ahead && !navigator.connection?.saveData)return true;
    if(!trail.cells.has(job.id))return false;
    if(job.id===trail.active.id || job.d<32)return true;
    // A paused transfer may still be inside the ordinary radius. Hold
    // it there until the player takes a real step towards the rig.
    if(job.paused){
      job.paused=Math.max(job.paused,job.d);
      if(job.d>job.paused-.55)return false;
    }
    if(job.d>=radius){job.held=0;return false;}
    // Avoid competing with a closer transfer while it is already on the
    // pass. A stalled request can only defer a remote row for a short time.
    for(const other of this.jobs){
      if(other===job || !other.controller || other.d+1>=job.d)continue;
      if(!job.held)job.held=now;
      return now-job.held>=2750;
    }
    return true;
  }

  update(trail){
    if(!this.jobs.size)return;
    const now=performance.now();
    for(const job of this.jobs)this.measure(trail,job);
    for(const job of this.jobs){
      if(job.wake && this.eligible(trail,job,now))job.wake();
      if(!job.controller)continue;
      job.nearest=Math.min(job.nearest,job.d);
      // Keep enough hysteresis for small reversals on rocks and for
      // the last step of a stop. Never cancel a fully downloaded rig.
      if(job.d>radius-1 && job.d>job.nearest+1.2 && !job.ahead){
        job.paused=job.d;
        job.controller.abort();
      }
    }
  }

  async receive(trail,data,signal,ground){
    if(!data.info.actor?.file)return data.extras().actor;
    const job={id:data.id,held:0,retryAt:0};
    const stop=()=>{job.controller?.abort();job.wake?.();};
    signal.addEventListener('abort',stop,{once:true});
    this.jobs.add(job);
    try{
      for(;;){
        signal.throwIfAborted();
        this.measure(trail,job);
        if(!this.eligible(trail,job,performance.now())){
          await new Promise(resolve=>{job.wake=resolve;});
          job.wake=null;
          signal.throwIfAborted();
        }
        const request=job.controller=new AbortController();
        job.nearest=job.d;job.paused=0;
        const started=performance.now();
        const complete=url=>{
          request.signal.throwIfAborted();
          job.controller=null;
          const t=performance.getEntriesByName(url,'resource').at(-1);
          // A cache hit, including a 304, does not time a fresh rig.
          if(t && t.startTime>=started && (!t.transferSize || t.transferSize<t.encodedBodySize))return;
          if(t?.encodedBodySize && t.startTime>=started)
            this.megabits=t.encodedBodySize*8/1e6;
          this.rate=navigator.connection?.downlink;
          this.seconds=(performance.now()-started)/1000;
        };
        try{
          return await data.extras({signal:request.signal,complete,ground}).actor;
        }catch(error){
          if(signal.aborted)throw error;
          if(!request.signal.aborted){
            // A failed fetch or truncated body may recover. A parser or
            // rig error after complete() cannot be fixed by downloading.
            if(!job.controller || !(error instanceof TypeError) || job.retryAt)throw error;
            job.retryAt=performance.now()+400;
          }
          // Keep the terrain and sky while the survey is still mounted.
          // Rearm this same job for an approach from either direction.
          job.controller=null;job.held=0;
        }
      }
    }finally{
      this.jobs.delete(job);
      signal.removeEventListener('abort',stop);
    }
  }
}
