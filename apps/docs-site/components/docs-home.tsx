import {
  IconArrowRight,
  IconBraces,
  IconCloudLock,
  IconFileSearch,
  IconLayersLinked,
  IconServerOff,
  IconStack2,
  IconTerminal2,
} from '@tabler/icons-react';
import { DocsPage } from 'fumadocs-ui/layouts/docs/page';
import { localePath } from '@/lib/shared';
import { QuickstartWorkbench } from './quickstart-workbench';

export function DocsHome({ locale }: { locale: 'en' | 'zh' }) {
  const chinese = locale === 'zh';
  const routes = [
    {
      icon: IconTerminal2,
      title: chinese ? '用 CLI 新建或改造项目' : 'Use the CLI',
      text: chinese ? '新项目可以直接选框架和格式。已有项目可以先查看 CLI 准备改哪些文件。' : 'Choose a framework and file types for a new app, or review the proposed changes to an existing one.',
      href: localePath(locale, 'guide/cli'),
    },
    {
      icon: IconBraces,
      title: chinese ? '选一个组件' : 'Pick a component',
      text: chinese ? '用原生 JavaScript 和 Web Component，或选择 Vue、React、Svelte、jQuery 对应的包。' : 'Use the Web Component with plain JavaScript or install the Vue, React, Svelte or jQuery package.',
      href: localePath(locale, 'guide/ecosystem'),
    },
    {
      icon: IconCloudLock,
      title: chinese ? '部署到内网' : 'Host the files yourself',
      text: chinese ? '把 Worker、WASM、字体和第三方资源放到自己的站点，断开公网也能预览。' : 'Keep Workers, WASM, fonts, and vendor assets on your own origin.',
      href: localePath(locale, 'guide/distribution'),
    },
  ];

  const guarantees = [
    [IconServerOff, chinese ? '不依赖服务端转码' : 'No conversion server'],
    [IconFileSearch, chinese ? '各格式的支持范围' : 'Support by file type'],
    [IconLayersLinked, chinese ? '按需安装或使用 Full 包' : 'Individual renderers or Full packages'],
    [IconStack2, chinese ? '静态 HTML 与原始 Markdown' : 'Static HTML and raw Markdown'],
  ] as const;

  return (
    <DocsPage toc={[]}>
      <article className="fv-home">
        <section className="fv-home-hero" aria-labelledby="fv-home-title">
          <div className="fv-home-hero__copy">
            <span className="fv-home-eyebrow">{chinese ? 'File Viewer 开发文档' : 'File Viewer developer documentation'}</span>
            <h1 id="fv-home-title">
              {chinese ? '在网页里预览文件' : 'Add file previews to your app'}
            </h1>
            <p>
              {chinese
                ? '选一个适合你项目的组件，传入文件或链接，就能在页面里看附件。可以用 Full 包试一试，也可以只安装需要的格式。'
                : 'Pick a component and give it a file or URL. Try a Full package first, or install just the renderers you need.'}
            </p>
            <div className="fv-home-hero__actions">
              <a className="is-primary" href={localePath(locale, 'guide/quickstart')}>
                {chinese ? '快速开始' : 'Get started'}
                <IconArrowRight size={17} stroke={2} aria-hidden="true" />
              </a>
              <a href={localePath(locale, 'guide/formats')}>
                {chinese ? '查看支持的格式' : 'Supported formats'}
              </a>
            </div>
          </div>

          <div className="fv-home-map" aria-label={chinese ? 'File Viewer 集成架构' : 'File Viewer integration architecture'}>
            <div className="fv-home-map__head">
              <span>{chinese ? '接入步骤' : 'How it works'}</span>
              <strong>{chinese ? '浏览器原生' : 'Browser-native'}</strong>
            </div>
            <ol>
              <li>
                <span>01</span>
                <div><strong>{chinese ? '选择组件' : 'Component'}</strong><small>Web · Vue · React · Svelte</small></div>
              </li>
              <li>
                <span>02</span>
                <div><strong>{chinese ? '选择文件格式' : 'File formats'}</strong><small>Renderer · Preset · Full</small></div>
              </li>
              <li>
                <span>03</span>
                <div><strong>{chinese ? '部署资源' : 'Runtime assets'}</strong><small>Worker · WASM · Fonts</small></div>
              </li>
            </ol>
            <div className="fv-home-map__result">
              <span aria-hidden="true" />
              <div><strong>{chinese ? '浏览器直接打开文件' : 'The browser opens the file'}</strong><small>{chinese ? '资源可随应用一起部署' : 'Host the assets with your app'}</small></div>
            </div>
          </div>
        </section>

        <dl className="fv-home-facts">
          <div><dt>306</dt><dd>{chinese ? '个已注册扩展名（256 稳定 / 50 实验）' : 'registered extensions (256 stable / 50 experimental)'}</dd></div>
          <div><dt>47</dt><dd>{chinese ? '条预览链路' : 'preview pipelines'}</dd></div>
          <div><dt>100%</dt><dd>{chinese ? '运行时资源可自托管' : 'self-hostable runtime'}</dd></div>
        </dl>

        <section className="fv-home-routes" aria-labelledby="fv-home-routes-title">
          <div className="fv-home-section-heading">
            <span className="fv-section-label">{chinese ? '接入指南' : 'Integration guides'}</span>
            <h2 id="fv-home-routes-title">{chinese ? '从哪里开始？' : 'What do you want to do?'}</h2>
          </div>
          <div className="fv-home-route-grid">
            {routes.map(route => {
              const RouteIcon = route.icon;
              return (
                <a key={route.href} href={route.href}>
                  <RouteIcon size={21} stroke={1.75} aria-hidden="true" />
                  <strong>{route.title}</strong>
                  <span>{route.text}</span>
                  <IconArrowRight size={16} stroke={1.9} aria-hidden="true" />
                </a>
              );
            })}
          </div>
        </section>

        <QuickstartWorkbench locale={locale} />

        <section className="fv-home-guarantees" aria-labelledby="fv-home-guarantees-title">
          <div className="fv-home-section-heading">
            <span className="fv-section-label">{chinese ? '部署与使用' : 'Deployment'}</span>
            <h2 id="fv-home-guarantees-title">{chinese ? '上线前要核对什么？' : 'What to check before launch'}</h2>
          </div>
          <div>
            {guarantees.map(([GuaranteeIcon, label]) => (
              <span key={label}><GuaranteeIcon size={18} stroke={1.8} aria-hidden="true" />{label}</span>
            ))}
          </div>
        </section>
      </article>
    </DocsPage>
  );
}
