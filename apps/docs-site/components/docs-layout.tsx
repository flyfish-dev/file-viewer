import Script from 'next/script';
import type { ReactNode } from 'react';
import { DocsLayout } from 'fumadocs-ui/layouts/docs';
import { IconExternalLink, IconShieldCheck } from '@tabler/icons-react';
import { source } from '@/lib/source';
import { baseOptions } from '@/lib/layout.shared';
import { localePath, site } from '@/lib/shared';
import { SiteHeader } from './site-header';

export function FileViewerDocsLayout({ children, locale }: { children: ReactNode; locale: 'en' | 'zh' }) {
  const chinese = locale === 'zh';
  return (
    <>
      <Script id="fv-document-choices" src="/site-choices.js" strategy="afterInteractive" />
      <SiteHeader locale={locale} />
      <DocsLayout
        {...baseOptions(locale)}
        tree={source.getPageTree(locale)}
        sidebar={{
          defaultOpenLevel: 1,
          collapsible: true,
          prefetch: true,
          banner: (
            <a key="docs-sidebar-banner" className="fv-sidebar-banner" href={localePath(locale, 'guide/quickstart')}>
              <IconShieldCheck size={18} stroke={1.8} aria-hidden="true" />
              <span>
                <strong>{chinese ? '浏览器原生 · 离线优先' : 'Browser-native · Offline-first'}</strong>
                <small>{chinese ? '306 个扩展名 · 47 条预览链路' : '306 extensions · 47 preview pipelines'}</small>
              </span>
            </a>
          ),
          footer: (
            <div key="docs-sidebar-footer" className="fv-sidebar-footer-group">
              <a className="fv-sidebar-footer" data-docs-privacy="" href={site.productUrl + (chinese ? '/privacy/' : '/en/privacy/')}>
                {chinese ? '隐私政策' : 'Privacy'}
              </a>
              <a className="fv-sidebar-footer" data-cookie-settings="" href={site.productUrl + (chinese ? '/privacy/#cookies' : '/en/privacy/#cookies')}>
                {chinese ? 'Cookie 设置' : 'Cookie settings'}
              </a>
              <a className="fv-sidebar-footer" href={site.productUrl} target="_blank" rel="noreferrer">
                {chinese ? '访问产品官网' : 'Visit product website'}
                <IconExternalLink size={15} stroke={1.8} aria-hidden="true" />
              </a>
              <a
                className="fv-sidebar-footer fv-sidebar-footer--commercial"
                href={chinese ? 'https://office.flyfish.dev/?from=docs-sidebar' : 'https://office.flyfish.dev/en-US/?from=docs-sidebar'}
                target="_blank"
                rel="noopener noreferrer"
              >
                {chinese ? '商业版' : 'Commercial'}
                <IconExternalLink size={15} stroke={1.8} aria-hidden="true" />
              </a>
            </div>
          ),
        }}
      >
        {children}
      </DocsLayout>
    </>
  );
}
