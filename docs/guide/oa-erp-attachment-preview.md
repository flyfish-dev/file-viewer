---
description: "Attachment preview for OA, ERP and ticketing systems: authenticated files, watermarks, download and print permissions, intranet and offline deployment, mobile H5. Browser-only."
---

# OA / ERP attachment preview: authentication, watermark, permissions, offline

**Short answer:** fetch the attachment in your own code with the user's session, pass the `Blob` and its file name to the viewer, control watermark and button permissions through `options`, and self-host runtime assets for intranet deployment. No conversion backend is needed.

## Authenticated files

```tsx
import { useEffect, useState } from 'react'
import FileViewer, { type FileRef } from '@file-viewer/react'

export function PrivatePreview() {
  const [file, setFile] = useState<FileRef>()

  useEffect(() => {
    fetch('/api/files/contract', { credentials: 'include' })
      .then(response => response.blob())
      .then(setFile)
  }, [])

  return (
    <div style={{ height: '100vh' }}>
      <FileViewer file={file} name="contract.pdf" />
    </div>
  )
}
```

## Watermark and permissions

```ts
const options = {
  watermark: { text: 'Internal preview', opacity: 0.14 },
  toolbar: { position: 'bottom-right', permissions: { print: canPrint } },
  async beforeOperation(context) {
    if (context.operation === 'print') return await checkCanPrint(context.filename)
    return true
  }
}
```

A `false` permission blocks both the built-in button and external API calls. A watermark or a hidden button cannot stop someone who has the file URL. Check access on the server before returning the attachment.

## Intranet and offline

Runtime assets (Worker, WASM, fonts, vendor files) can be self-hosted. In Vite use `copyAssets: true`; otherwise run `npx --no-install file-viewer-copy-assets ./public/file-viewer`.

## Limits

Read-only preview. Strict-fidelity contracts or official documents should be verified with real files and may need server-side PDF conversion. See [kkFileView alternative](/guide/kkfileview-alternative).
