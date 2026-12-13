import { createTypstCompiler } from '@myriaddreamin/typst.ts/compiler';
import { MemoryAccessModel } from '@myriaddreamin/typst.ts/fs/memory';
import { preloadFontAssets, withAccessModel } from '@myriaddreamin/typst.ts/options.init';
import initRenderer, {
  RenderPageImageOptions, TypstRendererBuilder, type RenderSession, type TypstRenderer
} from '@myriaddreamin/typst-ts-renderer';

export interface TypstAssets {
  compilerWasmUrl: string;
  rendererWasmUrl: string;
  fontAssetsUrl: string;
}

export interface TypstPreview {
  svg: string;
  thumbnail(canvas: HTMLCanvasElement, pixelPerPt: number, backgroundColor: string): Promise<void>;
}

export interface TypstEngine {
  render(content: string): Promise<TypstPreview>;
}

const fetchFont: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  if (!response.ok) throw new Error(`Typst font fetch failed (${response.status}): ${response.url}`);
  return response;
};

// The renderer's public ABI uses a bit per SVG layer. Exclude scripts.
const SVG_BODY_DEFS_CSS = 1 | 2 | 4;
const CANVAS_BODY = 1;

// Only the first page is used for the cover. Release the WASM handles
// immediately, without creating a DOM view or canvases for the other pages.
function sizeCover(session: RenderSession, canvas: HTMLCanvasElement, scale: number) {
  const pages = session.pages_info;
  try {
    if (!pages.page_count) throw new Error('Empty Typst document');
    const page = pages.page(0);
    try {
      canvas.width = Math.ceil(page.width_pt) * scale;
      canvas.height = Math.ceil(page.height_pt) * scale;
      return page.page_off;
    } finally {
      page.free();
    }
  } finally {
    pages.free();
  }
}

async function withSession<T>(
  renderer: TypstRenderer,
  vector: Uint8Array,
  draw: (session: RenderSession) => T | Promise<T>
): Promise<T> {
  const session = renderer.create_session();
  try {
    renderer.manipulate_data(session, 'reset', vector);
    return await draw(session);
  } finally {
    session.free();
  }
}

async function cover(
  renderer: TypstRenderer,
  vector: Uint8Array,
  canvas: HTMLCanvasElement,
  pixelPerPt: number,
  background: string
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Typst thumbnail requires a 2D canvas');
  if (!/^#[0-9a-f]{6}$/i.test(background)) throw new Error('Invalid Typst thumbnail background');
  await withSession(renderer, vector, async session => {
    session.pixel_per_pt = pixelPerPt;
    session.background_color = background;
    const pageOffset = sizeCover(session, canvas, pixelPerPt);
    // The renderer takes ownership of the image options.
    const image = new RenderPageImageOptions();
    image.page_off = pageOffset;
    image.data_selection = CANVAS_BODY;
    await renderer.render_page_to_canvas(session, ctx, image);
  });
}

async function initialize(assets: TypstAssets) {
  const compiler = createTypstCompiler();
  const prefix = assets.fontAssetsUrl;
  const [, renderer] = await Promise.all([
    compiler.init({
      getModule: () => assets.compilerWasmUrl,
      beforeBuild: [
        withAccessModel(new MemoryAccessModel()),
        preloadFontAssets({
          assets: ['text'], assetUrlPrefix: { text: prefix, _: prefix }, fetcher: fetchFont
        })
      ]
    }),
    initRenderer({ module_or_path: assets.rendererWasmUrl }).then(() => new TypstRendererBuilder().build())
  ]);
  return { compiler, renderer };
}

export function createTypstEngine(assets: TypstAssets): TypstEngine {
  let ready: ReturnType<typeof initialize> | undefined;
  // Each compiler has one virtual filesystem. Serialize compilation within
  // an engine, and never leave another document's source on that filesystem.
  let idle = Promise.resolve();
  return {
    render(content) {
      const result = idle.then(async () => {
        const { compiler, renderer } = await (ready ??= initialize(assets));
        const mainFilePath = '/main.typ';
        compiler.addSource(mainFilePath, content);
        try {
          const { result: vector } = await compiler.compile({ mainFilePath, diagnostics: 'none' });
          if (!vector) throw new Error('Typst compilation failed');
          const svg = await withSession(renderer, vector,
            session => renderer.svg_data(session, SVG_BODY_DEFS_CSS));
          return { svg, thumbnail: cover.bind(null, renderer, vector) };
        } finally {
          compiler.unmapShadow(mainFilePath);
        }
      });
      idle = result.then(() => undefined, () => undefined);
      return result;
    }
  };
}
