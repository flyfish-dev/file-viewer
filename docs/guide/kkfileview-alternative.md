---
description: "kkFileView alternative: server-side conversion versus browser-only file preview. Deployment, privacy, formats and fidelity trade-offs, when to choose each and how to combine them."
---

# kkFileView alternative: server-side conversion or browser-only preview

**Short answer:** if you only need users to open attachments inside a business page and you do not want to run a conversion service, use a browser-only component such as File Viewer. If you need every file converted to PDF or images for archiving, OCR, or batch conversion, a server-side service such as kkFileView, OnlyOffice or a commercial converter is the better fit. They can be combined.

| Dimension | kkFileView (server-side) | File Viewer (browser-only) |
| --- | --- | --- |
| How it works | A separate Spring Boot preview service; business systems call its `onlinePreview` endpoint with a file URL | A front-end component embedded in the page; the browser parses and renders the file |
| What to deploy | The service; Office conversion depends on OpenOffice or LibreOffice; Redis is optional | No conversion service; publish the component and its static assets |
| Where files go | Fetched and converted by the preview service | Read by the user's browser |
| Fidelity of complex Office files | Depends on the conversion engine | Not promised to be pixel-identical |
| Permissions, watermark burn-in, audit | Easier to centralize on the server | Basic watermark and button permissions only; keep real access control in your backend |

Choose File Viewer when files should not go to another service, when you run on an intranet or offline, when you want a native Vue / React / Web Component integration, and when the goal is previewing rather than editing. Choose server-side conversion when you need archiving, very high fidelity, OCR, batch jobs, or you already operate a converter.

See [Comparison](/guide/compare) for the complete discussion.
