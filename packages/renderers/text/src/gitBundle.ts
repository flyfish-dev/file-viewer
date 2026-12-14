import {
  createFileViewerTranslator,
  createFileViewerI18nBindings,
  createFileViewerZoomChangeEmitter as createZoomChangeEmitter,
  registerFileViewerZoomProvider,
  unregisterFileViewerZoomProvider,
  type FileRenderContext,
  type FileViewerRenderedInstance,
  type FileViewerZoomState
} from '@file-viewer/core'
import {
  readGitPack,
  toHex,
  type BundleHeader,
  type PackObject,
  type PackObjectKind
} from './gitPack.js'

type FileViewerTranslator = ReturnType<typeof createFileViewerTranslator>

interface CommitInfo {
  oid: string
  tree?: string
  parents: string[]
  author?: string
  committer?: string
  message: string
  refs: string[]
}

interface FileEntry {
  path: string
  oid: string
  blob: Uint8Array
}

type BundleModel = Awaited<ReturnType<typeof parseBundleModel>>

const textDecoder = new TextDecoder()

const bundleStyle = `
.git-bundle-viewer{display:grid;height:100%;min-height:420px;grid-template-rows:auto minmax(0,1fr);--bundle-bg:#f6f8fa;--bundle-surface:#fff;--bundle-border:rgba(31,35,40,.12);--bundle-text:#24292f;--bundle-muted:#57606a;--bundle-accent:#0f766e;--bundle-code:#0d1117;--bundle-code-text:#e6edf3;--bundle-font-size:13px;background:var(--bundle-bg);color:var(--bundle-text);box-sizing:border-box}
.git-bundle-toolbar{position:sticky;top:0;z-index:2;display:flex;min-height:46px;align-items:center;justify-content:space-between;gap:12px;padding:8px 16px;border-bottom:1px solid var(--bundle-border);background:rgba(255,255,255,.92);backdrop-filter:blur(12px);box-sizing:border-box}
.git-bundle-toolbar span,.git-bundle-toolbar strong{color:var(--bundle-muted);font-size:12px;font-weight:800;letter-spacing:0}
.git-bundle-layout{display:grid;min-height:0;grid-template-columns:minmax(260px,340px) minmax(260px,360px) minmax(0,1fr);gap:12px;padding:12px;box-sizing:border-box}
.git-bundle-panel{min-height:0;overflow:auto;border:1px solid var(--bundle-border);border-radius:8px;background:var(--bundle-surface)}
.git-bundle-panel h3{position:sticky;top:0;z-index:1;margin:0;padding:11px 12px;border-bottom:1px solid var(--bundle-border);background:var(--bundle-surface);font-size:13px}
.git-bundle-list{margin:0;padding:8px;list-style:none}
.git-bundle-list button{display:block;width:100%;margin:0 0 6px;padding:9px 10px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--bundle-text);font:inherit;font-size:var(--bundle-font-size);text-align:left;cursor:pointer}
.git-bundle-list button:hover,.git-bundle-list button.active{border-color:rgba(15,118,110,.28);background:rgba(15,118,110,.08)}
.git-bundle-list small{display:block;margin-top:4px;color:var(--bundle-muted);font-size:.86em;line-height:1.35}
.git-bundle-meta{display:grid;gap:1px;background:var(--bundle-border)}
.git-bundle-meta div{padding:10px 12px;background:var(--bundle-surface)}
.git-bundle-meta span{display:block;color:var(--bundle-muted);font-size:11px;font-weight:800}
.git-bundle-meta strong{display:block;margin-top:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.git-bundle-tree{padding:10px 12px;font-size:var(--bundle-font-size)}
.git-bundle-tree button{display:block;width:100%;padding:6px 8px;border:0;border-radius:6px;background:transparent;color:var(--bundle-text);font:inherit;text-align:left;cursor:pointer}
.git-bundle-tree button:hover,.git-bundle-tree button.active{background:rgba(15,118,110,.08);color:var(--bundle-accent)}
.git-bundle-file{display:grid;min-height:0;grid-template-rows:auto minmax(0,1fr)}
.git-bundle-file-header{padding:11px 12px;border-bottom:1px solid var(--bundle-border);font-size:12px;font-weight:800;color:var(--bundle-muted)}
.git-bundle-code{margin:0;overflow:auto;padding:16px 18px;background:var(--bundle-code);color:var(--bundle-code-text);font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,'Liberation Mono',monospace;font-size:var(--bundle-font-size);line-height:1.65;white-space:pre}
.git-bundle-notice{margin:8px;padding:10px 12px;border:1px solid rgba(245,158,11,.35);border-radius:8px;background:rgba(245,158,11,.12);color:#92400e;font-size:12px;line-height:1.55}
[data-viewer-theme='dark'] .git-bundle-viewer{--bundle-bg:#0d1117;--bundle-surface:#161b22;--bundle-border:rgba(139,148,158,.24);--bundle-text:#e6edf3;--bundle-muted:#8b949e;--bundle-code:#010409;--bundle-code-text:#e6edf3}
[data-viewer-theme='dark'] .git-bundle-toolbar{background:rgba(13,17,23,.92)}
@media (prefers-color-scheme:dark){[data-viewer-theme='system'] .git-bundle-viewer{--bundle-bg:#0d1117;--bundle-surface:#161b22;--bundle-border:rgba(139,148,158,.24);--bundle-text:#e6edf3;--bundle-muted:#8b949e;--bundle-code:#010409;--bundle-code-text:#e6edf3}[data-viewer-theme='system'] .git-bundle-toolbar{background:rgba(13,17,23,.92)}}
@media (max-width:980px){.git-bundle-layout{grid-template-columns:1fr}.git-bundle-panel{min-height:240px}}
`

