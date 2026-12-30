// Both Worker entry forms share exactly one heavy factory and WASM. Keep the
// package's relative directory structure and applicable legal notices; the verified source archive is offered separately.
const heicFiles = [
  'libheif.js',
  'libheif.factory.js',
  'libheif.wasm',
  'worker/heicWorker.js',
  'worker/heicWorker.classic.js',
  'worker/heicWorker.runtime.js',
  'worker/heicProfile.runtime.js',
  'LICENSE',
  'LICENSE.file-viewer.txt',
  'THIRD_PARTY_NOTICES.md'
]

function copyHeicAssets(copyFile) {
  return heicFiles.map(file => copyFile(
    '@file-viewer/codec-heif',
    file,
    `vendor/heif/${file}`,
    ['@file-viewer/renderer-image']
  ))
}

module.exports = { heicFiles, copyHeicAssets }
