import { AnimationMixer, LoopOnce, SkinnedMesh, type AnimationClip, type Object3D } from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'

// GLTFLoader addresses unnamed nodes by UUID. SkeletonUtils gives each
// clone a fresh UUID. Keep the source key as the clone's binding name
// without mutating shared tracks, source nodes or renderer identities.
function bindUnnamed(source: Object3D, copy: Object3D) {
  if (!source.name) copy.name = source.uuid
  for (let i = 0; i < source.children.length; i++) {
    bindUnnamed(source.children[i], copy.children[i])
  }
}

// Isolate bones, node transforms and morph weights. A second copy of the
// same GLB may be showing a different clip at a different media time.
export function createModelClip(scene: Object3D, clip: AnimationClip) {
  if (!clip?.tracks.length || !Number.isFinite(clip.duration) || clip.duration <= 0) return
  const model = clone(scene)
  bindUnnamed(scene, model)
  const mixer = new AnimationMixer(model)
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1)
  action.clampWhenFinished = true
  action.paused = true
  action.play()
  return {
    model,
    sample(seconds: number) {
      // Absolute WAAPI time also covers seeks, partial loops, reverse trims
      // and late decoder startup. Never advance a second real-time clock.
      action.time = Math.min(clip.duration, Math.max(0, seconds))
      mixer.update(0)
    },
    dispose() {
      mixer.stopAllAction()
      mixer.uncacheRoot(model)
      model.traverse((node) => {
        if (node instanceof SkinnedMesh) node.skeleton.dispose()
      })
    }
  }
}
