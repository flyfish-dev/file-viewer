# Vue3 集成

<div class="doc-kicker">For Vue 3 Projects</div>

<p class="doc-lead">
  如果你的业务工程本身就是 Vue 3，这条路线几乎是最顺手的。
  安装组件、注册一次，然后把文件 URL 或二进制交给它，剩下的渲染工作交给预览器处理。
</p>

当前 Vue3 标准 npm 包是 `@file-viewer/vue3`，历史包名 `@flyfish-group/file-viewer3` 和 `file-viewer3` 会继续同步维护。Vue3 标准组件包直接使用共享 core 能力，并提供 Vue 插件、组件 props、ref API 和类型出口。

## 安装

```bash
pnpm add @file-viewer/vue3 @file-viewer/preset-office
```

也可以使用 `npm`:

```bash
npm install --save @file-viewer/vue3 @file-viewer/preset-office
```

## 通用 renderer 装配

Vue3 组件本身很轻，具体格式能力由 preset 或 renderer 注入。Webpack、Rspack、Rollup、Umi、Vite 和内部组件库都可以使用同一套 `options.preset`：

```ts
import officePreset from '@file-viewer/preset-office'

const options = {
  preset: officePreset,
  rendererMode: 'replace',
  theme: 'light',
  styleIsolation: 'shadow',
  toolbar: { position: 'bottom-right' }
}
```

页面里直接传入：

```vue
<file-viewer url="/files/demo.docx" :options="options" />
```

Vue3 默认使用 Shadow DOM，宿主全局 CSS、低代码 reset 和微前端样式不会破坏工具栏或正文。只有依赖深层 class 覆盖的旧项目才使用 `styleIsolation:'none'`；CSS tokens 和 `::part()` 定制完整说明见 [样式隔离与主题定制](/zh/guide/style-isolation)。

需要完整 Demo 能力时，把 `@file-viewer/preset-office` 换成 `@file-viewer/preset-all`，并把 `options.preset` 指向全量 preset。

如果你希望一个包直接获得完整格式矩阵，可以使用 full 包。`@file-viewer/vue3-full` 默认启用 `@file-viewer/preset-all`，组件 API 与标准包保持一致：

```bash
pnpm add @file-viewer/vue3-full
```

```ts
import { createApp } from 'vue'
import App from './App.vue'
import FileViewer from '@file-viewer/vue3-full'

createApp(App).use(FileViewer).mount('#app')
```

```vue
<file-viewer
  url="/files/demo.pdf"
  :options="{ theme: 'light', toolbar: { position: 'bottom-right' } }"
/>
```

## Vite 免配置装配

Vite 项目可以额外安装 `@file-viewer/vite-plugin`。插件会自动发现已安装的 `@file-viewer/preset-*` 并注入 renderer，业务代码可以省去手动 import preset。注意：只安装插件包不会让 Vite 自动运行，仍需要在 `vite.config.ts` 注册一次：

```bash
pnpm add -D @file-viewer/vite-plugin
```

```ts
import { defineConfig } from 'vite'
import { fileViewerRenderers } from '@file-viewer/vite-plugin'

export default defineConfig({
  plugins: [
    fileViewerRenderers({
      copyAssets: true
    })
  ]
})
```

标准包需要完整 Demo 能力时，可以把已安装 preset 换成 `preset-all`，Vite 配置保持不变：

```bash
pnpm add @file-viewer/vue3 @file-viewer/preset-all
```

如果安装的是 `@file-viewer/vue3-full`，同一配置会直接识别 Full 包，并在 dev/build 自动发布完整同版本资产；Full 已内置 `preset-all`，不要再安装或传入 preset。Vue CLI、Webpack、Rspack、Rollup 等非 Vite 项目运行随 Full 包安装的同版本 CLI：

```bash
npx --no-install file-viewer-copy-assets ./public/file-viewer
```

需要同时扫描源码 hint 时使用 `preset:'auto'` 或 `autoPresets:true`，这样插件会继续保留“根据已安装 preset 自动激活能力”，再额外合并源码中声明的格式。

## 全局注册

包默认导出的是一个 Vue 插件，推荐在 `main.ts` 中全局注册:

```ts
import { createApp } from 'vue'
import App from './App.vue'
import FileViewer from '@file-viewer/vue3'

createApp(App).use(FileViewer).mount('#app')
```

Vue3 入口会自动把样式带进来，所以这里只需要正常 `use(FileViewer)`。

## 页面中使用

### 通过 URL 预览

```vue
<script setup lang="ts">
import { ref } from 'vue'

const url = ref('https://example.com/demo.pdf')
</script>

<template>
  <div class="viewer-shell">
    <file-viewer :url="url" />
  </div>
</template>

<style scoped>
.viewer-shell {
  height: 100vh;
}
</style>
```

### 通过上传文件预览

