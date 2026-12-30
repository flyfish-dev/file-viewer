// Shared by both Worker entry forms. No ES module syntax in the emitted script.
(() => {
  // The browser's PNG encoder labels the supplied RGBA values as sRGB even when
  // they still use the file's RGB primaries. Reattach the original profile; the
  // browser then performs one color conversion on display. Never retag grayscale
  // or non-RGB profiles onto an RGBA PNG.
  const replacedColorChunks = new Set([0x69434350, 0x73524742, 0x63494350, 0x67414d41, 0x6348524d]);

  const uint32be = (value: number): Uint8Array<ArrayBuffer> => {
    const bytes = new Uint8Array(4);
    new DataView(bytes.buffer).setUint32(0, value);
    return bytes;
  };

  function pngCrc(bytes: Uint8Array): number {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (~crc) >>> 0;
  }

  async function embedHeicRgbProfile(png: Blob, profile?: Uint8Array<ArrayBuffer>): Promise<Blob> {
    if (!profile) return png;
    const stream = new Blob([profile]).stream().pipeThrough(new CompressionStream('deflate'));
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
    // Four-byte chunk type, profile name "ICC", NUL separator, deflate method.
    const data = new Uint8Array(9 + compressed.length);
    data.set([105, 67, 67, 80, 73, 67, 67, 0, 0]);
    data.set(compressed, 9);
    const iccp = [uint32be(data.length - 4), data, uint32be(pngCrc(data))];
    const bytes = new Uint8Array(await png.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const parts: BlobPart[] = [bytes.subarray(0, 8)];
    for (let offset = 8; offset < bytes.length;) {
      if (offset + 12 > bytes.length) throw new Error('Invalid canvas PNG');
      const end = offset + 12 + view.getUint32(offset);
      if (end > bytes.length) throw new Error('Invalid canvas PNG chunk');
      const type = view.getUint32(offset + 4);
      if (!replacedColorChunks.has(type)) parts.push(bytes.subarray(offset, end));
      if (type === 0x49484452) parts.push(...iccp); // IHDR
      offset = end;
    }
    return new Blob(parts, { type: 'image/png' });
  }
  Object.defineProperty(globalThis, Symbol.for('file-viewer/heif/profile'), { value: embedHeicRgbProfile });
})();
