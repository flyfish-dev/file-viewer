import type { MsgAddressRole, MsgAddressWitness, MsgFields, MsgReaderLike } from './msg.js';
import type { MsgStorage, MsgStream } from './msgCfb.js';
import { decode } from './msgCodec.js';
import { embeddedMessage } from './msgEmbedded.js';
export { decode, resolveEncoding, strictDecoder } from './msgCodec.js';

// MS-OXPROPS. Read only properties consumed by the email view. In particular,
// attachment content is a lazy stream, never a string or a metadata field.
const strings: Record<number, string> = {
  0x001a: 'messageClass', 0x0037: 'subject', 0x007d: 'headers',
  0x0c1a: 'senderName', 0x0c1f: 'senderEmail', 0x5d01: 'senderSmtpAddress',
  0x5d02: 'sentRepresentingSmtpAddress', 0x1000: 'body', 0x1013: 'bodyHtml',
  0x1035: 'messageId', 0x3001: 'name', 0x3003: 'email', 0x39fe: 'smtpAddress',
  0x3703: 'extension', 0x3704: 'fileNameShort', 0x3707: 'fileName',
  0x370e: 'attachMimeTag', 0x3712: 'pidContentId',
};
const dates: Record<number, string> = {
  0x0039: 'clientSubmitTime', 0x0e06: 'messageDeliveryTime', 0x3007: 'creationTime',
};

// MS-OXMSG 2.4. Variable-length entries here hold sizes and flags. Their
// values come from __substg1.0 streams, never from these eight bytes.
function readProperties(fields: MsgFields, stream: MsgStream, header: number) {
  if (stream.size < header || (stream.size - header) % 16 || stream.size > 2 * 1024 * 1024)
    throw new Error('Invalid MSG property stream.');
  const data = new DataView(stream.read().buffer);
  for (let i = header; i < stream.size; i += 16) {
    const tag = data.getUint32(i, true);
    if (!tag) break;
    const value = data.getUint32(i + 8, true);
    if (tag === 0x0c150003) fields.recipType = value;
    if (tag === 0x3ffd0003) fields.messageCodepage = value;
    if (tag === 0x3fde0003) fields.internetCodepage = value;
    if (tag === 0x7ffe000b) fields.attachmentHidden = !!(value & 0xffff);
    const date = dates[tag >>> 16];
    if (date && (tag & 0xffff) === 0x40) {
      const ticks = value + data.getUint32(i + 12, true) * 2 ** 32;
      fields[date] = new Date((ticks - 116444736000000000) / 10000).toUTCString();
    }
  }
}

// An independent name witness is valid only for the same MAPI mailbox and
// recipient role. Read the SMTP property directly before row-order decoding.
function addressWitness(storage: MsgStorage, tags: readonly string[], roles: readonly MsgAddressRole[]): MsgAddressWitness | undefined {
  for (const tag of tags) {
    const streams = storage.children.filter((item): item is MsgStream => 'read' in item &&
      (item.name.toUpperCase() === '__SUBSTG1.0_' + tag + '001E' || item.name.toUpperCase() === '__SUBSTG1.0_' + tag + '001F'));
    const values: string[] = [];
    for (const type of ['001F', '001E']) {
      const matching = streams.filter(item => item.name.toUpperCase().endsWith(type));
      if (matching.length > 1) return;
      if (!matching.length) continue;
      const stream = matching[0];
      if (stream.size > 4096) return;
      const raw = decode(stream.read(), type === '001F' ? 'utf-16le' : undefined);
      // The supplemental sent-representing email retains only trailing-NUL
      // removal; ordinary MAPI strings stop at the first terminator.
      values.push(tag === '0065' ? raw.replace(/\0+$/, '') : raw.split('\0', 1)[0]);
    }
    // The display chooses Unicode before ANSI when both are supplied. An
    // ambiguous representation (including case-variant duplicate streams)
    // cannot prove a mailbox independently of that display order.
    const value = values[0];
    if (values.some(candidate => candidate !== value)) return;
    // Match normalizeMsg's SMTP-or-email precedence: only a missing or empty
    // preferred address lets the actual displayed address fall back. A
    // nonempty non-SMTP address is not proof for any lower-priority mailbox.
    if (!value) continue;
    return /^[!-~]+@[a-z0-9.-]+$/i.test(value) ? { mailbox: value, roles } : undefined;
  }
}

