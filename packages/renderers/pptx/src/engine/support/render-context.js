// A render owns every mutable resource. No module-level caches cross the
// fallback (main-thread) boundary or outlive a terminated worker.
export class SlideStyles {
  constructor() {
    this.names = new Map();
    this.rules = [];
  }

  intern(text, prefix = '_css_') {
    const known = this.names.get(text);
    if (known) return known;
    const name = prefix + (this.rules.length + 1);
    this.names.set(text, name);
    this.add(name, text);
    return name;
  }

  add(name, text) {
    if (typeof text === 'string') this.rules.push(' .' + name + '{' + text + '}\n');
  }

  css() {
    return this.rules.join('');
  }
}

// A byte budget alone leaves small logos and picture bullets unbounded.
// Base64 and encoded SVG data URLs contain ASCII characters only.
export class ImageCache {
  constructor(maxBytes = 8 * 1024 * 1024, maxEntries = 64) {
    this.items = new Map();
    this.bytes = 0;
    this.maxBytes = maxBytes;
    this.maxEntries = maxEntries;
  }

  async load(path, decode) {
    if (this.items.has(path)) {
      const hit = this.items.get(path);
      this.items.delete(path);
      this.items.set(path, hit);
      return hit;
    }
    const value = await decode();
    if (!value || value.length > this.maxBytes || this.maxEntries < 1) return value;
    // Multiple consumers may have completed the same load while decoding.
    if (this.items.has(path)) return this.items.get(path);
    while (this.items.size >= this.maxEntries || this.bytes + value.length > this.maxBytes) {
      const oldest = this.items.keys().next().value;
      this.bytes -= this.items.get(oldest).length;
      this.items.delete(oldest);
    }
    this.items.set(path, value);
    this.bytes += value.length;
    return value;
  }
}

export async function createRenderContext(parts, settings = {}, ie11 = false) {
  return {
    parts, zip: parts.zip, settings, ie11,
    ...await parts.metadata(settings.incSlide),
    styles: new SlideStyles(),
    images: new ImageCache(),
    mediaCache: new Map(),
    drawingPrefix: Number.isSafeInteger(settings.instance) ? 'v' + settings.instance + '_' : '',
    nextDrawing: 0,
    nextChart: 0,
  };
}