```vue
<script setup lang="ts">
import { ref } from 'vue'

const file = ref<File | undefined>()

function onChange(event: Event) {
  const input = event.target as HTMLInputElement
  const value = input.files?.item(0)
  if (value) file.value = value
}
</script>

<template>
  <div class="page">
    <input type="file" @change="onChange" />
    <div class="viewer-shell">
      <file-viewer :file="file" />
    </div>
  </div>
</template>

<style scoped>
.page {
  height: 100vh;
}

.viewer-shell {
  height: calc(100vh - 40px);
}
</style>
```

### 放在弹窗或条件渲染中

Vue3 组件可以直接放进 Element Plus `el-dialog`、抽屉、路由页签或 `v-if` 条件块。推荐让外层弹窗在关闭时真正销毁组件，例如 Element Plus 使用 `destroy-on-close`：

```vue
<script setup lang="ts">
import { ref } from 'vue'
import officePreset from '@file-viewer/preset-office'

const visible = ref(false)
const url = ref('/files/contract.pdf')
const options = {
  preset: officePreset,
  rendererMode: 'replace',
  theme: 'light',
  toolbar: { position: 'bottom-right' }
}
</script>

<template>
  <el-dialog v-model="visible" destroy-on-close width="80vw">
    <div class="dialog-viewer-shell">
      <file-viewer
        :url="url"
        :options="options"
        @unload-complete="event => console.log(event.reason)"
      />
    </div>
  </el-dialog>
</template>

<style scoped>
.dialog-viewer-shell {
  height: 70vh;
  min-height: 0;
}
</style>
```

组件在 Vue 卸载时会自动取消仍在进行的加载请求、销毁当前 renderer session、清空预览内容、停止缩放和视图状态监听，并触发 `unload-complete`，`reason` 为 `component-unmount`。业务侧不需要手动清空 DOM，也不需要在 `el-dialog` 外再保存内部容器引用。

如果弹窗只用 `v-show` 或没有开启 `destroy-on-close`，组件实例会继续保留，关闭后不会释放当前文档；这适合保留阅读进度。若业务确实要在保留组件实例的同时主动释放资源，可以通过模板 `ref` 调用 `viewerRef.value?.destroy()`，再通过重新创建组件或重新传入文件恢复预览。

## 参数行为

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `url` | `string` | 组件内部会使用 `axios` 拉取文件，再交给对应渲染器解析 |
| `file` | `File` | 推荐直接传入带正确扩展名的 `File`，适合本地上传预览或业务侧已完成鉴权下载的场景 |
| `options` | `FileViewerOptions` | 可选运行配置，支持主题、工具栏、水印、压缩包 Worker、缓存和体积上限 |

当 `file` 和 `url` 同时存在时，组件会优先渲染 `file`。如果后续 `file` 被清空，组件会回退到 `url` 继续加载。

如果你的业务侧拿到的是 `Blob` 或 `ArrayBuffer`，推荐先包装成带扩展名的 `File` 再传入，例如:

```ts
file.value = new File([blob], 'contract.pdf', { type: blob.type })
```

### 配置水印、导出和压缩包

```vue
<file-viewer
  :url="url"
  :options="{
    theme: 'light',
    toolbar: { position: 'bottom-right', download: true, print: true, exportHtml: true },
    watermark: { text: '内部预览', opacity: 0.14 },
    archive: {
      cache: true,
      workerTimeoutMs: 30000
    }
  }"
/>
```

`toolbar.print` / `toolbar.zoom` 表示业务允许显示打印和缩放按钮，最终按钮还会结合当前文件类型、渲染完成状态、导出适配器和缩放 provider 动态显隐。`toolbar.position` 支持 `auto`、`top`、`top-center`、`bottom-right`，默认 `auto`，PDF 会自动悬浮到右下角以避开自身页码、缩放和目录导航栏；需要顶部水平居中时传 `top-center`。Word / PDF 会输出完整页面；表格、压缩包、邮件、EPUB、音视频、3D / 模型等不适合直接打印的链路会自动隐藏打印按钮，Excel 等虚拟表格不会被外层 CSS 强行缩放。

## 常见接入建议

### 给容器一个明确高度

预览器默认会填满父容器，所以父容器必须是有高度的。最常见的写法是 `100vh`，或者在后台页面里使用 Flex 布局撑开:

```vue
<template>
  <div class="page">
    <header class="toolbar">工具栏</header>
    <main class="content">
      <file-viewer :url="url" />
    </main>
  </div>
</template>

<style scoped>
.page {
  height: 100vh;
  display: flex;
  flex-direction: column;
}

.content {
  flex: 1;
  min-height: 0;
}
</style>
```

### URL 方案要注意 CORS

如果你使用 `url` 参数，本质上是在浏览器里请求目标文件。只要文件地址不可直接访问，或者服务端没有返回正确的跨域头，预览就会失败。这种场景建议由业务侧先完成鉴权下载，再切换到 `file` 参数。

