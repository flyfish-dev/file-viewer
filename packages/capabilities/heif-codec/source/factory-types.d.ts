export interface HeifModule {
    HEAPU8: Uint8Array;
    HEAPU32: Uint32Array;
    heif_colorspace: { heif_colorspace_RGB: { value: number } };
    heif_chroma: { heif_chroma_interleaved_RGBA: { value: number } };
    heif_channel: { heif_channel_interleaved: { value: number } };
    _malloc(bytes: number): number;
    _free(pointer: number): void;
    _heif_context_alloc(): number;
    _heif_context_free(context: number): void;
    _heif_context_read_from_memory_without_copy(error: number, context: number, input: number, length: number, options: number): void;
    _heif_context_get_list_of_top_level_image_IDs(context: number, ids: number, capacity: number): number;
    _heif_context_get_image_handle(error: number, context: number, id: number, result: number): void;
    _heif_image_handle_get_width(handle: number): number;
    _heif_image_handle_get_height(handle: number): number;
    _heif_image_handle_get_raw_color_profile_size(handle: number): number;
    _heif_image_handle_get_raw_color_profile(error: number, handle: number, destination: number): void;
    _heif_decode_image(error: number, handle: number, result: number, colorSpace: number, chroma: number, options: number): void;
    _heif_image_get_width(image: number, channel: number): number;
    _heif_image_get_height(image: number, channel: number): number;
    _heif_image_get_plane_readonly(image: number, channel: number, strideOut: number): number;
    _heif_image_release(image: number): void;
    _heif_image_handle_release(handle: number): void;
  }
