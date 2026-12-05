# 为单个文档选择渲染器

已安装的多个渲染器可以支持同一种文件。宿主通过定义的 `id` 选择本次使用的引擎，不需要修改扩展名的默认归属，也不会影响其他已打开的查看器。

## 注册备选引擎

默认定义照常声明 `extensions`。备选定义增加 `selectionOnly: true`，保留自己支持的扩展名和 `filenamePatterns`；它只参与显式选择，不抢占默认路由。已有的 `enhancesExtensions` 在这种模式下也只表示可选择的格式，不会转移默认引擎的扩展名。

```ts
const alternativeDefinition = {
  id: 'inspection-text',
  label: 'Inspection text',
  category: 'document' as const,
  extensions: ['txt'],
  selectionOnly: true,
  load: yourInstalledTextLoader
}
```

使用常规插件或 preset 安装这个定义。重型引擎应在 `load` 或 handler 中按需导入，选择过程本身不会初始化未使用的引擎，也不需要远程服务。完整可运行示例见 [英文 API 指南](/guide/renderer-selection)。

## 单次加载与组件 options

命令式 API 的第二个参数只影响这一次加载：

```ts
await viewer.load(source, { rendererId: 'inspection-text' })
console.log(viewer.getRenderer()?.id) // inspection-text
await viewer.load(source) // 恢复默认路由
```

React、Vue 等组件可以在常规 `options` 中提供同步回调：

```ts
import type { FileViewerOptions } from '@file-viewer/core'

const options: FileViewerOptions = {
  selectRenderer({ source, availableRendererIds }) {
    if (source.filename === 'report.txt' && availableRendererIds.includes('inspection-text')) {
      return 'inspection-text'
    }
    return undefined
  },
  onRendererSelected({ source, rendererId, parent }) {
    console.log(source.filename, rendererId, parent?.source.filename)
  }
}
```

`load` 的 `rendererId` 优先于回调。未指定或回调返回 `undefined` 时，继续使用原有默认路由。选择的是 renderer **定义 ID**，不是 npm 包名或外围插件 ID。

| 信息                   | 含义                                                |
| ---------------------- | --------------------------------------------------- |
| `source`               | 当前文档的规范化文件名、类型与来源。                |
| `defaultRendererId`    | 不显式选择时使用的默认定义。                        |
| `availableRendererIds` | 当前查看器中已安装 loader、且兼容该文档的定义 ID。  |
| `parent`               | 嵌入文档的直接外层来源与渲染器，根文档没有此字段。  |
| `requestedRendererId`  | 选择通知中宿主明确指定的 ID；默认路由时没有此字段。 |

`onRendererSelected` 在选择成功后、引擎加载前调用。它报告路由结果，不代表文档已经渲染完成。`viewer.getRenderer()` 查询当前根文档的选择；`viewer.getRenderer('txt')` 查询默认扩展名路由。

## 压缩包内的文档

外层容器继续使用其自身渲染器，回调对解出的每个文档单独执行：

```ts
const options: FileViewerOptions = {
  selectRenderer({ source, parent }) {
    return parent?.rendererId === 'archive' && source.extension === 'txt'
      ? 'inspection-text'
      : undefined
  }
}
```

这里需要同时安装 archive、默认文本和备选文本插件。打开 ZIP 后，根查看器的 `getRenderer()` 仍返回 `archive`；点击文本条目时，选择通知会报告该条目的文件名、`inspection-text` 和父 ZIP 信息。根文档的单次 `rendererId` 不会强加给内部文件。

## 失败处理

显式选择不存在、没有 loader 或不兼容的定义时，不会静默调用默认引擎。命令式 `load` 拒绝并返回 `FileViewerRendererSelectionError`；组件与容器内预览沿用现有错误呈现，`onDiagnostic` 同时收到诊断。

| code                              | 原因                                |
| --------------------------------- | ----------------------------------- |
| `renderer-selection-unavailable`  | 当前查看器没有安装该定义或 loader。 |
| `renderer-selection-incompatible` | 定义不支持检测后的扩展名或文件名。  |

选中的引擎自身失败也不会触发隐式切换。需要回退时，由宿主处理错误后发起一次明确的新加载。
