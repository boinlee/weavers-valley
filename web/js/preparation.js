// One queue per walk. Even when two surveys finish at once, their combined
// work only consumes one slice before handing input and drawing back to the
// browser. Using tasks instead of frame counts also works on 15 Hz displays.
// Repeated scheduler.yield() continuations can outrank rendering for an
// entire survey. Race the next paint against a timer for XR and slow
// displays. The entry rig is already in view, so give it a shorter wait.
export function nextTask(urgent=false){
  return new Promise(resolve=>{
    const frame=requestAnimationFrame(()=>{clearTimeout(timer);resolve();});
    const timer=setTimeout(()=>{cancelAnimationFrame(frame);resolve();},urgent?0:12);
  });
}

export class Preparation {
  constructor(){
    this.queue=[];
    this.running=false;
  }

  run(steps,signal,urgent=false){
    return new Promise((resolve,reject)=>{
      signal.throwIfAborted();
      const job={steps,resolve,reject,signal,urgent};
      job.stop=()=>{
        const i=this.queue.indexOf(job);
        if(i<0)return;
        this.queue.splice(i,1);
        try{steps.return();}finally{reject(signal.reason);}
      };
      signal.addEventListener('abort',job.stop,{once:true});
      // A visible subject may take the next slice, never an extra slice.
      if(urgent)this.queue.unshift(job);
      else this.queue.push(job);
      if(!this.running)this.pump();
    });
  }

  async pump(){
    this.running=true;
    while(this.queue.length){
      await nextTask(this.queue[0].urgent);
      const job=this.queue[0];
      if(!job)break;
      const start=performance.now();
      try{
        do {
          const {value,done}=job.steps.next();
          if(done){
            this.queue.shift();
            job.signal.removeEventListener('abort',job.stop);
            job.resolve(value);
            break;
          }
        }while(performance.now()-start<3.5);
      }catch(e){
        this.queue.shift();
        job.signal.removeEventListener('abort',job.stop);
        job.reject(e);
      }
    }
    this.running=false;
  }
}
