import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { syncIssueSample, validateIssueReport, validatePullRequest } from './governance.mjs'

const checklist = `
- [x] I added or updated focused automated coverage, or explained why it is not needed.
- [x] I updated user-facing documentation or release notes when behavior or API changed, or marked them not applicable.
- [x] I verified offline/private-deployment paths when changing Worker, WASM, fonts, vendor assets, or URLs.
- [x] I did not commit secrets, customer files, private samples, generated caches, or unrelated changes.
`

const createPullRequestBody = ({ visible = false, format = false } = {}) => `
## Summary

- Preserve real producer dimensions in the spreadsheet image layer.

## Related issue

Closes #178

## Change classification

- [${visible ? 'x' : ' '}] User-visible UI or rendering change
- [${visible ? ' ' : 'x'}] Non-visual change
- [${format ? 'x' : ' '}] File-format or renderer behavior
- [ ] Public API, package, Worker, WASM, or deployment-path change

## Verification

| Check | Result |
| --- | --- |
| \`pnpm verify:spreadsheet\` | Pass |

## Sample / fixture evidence

${format ? '- test/fixtures/issue-178/office365-image.xlsx' : '- N/A: repository policy change only'}

## Visual evidence

${visible ? '![Rendered workbook](https://github.com/user-attachments/assets/1234-5678)' : '- N/A: no rendered output changes'}

## Risk and compatibility

- Affected packages/formats: spreadsheet renderer.
- Compatibility or migration risk: none expected.
- Rollback: revert this focused commit.

## Checklist
${checklist}
`

test('accepts a sample-backed visual format PR', () => {
  const result = validatePullRequest({
    title: 'fix(spreadsheet): preserve embedded image dimensions',
    body: createPullRequestBody({ visible: true, format: true })
  })
  assert.deepEqual(result.errors, [])
})

test('accepts a non-visual PR with explicit not-applicable evidence', () => {
  const result = validatePullRequest({
    title: 'docs(contributing): define reproduction evidence',
    body: createPullRequestBody()
  })
  assert.deepEqual(result.errors, [])
})

test('rejects visual PRs without a screenshot', () => {
  const body = createPullRequestBody({ visible: true, format: true }).replace(
    '![Rendered workbook](https://github.com/user-attachments/assets/1234-5678)',
    '- After: looks correct'
  )
  const result = validatePullRequest({
    title: 'fix(spreadsheet): preserve embedded image dimensions',
    body
  })
  assert(result.errors.some((error) => error.includes('screenshot')))
})

test('rejects format PRs without a fixture', () => {
  const body = createPullRequestBody({ visible: true, format: true }).replace(
    '- test/fixtures/issue-178/office365-image.xlsx',
    '- N/A: sample omitted'
  )
  const result = validatePullRequest({
    title: 'fix(spreadsheet): preserve embedded image dimensions',
    body
  })
  assert(result.errors.some((error) => error.includes('fixture')))
})

test('rejects non-standard PR titles', () => {
  const result = validatePullRequest({ title: 'Fix bug', body: createPullRequestBody() })
  assert(result.errors.some((error) => error.startsWith('Title must use')))
})

test('rejects untouched verification placeholders', () => {
  const body = createPullRequestBody().replace(
    '| `pnpm verify:spreadsheet` | Pass |',
    '| `pnpm <command>` | <result> |'
  )
  const result = validatePullRequest({
    title: 'docs(contributing): define reproduction evidence',
    body
  })
  assert(result.errors.some((error) => error.startsWith('Verification must list')))
})

test('rejects empty risk placeholders', () => {
  const body = createPullRequestBody().replace(
    `- Affected packages/formats: spreadsheet renderer.
- Compatibility or migration risk: none expected.
- Rollback: revert this focused commit.`,
    `- Affected packages/formats:
- Compatibility or migration risk:
- Rollback:`
  )
  const result = validatePullRequest({
    title: 'docs(contributing): define reproduction evidence',
    body
  })
  assert(result.errors.some((error) => error.startsWith('Risk and compatibility')))
})

test('requires renderer paths to declare format behavior', () => {
  const result = validatePullRequest({
    title: 'refactor(pdf): simplify worker probing',
    body: createPullRequestBody(),
    files: ['packages/renderers/pdf/src/pdf.ts']
  })
  assert(result.errors.some((error) => error.includes('Renderer source/package changes')))
})

test('requires visual component paths to provide visual evidence', () => {
  const result = validatePullRequest({
    title: 'fix(vue3): align toolbar buttons',
    body: createPullRequestBody(),
    files: ['packages/components/vue3/src/toolbar.css']
  })
  assert(result.errors.some((error) => error.includes('UI stylesheet/component changes')))
})

test('accepts a public sample in a bug form', () => {
  const result = validateIssueReport({
    title: '[bug]: pptx table is clipped',
    labels: ['bug'],
    body: `
### Sample sharing method

Public download or minimal reproduction link provided below

### Sample or reproduction artifact

https://github.com/user-attachments/files/12345/sample.pptx
`
  })
  assert.deepEqual(result.errors, [])
})

