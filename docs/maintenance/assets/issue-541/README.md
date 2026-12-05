# Static HTML inline SVG regression evidence

This synthetic fixture is defined in
`packages/renderers/text/test/issue-541-html-svg.browser.mjs`; it contains no
customer document or private sample. The screenshot and JSON were captured on
2026-12-06 from source commit `eb20012e3c9a5f028ae054d14de07ef156b1d432`
(tree `3154c540796a1568e2a5c03b01a23aa9e98ff3a0`) using the repository's
Playwright Chromium 159.0.8154.6 at a 600 × 500 viewport.

Run `pnpm test:html-svg:browser` with `HTML_SVG_ARTIFACTS` set to an output
directory to reproduce the evidence. The command passed with all assertions
enabled. Both local `href` and namespaced `xlink:href` references paint their
expected 40-pixel-wide bars. The iframe remains sandboxed, active content is
removed, no external request reaches the network, and there are no page errors.
The attempted external CSS image is rejected by CSP, as recorded in
`result.json`.

![Inline SVG chart rendered in the static HTML preview](html-inline-svg.png)

This is a visual record of issue #541 only. The renderer selection, filename,
readiness, strict type, and spreadsheet fixes have their own automated coverage;
this image does not stand in for those checks or the release gates.
