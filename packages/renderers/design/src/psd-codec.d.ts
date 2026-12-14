// The browser codec is built by renderer-data. Upstream types stay build-only.
declare module '@file-viewer/renderer-data/dist/vendor/psd.js' {
  export {
    getCompositeImageData,
    getLayerImageData,
    initializeCanvas,
    readAbr,
    readCsh,
    readPsd
  } from 'ag-psd'
}
