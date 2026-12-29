import JSZip from 'jszip';
import { PresentationParts } from './support/package-parts.js';
import { createRenderContext } from './support/render-context.js';
import { processSingleSlide } from './support/vendor.js';

const PPTX_DIAGNOSTIC_ERROR_NAME = 'PptxDiagnosticError';

function stringifyErrorDetail(error) {
  if (error === undefined || error === null) {
    return '';
  }
  if (typeof error === 'string') {
    return error;
  }
  if (error && typeof error.message === 'string' && error.message) {
    return error.message;
  }
  try {
    const serialized = JSON.stringify(error);
    return serialized && serialized !== '{}' ? serialized : String(error);
  } catch {
    return String(error);
  }
}

function createPptxDiagnosticError(code, stage, message, detailOrError, hint) {
  const detail = stringifyErrorDetail(detailOrError);
  return {
    name: PPTX_DIAGNOSTIC_ERROR_NAME,
    code,
    stage,
    message,
    detail,
    hint,
  };
}

function isPptxDiagnosticError(error) {
  return Boolean(
    error &&
    typeof error === 'object' &&
    (error.name === PPTX_DIAGNOSTIC_ERROR_NAME || error.code || error.stage)
  );
}

function normalizePptxWorkerError(error, stage = 'parse') {
  if (isPptxDiagnosticError(error)) {
    return {
      name: PPTX_DIAGNOSTIC_ERROR_NAME,
      code: error.code || 'PPTX_PARSE_FAILED',
      stage: error.stage || stage,
      message: error.message || 'PPTX 文件解析失败。',
      detail: error.detail || stringifyErrorDetail(error),
      hint: error.hint,
    };
  }
  return createPptxDiagnosticError(
    'PPTX_PARSE_FAILED',
    stage,
    'PPTX 文件解析失败。',
    error,
    '请确认文件是完整的 PowerPoint OpenXML 文件，并检查浏览器控制台中的原始错误。'
  );
}

function requireZipEntry(zip, filename, code, stage, message, hint) {
  if (!zip || !zip.file(filename)) {
    throw createPptxDiagnosticError(code, stage, message, filename, hint);
  }
}

/**
 * 导出唯一的处理入口，交由worker处置
 * @param setOnMessage worker消息处理器设置入口
 * @param postMessage 发送回主线程的消息回调
 */
