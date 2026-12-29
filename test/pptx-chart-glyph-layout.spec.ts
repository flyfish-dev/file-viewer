import { describe, expect, it, vi } from 'vitest';
import { createPptxAxisLayout } from '../packages/renderers/pptx/src/chart-axis-layout';

// A transformed host can have a zero-sized screen rectangle without losing its SVG layout box.
function fixture(config: Record<string, unknown> = {}, hidden = false, resizeObserver = true,
  geometry: { zeroScreenScale?: boolean; glyphTranslateX?: number; hasAxis?: boolean } = {}) {
  const timers = new Map<number, { callback: () => void; due: number }>(), frames = new Map<number, () => void>();
  let sequence = 0, clock = 0, width = hidden ? 0 : 200;
  let mutationCallback = () => {};
  const mutations = { observe: vi.fn(), disconnect: vi.fn() };
  let resizeCallback: (entries: Array<{ target: unknown; contentRect: { width: number; height: number } }>) => void = () => {};
  const observer = { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
  function translation(x = 0): { a: number; b: number; c: number; d: number; e: number; f: number;
    inverse(): ReturnType<typeof translation>; multiply(right: { e: number }): ReturnType<typeof translation> } {
    return { a: 1, b: 0, c: 0, d: 1, e: x, f: 0,
      inverse: () => translation(-x), multiply: right => translation(x + right.e) };
  }
  const screenRect = () => ({ width: geometry.zeroScreenScale ? 0 : width, height: geometry.zeroScreenScale ? 0 : width });
  const screenMatrix = (x = 0) => geometry.zeroScreenScale ? null : translation(x);
  const view = {
    ResizeObserver: resizeObserver ? vi.fn(function (callback: typeof resizeCallback) { resizeCallback = callback; return observer; }) : undefined,
    MutationObserver: vi.fn(function (callback: () => void) { mutationCallback = callback; return mutations; }),
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
    getComputedStyle: () => ({ visibility: 'visible', font: '22px serif', clipPath: 'none' }),
    setTimeout: vi.fn((callback: () => void, delay = 0) => { timers.set(++sequence, { callback, due: clock + delay }); return sequence; }),
    clearTimeout: (id: number) => timers.delete(id),
    requestAnimationFrame: (cb: () => void) => { frames.set(++sequence, cb); return sequence; },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  };
  const svg = { get clientWidth() { return width; }, get clientHeight() { return width; },
    getBoundingClientRect: screenRect, getCTM: () => translation(), getScreenCTM: vi.fn(() => screenMatrix()),
    ownerSVGElement: null, querySelectorAll: () => [] };
  const node: any = { textContent: '完整的 Mixed label', ownerSVGElement: svg,
    getCTM: () => translation(geometry.glyphTranslateX), getScreenCTM: vi.fn(() => screenMatrix(geometry.glyphTranslateX)),
    getBBox: () => ({ x: 180, y: 20, width: 80, height: 22 }) };
  const surface: any = { dataset: {}, ownerDocument: { defaultView: view }, isConnected: true,
    get clientWidth() { return width; }, get clientHeight() { return width; },
    getBoundingClientRect: screenRect, getRootNode: () => ({}),
    querySelector: (selector: string) => selector === 'svg' ? svg : null,
    querySelectorAll: (selector: string) => selector.includes('axis-y') ? [] : [node] };
  node.parentElement = surface;
  const padding = vi.fn(() => 30), max = vi.fn(() => ({ width: 10, height: 10, ticks: [10] }));
  const internal: any = { config, axis: { getMaxTickSize: max }, getCurrentPaddingByDirection: padding,
    state: { hasAxis: geometry.hasAxis ?? false, current: { width: 200, height: 200 }, width: 170, height: 170 },
    api: { flush: vi.fn() } };
  const adapter = createPptxAxisLayout(surface); adapter.init(internal);
  const step = (milliseconds = 0) => {
    clock += milliseconds;
    for (const [id, timer] of [...timers]) if (timer.due <= clock) { timers.delete(id); timer.callback(); }
    for (const [id, cb] of [...frames]) { frames.delete(id); cb(); }
  };
  return { adapter, internal, surface, svg, node, view, padding, max, timers, frames, step, observer,
    mutations, show: (n: number) => { width = n; },
    signalReveal: () => resizeCallback([{ target: surface, contentRect: { width, height: width } }]),
    signalMutation: () => mutationCallback(),
    resize: () => resizeCallback([{ target: node, contentRect: node.getBBox() }]) };
}

describe('PPTX complete-glyph layout adapter', () => {
  it('measures local transformed glyphs while the embedding screen scale is zero', () => {
    const f = fixture({}, false, true, { zeroScreenScale: true, glyphTranslateX: -70, hasAxis: true });
    expect(f.svg.getBoundingClientRect().width).toBe(0);
    expect(f.svg.clientWidth).toBe(200);
    expect(f.surface.dataset.pptxChartArranging).toBe('');
    // Right edge is 180 + 80 - 70 = 190, inside the 200-unit chart.
    for (let i = 0; i < 4; i++) f.step();
    expect(f.internal.axis.getMaxTickSize('x').width).toBe(80);
    expect(f.surface.dataset.pptxChartLayoutStatus).toBe('contained');
    expect(f.surface.dataset.pptxChartArranging).toBeUndefined();
    expect(f.node.getScreenCTM).not.toHaveBeenCalled();
    expect(f.observer.observe).not.toHaveBeenCalledWith(f.surface);
    expect(f.timers.size + f.frames.size).toBe(0);
    f.adapter.destroy();
  });
  it('compares different SVG viewports using their shared screen coordinate system', () => {
    const f = fixture({ padding_right: 5 });
    f.node.ownerSVGElement = {}; // A nested viewport, not the chart root.
    f.node.getScreenCTM.mockReturnValue(f.svg.getCTM().inverse().multiply({ e: -70 }));
    for (let i = 0; i < 4; i++) f.step();
    expect(f.node.getScreenCTM).toHaveBeenCalled();
    expect(f.svg.getScreenCTM).toHaveBeenCalled();
    expect(f.surface.dataset.pptxChartLayoutStatus).toBe('contained');
    f.adapter.destroy();
  });
  it('presents an unsettled chart after 1500ms without cancelling its pending measurements', () => {
    const f = fixture({ padding_right: 5 }, false, true, { hasAxis: true });
    f.adapter.redraw(2000); f.step(1000);
    f.adapter.redraw(2000); f.step(499);
    expect(f.surface.dataset.pptxChartArranging).toBe('');
    expect(f.internal.api.flush).not.toHaveBeenCalled();
    f.step(1);
    expect(f.surface.dataset.pptxChartArranging).toBeUndefined();
    expect(f.surface.dataset.pptxChartLayoutStatus).toBe('pending');
    f.step(2000);
    expect(f.surface.dataset.pptxChartLayoutStatus).toBe('explicit-space-overflow');
    expect(f.timers.size + f.frames.size).toBe(0);
    f.adapter.destroy();
  });
  it('repositions a chart once on reveal, not on hidden deliveries or after disposal', () => {
    const f = fixture({ padding_right: 5 }, true);
    f.step();
    expect(f.surface.dataset.pptxChartLayoutStatus).toBe('hidden');
    expect(f.observer.observe).toHaveBeenCalledWith(f.surface);
    f.signalReveal(); f.step();
    expect(f.internal.api.flush).not.toHaveBeenCalled();

    f.show(200); f.signalReveal(); f.signalReveal();
    expect(f.internal.api.flush).not.toHaveBeenCalled(); // not in a ResizeObserver callback
    f.step(); f.step(); f.signalReveal(); f.step();
    expect(f.internal.api.flush).toHaveBeenCalledTimes(1);
    expect(f.observer.unobserve).toHaveBeenCalledWith(f.surface);

    f.show(0); f.adapter.redraw(); f.step();
    f.surface.isConnected = false;
    f.show(200); f.signalReveal(); f.step();
    expect(f.internal.api.flush).toHaveBeenCalledTimes(1);
    f.surface.isConnected = true; f.signalReveal(); f.adapter.destroy(); f.step();
    expect(f.internal.api.flush).toHaveBeenCalledTimes(1);
    expect(f.timers.size + f.frames.size).toBe(0);
  });
  it('recovers a hidden chart without ResizeObserver and releases its fallback listeners', () => {
    const f = fixture({ padding_right: 5 }, true, false);
    f.step(); f.signalMutation(); f.step();
    expect(f.internal.api.flush).not.toHaveBeenCalled();
    expect(f.mutations.observe).toHaveBeenCalledWith(f.surface, {
      attributes: true, attributeFilter: ['class', 'style', 'hidden'],
    });
    f.show(200); f.signalMutation(); f.step(); f.step();
    expect(f.internal.api.flush).toHaveBeenCalledTimes(1);
    expect(f.mutations.disconnect).toHaveBeenCalledTimes(1);
    expect(f.view.removeEventListener).toHaveBeenCalledWith('resize', expect.any(Function));
    f.signalMutation(); f.step(); f.adapter.destroy();
    expect(f.internal.api.flush).toHaveBeenCalledTimes(1);
  });
  it('keeps explicit padding and height and diagnoses an unsatisfied frame', () => {
    const f = fixture({ padding_right: 5, axis_x_height: 12, axis_y_min: 0, axis_y_max: 100 });
    f.step();
    expect(f.surface.dataset.pptxChartLayoutStatus).toBe('explicit-space-overflow');
    expect(f.internal.api.flush).not.toHaveBeenCalled();
    expect(f.internal.getCurrentPaddingByDirection('right')).toBe(30);
    expect(f.internal.config).toEqual({ padding_right: 5, axis_x_height: 12, axis_y_min: 0, axis_y_max: 100 });
    expect(f.node.textContent).toBe('完整的 Mixed label'); f.adapter.destroy();
  });
  it('uses complete rendered widths and caps non-converging layout work', () => {
    const f = fixture();
    for (let i = 0; i < 8; i++) { f.step(); f.adapter.redraw(0, true); }
    for (let i = 0; i < 4; i++) f.step();
    expect(f.internal.axis.getMaxTickSize('x')).toEqual({ width: 80, height: 22, ticks: [80] });
    expect(f.internal.api.flush).toHaveBeenCalledTimes(8);
    expect(f.surface.dataset.pptxChartLayoutStatus).toBe('layout-limit');
    expect(f.timers.size + f.frames.size).toBe(0); f.adapter.destroy();
  });
  it('exits immediately when the remaining plot cannot accommodate the glyph', () => {
    const f = fixture(); f.internal.state.width = 20; f.step();
    expect(f.surface.dataset.pptxChartLayoutStatus).toBe('insufficient-space');
    expect(f.internal.api.flush).not.toHaveBeenCalled(); f.adapter.destroy();
  });
  it('restores only its own per-chart hooks and cancels pending work on repeated destroy', () => {
    const f = fixture(); f.adapter.redraw(350); f.adapter.redraw(0);
    expect(f.timers.size).toBe(1); f.adapter.destroy(); f.adapter.destroy();
    expect(f.timers.size + f.frames.size).toBe(0);
    expect(f.internal.getCurrentPaddingByDirection).toBe(f.padding);
    expect(f.internal.axis.getMaxTickSize).toBe(f.max);
    expect(f.surface.dataset.pptxChartLayoutStatus).toBeUndefined();
    expect(f.observer.disconnect).toHaveBeenCalled(); f.resize(); expect(f.timers.size).toBe(0);
  });
  it('observes real glyph-size changes once and ignores unchanged observer deliveries', () => {
    const f = fixture({ padding_right: 5 }); f.step();
    expect(f.observer.observe).toHaveBeenCalledWith(f.node);
    f.resize(); f.step(); expect(f.timers.size).toBe(0);
    f.node.getBBox = () => ({ x: 180, y: 20, width: 95, height: 22 });
    f.resize(); expect(f.timers.size).toBe(1);
    const calls = f.view.setTimeout.mock.calls.length;
    f.node.getBBox = () => ({ x: 180, y: 20, width: 95.000001, height: 22 });
    f.resize(); expect(f.timers.size).toBe(1); expect(f.view.setTimeout.mock.calls.length).toBe(calls);
    f.adapter.destroy(); f.resize();
    expect(f.timers.size + f.frames.size).toBe(0);
  });
  it('does not mistake an internally regenerated numeric tick for a font change', () => {
    const f = fixture({ padding_right: 5 }); f.step();
    f.node.textContent = '10'; f.node.getBBox = () => ({ x: 180, y: 20, width: 24, height: 22 });
    f.resize(); f.step(); expect(f.timers.size).toBe(0);
    f.node.getBBox = () => ({ x: 180, y: 20, width: 27, height: 22 });
    f.resize(); expect(f.timers.size).toBe(1); f.adapter.destroy();
  });
  it.each([1, -1])('accumulates 192 one-unit WebKit metric steps from the last accepted baseline (%i)', direction => {
    const f = fixture({ padding_right: 5 }); f.step(); f.resize(); f.step();
    const start = f.view.setTimeout.mock.calls.length;
    for (let step = 1; step <= 192; step++) {
      f.node.getBBox = () => ({ x: 180, y: 20, width: 80 + direction * step / 64, height: 22 });
      f.resize();
      // Two ignored deliveries must not overwrite the accepted baseline:
      // the third 1/64px step exceeds 1/32px even though each step does not.
      expect(f.timers.size, `direction ${direction}, step ${step}`).toBe(step % 3 === 0 ? 1 : 0);
      f.step();
    }
    expect(f.view.setTimeout.mock.calls.length - start).toBe(64);
    f.adapter.destroy();
  });
  it('does not schedule work for 240 alternating one-unit WebKit metric deliveries', () => {
    const f = fixture({ padding_right: 5 }); f.step(); f.resize(); f.step();
    const start = f.view.setTimeout.mock.calls.length;
    for (let step = 0; step < 240; step++) {
      f.node.getBBox = () => ({ x: 180, y: 20, width: 80 + (step % 2) / 64, height: 22 });
      f.resize(); expect(f.timers.size + f.frames.size).toBe(0);
    }
    expect(f.view.setTimeout.mock.calls.length).toBe(start);
    f.adapter.destroy();
  });
  it('rechecks a font that completed before the first observer delivery', () => {
    const f = fixture({ padding_right: 5 }); f.step();
    f.node.getBBox = () => ({ x: 180, y: 20, width: 95, height: 22 });
    f.resize(); expect(f.timers.size).toBe(1); f.step();
    expect(f.internal.axis.getMaxTickSize('x').width).toBe(95); f.adapter.destroy();
  });
});
