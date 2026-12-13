# 异步渲染状态

查看器挂载后，第一页、第一帧或其他可用内容可能还在准备。渲染器可以报告首次可用的时机，也可以在内容出现之后把 Worker、WASM 等后续错误通知宿主。

`ready` 表示已有可用内容。其余页面和后台任务可能仍在处理，预览的还原度也需要另行确认。

PDF 在页面首次绘制完成时报告 `ready`。工具栏挂载、Worker 启动和缩放引起的 CSS 更新都不会提前触发这个状态。打开失败时会报告 `error`。

## 监听当前文档

框架组件和原生查看器都可以通过 `options.onRenderStatus` 接收状态。

```ts
import type { FileViewerOptions } from '@file-viewer/core'

const options: FileViewerOptions = {
  onRenderStatus(status) {
    if (status.scope === 'embedded') {
      updateAttachmentStatus(status.loadId, status)
      return
    }

    updateDocumentStatus({
      loading: status.state === 'loading',
      ready: status.state === 'ready',
      error: status.state === 'error' ? status.error : null,
      rendererId: status.rendererId
    })
  }
}
```

`createViewer` 和 `mountViewer` 也会通过 `onEvent` 发出 `{ type: 'render-status', payload: status }`。Vue 3 组件及其 Shadow DOM 包装器可用 `@render-status` 接收同一份数据。选择一个入口即可，同时订阅会收到两次通知。

`createViewer(...).getRenderStatus()` 返回当前根文档的状态。根文档关闭或退出当前加载后返回 `null`。`mountViewer(...).getState().renderStatus` 提供同样的快照，控制器也会同步现有的 `loading`、`ready` 和 `error` 字段。嵌入文档有自己的通知，根文档状态不会随子文档更新。

## 读取 Word 文档属性

预览 DOCX、DOCM、DOTX 或 DOTM 时，设置 `options.onDocumentProperties` 就能拿到文档属性，不用再解压一次。文件、地址、二进制数据和压缩包内的文档都支持。每次回调都会收到一个新对象，字段值均为字符串。缺少的字段会省略，两份属性文件都无法读取时会收到空对象。

```ts
import type { FileViewerOptions } from '@file-viewer/core'

const options: FileViewerOptions = {
  onDocumentProperties(properties, source) {
    const { title, creator, Pages, Words } = properties
    console.log(source.parentFilename, source.filename, title, creator, Pages, Words)
  }
}
```

文档属性包括 `title`、`subject`、`creator`、`lastModifiedBy`、`created` 和 `modified`。应用属性包括 `Application`、`Company`、`Pages` 和 `Words`。页数和字数来自上次保存时的统计，可能与当前排版有差异。

## 状态字段

| 字段 | 含义 |
| --- | --- |
| `loadId` | 本次加载的标识。重载、替换文档、另一个查看器以及嵌入文档都会取得独立标识。 |
| `rendererId` | 发出这条通知的已安装渲染器。 |
| `filename` | 解析后的文档显示名称。 |
| `scope` | 根文档为 `document`，嵌入文档为 `embedded`。 |
| `rootLoadId` | 最外层文档的加载标识。 |
| `parentLoadId` | 直接父文档的加载标识。根文档没有此字段。 |
| `state` | `loading`、`ready` 或 `error`。 |
| `mounted` | 渲染器是否已返回初始会话。此时 `state` 仍可能是 `loading`。 |
| `readiness` | 就绪时的信号来源。`renderer` 表示渲染器主动报告，`load-complete` 表示按挂载完成推定。 |
| `error` | `state` 为 `error` 时渲染器报告的原始错误。 |

状态快照和标识字段均为只读。`loadId` 用于比较是否属于同一次加载，无需解析它的内容。

## 从渲染器报告状态

`RendererDefinition.load` 从 `context.renderStatus` 取得报告器。`FileRenderHandler` 从第四个参数 `FileRenderContext.renderStatus` 取得同样的报告器。这两个入口中的报告器均为可选项，以兼容旧版宿主。

异步引擎在初始加载返回前调用 `deferReady()`，首个可用内容出现时调用 `ready()`，遇到终止本次加载的错误时调用 `error(error)`。

```ts
import type { RendererDefinition } from '@file-viewer/core'

export const delayedTextRenderer: RendererDefinition = {
  id: 'delayed-text',
  label: 'Delayed text',
  category: 'document',
  extensions: ['txt'],
  async load({ source, surface, renderStatus, signal }) {
    renderStatus?.deferReady()

    const timer = setTimeout(() => {
      if (signal?.aborted || (renderStatus && !renderStatus.isCurrent())) return
      try {
        surface.container.textContent = new TextDecoder().decode(source.buffer)
        renderStatus?.ready()
      } catch (error) {
        renderStatus?.error(error)
      }
    }, 0)

    return {
      destroy() {
        clearTimeout(timer)
      }
    }
  }
}
```

使用 Worker 的引擎可在消息和错误回调中使用本次加载的报告器。引擎仍需响应取消信号、释放资源，并在更新 DOM 前检查本次加载是否有效。

初始加载返回前也可以调用 `ready()`，挂载完成后会保留这个状态。`error()` 会结束本次加载的状态更新，后续调用 `ready()` 或重复报告错误都不会覆盖原错误。重试会创建一次新加载。

## 替换、关闭与嵌入预览

文档被替换、关闭、取消或销毁会话后，原报告器失效。延迟到达的 `ready()` 和 `error()` 不再通知宿主。引擎可以通过 `isCurrent()` 在更新前检查归属。

标准的 `renderNestedBuffer` 为每个嵌入预览创建独立标识，继续嵌套时保留直接父级和根文档的标识。关闭根文档时，后代的报告器一并失效。单独关闭一个嵌入预览只影响该预览及其子项。

## 与现有加载事件配合

`load-start`、`load-complete` 及 `load()` 继续按现有挂载流程运行。需要等待实际内容时，监听 `state: 'ready'`。

旧渲染器没有调用 `deferReady()` 时，返回初始会话会产生 `readiness: 'load-complete'` 的就绪状态。渲染器若在会话返回后继续解析，应在返回前调用 `deferReady()`，再显式报告就绪或错误。挂载后调用 `deferReady()` 无法撤回已发出的兼容就绪状态。
