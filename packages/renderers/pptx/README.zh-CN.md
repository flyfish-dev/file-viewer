# @file-viewer/pptx

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/pptx/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/pptx/README.zh-CN.md)

Flyfish File Viewer 的原生 PPTX 渲染引擎包，从历史稳定实现中独立拆分，便于持续维护和单独发布。

## 特性

- 纯 TypeScript/DOM 入口，不依赖 Vue、React 或 iframe。
- 使用 Web Worker 解析 PPTX，按页渐进输出，避免阻塞主线程。
- 保留历史原生解析链路中的主题、图片、形状、表格、文本和基础图表处理。
- 支持 `fitMode`、`zoomPercent`、自定义 Worker URL / Worker factory，方便内网、离线和 CSP 场景。
- 图表在放映缩放时保留原始尺寸和文字样式，中文标签按独立的逻辑尺寸测量，支持底部、右侧、顶部、右上和左侧图例。字体由宿主安装或提供；缺少字体时使用浏览器回退字体。

`resolvePptxPackageWorkerUrl()` 可供集成层识别打包器已输出或包目录直接提供的 Worker URL。未识别时返回 `undefined`，不代表文件不存在；集成层仍可使用自己的资产复制策略或显式 Worker 配置。

直接使用 `PptxViewer` 时，Vite 或 Webpack 可直接提供已识别的包内 Worker；无法识别的构建不会猜测应用相对路径。Angular、IIFE、离线静态目录或严格 CSP 部署应使用 `file-viewer-copy-assets` 或显式 `workerUrl`，让 Worker 由最终静态域名稳定提供。

## 使用

```ts
import { PptxViewer } from '@file-viewer/pptx'

const buffer = await file.arrayBuffer()
const viewer = await PptxViewer.open(buffer, document.querySelector('#app')!, {
  fitMode: 'contain',
  zoomPercent: 100,
  onSlideRendered(index) {
    console.log('slide rendered', index)
  },
})

await viewer.setZoom(125)
viewer.destroy()
```

在 Flyfish File Viewer 中通常无需直接使用本包，`@file-viewer/core` 会按 PPTX 类型自动按需加载。

## 把幻灯片嵌入自己的页面

给容器设好宽高，用 `mode: 'single'` 显示一页。适合在弹窗里放映，或把两份文稿并排对照。工具栏、手势、键盘和全屏由你的页面控制。请使用和查看器同一版本的 Worker。

```ts
import { PptxDocument, PptxViewer } from '@file-viewer/pptx'

const deck = await PptxDocument.open(await file.arrayBuffer(), { workerUrl })
const cover = await PptxViewer.open(deck, thumbnail, {
  mode: 'single', slides: [1], mediaProcess: false, interactive: false,
})
const outline = await deck.getOutline()
const viewer = await PptxViewer.open(deck, stage, {
  mode: 'single', initialSlide: 1, externalLinkPolicy: 'block',
  onSlideChange(page) { counter.textContent = `${page} / ${deck.slideCount}` },
  onStepChange({ canPrevStep, canNextStep }) {
    prev.disabled = !canPrevStep
    next.disabled = !canNextStep
  },
})
prev.onclick = () => viewer.prevStep()
next.onclick = () => viewer.nextStep()
openSection.onclick = () => viewer.goToSlide(outline[0].slideNumber)

function dispose() {
  prev.onclick = next.onclick = openSection.onclick = null
  viewer.destroy()
  cover.destroy()
  deck.destroy()
}
```

