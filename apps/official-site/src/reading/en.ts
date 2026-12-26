import { FORMAT_CATALOG_SUMMARY as counts } from '../formatCatalog.generated'
import type { Guide, GuideId } from './guides'

export const english: Record<GuideId, Guide> = {
  docx: {
    title: 'Why does my Word document have an extra page?',
    lead: 'If the signature block slips onto a new page, look a few paragraphs back. Open the preview next to Print Layout in Word and find the first line that wraps differently.',
    caption: 'The sample quarterly report opens with a four-column table below the summary. Our desktop preview showed nine pages at 100%.',
    steps: [
      'Open the quarterly report. Find the two-line title, the quarter below it and the last line above the first table. Use those points to compare the two views.',
      'Click Zoom in once. On our screen the scale went from 100% to 115%, and the page counter stayed at 1 / 9. Did the last word of the first line change? Did the table move?',
      'Now open your own document alongside the print layout in Word. Locate the first line with a different final word. Compare the font, indents and available width there.'
    ],
    sections: [
      ['How one word can move a table', 'When a font is missing, its replacement may be a little wider. One word wraps onto a new line and the whole table row grows taller. You might only notice the difference a few pages later.'],
      ['What zoom can tell you', 'Zoom in to inspect borders, clipped text and the space around a picture. Reset the zoom and compare page sizes and margins. If the line breaks still differ, check that both devices have the original fonts.'],
      ['When the page number matters', 'Keep the DOCX for edits and tracked changes. If a signature must appear on a specific page, ask for an approved PDF as a reference. To report a layout issue, include the first paragraph that moved, a small table with its original formatting, your browser and your operating system. Remove identifying details first.']
    ]
  },
  xlsx: {
    title: 'Which column am I looking at in Excel?',
    lead: 'When a sheet is wider than your screen, it’s easy to read the figure for the wrong month. Check the sheet name, row number and column heading before comparing totals.',
    caption: 'The sample opens on Sheet1 with 701 rows and 16 columns. The initial zoom was 57% on our screen.',
    steps: [
      'Open financial-sample.xlsx. Look for Sheet1 at the lower left and 1 / 1 on the right. This workbook has one sheet, even though it would print across many pages.',
      'Click Zoom in once. Our view moved from 57% to 67%. Keep the row number in sight as you follow the figures across the sheet.',
      'Return to the heading before comparing two values. A merged heading might cover several columns with different months or units.'
    ],
    sections: [
      ['When the number looks wrong', 'A cell can store a fraction and display it as a percentage. Dates and currencies also depend on formatting. Record the sheet and cell address, then compare both the value in the formula bar and its display format in Excel.'],
      ['What if a merged label disappears?', 'Scroll the top-left cell of the merged range out of view, then back again. If the label disappears, tell us which way you scrolled, the zoom level and which rows or columns were hidden or frozen.'],
      ['Are the totals up to date?', 'The preview shows saved results. If the workbook uses macros, linked files or external data, open it in Excel with access to those sources. Refresh the data, recalculate and save before you compare totals.']
    ]
  },
  pptx: {
    title: 'Will the animations and videos play in my slides?',
    lead: 'A single thumbnail can show everything on a slide, even when it takes three clicks to reveal it all. Run the slideshow to check what appears on each click and when the sound starts.',
    caption: 'The NASA sample opens in a scrolling view. The Start slideshow button appears in the upper-right corner of the slide.',
    steps: [
      'Open the sample presentation. Note the title wrapping, the logo near the top right and the author line at the bottom left.',
      'Select Start slideshow. The toolbar gives way to a single slide on a dark background. Advance with the arrow keys and use Esc to return.',
      'Play a slide from your own deck. Note what appears on each click, what starts automatically and what happens as you move to the next slide.'
    ],
    sections: [
      ['Animation or transition?', 'If the objects on a slide appear in the wrong order, tell us which click went wrong. If the problem happens as you move between slides, keep both slides in the file so we can test the transition.'],
      ['The video shows a still image', 'Check whether the video is embedded in the PPTX. A link to a file on the presenter’s computer can break when you copy the slides. Try clicking Play to rule out autoplay restrictions. Then check whether the browser supports the video codec.'],
      ['Before you present', 'The NASA example shows how to start the slideshow. Test Morph transitions, 3D objects, triggers and embedded media in your own deck on the device you’ll use. Check the fonts, speakers and full-screen view. Keep a copy you can open in PowerPoint.']
    ]
  },
  pdf: {
    title: 'Why can’t I search the text in this PDF?',
    lead: 'The letters you see might be text, drawn outlines or part of a scanned image. Copy a line into a text editor to see what the PDF actually contains.',
    caption: 'The two-page Prince sample starts with a heading and a table of contents. At this window width the opening scale was 103%.',
    steps: [
      'Open the PDF and check the counter. In our test one zoom step changed 103% to 113%, while the document still had two pages.',
      'Try Document search with a short word from a heading. If a phrase fails, try a single word without punctuation or a line break.',
      'On your own file, select a line and paste it into a plain text editor. Compare the actual letters with the page. If the whole page behaves like a picture, check whether it came from a scanner.'
    ],
    sections: [
      ['The pasted text looks wrong', 'A PDF can draw a letter correctly without telling the browser which character it represents. It can also draw parts of one word separately. When reporting a problem, include the search term and a redacted page that reproduces it.'],
      ['How to search a scanned page', 'Use OCR in an approved environment to create a separate copy with searchable text. Check names, amounts and decimal points against the original.'],
      ['A blank page on an intranet', 'Our browser requested the PDF worker and a color processing module when opening the example. Check that self-hosted deployments serve the actual worker script and WASM bytes. A server can return a login page or HTML fallback even when the response status is 200.']
    ]
  },
  ofd: {
    title: 'Does a visible stamp mean the OFD signature is valid?',
    lead: 'No. You can read the invoice number, check the amount and see where the stamp appears. To verify the signature, you need the original OFD and a tool your organization or the issuer trusts.',
    caption: 'The sample ofd.ofd has an orange cover. Use the arrows above the page to turn pages and the toolbar at the bottom right to zoom.',
    steps: [
      'Open the public file and locate the arrows above its cover. Note the current position.',
      'Choose Next page. In this file the orange cover gives way to a white copyright page with Chinese text. Scroll slightly if the previous sheet is still visible.',
      'Open the document you need to check. Enlarge amounts, identifiers and stamp edges, then compare them with the issuing application.'
    ],
    sections: [
      ['Do I need to upload the invoice?', 'The demo reads the OFD you select on your device directly in the browser. You can check the number and amount without uploading a copy for conversion. Keep the original for verification.'],
      ['A small blank area', 'If borders and nearby text appear, check the fonts and images used by the missing element. For an entire blank page, verify the original in the issuer’s software first. Record the page number and browser version.'],
      ['Why renaming the file fails', 'Both OFD and PDF can hold fixed layouts, but they organize pages and resources differently. Changing the extension cannot convert the file. Keep the OFD and ask the issuer for a matching PDF if you need another reference.'],
      ['What does a signature check tell me?', 'A screenshot only records how the stamp looks. Use the original file to check the signature, the certificate and whether anyone changed the document after signing.']
    ]
  },
  cad: {
    title: 'Why are lines missing from my DWG or DXF drawing?',
    lead: 'Choose Fit to bring the whole drawing into view. If a wall or door still seems to be missing, check its layer and try a different line color.',
    caption: 'In sample.dwg, two floor plans sit between the layer list and the Structure panel. Check that panel for warnings about the drawing.',
    steps: [
      'Open the DWG and use Fit in the drawing toolbar. Locate both floor plans before zooming into a doorway.',
      'Hide the Doors layer and watch the door swings disappear. Show the layer again, then try Monochrome to see whether faint lines stand out.',
      'Open the DXF example below. The four door details make it easier to compare short line segments, labels and arcs without the full floor plan.'
    ],
    sections: [
      ['Which layer is the line on?', 'A screenshot shows doors and walls together. In the original DWG, you can switch off just the Doors layer. Any line that disappears belongs to that layer.'],
      ['Read the warning beside the drawing', 'This DWG reports a limitation on hatch previews. Visible outlines alone cannot tell you whether every fill or label was reproduced. Drawings with external references may also depend on files that did not travel with the DWG.'],
      ['Why does DXF open when DWG stalls?', 'The DWG sample loads dwg-worker.js and libredwg-web.wasm. The drawing.dxf sample uses a different reader. If DWG alone fails on an intranet, check whether the browser can fetch both files.'],
      ['When to use the original', 'A PNG or JPEG is handy for pointing out a doorway. It loses editable layers and drawing units. Before using a measurement, confirm the scale and units in the original drawing.']
    ]
  },
  '3d': {
    title: 'Why is my 3D model missing or gray?',
    lead: 'A blank view can mean the model is outside the camera’s field of view. If you see the shape but no color, check the textures. Try Fit and Wireframe on the sample fox to see the difference.',
    caption: 'The Khronos Fox sample in solid view. The ground grid and axes help establish the orientation of this low-poly model.',
    steps: [
      'Open fox.glb and choose Fit. Locate the ears and tail in relation to the grid.',
      'Select Wireframe. Our preview replaced the orange surface with a triangle mesh while keeping the same outline. Select it again to restore the surface.',
      'Toggle the grid and axes separately, then drag to inspect a different angle. Use Fit again if you lose the model.'
    ],
    sections: [
      ['The wireframe is visible but the textures are missing', 'If you can see the mesh, the viewer has loaded at least part of the model. Check that the export includes the texture files and that the image paths match the filenames, including capitalization.'],
      ['Why one glTF file may be incomplete', 'A .gltf document can refer to a separate .bin buffer and image files. Choosing a single local file does not grant access to its entire folder. For single-file delivery, export a GLB with the required resources embedded.'],
      ['Isolate memory problems', 'If the fox works and a large assembly fails, test a copy with one part and add materials back in stages. Decoded textures can take far more memory than their compressed size suggests. Repeat the final check with the complete model.']
    ]
  },
  archives: {
    title: 'How do I open just one file in a ZIP?',
    lead: 'Search the archive by filename and select the file you want. You can read it on the right while keeping the directory open on the left, without unpacking the whole archive to disk.',
    caption: 'Selecting data.json in archive.zip opens a line-numbered JSON preview on the right, with the archive directory still available on the left.',
    steps: [
      'Open the ZIP sample. The viewer lists the contents before you select a file.',
      'Filter the list by data and select data.json. Compare the exact suffix with the neighboring data.json5 and data.jsonc entries.',
      'Clear the filter and choose financial-sample.xlsx. The right pane can switch to the spreadsheet viewer while the archive list stays in place.'
    ],
    sections: [
      ['Why can I browse the ZIP but not open a file?', 'After reading the directory, the viewer still has to extract the selected file and open it. Try a small text file. If only one file fails, check whether it’s encrypted, damaged or in a format your viewer doesn’t support.'],
      ['A small ZIP can expand dramatically', 'Disk size is a poor estimate of the memory needed for nested or highly compressed files. Ask the sender for the individual file if you reach a resource limit. Keep the limits in place.'],
      ['Protect private archives', 'Only open material you are authorized to view. Enter passwords locally when needed. A public issue should never contain the password, a confidential directory listing or an internal archive.']
    ]
  },
  'local-preview': {
    title: 'Does opening a local file upload it?',
    lead: 'Even when a file stays on your device, the browser may download fonts or decoders. Try a small spreadsheet and check the Network panel to see exactly what the browser sends.',
    caption: 'The device picker over a PDF sample. Selecting “Choose a file” lets this browser tab read the document you pick.',
    steps: [
      'Make a UTF-8 file called test #1.tsv. On the first line put City and Count separated by a tab. On the next line put Berlin and 3 with another tab. Use only test data.',
      'Open the browser Network panel and preserve the log. Open the sample PDF, identify the document and worker requests, then clear the log.',
      'Use Open file to choose the TSV. Check the name in the toolbar, then inspect request destinations, payloads and initiators. Repeat with a sample link and compare the requests.'
    ],
    sections: [
      ['What happened in our test', 'The 3.4.3 desktop demo fetched pdf.worker.mjs to open the PDF sample. It displayed test #1.tsv as a worksheet and kept the space and # in the filename. We saw no request uploading the spreadsheet during this test. Other builds and integrations can behave differently.'],
      ['From a File to the screen', 'The browser supplies the selected file to the page. File Viewer loads a renderer for its type. Some formats parse in a separate worker or load a WebAssembly decoder. The renderer then draws text, cells or geometry.'],
      ['What changes when I paste a link?', 'The browser requests the document from its host. Access permissions, link expiry and cross-origin rules can affect the result. If you embed the viewer, also check your app’s uploads, logs, third-party scripts and callbacks.'],
      ['Will it work on a private network?', 'Host the assets internally. Start with a fresh browser profile and allow access only to the intranet. Open a PDF, a DWG and a workbook. Check that each decoder loads from an internal address.']
    ]
  },
  faq: {
    title: 'File preview FAQ',
    lead: 'Find out which formats you can open, where your files go and what to install for offline use. If a preview looks wrong, here’s how to show us the problem.',
    caption: 'Select the filename to open the sample library. The document group includes DOCX, PDF and OFD examples.',
    steps: ['Select the filename in the top toolbar to open Samples.', 'Try a public example of the same format and check the content and controls.', 'Repeat with a small redacted file. Note the browser version, the first visible difference and how to reproduce it.'],
    sections: [
      ['Which files can I open?', `The catalog lists ${counts.registeredExtensionCount} extensions across ${counts.rendererCount} preview modules. Support is stable for ${counts.stableExtensionCount} and experimental for ${counts.experimentalExtensionCount}. Check the format table for individual features and make sure you’ve installed the relevant preset or renderer.`],
      ['Does my document go to a server?', 'The public demo reads local files in the browser. Recent history may retain names on your device. A link sends a request to its file host. If you embed the component, inspect the surrounding application’s upload and analytics code.'],
      ['Can I use the viewer without internet access?', 'Yes. Host the scripts, fonts, workers and WASM files on your network. A text file may open with just the main script while a drawing still needs a decoder. Test several formats in a fresh browser profile.'],
      ['How do I embed the viewer?', 'Start with the Web Component in a plain page. Test a public example and a local File with the full distribution before selecting a smaller preset. Framework integrations use the same asset directories, so check the files your build actually deploys.'],
      ['Why does the sample work when my file won’t open?', 'Try opening the file in the app that created it. Check for encryption, missing fonts and linked files. Send us the steps and, if possible, a small example that reproduces the problem with private information removed.']
    ]
  }
}