const inlineIntegrationReport = `
### Affected area
Worker / WASM / fonts / deployed assets
### File type and extension
N/A
### Package names and exact versions
@file-viewer/vite-plugin@3.0.2, @file-viewer/vue3-full@3.0.2
### Sample sharing method
Inline configuration and commands (no file involved)
### Sample or reproduction artifact
none
### Minimal reproduction steps
1. Add \`fileViewerRenderers({ copyAssets: true })\` in vite.config.ts.
2. Run pnpm start from a nested Vite project.
3. The Worker is copied to public/vendor instead of public/file-viewer/vendor.
### Actual behavior
Worker request returns text/html from the SPA fallback.
### Expected behavior
The copied Worker should return JavaScript at its configured URL.
`

test('accepts an actual public fixture when the reporter rephrases the sharing method (#304)', () => {
  const body = `
### Sample sharing method
Public reproduction file linked below, plus a complete small synthetic patch inline.
### Sample or reproduction artifact
https://github.com/flyfish-dev/file-viewer/blob/v3.1.1/apps/viewer-demo/public/example/change.patch
`
  assert.equal(validateIssueReport({ title: '[bug]: patch layout', body }).ok, true)
  assert.equal(
    validateIssueReport({
      title: '[bug]: patch layout',
      body: body.replace(
        'https://github.com/flyfish-dev/file-viewer/blob/v3.1.1/apps/viewer-demo/public/example/change.patch',
        'https://github.com/user-attachments/assets/screenshot-only'
      )
    }).ok,
    false
  )
  assert.equal(
    validateIssueReport({
      title: '[bug]: patch layout',
      body: body.replace(
        'Public reproduction file linked below, plus a complete small synthetic patch inline.',
        'Private sample sent to admin@flyfish.dev'
      )
    }).ok,
    false
  )
})

test('accepts complete inline config reproduction without demanding a document', () => {
  for (const body of [
    inlineIntegrationReport,
    inlineIntegrationReport.replace(
      'Inline configuration and commands (no file involved)',
      'Public or sanitized sample attached to this issue'
    )
  ]) {
    assert.deepEqual(validateIssueReport({ title: '[bug]: asset copy path', body }).errors, [])
  }
})

const issueReproduction = (number) =>
  readFileSync(new URL(`./fixtures/issue-reproductions/${number}.md`, import.meta.url), 'utf8')

for (const number of [534, 539, 541, 542]) {
  test(`accepts the self-contained public reproduction in issue #${number}`, () => {
    const result = validateIssueReport({
      title: '[bug]: complete inline reproduction',
      body: issueReproduction(number)
    })
    assert.deepEqual(result.errors, [])
  })
}

test('inline samples still require source, reproduction steps and observed behavior', () => {
  const spreadsheet = issueReproduction(539)
  const html = issueReproduction(541)
  const filename = issueReproduction(542)
  for (const body of [
    spreadsheet.replace(/```js[\s\S]*?```/, 'See the screenshot.'),
    spreadsheet.replace('node make-samples.cjs', 'open the browser'),
    spreadsheet.replaceAll('writeFile', 'readFile'),
    html.replace(/```html[\s\S]*?```/, 'See the screenshot.'),
    html.replace(
      /### Actual behavior[\s\S]*?### Expected behavior/,
      '### Actual behavior\nnone\n### Expected behavior'
    ),
    filename.replaceAll('1234#ASD.docx', 'the file'),
    filename.replaceAll('任意文件', '这个文件').replace('所有文件', 'docx'),
    filename.replace('@3.3.7', '@latest'),
    html.replace(
      'Inline HTML below (no external file needed)',
      'Private sample sent to admin@flyfish.dev'
    )
  ]) {
    assert.equal(validateIssueReport({ title: '[bug]: incomplete evidence', body }).ok, false)
  }
})

test('inline exception does not admit file fidelity reports or incomplete setup', () => {
  for (const body of [
    inlineIntegrationReport.replace('\nN/A\n', '\npptx\n'),
    inlineIntegrationReport.replace(
      'Worker / WASM / fonts / deployed assets',
      'File rendering or format fidelity'
    ),
    inlineIntegrationReport.replaceAll('@3.0.2', '@latest'),
    inlineIntegrationReport.replace('pnpm start', 'open the browser'),
    inlineIntegrationReport.replace('`fileViewerRenderers({ copyAssets: true })`', 'the plugin')
  ])
    assert.equal(validateIssueReport({ title: '[bug]: asset copy path', body }).ok, false)
})

test('accepts a dated private sample receipt in a bug form', () => {
  const result = validateIssueReport({
    title: '[compatibility]: private WPS workbook',
    labels: ['bug'],
    body: `
### Sample sharing method

Private sample sent to admin@flyfish.dev

### Sample file

Sent to admin@flyfish.dev on 2026-08-24: sanitized-wps.xlsx
`
  })
  assert.deepEqual(result.errors, [])
})

