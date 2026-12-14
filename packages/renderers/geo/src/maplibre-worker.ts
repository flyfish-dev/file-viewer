import type * as MapLibre from 'maplibre-gl';

let workerUrl: Promise<string> | undefined;

async function createWorkerUrl(): Promise<string> {
  const { maplibreWorkerGzip, maplibreWorkerLicense } = await import('./maplibre-worker-source.js');
  const binary = atob(maplibreWorkerGzip);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const body = await new Response(stream).blob();
  return URL.createObjectURL(new Blob([maplibreWorkerLicense, body], { type: 'text/javascript' }));
}

export async function configureMapLibreWorker(
  engine: typeof MapLibre | Promise<typeof MapLibre>
): Promise<typeof MapLibre> {
  // The pool outlives individual maps. Decode once, in parallel with the lazy engine import.
  // A failed decode must not disable the map engine for later documents.
  workerUrl ??= createWorkerUrl().catch(error => {
    workerUrl = undefined;
    throw error;
  });
  const [maplibre, url] = await Promise.all([engine, workerUrl]);
  maplibre.setWorkerUrl(url);
  return maplibre;
}
