import { FORMAT_CATALOG_SUMMARY as counts } from '../formatCatalog.generated'
import type { Guide, GuideId } from './guides'

export const english: Record<GuideId, Guide> = {
  docx: {
    title: 'Find the first line that moved in a Word document',
    lead: 'A signature that lands on a new page can be the last sign of an earlier change. Start with one paragraph that appears in both copies of the document.',
    caption: 'The sample quarterly report opens with a four-column table below the summary. Our desktop preview showed nine pages at 100%.',
    steps: [
      'Open the report. Check the two-line title, the quarter beneath it and the last line before the first table. These give you three landmarks on the same page.',
      'Zoom in once. In our run the scale rose to 115% and the counter stayed at 1 / 9. Compare the end of the first paragraph and the position of the table.',
      'Now open your own document alongside the print layout in Word. Locate the first line with a different final word. Compare the font, indents and available width there.'
    ],
    sections: [
      ['How a small change travels', 'A missing font can change the width of a word just enough to move it onto a new line. In a table that extra line can make the entire row taller. The first obvious symptom may appear several pages later, where a row no longer fits.'],
      ['Separate zoom from layout', 'Use zoom to inspect borders, clipped text and the space around a picture. If the difference survives a reset, compare the paper size and margins, then check whether both computers have the original fonts.'],
      ['When a page number matters', 'Keep the DOCX for reviewing text and revisions. For a signature packet, ask for an approved PDF as a fixed reference. A useful bug report includes the first paragraph that shifted, a small table with its original style, and the browser and operating system. Remove identifying details first.']
    ]
  },
  xlsx: {
    title: 'Read a wide spreadsheet without losing the row',
    lead: 'When a workbook opens at a small scale, find the sheet, the unit and the period before zooming into the numbers. A small counter in the viewer can mean something different from a printed page count.',
    caption: 'The financial sample opens on Sheet1. The status bar shows 701 rows and 16 columns. In our desktop viewport it started at 57%.',
    steps: [
      'Open financial-sample.xlsx. Look for Sheet1 at the lower left and 1 / 1 on the right. This workbook has one sheet, even though it would print across many pages.',
      'Click Zoom in once. Our view moved from 57% to 67%. Keep the row number in sight as you follow the figures across the sheet.',
      'Return to the heading before comparing two values. A merged heading might cover several columns with different months or units.'
    ],
    sections: [
      ['When the number looks wrong', 'A cell can store a fraction and display it as a percentage. Dates and currencies also depend on formatting. Record the sheet and cell address, then compare both the value in the formula bar and its display format in Excel.'],
      ['Merged cells across the viewport', 'Locate the top-left cell of a merged range. Scroll it out of view and back, watching the remaining visible rows. If the label disappears, record the zoom level, hidden columns and frozen panes. That sequence is much more useful than a picture of an empty cell.'],
      ['What a preview can establish', 'Linked workbooks and external data can change after the last save. Refresh and recalculate in the authoring environment before comparing totals. The preview alone cannot confirm that external formulas or macros have run.']
    ]
  },
  pptx: {
    title: 'Rehearse a slide deck in the browser',
    lead: 'A static slide can look complete even when the presenter needs three clicks to reveal its contents. Check the layout, the sequence and the sound separately.',
    caption: 'The NASA sample opens in a scrolling view. The Start slideshow button appears in the upper-right corner of the slide.',
    steps: [
      'Open the sample presentation. Note the title wrapping, the logo near the top right and the author line at the bottom left.',
      'Select Start slideshow. The toolbar gives way to a single slide on a dark background. Advance with the arrow keys and use Esc to return.',
      'Try a slide from your own deck that has several builds. Write down what changes on each click, what starts on its own and what happens when you leave the slide.'
    ],
    sections: [
      ['A build or a transition?', 'Objects appearing in sequence belong to the slide timeline. Movement as you change slides belongs to the transition. For the first case, note the click number. For the second, keep both adjacent slides in the test deck.'],
      ['A poster frame without playback', 'Check whether the video is embedded or linked to a file on the author’s computer. A local link may break as soon as the deck moves. Try an explicit click to start playback and check that the browser can decode the media.'],
      ['Before presenting', 'The sample confirms the slideshow entry point. For complex Morph transitions, 3D objects, triggers and embedded media, rehearse on the actual presentation device. Check fonts, audio output and full-screen behavior, and keep the original deck available.']
    ]
  },
  pdf: {
    title: 'Why a word you can see in a PDF may not appear in search',
    lead: 'A printed word might be a text run, an outline or part of a scanned image. First establish how the controls behave with the sample, then check the text in your own document.',
    caption: 'The two-page Prince sample starts with a heading and a table of contents. At this window width the opening scale was 103%.',
    steps: [
      'Open the PDF and check the counter. In our test one zoom step changed 103% to 113%, while the document still had two pages.',
      'Try Document search with a short word from a heading. If a phrase fails, try a single word without punctuation or a line break.',
      'On your own file, select a line and paste it into a plain text editor. Compare the actual letters with the page. If the whole page behaves like a picture, check whether it came from a scanner.'
    ],
    sections: [
      ['The letters copy as gibberish', 'The PDF may position each glyph correctly but lack a reliable mapping back to text. A phrase may also span several separate drawing operations. When reporting this, include the exact search term and a redacted page that reproduces the problem.'],
      ['The scan has no text layer', 'Zoom helps inspect pixels. To search a scan, run OCR in an approved environment and save a separate searchable copy. Check decimal points and proper names against the original.'],
      ['A blank page on an intranet', 'Our browser requested the PDF worker and a color processing module when opening the example. Check that self-hosted deployments serve the actual worker script and WASM bytes. A server can return a login page or HTML fallback even when the response status is 200.']
    ]
  },
  ofd: {
    title: 'Check page order and stamps in an OFD document',
    lead: 'Start with the page sequence. Then inspect the invoice number, amount and stamp positions at a readable scale. Verifying a digital signature takes a separate step.',
    caption: 'The orange cover of ofd.ofd. The page controls sit above the sheet. The lower-right toolbar controls the surrounding viewer.',
    steps: [
      'Open the public file and locate the arrows above its cover. Note the current position.',
      'Choose Next page. In this file the orange cover gives way to a white copyright page with Chinese text. Scroll slightly if the previous sheet is still visible.',
      'Open the document you need to check. Enlarge amounts, identifiers and stamp edges, then compare them with the issuing application.'
    ],
    sections: [
      ['Do I need to upload the original?', 'An upload-based converter sends the document to a server to create a copy. Here the browser reads the pages and resources of the OFD you select on your device. You can check an invoice number and amount on screen and keep the original for signature verification.'],
      ['A small blank area', 'If borders and nearby text appear, check the fonts and images used by the missing element. For an entire blank page, verify the original in the issuer’s software first. Record the page number and browser version.'],
      ['Why renaming the file fails', 'Both OFD and PDF can hold fixed layouts, but they organize pages and resources differently. Changing the extension cannot convert the file. Keep the OFD and ask the issuer for a matching PDF if you need another reference.'],
      ['A visible stamp is only the appearance', 'A rendered seal does not establish whether a digital signature is valid or the document was changed. Use a verification tool accepted by the issuer or your organization and retain the original file.']
    ]
  },
  cad: {
    title: 'Trace a missing line in a DWG or DXF drawing',
    lead: 'A floor plan that looks like a dot and a plan with missing door swings call for different checks. Reset the view before changing layers or colors.',
    caption: 'sample.dwg shows two floor plans between a layer list and the Structure panel. The panel also reports limitations affecting this drawing.',
    steps: [
      'Open the DWG and use Fit in the drawing toolbar. Locate both floor plans before zooming into a doorway.',
      'Toggle Doors in the layer list, compare the arcs and restore the layer. Try Monochrome to distinguish faint strokes from missing geometry.',
      'Open the DXF example below. The four door details make it easier to compare short line segments, labels and arcs without the full floor plan.'
    ],
    sections: [
      ['When the original drawing helps', 'A flattened image from a conversion service puts the doors and walls on the same surface. Opening the local drawing instead lets the browser read its entities and layers. To tell a wall from a door swing, hide the Doors layer, then bring it back.'],
      ['Read the warning beside the drawing', 'This DWG reports a limitation on hatch previews. Visible outlines alone cannot tell you whether every fill or label was reproduced. Drawings with external references may also depend on files that did not travel with the DWG.'],
      ['DXF works but DWG stalls', 'Our DWG run fetched dwg-worker.js and libredwg-web.wasm. Opening drawing.dxf took a different path. If only DWG fails on an intranet, check those two requests before asking the author to export the drawing again.'],
      ['Share a location, keep the source', 'PNG and JPEG exports can point a colleague to a particular doorway. A raster image loses editable layers and drawing units. Check precise dimensions against the original drawing with its scale and units confirmed.']
    ]
  },
  '3d': {
    title: 'Inspect a GLB model from surface to wireframe',
    lead: 'A blank canvas can mean the camera is in the wrong place. A gray shape can mean its textures are missing. Try the two views on the same model before changing the export settings.',
    caption: 'The Khronos Fox sample in solid view. The ground grid and axes help establish the orientation of this low-poly model.',
    steps: [
      'Open fox.glb and choose Fit. Locate the ears and tail in relation to the grid.',
      'Select Wireframe. Our preview replaced the orange surface with a triangle mesh while keeping the same outline. Select it again to restore the surface.',
      'Toggle the grid and axes separately, then drag to inspect a different angle. Use Fit again if you lose the model.'
    ],
    sections: [
      ['When only the shape appears', 'A visible wireframe tells you that geometry was read. Check the image paths used by the materials, including letter case. Confirm that the texture files were actually exported.'],
      ['Why one glTF file may be incomplete', 'A .gltf document can refer to a separate .bin buffer and image files. Choosing a single local file does not grant access to its entire folder. For single-file delivery, export a GLB with the required resources embedded.'],
      ['Isolate memory problems', 'If the fox works and a large assembly fails, test a copy with one part and add materials back in stages. Decoded textures can take far more memory than their compressed size suggests. Repeat the final check with the complete model.']
    ]
  },
  archives: {
    title: 'Read one file inside a ZIP archive',
    lead: 'When a download contains a whole project, you may only need a single configuration file. Find the entry and inspect it without unpacking a folder on your desktop.',
    caption: 'Selecting data.json in archive.zip opens a line-numbered JSON preview on the right, with the archive directory still available on the left.',
    steps: [
      'Open the ZIP example. You will see its entry list before you see a document. At this point the viewer has read the directory.',
      'Filter the list by data and select data.json. Compare the exact suffix with the neighboring data.json5 and data.jsonc entries.',
      'Clear the filter and choose financial-sample.xlsx. The right pane can switch to the spreadsheet viewer while the archive list stays in place.'
    ],
    sections: [
      ['The list works but an entry fails', 'Reading a directory, extracting an entry and displaying its contents are separate operations. Try a small text file first. For a single failing entry, check encryption, corruption and support for the inner format.'],
      ['A small ZIP can expand dramatically', 'Disk size is a poor estimate of the memory needed for nested or highly compressed files. Ask the sender for the individual file if you reach a resource limit. Keep the limits in place.'],
      ['Protect private archives', 'Only open material you are authorized to view. Enter passwords locally when needed. A public issue should never contain the password, a confidential directory listing or an internal archive.']
    ]
  },
  'local-preview': {
    title: 'Check what leaves the browser when you open a file',
    lead: 'A local preview can still request scripts, fonts and decoders. Here is a repeatable way to distinguish those downloads from the transfer of a document.',
    caption: 'The device picker over a PDF sample. Selecting “Choose a file” lets this browser tab read the document you pick.',
    steps: [
      'Make a UTF-8 file called test #1.tsv. On the first line put City and Count separated by a tab. On the next line put Berlin and 3 with another tab. Use only test data.',
      'Open the browser Network panel and preserve the log. Open the sample PDF, identify the document and worker requests, then clear the log.',
      'Use Open file to choose the TSV. Check the name in the toolbar, then inspect request destinations, payloads and initiators. Repeat with a sample link and compare the requests.'
    ],
    sections: [
      ['What we observed', 'The 3.4.3 desktop demo fetched pdf.worker.mjs for the sample. The local TSV opened as a worksheet and its name kept both the space and the # character. We saw no request uploading its contents in this test. The result applies to that specific build and action.'],
      ['From a File to the screen', 'The browser supplies the selected file to the page. File Viewer loads a renderer for its type. Some formats parse in a separate worker or load a WebAssembly decoder. The renderer then draws text, cells or geometry.'],
      ['What a URL changes', 'The file host receives a request when you open a link. Its access rules, link expiry and cross-origin headers affect the result. For an embedded viewer, check the host app’s upload logic, logging, third-party scripts and callbacks separately.'],
      ['Testing without internet access', 'Serve the assets internally. Use a clean browser profile with only the internal host accessible. Test a PDF, a DWG and a workbook and check where each dependency loads. A cached homepage alone tells you very little about offline document support.']
    ]
  },
  faq: {
    title: 'File preview questions',
    lead: 'Sending someone a sample and embedding a viewer in your application are different tasks. Start with a known file, then decide which formats and resources you need.',
    caption: 'Select the filename to open the sample library. The document group includes DOCX, PDF and OFD examples.',
    steps: ['Select the filename in the top toolbar to open Samples.', 'Try a public example of the same format and check the content and controls.', 'Repeat with a small redacted file. Note the browser version, the first visible difference and how to reproduce it.'],
    sections: [
      ['How many formats are available?', `The catalog registers ${counts.registeredExtensionCount} extensions across ${counts.rendererCount} preview pipelines. ${counts.stableExtensionCount} are stable and ${counts.experimentalExtensionCount} are experimental. Registration alone cannot guarantee every feature of every file. For a modular installation, check the selected preset too.`],
      ['Does my document go to a server?', 'The public demo reads local files in the browser. Recent history may retain names on your device. A link sends a request to its file host. If you embed the component, inspect the surrounding application’s upload and analytics code.'],
      ['Can I work on an isolated network?', 'Host the scripts, fonts, workers and WASM you need internally. Copying the entry script alone may leave complex formats unable to open. Test several kinds of file with an empty cache.'],
      ['How do I embed the viewer?', 'Start with the Web Component in a plain page. Test a public example and a local File with the full distribution before selecting a smaller preset. Framework integrations use the same asset directories, so check the files your build actually deploys.'],
      ['Why does a sample work but my document fail?', 'Confirm that the file is complete and accessible in the original application. Check encryption, fonts and linked resources. A small sanitized reproduction helps separate file-specific problems from deployment problems.']
    ]
  }
}
