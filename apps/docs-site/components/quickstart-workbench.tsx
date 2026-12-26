'use client';

import { useState } from 'react';
import {
  IconBox,
  IconCheck,
  IconCode,
  IconCopy,
  IconPackage,
  IconPlugConnected,
  IconRocket,
} from '@tabler/icons-react';

const examples = {
  vanilla: {
    label: 'Vanilla JS',
    guide: 'quickstart-web',
    install: 'pnpm add @file-viewer/web-full',
    code: `<script type="module">\n  import { defineFileViewerElement } from '@file-viewer/web-full'\n  defineFileViewerElement()\n</script>\n\n<flyfish-file-viewer\n  src="/files/report.pdf"\n  style="display: block; height: 720px"\n></flyfish-file-viewer>`,
  },
  vue: {
    label: 'Vue 3',
    guide: 'quickstart-vue3',
    install: 'pnpm add @file-viewer/vue3-full',
    code: `<script setup lang="ts">\nimport { FileViewer } from '@file-viewer/vue3-full'\n</script>\n\n<template>\n  <div style="height: 720px">\n    <FileViewer url="/files/report.pdf" />\n  </div>\n</template>`,
  },
  react: {
    label: 'React',
    guide: 'quickstart-react',
    install: 'pnpm add @file-viewer/react-full',
    code: `import { FileViewer } from '@file-viewer/react-full'\n\nexport function Preview() {\n  return (\n    <div style={{ height: 720 }}>\n      <FileViewer url="/files/report.pdf" />\n    </div>\n  )\n}`,
  },
} as const;

type ExampleKey = keyof typeof examples;

export function QuickstartWorkbench({ locale }: { locale: 'en' | 'zh' }) {
  const [active, setActive] = useState<ExampleKey>('vanilla');
  const [copied, setCopied] = useState(false);
  const example = examples[active];
  const chinese = locale === 'zh';
  const steps = [
    {
      icon: IconPackage,
      title: chinese ? '安装组件' : 'Install a component',
      text: chinese ? '原生网页用 Web Component，Vue 和 React 有各自的包。' : 'Use the Web Component or the package for your framework.',
    },
    {
      icon: IconBox,
      title: chinese ? '选择文件格式' : 'Choose file types',
      text: chinese ? 'Full 包自带常用格式，标准包可以按需添加 preset。' : 'Full includes common formats. Add presets to a standard package for a smaller install.',
    },
    {
      icon: IconPlugConnected,
      title: chinese ? '部署静态资源' : 'Host the assets',
      text: chinese ? '把 Worker、WASM 和字体部署到本站的 /file-viewer/ 目录。' : 'Serve workers, WASM and fonts from /file-viewer/ on your site.',
    },
    {
      icon: IconCode,
      title: chinese ? '传入文件与选项' : 'Pass the file and options',
      text: chinese ? '传入网址或 File 对象，用 options 调整预览设置。' : 'Pass a URL or File and adjust the preview with options.',
    },
    {
      icon: IconRocket,
      title: chinese ? '用自己的文件试一遍' : 'Test your own files',
      text: chinese ? '上线前试试常用的 PDF、Office 文档、图纸和压缩包。' : 'Test your PDF, Office, CAD, and archive samples before shipping.',
    },
  ];

  async function copyExample() {
    await navigator.clipboard.writeText(`${example.install}\n\n${example.code}`);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <section className="fv-workbench" aria-labelledby="fv-workbench-title">
      <div className="fv-workbench__intro">
        <span className="fv-section-label">{chinese ? '代码示例' : 'Code examples'}</span>
        <h2 id="fv-workbench-title">{chinese ? '在页面里打开一份 PDF' : 'Open a PDF in your app'}</h2>
        <p>
          {chinese
            ? '示例使用 Full 包和打包工具。部署好静态资源后，把 /files/report.pdf 换成你的 PDF 地址。'
            : 'These examples use a bundler and a Full package. Host the assets, then replace /files/report.pdf with your PDF URL.'}
        </p>
      </div>
      <div className="fv-workbench__grid">
        <ol className="fv-steps">
          {steps.map((step, index) => {
            const StepIcon = step.icon;
            return (
              <li key={step.title}>
                <span className="fv-step__rail" aria-hidden="true" />
                <span className="fv-step__icon"><StepIcon size={18} stroke={1.8} /></span>
                <span className="fv-step__copy">
                  <span className="fv-step__number">0{index + 1}</span>
                  <strong>{step.title}</strong>
                  <span>{step.text}</span>
                </span>
              </li>
            );
          })}
        </ol>
        <div className="fv-code-demo">
          <div className="fv-code-tabs" role="tablist" aria-label={chinese ? '集成方式' : 'Integration options'}>
            {(Object.keys(examples) as ExampleKey[]).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active === key}
                className={active === key ? 'is-active' : undefined}
                onClick={() => setActive(key)}
              >
                {examples[key].label}
              </button>
            ))}
          </div>
          <div className="fv-install-line">
            <IconCheck size={15} stroke={2.2} aria-hidden="true" />
            <code>{example.install}</code>
            <button type="button" onClick={copyExample} aria-label={chinese ? '复制当前代码示例' : 'Copy current code example'}>
              {copied ? <IconCheck size={14} stroke={2.2} aria-hidden="true" /> : <IconCopy size={14} stroke={1.9} aria-hidden="true" />}
              <span>{copied ? (chinese ? '已复制' : 'Copied') : (chinese ? '复制' : 'Copy')}</span>
            </button>
          </div>
          <pre aria-live="polite"><code>{example.code}</code></pre>
          <a href={`${chinese ? '/zh' : ''}/guide/${example.guide}`}>
            {chinese ? `查看 ${example.label} 接入步骤` : `Read the ${example.label} guide`}
            <span aria-hidden="true">→</span>
          </a>
        </div>
      </div>
    </section>
  );
}
