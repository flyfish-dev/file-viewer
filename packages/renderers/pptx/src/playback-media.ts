export const mediaSelector = 'video[data-pptx-media-id], audio[data-pptx-media-id]';

export function pausePptxMedia(root: ParentNode | null) {
  root?.querySelectorAll<HTMLMediaElement>(mediaSelector).forEach(media => {
    if (!media.paused) media.pause();
  });
}