const createElement = <TagName extends keyof HTMLElementTagNameMap>(
  documentRef: Document,
  tagName: TagName,
  className?: string,
  text?: string
) => {
  const element = documentRef.createElement(tagName)
  if (className) {
    element.className = className
  }
  if (typeof text === 'string') {
    element.textContent = text
  }
  return element
}

const createStyle = (documentRef: Document) => {
  const style = documentRef.createElement('style')
  style.textContent = bundleStyle
  return style
}

const parseCommit = (object: PackObject, refsByOid: Map<string, string[]>): CommitInfo | null => {
  if (object.kind !== 'commit' || !object.oid || !object.content) {
    return null
  }
  const text = textDecoder.decode(object.content)
  const [headers = '', ...messageParts] = text.split(/\n\n/)
  const parents: string[] = []
  let tree: string | undefined
  let author: string | undefined
  let committer: string | undefined

  for (const line of headers.split(/\n/)) {
    if (line.startsWith('tree ')) {
      tree = line.slice(5)
    } else if (line.startsWith('parent ')) {
      parents.push(line.slice(7))
    } else if (line.startsWith('author ')) {
      author = line.slice(7)
    } else if (line.startsWith('committer ')) {
      committer = line.slice(10)
    }
  }

  return {
    oid: object.oid,
    tree,
    parents,
    author,
    committer,
    message: messageParts.join('\n\n').trim() || '(no message)',
    refs: refsByOid.get(object.oid) || []
  }
}

function* parseTree(content: Uint8Array, oidBytes: number) {
  let offset = 0
  while (offset < content.byteLength) {
    const modeEnd = content.indexOf(32, offset)
    if (modeEnd < 0) break
    const nameEnd = content.indexOf(0, modeEnd + 1)
    if (nameEnd < 0 || nameEnd + 1 + oidBytes > content.byteLength) break
    yield {
      name: textDecoder.decode(content.subarray(modeEnd + 1, nameEnd)),
      oid: toHex(content.subarray(nameEnd + 1, nameEnd + 1 + oidBytes))
    }
    offset = nameEnd + 1 + oidBytes
  }
}

const isMostlyText = (bytes: Uint8Array) => {
  const sample = bytes.subarray(0, Math.min(bytes.byteLength, 4096))
  if (!sample.length) {
    return true
  }
  let printable = 0
  for (const byte of sample) {
    if (byte === 9 || byte === 10 || byte === 13 || (byte >= 32 && byte < 127) || byte >= 128) {
      printable += 1
    }
  }
  return printable / sample.length > 0.86
}

const previewBlob = (content: Uint8Array) => {
  if (!isMostlyText(content)) {
    return `[binary blob: ${content.byteLength} bytes]`
  }
  return textDecoder.decode(content.subarray(0, Math.min(content.byteLength, 12000)))
}

