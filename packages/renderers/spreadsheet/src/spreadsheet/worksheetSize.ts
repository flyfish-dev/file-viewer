// Read only the bounded ZIP directory, never inflate a worksheet on the UI thread.
// Unknown, split, malformed and ZIP64 archives use the normal reader.
export const largestWorksheetPart = (buffer: ArrayBuffer): number => {
  if (buffer.byteLength < 22) return 0
  const view = new DataView(buffer)
  if (view.getUint32(0, true) !== 0x04034b50) return 0
  const u16 = (offset: number) => view.getUint16(offset, true)
  const u32 = (offset: number) => view.getUint32(offset, true)
  const end = buffer.byteLength - 22
  const lower = Math.max(0, end - 65535)
  let last = end
  for (; last >= lower; last--) if (u32(last) === 0x06054b50 && last + 22 + u16(last + 20) === buffer.byteLength) break
  if (last < lower || u16(last + 4) || u16(last + 6) || u16(last + 8) !== u16(last + 10)) return 0
  const count = u16(last + 10)
  let offset = u32(last + 16), largest = 0
  if (count === 65535 || offset + u32(last + 12) !== last) return 0
  for (let i = 0; i < count; i++) {
    if (offset + 46 > last || u32(offset) !== 0x02014b50) return 0
    const length = u16(offset + 28), next = offset + 46 + length + u16(offset + 30) + u16(offset + 32)
    if (next > last) return 0
    if (length > 18 && length < 160) {
      const name = String.fromCharCode(...new Uint8Array(buffer, offset + 46, length))
      const raw = u32(offset + 24)
      if (/^xl\/worksheets\/[^/]+\.xml$/.test(name) && raw !== 0xffffffff) largest = Math.max(largest, raw)
    }
    offset = next
  }
  return offset === last ? largest : 0
}

export const STYLE_COMPACTION_MIN = 4 * 1024 * 1024