export default class MsgReader implements MsgReaderLike {
  private attachments = new Map<MsgFields, () => Uint8Array>();

  constructor(
    private root: MsgStorage,
    private limit: number,
    private ansiEncoding: string | undefined,
    private supplemental: (fields: MsgFields, tag: number, stream: MsgStream, address?: MsgAddressWitness) => void,
    private bodyHints?: {
      plain?: (bytes: Uint8Array) => string | undefined;
      html?: (bytes: Uint8Array) => string | undefined;
      fromRtf?: (bytes: Uint8Array, previous: string, field?: string, address?: MsgAddressWitness) => string | undefined;
    },
  ) {}

  private attach(fields: MsgFields, load: () => Uint8Array) {
    if (this.attachments.has(fields)) throw new Error('Ambiguous MSG attachment data.');
    this.attachments.set(fields, load);
  }

  getAttachment(attachment: MsgFields) {
    const load = this.attachments.get(attachment);
    if (!load) throw new Error('MSG attachment data is not embedded.');
    return { fileName: attachment.fileName || '', content: load() };
  }

  getFileData() {
    return this.fields(this.root, 'msg');
  }

  private fields(storage: MsgStorage, kind: 'msg' | 'recipient' | 'attachment'): MsgFields {
    const fields: MsgFields = { dataType: kind };
    // The CFB sibling tree is balanced by name length, not by row order.
    const children = storage.children.slice().sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const item of children) {
      if ('children' in item) {
        if (kind === 'msg' && item.name.startsWith('__recip_version1.0'))
          (fields.recipients ??= []).push(this.fields(item, 'recipient'));
        if (kind === 'msg' && item.name.startsWith('__attach_version1.0'))
          (fields.attachments ??= []).push(this.fields(item, 'attachment'));
        if (kind === 'attachment' && /^__substg1\.0_3701000d$/i.test(item.name)) {
          fields.innerMsgContent = true;
          this.attach(fields, () => embeddedMessage(item, this.root, this.limit));
        }
        continue;
      }
      if (item.name === '__properties_version1.0') {
        readProperties(fields, item, kind === 'msg' ? 32 : 8);
        continue;
      }
      const match = /^__substg1\.0_([0-9a-f]{8})$/i.exec(item.name);
      if (!match) continue;
      const tag = parseInt(match[1], 16);
      const type = tag & 0xffff;
      if (type === 0x1f || type === 0x1e) {
        const key = strings[tag >>> 16];
        if (!key) {
          const address = type === 0x1e && !this.ansiEncoding && this.bodyHints?.fromRtf && tag >>> 16 === 0x0042 && kind === 'msg'
            ? addressWitness(storage, ['5D02', '0065'], ['from']) : undefined;
          this.supplemental(fields, tag, item, address);
        } else {
          const raw = item.read();
          const charset = type === 0x1f ? 'utf-16le' : this.ansiEncoding;
          const previous = decode(raw, charset);
          const declaredBody = key === 'body' ? this.bodyHints?.plain : key === 'bodyHtml' ? this.bodyHints?.html : undefined;
          const role = kind === 'recipient' && fields.recipType === 1 ? 'to'
            : kind === 'recipient' && fields.recipType === 2 ? 'cc' : kind === 'recipient' && fields.recipType === 3 ? 'bcc' : undefined;
          const address = !charset && this.bodyHints?.fromRtf
            ? key === 'senderName' && kind === 'msg' ? addressWitness(storage, ['5D01', '0C1F'], ['sender', 'from'])
              : key === 'name' && role ? addressWitness(storage, ['39FE', '3003'], [role]) : undefined
            : undefined;
          const value = !charset ? declaredBody?.(raw) ?? (key !== 'bodyHtml' ? this.bodyHints?.fromRtf?.(raw, previous, key, address) : undefined) : undefined;
          fields[key] = (value ?? previous).split('\0', 1)[0];
        }
      } else if (tag === 0x10130102) fields.html = item.read();
      else if (kind === 'attachment' && tag === 0x37010102) {
        fields.contentLength = item.size;
        this.attach(fields, item.read);
      }
    }
    return fields;
  }
}
