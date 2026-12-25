/**
 * Extracts and re-injects original audio container metadata tags (ID3v2/ID3v1 for MP3,
 * VORBIS_COMMENT / PICTURE / CUESHEET / APPLICATION blocks for FLAC, LIST/INFO & id3 chunks for WAV)
 * so in-place Quick Save preserves artwork, artist, title, album, BPM, etc.
 */

export interface PreservedAudioTags {
  format: 'mp3' | 'flac' | 'wav';
  /** MP3: raw ID3v2 header bytes (starts with "ID3"). */
  id3v2?: Uint8Array;
  /** MP3: raw 128-byte ID3v1 trailer (starts with "TAG"). */
  id3v1?: Uint8Array;
  /** FLAC: raw metadata blocks (excluding STREAMINFO=0 and SEEKTABLE=3 and PADDING=1). */
  flacBlocks?: Array<{ blockType: number; payload: Uint8Array }>;
  /** WAV: raw extra RIFF chunks (LIST, id3 , ID3 , bext, iXML). */
  wavChunks?: Uint8Array[];
}

export function extractPreservedTags(rawBytes: Uint8Array, ext: string): PreservedAudioTags | null {
  const lower = ext.toLowerCase();
  if (lower === 'mp3') return extractMp3Tags(rawBytes);
  if (lower === 'flac') return extractFlacTags(rawBytes);
  if (lower === 'wav') return extractWavTags(rawBytes);
  return null;
}

export function applyPreservedTags(
  encodedBytes: Uint8Array,
  format: string,
  tags?: PreservedAudioTags | null
): Uint8Array {
  if (!tags || tags.format !== format.toLowerCase()) return encodedBytes;
  try {
    if (tags.format === 'mp3') return injectMp3Tags(encodedBytes, tags);
    if (tags.format === 'flac') return injectFlacTags(encodedBytes, tags);
    if (tags.format === 'wav') return injectWavTags(encodedBytes, tags);
  } catch {
    return encodedBytes;
  }
  return encodedBytes;
}

function extractMp3Tags(data: Uint8Array): PreservedAudioTags | null {
  let id3v2: Uint8Array | undefined;
  let id3v1: Uint8Array | undefined;

  if (data.length >= 10 && data[0] === 0x49 && data[1] === 0x44 && data[2] === 0x33) {
    // ID3v2 syncsafe size
    const size =
      ((data[6] & 0x7f) << 21) |
      ((data[7] & 0x7f) << 14) |
      ((data[8] & 0x7f) << 7) |
      (data[9] & 0x7f);
    const hasFooter = (data[5] & 0x10) !== 0;
    const totalLen = 10 + size + (hasFooter ? 10 : 0);
    if (totalLen <= data.length) {
      id3v2 = data.slice(0, totalLen);
    }
  }

  if (data.length >= 128) {
    const start = data.length - 128;
    if (data[start] === 0x54 && data[start + 1] === 0x41 && data[start + 2] === 0x47) {
      id3v1 = data.slice(start);
    }
  }

  if (!id3v2 && !id3v1) return null;
  return { format: 'mp3', id3v2, id3v1 };
}

function injectMp3Tags(encoded: Uint8Array, tags: PreservedAudioTags): Uint8Array {
  // Strip any existing ID3v2 header from encoded bytes first
  let bodyStart = 0;
  if (encoded.length >= 10 && encoded[0] === 0x49 && encoded[1] === 0x44 && encoded[2] === 0x33) {
    const size =
      ((encoded[6] & 0x7f) << 21) |
      ((encoded[7] & 0x7f) << 14) |
      ((encoded[8] & 0x7f) << 7) |
      (encoded[9] & 0x7f);
    const hasFooter = (encoded[5] & 0x10) !== 0;
    const totalLen = 10 + size + (hasFooter ? 10 : 0);
    if (totalLen <= encoded.length) bodyStart = totalLen;
  }
  const body = encoded.subarray(bodyStart);
  const headLen = tags.id3v2?.length ?? 0;
  const tailLen = tags.id3v1?.length ?? 0;
  const out = new Uint8Array(headLen + body.length + tailLen);
  if (tags.id3v2) out.set(tags.id3v2, 0);
  out.set(body, headLen);
  if (tags.id3v1) out.set(tags.id3v1, headLen + body.length);
  return out;
}

function extractFlacTags(data: Uint8Array): PreservedAudioTags | null {
  // Magic "fLaC"
  if (
    data.length < 42 ||
    data[0] !== 0x66 ||
    data[1] !== 0x4c ||
    data[2] !== 0x61 ||
    data[3] !== 0x43
  ) {
    return null;
  }
  const flacBlocks: Array<{ blockType: number; payload: Uint8Array }> = [];
  let offset = 4;
  while (offset + 4 <= data.length) {
    const headerByte = data[offset];
    const isLast = (headerByte & 0x80) !== 0;
    const blockType = headerByte & 0x7f;
    const len = (data[offset + 1] << 16) | (data[offset + 2] << 8) | data[offset + 3];
    offset += 4;
    if (offset + len > data.length) break;
    // Keep APPLICATION(2), VORBIS_COMMENT(4), CUESHEET(5), PICTURE(6)
    if (blockType === 2 || blockType === 4 || blockType === 5 || blockType === 6) {
      flacBlocks.push({ blockType, payload: data.slice(offset, offset + len) });
    }
    offset += len;
    if (isLast) break;
  }
  if (flacBlocks.length === 0) return null;
  return { format: 'flac', flacBlocks };
}

