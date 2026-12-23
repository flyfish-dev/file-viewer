// Both Git viewers use the same optional tools. Keep that code off the startup path
// and let a reviewer switch between a patch and its bundle without a second request.
export { default as renderPatch } from './patch.js'
export { default as renderGitBundle } from './gitBundle.js'