function collectFiles(pack: Awaited<ReturnType<typeof readGitPack>>, treeOid?: string) {
  const files: FileEntry[] = []
  let remaining = 2500
  const visit = (id: string, base: string, depth: number) => {
    const tree = pack.byId.get(id)
    if (tree?.kind !== 'tree' || depth > 24) return
    for (const entry of parseTree(tree.content, pack.oidBytes)) {
      if (--remaining < 0) return
      const path = base + entry.name
      const object = pack.byId.get(entry.oid)
      if (object?.kind === 'tree') visit(entry.oid, path + '/', depth + 1)
      if (object?.kind === 'blob') files.push({ path, oid: entry.oid, blob: object.content })
    }
  }
  if (treeOid) visit(treeOid, '', 0)
  return files
}

const parseBundleModel = async (
  buffer: ArrayBuffer,
  t: FileViewerTranslator,
  signal?: AbortSignal
) => {
  const pack = await readGitPack(buffer, t, signal)
  const refsByOid = new Map<string, string[]>()
  for (const { oid, name } of pack.header.refs) {
    if (!refsByOid.has(oid)) refsByOid.set(oid, [])
    refsByOid.get(oid)!.push(name)
  }
  const commits = pack.objects
    .map(object => parseCommit(object, refsByOid))
    .filter((commit): commit is CommitInfo => Boolean(commit))
  const byId = new Map(commits.map(commit => [commit.oid, commit]))
  const selected = pack.header.refs.find(ref => ref.name === 'HEAD' && byId.has(ref.oid))
    || pack.header.refs.find(ref => byId.has(ref.oid))
  const initialCommit = selected ? byId.get(selected.oid) : commits[0]
  return {
    ...pack,
    commits,
    initialCommit,
    files: collectFiles(pack, initialCommit?.tree),
    deltaCount: pack.objects.filter(object => object.deltaKind).length
  }
}

const shortOid = (oid?: string) => oid ? oid.slice(0, 12) : '-'

const commitTitle = (commit: CommitInfo) => commit.message.split(/\r?\n/)[0] || '(no message)'

const clampZoom = (value: number) => {
  return Math.min(2.2, Math.max(0.65, Number(value.toFixed(2))))
}

const renderMeta = (
  documentRef: Document,
  panel: HTMLElement,
  model: BundleModel,
  t: FileViewerTranslator,
  bindings: ReturnType<typeof createFileViewerI18nBindings>
) => {
  const meta = createElement(documentRef, 'div', 'git-bundle-meta')
  const counts = new Map<PackObjectKind, number>()
  model.objects.forEach(object => {
    counts.set(object.kind, (counts.get(object.kind) || 0) + 1)
  })
  const items = [
    ['gitBundle.meta.bundle', model.header.signature],
    ['gitBundle.meta.refs', String(model.header.refs.length)],
    ['gitBundle.meta.commits', String(model.commits.length)],
    ['gitBundle.meta.objects', model.objects.length < model.declaredCount
      ? `${model.objects.length} / ${model.declaredCount}`
      : String(model.objects.length)],
    ['gitBundle.meta.deltas', String(model.deltaCount)],
    ['gitBundle.meta.objectFormat', model.header.objectFormat],
    ['gitBundle.meta.objectTypes', Array.from(counts).map(([kind, count]) => `${kind}:${count}`).join(' · ') || '-']
  ] as const
  items.forEach(([label, value]) => {
    const row = createElement(documentRef, 'div')
    const labelNode = createElement(documentRef, 'span')
    bindings.text(labelNode, () => t(label))
    row.append(labelNode, createElement(documentRef, 'strong', undefined, value))
    meta.appendChild(row)
  })
  panel.appendChild(meta)
  if (model.deltaCount > 0) {
    const notice = createElement(documentRef, 'div', 'git-bundle-notice')
    bindings.text(notice, () => t('gitBundle.notice.delta'))
    panel.appendChild(notice)
  }
}

