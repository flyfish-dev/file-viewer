export const site = {
  name: 'File Viewer Documentation',
  shortName: 'File Viewer',
  origin: 'https://doc.file-viewer.app',
  productUrl: 'https://file-viewer.app',
  demoUrl: 'https://demo.file-viewer.app',
  githubUrl: 'https://github.com/flyfish-dev/file-viewer',
  description:
    'Add File Viewer to your app, choose renderers and host the assets on your own network. Check support for 306 registered file extensions.',
  descriptionZh:
    '在网页里接入 File Viewer，按需安装渲染器，把静态资源部署到内网。可查阅 306 个文件扩展名的支持情况。',
} as const;

export function localePath(locale: 'en' | 'zh', path = '') {
  const normalized = path === '/' ? '' : path.replace(/^\//, '');
  if (locale === 'zh') return `/zh${normalized ? `/${normalized}` : ''}`;
  return normalized ? `/${normalized}` : '/';
}
