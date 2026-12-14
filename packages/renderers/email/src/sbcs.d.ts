declare module 'iconv-lite/encodings/sbcs-data*.js' {
  const entries: Record<string, string | { type: '_sbcs'; chars: string } | undefined>;
  export default entries;
}
