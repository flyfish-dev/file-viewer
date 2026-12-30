// The same typed codec protocol implementation runs in either a module or
// classic dedicated Worker. The entry supplies its same-origin WASM URL.
(() => {
  type HeifModule = import('./factory-types.js').HeifModule;
  function installHeicWorker(
    createLibHeif: (options: { wasmBinary: Uint8Array }) => HeifModule,
    embedHeicRgbProfile: (png: Blob, profile?: Uint8Array<ArrayBuffer>) => Promise<Blob>,
    wasmUrl: URL
  ) {
    const MAX_INPUT = 64 * 1024 * 1024;
    const MAX_PIXELS = 64_000_000;
    const MAX_EDGE = 32768;
    const MAX_PROFILE = 4 * 1024 * 1024;

    function ensure(condition: unknown, message: string): asserts condition {
      if (!condition) throw new Error(message);
    }

    type DecodedPixels = { kind: 'rgba'; width: number; height: number; pixels: Uint8ClampedArray<ArrayBuffer>; profile?: Uint8Array<ArrayBuffer> };
    type HeicReply = { kind: 'png'; blob: Blob } | DecodedPixels | { kind: 'error'; message: string };
    type WorkerScope = {
      onmessage: ((event: MessageEvent<ArrayBuffer | Blob>) => void) | null;
      postMessage(message: HeicReply, transfer?: Transferable[]): void;
    };
    const worker = self as unknown as WorkerScope;

    /** Read the public wasm32 C API: offsets 0..11 hold the returned heif_error;
     * nonoverlapping cells at 24, 32, 36 and 40 hold the item ID, handles, and stride. */
    function decodeFirst(lib: HeifModule, bytes: ArrayBuffer): DecodedPixels {
      let context = 0, input = 0, result = 0, handle = 0, image = 0, profileBuffer = 0;
      // Growable WASM memory invalidates previously captured HEAP views; always
      // retrieve the current view from the module after any allocation or decode.
      const value = (offset: number) => lib.HEAPU32[(result + offset) >>> 2];
      const check = (operation: string) => ensure(value(0) === 0, `${operation} (libheif ${value(0)}:${value(4)})`);
      try {
        context = lib._heif_context_alloc();
        input = lib._malloc(bytes.byteLength);
        result = lib._malloc(48);
        ensure(context && input && result, 'Not enough memory for HEIC');
        lib.HEAPU8.set(new Uint8Array(bytes), input);
        lib._heif_context_read_from_memory_without_copy(result, context, input, bytes.byteLength, 0);
        check('Cannot read HEIC');

        // Collections historically show the first top-level item. A later declared
        // primary image (or an auxiliary gain map) must not replace this first item.
        ensure(lib._heif_context_get_list_of_top_level_image_IDs(context, result + 24, 1) === 1, 'HEIC has no top-level image');
        lib._heif_context_get_image_handle(result, context, value(24), result + 32);
        check('Cannot open first HEIC image');
        handle = value(32);
        ensure(handle, 'Missing HEIC image handle');
        const width = lib._heif_image_handle_get_width(handle);
        const height = lib._heif_image_handle_get_height(handle);
        ensure(width > 0 && height > 0 && width <= MAX_EDGE && height <= MAX_EDGE && width * height <= MAX_PIXELS, 'HEIC preview is too large');

        const size = lib._heif_image_handle_get_raw_color_profile_size(handle);
        ensure(size >= 0 && size <= MAX_PROFILE, 'HEIC color profile is too large');
        let profile: Uint8Array<ArrayBuffer> | undefined;
        if (size) {
          profileBuffer = lib._malloc(size);
          ensure(profileBuffer, 'Not enough memory for HEIC color profile');
          lib._heif_image_handle_get_raw_color_profile(result, handle, profileBuffer);
          check('Cannot read HEIC color profile');
          const raw = lib.HEAPU8.slice(profileBuffer, profileBuffer + size);
          ensure(raw.length >= 128 && String.fromCharCode(...raw.subarray(36, 40)) === 'acsp', 'Invalid HEIC color profile');
          // Only RGB profiles describe the RGB output plane. For other valid input
          // profiles keep the previous untagged RGB fallback rather than applying
          // a grayscale or device-space profile to converted three-channel pixels.
          if (String.fromCharCode(...raw.subarray(16, 20)) === 'RGB ') profile = raw;
        }

        lib._heif_decode_image(result, handle, result + 36, lib.heif_colorspace.heif_colorspace_RGB.value,
          lib.heif_chroma.heif_chroma_interleaved_RGBA.value, 0);
        check('Cannot decode HEIC');
        image = value(36);
        ensure(image, 'Missing decoded HEIC image');
        const channel = lib.heif_channel.heif_channel_interleaved.value;
        ensure(width === lib._heif_image_get_width(image, channel) && height === lib._heif_image_get_height(image, channel), 'Invalid decoded HEIC dimensions');
        const plane = lib._heif_image_get_plane_readonly(image, channel, result + 40);
        const stride = value(40), rowBytes = 4 * width;
        ensure(plane > 0 && stride >= rowBytes && plane + (height - 1) * stride + rowBytes <= lib.HEAPU8.length,
          'Invalid HEIC output plane');
        const pixels = new Uint8ClampedArray(width * height * 4);
        for (let y = 0; y < height; y++) {
          const row = plane + y * stride;
          pixels.set(lib.HEAPU8.subarray(row, row + rowBytes), y * rowBytes);
        }
        return { kind: 'rgba', width, height, pixels, profile };
      } finally {
        // The context borrows the input until release: free that input last.
        if (profileBuffer) lib._free(profileBuffer);
        if (image) lib._heif_image_release(image);
        if (handle) lib._heif_image_handle_release(handle);
        if (context) lib._heif_context_free(context);
        if (input) lib._free(input);
        if (result) lib._free(result);
      }
    }

    // The DOM fallback sends its encoded PNG back rather than duplicating color
    // profile rewriting on the main thread. Only this Worker owns the profile.
    let pendingProfile: Uint8Array<ArrayBuffer> | null | undefined;
    worker.onmessage = async ({ data }) => {
      try {
        if (data instanceof Blob) {
          ensure(pendingProfile !== undefined, 'Unexpected HEIC canvas reply');
          const profile = pendingProfile || undefined;
          pendingProfile = undefined;
          worker.postMessage({ kind: 'png', blob: await embedHeicRgbProfile(data, profile) });
          return;
        }
        ensure(data instanceof ArrayBuffer && data.byteLength && data.byteLength <= MAX_INPUT, 'Invalid HEIC input size');
        const response = await fetch(wasmUrl, { mode: 'same-origin', redirect: 'error', credentials: 'same-origin' });
        ensure(response.ok, 'The self-hosted HEIC decoder was not found');
        const lib = createLibHeif({ wasmBinary: new Uint8Array(await response.arrayBuffer()) });
        const decoded = decodeFirst(lib, data);
        const { width, height, pixels, profile } = decoded;
        if (typeof OffscreenCanvas === 'undefined' || typeof OffscreenCanvas.prototype.convertToBlob !== 'function') {
          pendingProfile = profile || null;
          worker.postMessage({ kind: 'rgba', width, height, pixels }, [pixels.buffer]);
          return;
        }

        const canvas = new OffscreenCanvas(width, height);
        try {
          const context = canvas.getContext('2d');
          ensure(context, 'HEIC preview requires a 2D canvas');
          context.putImageData(new ImageData(pixels, width, height), 0, 0);
          const blob = await embedHeicRgbProfile(await canvas.convertToBlob({ type: 'image/png' }), profile);
          worker.postMessage({ kind: 'png', blob });
        } finally { canvas.width = canvas.height = 1; }
      } catch (error) {
        worker.postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    };
  }
  Object.defineProperty(globalThis, Symbol.for('file-viewer/heif/install'), { value: installHeicWorker });
})();
