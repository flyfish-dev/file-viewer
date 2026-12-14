export const finitePositiveInteger = (value: unknown, label: string) => {
  const number = typeof value === 'number' ? value : Number.parseInt(String(value || ''), 10);
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error(`DICOM ${label} must be a positive integer.`);
  }
  return number;
};

export const finiteNumber = (value: unknown, fallback: number) => {
  const number = typeof value === 'number' ? value : Number.parseFloat(String(value || ''));
  return Number.isFinite(number) ? number : fallback;
};

// Cornerstone starts the entire pool at registration. A single viewer requests
// one frame at a time. Hosts with concurrent previews can opt into more workers.
export function resolveCodecWorkerCount(requested?: number) {
  if (requested === undefined) return 1;
  return Math.min(4, finitePositiveInteger(requested, 'codec worker count'));
}