- 页码从 1 开始。传入 `slides` 后只解析选中的页，按文稿顺序排列并去重。`viewer.slideCount` 是选中页数，`viewer.slideNumber` 和回调传回原页码。目标页不在选区内时，`goToSlide` 返回 `false`。
- `nextStep()` 和 `prevStep()` 先播放或撤回页内动画，再翻页。左右对照时，在 `onSlideChange` 中调用 `otherViewer.goToSlide(page)` 即可同步页码。重复跳到当前页会保留动画进度。
- `viewer.stepState` 给出当前原页码、已播放的点击步数 `stepIndex` 和可播放总步数 `stepCount`。工具栏直接用 `canPrevStep` 和 `canNextStep`，不要只看页码：第一页也可以撤回已播动画，最后一页也能继续播放。自动入场效果与点击特定对象的触发动画不占翻页步数。
- 文稿内部链接在当前容器跳页。要自行处理跳转，让 `onInternalSlideLink(page)` 返回 `false`。外链默认允许，设为 `'block'` 可禁用。静态封面不会响应链接、指针或键盘焦点，也不会播放动画和音视频。
- 打开文稿就能读到 `deck.slideCount` 和 `deck.slideDimensions`。需要目录时再调 `getOutline()`，它只读文字，不解压音视频。请把 `title` 和 `summary` 当纯文本显示。多个视图共用一个 Worker 和同一份压缩包，最多缓存 8 页解析结果。在最后一个视图关闭后销毁文稿。
- 单页模式会等到舞台就绪。默认列表仍然逐页显示，等所有页处理完成可用 `await viewer.ready`。向视图传入 `signal` 可以单独取消本次加载。

雷达图、气泡图和股价图使用内置 SVG 渲染。常规图表需要启用图表能力包。三维柱形图、条形图、折线图和面积图按二维投影展示。`registerPptxChartRenderer` 可以取得原图表类型和三维视角参数。

## 放映

调用 `viewer.enterPresentation()` 开始放映。点击或按右方向键推进动画，按左方向键回到上一步。

进入放映时按需加载动画模块。动画可以按时间自动播放，也可以点击页面或指定对象触发。图形能沿曲线移动，同时旋转和缩放。文字可以逐段、逐词或逐字出现。

如果文稿指定了播放步骤，图表可以按系列、类别或单个数据点显示。SmartArt 保留绘图和数据关联时，节点可以和文字一起出现。

平滑切换（Morph）可以移动、缩放或旋转对象，让轮廓相容的图形逐渐变形，也能逐词、逐字移动文字。如果要指定哪两个对象对应，请在两页中给它们取相同的名字，以 `!!` 开头，每页只用一次。

放映时，内嵌的 GLB 模型可以旋转、移动和缩放。如果文稿指定了自动播放的模型动画片段，播放器会读取片段编号、延迟、裁剪范围和循环次数。相邻两页共用模型时，平滑切换还会跟随镜头变化。

三维播放器随包提供，不需要额外安装 `three`。普通文稿不会加载它。自行部署时，请保留构建工具拆出的异步文件。浏览器不支持 WebGL 2、模型无法读取或指定的片段不存在时，会保留文稿中的图片。预览不会联网下载模型贴图。

在支持 `OffscreenCanvas` 的手机上，单个模型的平滑切换可以用同源 Worker 绘制。如果安全策略禁止启动这个 Worker，播放器会在主线程绘制，无需放宽站点的安全策略。

放映时，背景音乐可以跨页播放。离开指定的页段或退出放映，音乐就会停止。浏览器可能要求先点一下页面才能播放声音。

翻页和折纸会把页面贴到曲面上。蜂窝、闪耀、涡流和撕碎会用前后两页的画面生成碎片。浏览器无法生成贴图时，播放器会改用较简单的转场。动画节奏、粒子轨迹、光照、模型自身的动画和部分自定义公式可能与 PowerPoint 有差异。

内嵌音视频使用浏览器的解码器和播放控件，支持按文稿设置播放、暂停、静音和循环。转场音效可以跨页循环，在指定页停止。有声播放可能需要先点击。媒体缺失或指向外部地址时，优先显示文稿保存的封面图。

将 `playback.animations` 或 `playback.transitions` 设为 `false` 可分别关闭页内动画或转场。开启 `playback.autoAdvance` 后按文稿设置定时翻页。`playback.speed` 支持 0.25 至 4 倍速，默认 1 倍，不改变音视频播放速度。`engineOptions.mediaProcess: false` 只显示媒体封面，`lazyMedia: true` 延后预加载。

通过 File Viewer 组件接入时，使用 `options.presentation.pptxPlayback` 设置放映，`options.presentation.pptxMedia: false` 只显示媒体封面。