export default async function renderGitBundle(
  buffer: ArrayBuffer,
  target: HTMLDivElement,
  type = 'bundle',
  context?: FileRenderContext
): Promise<FileViewerRenderedInstance> {
  const documentRef = target.ownerDocument || document
  const t = createFileViewerTranslator(context?.i18n || context?.options)
  const model = await parseBundleModel(buffer, t, context?.signal)
  const bindings = createFileViewerI18nBindings(context?.i18n)
  const label = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string | undefined, value: () => string) => {
    const node = createElement(documentRef, tag, className)
    bindings.text(node, value)
    return node
  }
  let zoom = 1
  const zoomEmitter = createZoomChangeEmitter()

  const root = createElement(documentRef, 'div', 'git-bundle-viewer')
  root.dataset.viewerZoomProvider = 'git-bundle'
  const toolbar = createElement(documentRef, 'div', 'git-bundle-toolbar')
  toolbar.append(
    createElement(documentRef, 'span', undefined, type.toUpperCase()),
    label('strong', undefined, () => t('gitBundle.toolbar.summary', {
      commits: model.commits.length,
      files: model.files.length
    }))
  )

  const layout = createElement(documentRef, 'div', 'git-bundle-layout')
  const historyPanel = createElement(documentRef, 'section', 'git-bundle-panel')
  historyPanel.appendChild(label('h3', undefined, () => t('gitBundle.title.history')))
  renderMeta(documentRef, historyPanel, model, t, bindings)
  const historyList = createElement(documentRef, 'ul', 'git-bundle-list')
  historyPanel.appendChild(historyList)

  const treePanel = createElement(documentRef, 'section', 'git-bundle-panel')
  treePanel.appendChild(label('h3', undefined, () => t('gitBundle.title.fileTree')))
  const tree = createElement(documentRef, 'div', 'git-bundle-tree')
  treePanel.appendChild(tree)

  const filePanel = createElement(documentRef, 'section', 'git-bundle-panel git-bundle-file')
  const fileHeader = label('div', 'git-bundle-file-header', () => t('gitBundle.file.choose'))
  const fileCode = createElement(documentRef, 'pre', 'git-bundle-code', '')
  filePanel.append(fileHeader, fileCode)
  layout.append(historyPanel, treePanel, filePanel)
  root.append(toolbar, layout)
  target.replaceChildren(createStyle(documentRef), root)

  const renderFiles = (files: FileEntry[]) => {
    bindings.release(tree)
    tree.replaceChildren()
    if (!files.length) {
      tree.appendChild(label('div', 'git-bundle-notice', () => t('gitBundle.file.noTree')))
      bindings.text(fileHeader, () => t('gitBundle.file.none'))
      fileCode.textContent = ''
      return
    }
    files.forEach((file, index) => {
      const button = createElement(documentRef, 'button')
      button.type = 'button'
      t.bind(button, node => { node.textContent = `${file.path} · ${t.formatBytes(file.blob.byteLength)}` })
      button.addEventListener('click', () => {
        tree.querySelectorAll('button').forEach(item => item.classList.remove('active'))
        button.classList.add('active')
        bindings.release(fileHeader)
        fileHeader.textContent = `${file.path} · ${shortOid(file.oid)}`
        fileCode.textContent = previewBlob(file.blob)
      })
      tree.appendChild(button)
      if (index === 0) {
        button.click()
      }
    })
  }

  model.commits.forEach(commit => {
    const button = createElement(documentRef, 'button')
    button.type = 'button'
    button.innerHTML = ''
    button.append(
      documentRef.createTextNode(commit.refs[0] || commitTitle(commit)),
      createElement(documentRef, 'small', undefined, `${shortOid(commit.oid)} · ${commitTitle(commit)}`)
    )
    button.addEventListener('click', () => {
      historyList.querySelectorAll('button').forEach(item => item.classList.remove('active'))
      button.classList.add('active')
      renderFiles(commit === model.initialCommit ? model.files : collectFiles(model, commit.tree))
    })
    historyList.appendChild(button)
    if (commit === model.initialCommit) {
      button.click()
    }
  })

  if (!model.commits.length) {
    historyList.appendChild(label('li', 'git-bundle-notice', () => t('gitBundle.history.empty')))
    renderFiles(model.files)
  }

  const getZoomState = (): FileViewerZoomState => ({
    scale: zoom,
    label: `${Math.round(zoom * 100)}%`,
    canZoomIn: zoom < 2.2,
    canZoomOut: zoom > 0.65,
    canReset: zoom !== 1,
    minScale: 0.65,
    maxScale: 2.2
  })

  const setZoom = (scale: number) => {
    zoom = clampZoom(scale)
    root.style.setProperty('--bundle-font-size', `${13 * zoom}px`)
    zoomEmitter.emit()
    return getZoomState()
  }
  setZoom(1)

  registerFileViewerZoomProvider(root, {
    zoomIn: () => setZoom(zoom + 0.1),
    zoomOut: () => setZoom(zoom - 0.1),
    resetZoom: () => setZoom(1),
    setZoom,
    getState: getZoomState,
    subscribe: zoomEmitter.subscribe
  })

  return {
    $el: root,
    unmount() {
      bindings.destroy()
      unregisterFileViewerZoomProvider(root)
      target.replaceChildren()
    }
  }
}
