// The nearest new edge appears 24 m ahead and 24.75 m to one side.
// Fade in both directions, leaving the dedicated sky and ridges alone.
import * as THREE from 'three';
import {groundFog,structureFog} from './daylight.js';

const installed=new WeakMap();

// Keep the original haze of each survey with one actor program.
const actorFog=`
  if(woodlandActor){
    ${structureFog(true)}
  }else{
    #include <fog_fragment>
  }
`;

// A separate belt of the same crowns now carries the forest through the
// old cutoff. Keep the green of the foliage against a pale sky. The
// ordinary fog is still used in open desert and on the winter lake.
export function softenHorizon(group,focus,forest=false,sight=null,surface=null){
  group.traverse(node=>{
    if(!node.isMesh)return;
    for(const mat of [].concat(node.material)){
      if(!mat.fog || mat.isShaderMaterial)continue;
      if(installed.has(mat)){
        Object.assign(installed.get(mat),{focus,sight,forest});
        continue;
      }
      // An actor can survive re-entry. Keep its existing shader and move
      // the uniform to the current journey instead of stacking wrappers.
      const eye=new THREE.Vector2();
      const origin={focus,sight,forest,get value(){return eye.set(this.focus.x,this.focus.value);}};
      installed.set(mat,origin);
      // Keep the ordinary opaque depth order so that the near face
      // occludes the back. The distant ranges are drawn before this pass.
      if(!mat.transparent && mat.blending===THREE.NormalBlending){
        mat.blending=THREE.CustomBlending;
        mat.blendSrcAlpha=THREE.OneFactor;
      }
      const compile=mat.onBeforeCompile,key=mat.customProgramCacheKey();
      const structure=!!mat.userData.approach,ground=node===surface;
      mat.customProgramCacheKey=()=>key+'-trail-'+(ground?'floor':sight?'actor':forest+'-'+structure);
      mat.onBeforeCompile=function(shader,renderer){
        compile.call(this,shader,renderer);
        shader.uniforms.trailOrigin=origin;
        if(ground){
          shader.uniforms.walkWoodland=origin.focus.woodland;
          shader.fragmentShader='uniform float walkWoodland;\n'+shader.fragmentShader;
        }
        if(sight){
          shader.uniforms.woodlandActor={get value(){return origin.forest;}};
          shader.fragmentShader='uniform bool woodlandActor;\n'+shader.fragmentShader;
          shader.uniforms.actorSight={get value(){return origin.sight.value;}};
          shader.uniforms.actorRange={get value(){return origin.sight.range||0;}};
          shader.uniforms.actorWalker={get value(){return origin.sight.walker;}};
          shader.vertexShader='varying vec4 actorRay;\n'+shader.vertexShader.replace(
            '#include <project_vertex>',`#include <project_vertex>
              // Rotate the view ray into world axes after skinning.
              actorRay=vec4(mvPosition.xyz*mat3(viewMatrix),-mvPosition.z);`);
          shader.fragmentShader='uniform float actorSight,actorRange; uniform vec4 actorWalker; varying vec4 actorRay;\n'+shader.fragmentShader;
        }
        // Follow the walker, not the 3rd-person lens several metres behind.
        // Project the view-space vector back onto world X/Z. This works for
        // both skinned and instanced vertices, also when looking backwards.
        shader.vertexShader='uniform vec2 trailOrigin; varying vec2 trailDelta;\n'+shader.vertexShader.replace('#include <project_vertex>',`
          #include <project_vertex>
          trailDelta=vec2(dot(viewMatrix[0].xyz,mvPosition.xyz),dot(viewMatrix[2].xyz,mvPosition.xyz))
            +cameraPosition.xz-trailOrigin;`);
        shader.fragmentShader='varying vec2 trailDelta;\n'+shader.fragmentShader.replace('#include <fog_fragment>',`
          ${ground?groundFog:sight?actorFog:forest||structure?structureFog(forest):'#include <fog_fragment>'}
          ${sight?`
            if(actorSight<.002)discard;
            // On a shoulder pass only the faces close to the lens obscure
            // the trail. Keep the distant head and legs solid. First-person
            // and explicit visibility controls still apply to the whole mesh.
            float opacityAtLens=actorSight;
            if(actorRange>0. && actorSight<1.)
              opacityAtLens=mix(actorSight,1.,smoothstep(.5,1.13,actorRay.w/actorRange));
            // Project the foreground onto the plane through the traveler.
            // Let the silhouette fade out before the hard stencil edge.
            // Fragments at the traveler's depth or farther stay unchanged.
            if(actorRange>0. && actorWalker.w>0.){
              vec3 aim=actorWalker.xyz-cameraPosition;
              float depth=dot(actorRay.xyz,aim)/max(.01,dot(aim,aim));
              vec3 offset=(actorRay.xyz/max(.04,depth)-aim)/actorWalker.w;
              offset.y-=clamp(offset.y,-.32,.24);
              float edge=smoothstep(0.24,0.52,length(offset));
              opacityAtLens*=mix(edge,1.,smoothstep(.82,.98,depth));
            }
            gl_FragColor.a*=opacityAtLens;`:''}
          #ifdef USE_FOG
            float farEdge=smoothstep(20.9,23.75,max(abs(trailDelta.x),abs(trailDelta.y)));
            if(farEdge>=1.)discard;
            gl_FragColor.a*=1.-farEdge;
          #endif`);
      };
      mat.needsUpdate=true;
    }
  });
}