### 局部注册也可以

如果你不想全局 `use()`，也可以从包中按需导出组件:

```ts
import { FileViewer } from '@file-viewer/vue3'
```

## uni-app Android 内嵌 PDF 和 DOCX

App 端用 [`<web-view>`](https://uniapp.dcloud.net.cn/component/web-view.html) 打开自己部署的 HTTPS 预览页。把 Vue 组件和 Vite 插件放在这个 H5 工程里。App 的逻辑层没有组件需要的 DOM，`uni.openDocument` 打开的外部阅读器也拿不到页内滚动事件。

```vue
<template>
  <!-- #ifdef APP-PLUS -->
  <web-view src="https://example.org/preview/" />
  <!-- #endif -->
</template>
```

把上面的地址换成你的预览页。同一份源码编译多个平台时，组件、样式和 `virtual:file-viewer-renderers` 的导入也要放在 `#ifdef H5` 里。只给 Vite 插件加平台判断会让 App 构建找不到虚拟模块。3.1.2 没有 `render-status`，使用下面的示例前请同步升级相关包。

只看 PDF 和 DOCX 时，安装 `@file-viewer/vue3`、`@file-viewer/renderer-pdf` 和 `@file-viewer/renderer-word`。在 H5 工程注册 `fileViewerRenderers({ formats: ['pdf', 'docx'], copyAssets: true })`，连同 Worker 和 WASM 资源一起部署，给文件请求配置同源访问或 CORS。

以下示例适用于 3.4.0 及以上版本。在宿主页用 `:key="resourceId"` 挂载这个组件，切换教材时重新创建。组件在[渲染就绪](/zh/guide/render-status)后监听阅读区，用户滑到底部时发出一次 `reached-end`。

```vue
<script setup>
import { nextTick, onBeforeUnmount, ref } from 'vue'
import { FileViewer } from '@file-viewer/vue3'
import '@file-viewer/vue3/dist/file-viewer3.css'

const props = defineProps(['url', 'filename'])
const emit = defineEmits(['reached-end'])
const viewer = ref()
let owner, el, timer, armed = false, sent = false

function arm() { armed = true }
function atEnd() {
  return el?.isConnected && el.scrollTop > 0 &&
    el.scrollHeight - el.clientHeight - el.scrollTop <= 2
}
function check() {
  clearTimeout(timer)
  if (!armed || sent || !atEnd()) return
  timer = setTimeout(() => {
    if (sent || !atEnd()) return
    sent = true
    emit('reached-end')
  }, 180)
}
function detach() {
  clearTimeout(timer)
  el?.removeEventListener('scroll', check)
  el = owner = undefined
  armed = false
}
async function status(s) {
  if (s.scope !== 'document') return
  detach()
  if (s.state !== 'ready' || sent) return
  owner = s.loadId
  await nextTick()
  if (owner !== s.loadId) return
  el = viewer.value?.getScrollContainer()
  el?.addEventListener('scroll', check, { passive: true })
}
onBeforeUnmount(detach)
</script>

<template>
  <main style="height:100vh;overflow:hidden"
    @touchstart.passive="arm" @wheel.passive="arm" @keydown="arm">
    <FileViewer ref="viewer" :url="props.url" :filename="props.filename"
      @render-status="status" />
  </main>
</template>
```

滚到底只表示到达末尾。内容不满一屏时，给用户一个手动确认按钮。需要实时记录进度时，由 H5 页向业务后端提交资源 ID，服务端按用户和资源去重。使用 DCloud 的本地 JS SDK 时，等 `UniAppJSBridgeReady` 后再调用 `uni.postMessage({ data: { type: 'reached-end', resourceId } })`。普通 App 页的 [`@message`](https://uniapp.dcloud.net.cn/component/web-view.html) 可能延迟到返回或销毁时才送达，消息在 `event.detail.data` 数组里。

## Vue2 项目怎么选

Vue2.7 项目请使用 `@file-viewer/vue2.7`，Vue2.6 项目请使用 `@file-viewer/vue2.6`。历史包名 `@flyfish-group/file-viewer` 仍对应 Vue2.7 线。详细步骤见 [Vue2 集成](/zh/guide/quickstart-vue2)。

## 更适合平台化的方案

如果你正在做的是统一附件中心或多个系统共用预览能力，建议先统一到 core + 标准组件包的包线管理: Vanilla JS / Pure Web、Vue、React、jQuery、Svelte 使用同一套 options、事件和文件输入语义，业务侧只需要按技术栈选择对应标准组件包。完整矩阵见 [生态组件总览](/zh/guide/ecosystem)。

## 下一步建议

- 需要更高的 Office 还原度: 了解[商业版自研 Office 引擎与商业授权](https://office.flyfish.dev/?from=docs-quickstart)