export default function process(setOnMessage, send) {
  let session;
  const pending = new Map();
  setOnMessage(async ({ type, data, options, IE11, requestId }) => {
    if (type === 'cancel') {
      pending.delete(requestId);
      return;
    }
    const shared = Number.isSafeInteger(requestId);
    const job = {};
    if (shared) pending.set(requestId, job);
    const active = () => !shared || pending.get(requestId) === job;
    const reply = (message, transfer) => {
      if (active()) send(shared ? { ...message, requestId } : message, transfer);
    };
    try {
      if (type === 'openPPTX' && shared) {
        session = await openPackage(data, true);
        const { slideSize } = await session.parts.metadata();
        reply({ type: 'metadata', data: { slideCount: session.slides.length, slideDimensions: slideSize } });
      } else if (type === 'outline' && session) {
        const { parts, slides } = session;
        const { legacy } = await parts.metadata();
        const result = [];
        for (let i = 0; i < slides.length && active(); i++) {
          result.push(await parts.summary(slides[i], i + 1, legacy));
        }
        reply({ type: 'outline', data: result });
      } else if (type === 'processPPTX') {
        const pack = shared ? session : await openPackage(data, false);
        await renderSlides(pack, options ?? {}, IE11, reply, active);
      }
    } catch (error) {
      reply({ type: 'ERROR', data: normalizePptxWorkerError(error) });
    } finally {
      if (active() && shared) pending.delete(requestId);
    }
  }, error => send(error));

  /**
   * 从zip压缩格式读取内容
   */
  async function readZip(file) {
    if (!file || typeof file.byteLength !== 'number' || file.byteLength < 10) {
      throw createPptxDiagnosticError(
        'PPTX_FILE_EMPTY',
        'read-zip',
        'PPTX 文件为空或过小，无法读取。',
        `byteLength=${file && typeof file.byteLength === 'number' ? file.byteLength : 'unknown'}`,
        '请检查文件是否下载完整，或服务端是否返回了空响应。'
      );
    }
    // 异步加载
    try {
      return await JSZip.loadAsync(file)
    } catch (error) {
      throw createPptxDiagnosticError(
        'PPTX_INVALID_ZIP',
        'read-zip',
        'PPTX 文件不是有效的 OpenXML 压缩包。',
        error,
        '请确认文件没有损坏，且接口返回的不是 HTML、JSON、登录页或错误页。'
      );
    }
  }

  async function openPackage(data, reusable) {
    const zip = await readZip(data);

    requireZipEntry(
      zip,
      '[Content_Types].xml',
      'PPTX_MISSING_CONTENT_TYPES',
      'read-content-types',
      'PPTX 文件缺少 [Content_Types].xml，无法识别内部结构。',
      '这通常表示文件不是标准 PPTX，或下载/上传过程中内容被截断。'
    );
    requireZipEntry(
      zip,
      'ppt/presentation.xml',
      'PPTX_MISSING_PRESENTATION',
      'read-presentation',
      'PPTX 文件缺少 ppt/presentation.xml，无法读取幻灯片列表。',
      '请确认文件是 PowerPoint 演示文稿，而不是其他 Office/OpenXML 文件。'
    );

    const parts = new PresentationParts(zip, reusable);
    const slides = await parts.slideOrder();
    if (!slides.length) {
      throw createPptxDiagnosticError(
        'PPTX_NO_SLIDES',
        'read-slide-list',
        'PPTX 文件中没有找到可预览的幻灯片。',
        'slides.length=0',
        '请确认文件内存在 ppt/slides/slide*.xml，或重新保存演示文稿后再预览。'
      );
    }
    return { parts, zip, slides, slideNumbers: new Map(slides.map((path, index) => [path, index + 1])) };
  }

  async function renderSlides({ parts, zip, slides, slideNumbers }, options, ie11, postMessage, active) {
    const started = Date.now();
    const filter = options.slides;
    if (filter !== undefined && (!Array.isArray(filter) || !filter.length ||
        filter.some(n => !Number.isSafeInteger(n) || n < 1 || n > slides.length))) {
      throw createPptxDiagnosticError('PPTX_MISSING_SLIDE', 'select-slides', 'Invalid slide selection.');
    }
    const selected = filter && [...new Set(filter)].sort((a, b) => a - b);
    const thumbnail = !selected && zip.file('docProps/thumbnail.jpeg');
    if (thumbnail) {
      postMessage({ type: 'pptx-thumb', data: await thumbnail.async('base64'), slide_num: -1 });
    }
    const deck = await createRenderContext(parts, options, ie11);
    deck.slideNumbers = slideNumbers;
    const charts = { MsgQueue: [], isDone: false };
    postMessage({ type: 'slideSize', data: deck.slideSize, slide_num: 0 });

    // Rendering is sequential. The presentation order, not the part name,
    // determines the slide number even when physical part numbers have gaps.
    const numOfSlides = selected?.length ?? slides.length;
    let renderedSlideCount = 0;
    for (let i = 0; i < numOfSlides; i++) {
      if (!active()) return;
      const slideNumber = selected?.[i] ?? i + 1;
      const path = slides[slideNumber - 1];
      if (!zip.file(path)) {
        throw createPptxDiagnosticError(
          'PPTX_MISSING_SLIDE',
          'read-slide',
          `PPTX 文件缺少第 ${slideNumber} 页幻灯片内容。`,
          path,
          '请确认 PPTX 包内 slide 文件完整，或重新保存/重新上传该文件。'
        );
      }
      const fileName = path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
      const address = { slide_num: slideNumber, file_name: fileName };
      postMessage({ type: 'INFO', data: 'Processing slide' + slideNumber });
      let result;
      try {
        result = await processSingleSlide(deck, path, slideNumber - 1);
      } catch (error) {
        postMessage({
          type: 'slide-error', ...address,
          data: createPptxDiagnosticError(
            'PPTX_SLIDE_RENDER_FAILED',
            'render-slide',
            `PPTX 第 ${slideNumber} 页解析失败。`,
            error,
            `请检查 ${path} 及其关联的图片、主题、布局或图表资源是否完整。`
          ),
        });
      }
      deck.previousModels = result?.models;
      if (result) {
        // Commit side effects only after a whole slide succeeds. A failed
        // slide must not consume the next slide's media or leave orphan charts.
        for (const [key, media] of result.media) {
          deck.mediaCache.set(key, media.id);
          postMessage({ type: 'media', data: media }, media.buffer instanceof ArrayBuffer ? [media.buffer] : []);
        }
        for (const chart of result.charts) charts.MsgQueue.push(chart);
        postMessage({
          type: 'slide', ...address, data: result.html,
          ...(result.pageTitle ? { pageTitle: result.pageTitle } : {}),
          ...(result.playback ? { playback: result.playback } : {}),
        });
        renderedSlideCount++;
      }
      postMessage({
        type: 'progress-update',
        slide_num: (numOfSlides + i + 1),
        data: (i + 1) * 100 / numOfSlides
      });
    }

    if (renderedSlideCount === 0) {
      throw createPptxDiagnosticError(
        'PPTX_NO_RENDERABLE_SLIDES',
        'render-slide',
        'PPTX 中没有可成功渲染的幻灯片。',
        `failedSlides=${numOfSlides}`,
        '请检查幻灯片、布局、主题以及关联资源是否完整。'
      );
    }

    postMessage({
      type: 'globalCSS',
      data: deck.styles.css()
    });

    postMessage({
      type: 'ExecutionTime',
      data: Date.now() - started,
      charts,
    });
  }
}
