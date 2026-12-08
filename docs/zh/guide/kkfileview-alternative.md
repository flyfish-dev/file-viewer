---
description: "kkFileView 有没有替代方案？对比服务端转码和纯前端文件预览的部署、隐私、格式和还原度差异，说明什么时候用 kkFileView，什么时候用不需要后端的 File Viewer，以及怎么组合。"
---

# kkFileView 替代方案与选型：服务端转码还是纯前端预览

**一句话结论：** 如果你只是要在业务系统里"点开附件就能看"，又不想部署和维护转换服务，可以用纯前端的 File Viewer。如果你需要把所有文件统一转成 PDF 或图片、做归档固化、OCR 或批量转换，服务端转码方案（kkFileView、OnlyOffice、WPS 开放平台等）仍然更合适。两者不是二选一，可以组合。

本页对 File Viewer 自己的边界写得和优点一样清楚。kkFileView 的信息来自它官方的 README 和文档。

## 两种架构的差异

| 维度 | kkFileView（服务端转码） | File Viewer（纯前端） |
| --- | --- | --- |
| 怎么工作 | 独立部署一个预览服务，业务系统带上文件 URL 调用它的 `onlinePreview` 接口 | 在业务页面里直接嵌入前端组件，浏览器解析并渲染文件 |
| 要部署什么 | Spring Boot 服务；Office 转换依赖 OpenOffice / LibreOffice；Redis 为可选项 | 不需要转换服务，把组件和自己的静态资源一起发布 |
| 文件去哪了 | 文件由预览服务拉取并转换 | 文件由用户浏览器直接读取，不经过转换服务 |
| 内网 / 离线 | 部署在内网即可 | Worker、WASM、字体可全部自托管，运行时不默认访问公网 |
| 格式覆盖 | 官方文档列出 Office、WPS、PDF/OFD、图片、音视频、压缩包、CAD、3D 等 | 275 个已注册扩展名（225 个稳定、50 个实验），按 47 条链路按需加载 |
| 复杂 Office 的还原度 | 取决于转换引擎，通常可统一输出 PDF / 图片 | 复杂版式不承诺逐像素一致 |
| 权限、水印固化、审计 | 适合在服务端集中做 | 前端能做基础水印和按钮权限，强安全控制仍应放在业务后端 |
| 前端接入方式 | 打开 / iframe 嵌入预览服务页面 | Vue、React、Web Component、Svelte、jQuery 原生组件 |

## 什么时候优先选 File Viewer

- 文件不适合传到第三方或额外的转换服务。
- 项目在内网、私有化、离线或严格 CSP 环境里运行，不想再维护一套转换服务。
- 前端团队希望在自己的页面里直接嵌入组件，而不是跳转或嵌 iframe。
- 业务目标是"预览、初筛、搜索、打印、导出、下载"，而不是编辑。
- 想用同一个组件覆盖 Office、PDF / OFD、图纸、压缩包、邮件、图片、音视频和代码。

## 什么时候服务端转码更合适

- 需要长期归档，且必须把所有文件统一固化为 PDF 或图片。
- 文件体积很大，浏览器内存或移动端性能成为主要瓶颈。
- 需要极高还原度、批量转换、OCR、水印固化、合规留痕或异步审核队列。
- 团队已经有稳定的 LibreOffice / OnlyOffice / 商业转换服务，运维成本可以接受。

## 推荐组合

很多生产系统可以这样搭配：

- 默认用 File Viewer 在浏览器里即时预览，减少排队和后端转换压力。
- 对少数归档、合同、审计或强一致场景，再触发服务端转 PDF。
- 内网部署时，把 Worker、WASM、字体等资源随业务静态资源一起自托管。

更完整的对比见 [方案对比](/zh/guide/compare)。

## 迁移思路：从 kkFileView 的 URL 预览改成嵌入组件

kkFileView 典型接入是拼一个预览地址再打开：

```js
window.open('http://预览服务:8012/onlinePreview?url=' + encodeURIComponent(Base64.encode(fileUrl)))
```

换成 File Viewer 后，不再需要预览服务地址和 Base64 编码，直接把文件交给页面里的组件：

```vue
<file-viewer :url="fileUrl" :options="options" />
```

下载流地址没有后缀时，kkFileView 用 `fullfilename` 参数补文件名；File Viewer 的做法是先在业务侧取回 `Blob`，再连同文件名一起传入：

```ts
file.value = new File([blob], 'test.docx', { type: blob.type })
```

## 常见问题

### kkFileView 有没有更轻量的替代方案？

如果你的需求是"在业务页面里预览常见附件"，纯前端组件不需要部署转换服务，是更轻的选择。它不能替代 kkFileView 的所有场景，见上面的"什么时候服务端转码更合适"。

### 有没有不用后端、不需要 LibreOffice 的文件预览方案？

File Viewer 的内置渲染器在浏览器里解析文件，不依赖转换后端，也不需要 LibreOffice 或 OpenOffice。

### OnlyOffice 只用来预览太重了，有什么替代？

如果只是预览而不是在线编辑，可以只用 File Viewer 这样的只读预览组件；需要协同编辑时仍应使用 OnlyOffice 这类编辑器。

### 纯前端预览和服务端转 PDF 预览怎么选？

看你更在意什么：部署轻、文件不出浏览器，选前端；统一输出、归档固化、极高还原度，选服务端。也可以像上面那样组合。

### 它能完全替代 kkFileView 吗？

不能一概而论。请用你自己的真实文件在 [在线演示](https://demo.file-viewer.app) 验证效果，再决定。
