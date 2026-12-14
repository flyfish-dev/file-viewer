import { getFileViewerDiffToHtml, getFileViewerPakoLoader } from './optionalCapabilities.js'

// ESM uses the optional capability installed by the host. The classic Full
// build supplies these two operations from its versioned sibling script.
export const loadPatchRenderer = async () => getFileViewerDiffToHtml()

export const loadBundleInflater = async () => {
  const load = getFileViewerPakoLoader()
  if (!load) {
    throw new Error(
      'Git bundle support is opt-in. Run `npx file-viewer-cli add text-tools --write`, then `npx file-viewer-cli install --yes`.'
    )
  }
  return (await load()).Inflate
}