test('rejects a screenshot-only bug report', () => {
  const result = validateIssueReport({
    title: '[bug]: image looks wrong',
    labels: ['bug'],
    body: `
### Sample sharing method

Public or sanitized sample attached to this issue

### Sample or reproduction artifact

See screenshot below.
`
  })
  assert(result.errors.some((error) => error.includes('attachment URL')))
})

test('does not accept a GitHub image attachment as the required bug sample', () => {
  const result = validateIssueReport({
    title: '[bug]: image looks wrong',
    labels: ['bug'],
    body: `
### Sample sharing method

Public or sanitized sample attached to this issue

### Sample or reproduction artifact

https://github.com/user-attachments/assets/1234-5678
`
  })
  assert(result.errors.some((error) => error.includes('attachment URL')))
})

const missingFile = `
### Exact extension and producing application
pptx from PowerPoint
### Sample sharing method
Public or sanitized sample attached to this issue
### Sample file
See the screenshot below.
`

async function triage(overrides = {}, comments = [], action = 'opened') {
  const issue = {
    title: '[Compatibility] Slides fail to open',
    user: { id: 7 },
    state: 'open',
    labels: [{ name: 'bug' }],
    body: missingFile,
    ...overrides
  }
  const writes = []
  const issues = {
    get: async () => ({ data: issue }),
    listComments: () => {},
    createComment: async ({ body }) => writes.push(body.split('\n')[0]),
    addLabels: async ({ labels }) => writes.push('add ' + labels.join(',')),
    removeLabel: async ({ name }) => writes.push('remove ' + name)
  }
  await syncIssueSample({
    github: { rest: { issues }, paginate: async () => comments },
    target: { owner: 'example', repo: 'viewer', issue_number: 1 },
    event: action === 'created' ? 'issue_comment' : 'issues',
    action,
    label: 'status:needs-sample'
  })
  return writes
}

const tagged = [{ name: 'bug' }, { name: 'status:needs-sample' }]
const marker = '<!-- file-viewer-sample-required -->'

test('questions, suggestions and non-file bugs never get a sample request', async () => {
  for (const fields of [
    { title: '[question]: Android WebView integration' },
    { title: '[Question] How do I embed PDF?' },
    { title: 'Feature request: a keyboard shortcut' },
    { title: '[feature]: Add a keyboard shortcut' },
    { title: '[建议] 支持自定义工具栏' },
    { labels: ['bug', 'enhancement'] },
    { labels: [{ name: 'question' }, { name: 'bug' }] },
    { body: '### What are you trying to do?\nEmbed a viewer.\n' + missingFile },
    { body: '### User problem and use case\nA\n### Proposed outcome\nB\n' + missingFile },
    {
      title: '[Bug] Toolbar moves after resizing',
      body: '### Minimal reproduction steps\nResize the window.'
    },
    {
      title: '[bug]: deployment problem',
      body: inlineIntegrationReport.replace('pnpm start', 'start dev server')
    },
    { title: '[bug]: misaligned', body: issueReproduction(539) },
    { title: '[bug]: inline SVG', body: issueReproduction(541) },
    { title: '[bug]: filename', body: issueReproduction(542) }
  ])
    assert.deepEqual(await triage(fields), [])
})

test('a missing compatibility file triggers a single prompt, even after redelivery', async () => {
  assert.deepEqual(await triage(), ['add status:needs-sample', marker])
  assert.deepEqual(await triage({ labels: tagged }, [{ body: marker }]), [])
  for (const action of ['edited', 'labeled', 'reopened'])
    assert.deepEqual(await triage({}, [], action), [])
  assert.deepEqual(await triage({ state: 'closed' }), [])
  assert.deepEqual(await triage({ pull_request: { url: 'pull/1' } }), [])
  const evidence = missingFile + '\nhttps://github.com/user-attachments/files/1234/test.pptx'
  assert.deepEqual(await triage({ body: evidence }), [])
  assert.deepEqual(await triage({ body: evidence, labels: tagged }, [], 'edited'), [
    'remove status:needs-sample'
  ])
  assert.deepEqual(
    await triage(
      { labels: tagged, title: '[Question] What versions are supported?' },
      [],
      'edited'
    ),
    ['remove status:needs-sample']
  )
})

test('accept follow-up evidence from the reporter without repeating reminders', async () => {
  const attachment = 'https://github.com/user-attachments/files/1234/test.pptx'
  const screenshot = 'https://github.com/user-attachments/assets/1234-5678'
  const privateReceipt = 'Sent to admin@flyfish.dev on 2026-08-24: test.pptx'
  for (const body of [attachment, privateReceipt]) {
    assert.deepEqual(await triage({ labels: tagged }, [{ user: { id: 7 }, body }], 'created'), [
      'remove status:needs-sample'
    ])
  }
  assert.deepEqual(
    await triage({ labels: tagged }, [{ user: { id: 8 }, body: attachment }], 'created'),
    []
  )
  assert.deepEqual(
    await triage({ labels: tagged }, [{ user: { id: 7 }, body: screenshot }], 'created'),
    []
  )
})