function injectFlacTags(encoded: Uint8Array, tags: PreservedAudioTags): Uint8Array {
  const blocks = tags.flacBlocks;
  if (!blocks || blocks.length === 0) return encoded;
  if (
    encoded.length < 42 ||
    encoded[0] !== 0x66 ||
    encoded[1] !== 0x4c ||
    encoded[2] !== 0x61 ||
    encoded[3] !== 0x43
  ) {
    return encoded;
  }

  // Parse STREAMINFO + skip any existing metadata blocks from newly encoded FLAC
  const firstType = encoded[4] & 0x7f;
  const firstLen = (encoded[5] << 16) | (encoded[6] << 8) | encoded[7];
  if (firstType !== 0 || 8 + firstLen > encoded.length) return encoded;

  const streamInfoPayload = encoded.subarray(8, 8 + firstLen);
  let audioStart = 4;
  while (audioStart + 4 <= encoded.length) {
    const isLast = (encoded[audioStart] & 0x80) !== 0;
    const len = (encoded[audioStart + 1] << 16) | (encoded[audioStart + 2] << 8) | encoded[audioStart + 3];
    audioStart += 4 + len;
    if (isLast) break;
  }
  if (audioStart > encoded.length) return encoded;
  const audioFrames = encoded.subarray(audioStart);

  let extraBytes = 0;
  for (const b of blocks) extraBytes += 4 + b.payload.length;
  const out = new Uint8Array(4 + 4 + streamInfoPayload.length + extraBytes + audioFrames.length);
  let pos = 0;
  // "fLaC"
  out[pos++] = 0x66;
  out[pos++] = 0x4c;
  out[pos++] = 0x61;
  out[pos++] = 0x43;
  // STREAMINFO (isLast = 0 because our preserved blocks follow)
  out[pos++] = 0x00;
  out[pos++] = (streamInfoPayload.length >> 16) & 0xff;
  out[pos++] = (streamInfoPayload.length >> 8) & 0xff;
  out[pos++] = streamInfoPayload.length & 0xff;
  out.set(streamInfoPayload, pos);
  pos += streamInfoPayload.length;

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const isLast = i === blocks.length - 1;
    out[pos++] = (isLast ? 0x80 : 0x00) | (b.blockType & 0x7f);
    out[pos++] = (b.payload.length >> 16) & 0xff;
    out[pos++] = (b.payload.length >> 8) & 0xff;
    out[pos++] = b.payload.length & 0xff;
    out.set(b.payload, pos);
    pos += b.payload.length;
  }

  out.set(audioFrames, pos);
  return out;
}

function extractWavTags(data: Uint8Array): PreservedAudioTags | null {
  if (
    data.length < 12 ||
    data[0] !== 0x52 ||
    data[1] !== 0x49 ||
    data[2] !== 0x46 ||
    data[3] !== 0x46 ||
    data[8] !== 0x57 ||
    data[9] !== 0x41 ||
    data[10] !== 0x56 ||
    data[11] !== 0x45
  ) {
    return null;
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const wavChunks: Uint8Array[] = [];
  let offset = 12;
  while (offset + 8 <= data.length) {
    const id = String.fromCharCode(data[offset], data[offset + 1], data[offset + 2], data[offset + 3]);
    const size = view.getUint32(offset + 4, true);
    const padded = size + (size & 1);
    if (offset + 8 + size > data.length) break;
    if (id === 'LIST' || id === 'id3 ' || id === 'ID3 ' || id === 'bext' || id === 'iXML') {
      const end = Math.min(data.length, offset + 8 + padded);
      const chunk = new Uint8Array(8 + padded);
      chunk.set(data.subarray(offset, end), 0);
      wavChunks.push(chunk);
    }
    offset += 8 + padded;
  }
  if (wavChunks.length === 0) return null;
  return { format: 'wav', wavChunks };
}

function injectWavTags(encoded: Uint8Array, tags: PreservedAudioTags): Uint8Array {
  const chunks = tags.wavChunks;
  if (!chunks || chunks.length === 0 || encoded.length < 12) return encoded;
  let extra = 0;
  for (const c of chunks) extra += c.length;
  const padEncoded = encoded.length & 1;
  const out = new Uint8Array(encoded.length + padEncoded + extra);
  out.set(encoded, 0);
  let pos = encoded.length + padEncoded;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  // Update RIFF chunk size at bytes 4..7
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(4, out.length - 8, true);
  return out;
}
