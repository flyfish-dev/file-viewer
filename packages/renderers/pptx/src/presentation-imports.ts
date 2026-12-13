// Classic script builds replace these two importers with adjacent lazy scripts.
// Keep ordinary ESM imports visible to the host application's bundler.
export const loadSlideShow = () => import('./playback');
export async function loadModelPlayer() {
  const [{ PptxModelSession: Player }, { modelServices }] = await Promise.all([
    import('./playback-model'), import('./playback-model-services')
  ]);
  return new Player(modelServices);
}
