import { Mp3Encoder } from '@breezystack/lamejs';
import OpusScript from 'opusscript';

// Gemini TTS returns 16-bit mono PCM: a WAV file (RIFF header) for unary calls,
// headerless `audio/L16;rate=24000` when streaming. Telegram shows a proper voice
// message (waveform, playback speed) only for OGG/Opus, so that is what we produce —
// in pure JS/WASM (libopus via opusscript), no ffmpeg binary needed on serverless.
// MP3 stays as a fallback: sendVoice accepts it, just without the nice player.

export type Pcm = { samples: Int16Array; sampleRate: number };

function readAscii(view: DataView, offset: number, length: number) {
  let s = '';
  for (let i = 0; i < length; i++) s += String.fromCharCode(view.getUint8(offset + i));
  return s;
}

function toInt16(view: DataView, offset: number, byteLength: number): Int16Array {
  const out = new Int16Array(Math.floor(byteLength / 2));
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(offset + i * 2, true);
  return out;
}

export function decodeTtsAudio(bytes: Uint8Array, mimeType = ''): Pcm {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength >= 12 && readAscii(view, 0, 4) === 'RIFF' && readAscii(view, 8, 4) === 'WAVE') {
    let sampleRate = 24000;
    let offset = 12;
    while (offset + 8 <= bytes.byteLength) {
      const id = readAscii(view, offset, 4);
      const size = view.getUint32(offset + 4, true);
      const body = offset + 8;
      if (id === 'fmt ') {
        const channels = view.getUint16(body + 2, true);
        const bits = view.getUint16(body + 14, true);
        if (channels !== 1 || bits !== 16) throw new Error(`Unsupported WAV: ${channels}ch ${bits}bit`);
        sampleRate = view.getUint32(body + 4, true);
      } else if (id === 'data') {
        // Streaming-style WAVs may carry a 0/0xFFFFFFFF size: read to the end then.
        const length = size === 0 || size === 0xffffffff ? bytes.byteLength - body : Math.min(size, bytes.byteLength - body);
        return { samples: toInt16(view, body, length), sampleRate };
      }
      offset = body + size + (size % 2);
    }
    throw new Error('WAV has no data chunk');
  }
  const rate = /rate=(\d+)/i.exec(mimeType)?.[1];
  return { samples: toInt16(view, 0, bytes.byteLength), sampleRate: rate ? Number(rate) : 24000 };
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function encodeMp3({ samples, sampleRate }: Pcm, kbps = 64): Uint8Array {
  const encoder = new Mp3Encoder(1, sampleRate, kbps);
  const chunks: Uint8Array[] = [];
  const block = 1152 * 16;
  for (let i = 0; i < samples.length; i += block) {
    const chunk = encoder.encodeBuffer(samples.subarray(i, i + block));
    if (chunk.length) chunks.push(chunk);
  }
  const tail = encoder.flush();
  if (tail.length) chunks.push(tail);
  return concat(chunks);
}

// ---- Ogg/Opus (RFC 7845) ---------------------------------------------------

const OPUS_RATES = [8000, 12000, 16000, 24000, 48000] as const;
type OpusRate = (typeof OPUS_RATES)[number];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    table[i] = r >>> 0;
  }
  return table;
})();

/** Ogg's CRC-32: polynomial 0x04C11DB7, no reflection, initial value 0. */
export function oggCrc(bytes: Uint8Array): number {
  let crc = 0;
  for (const b of bytes) crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ b) & 0xff]!) >>> 0;
  return crc;
}

function oggPage(opts: { packets: Uint8Array[]; granule: bigint; serial: number; seq: number; flags: number }): Uint8Array {
  const lacing: number[] = [];
  for (const p of opts.packets) {
    let left = p.length;
    while (left >= 255) {
      lacing.push(255);
      left -= 255;
    }
    lacing.push(left); // a packet whose length is a multiple of 255 ends with a 0 segment
  }
  if (lacing.length > 255) throw new Error('Ogg page has too many segments');
  const body = concat(opts.packets);
  const page = new Uint8Array(27 + lacing.length + body.length);
  const view = new DataView(page.buffer);
  page.set([0x4f, 0x67, 0x67, 0x53]); // "OggS"
  view.setUint8(4, 0); // version
  view.setUint8(5, opts.flags);
  view.setBigInt64(6, opts.granule, true);
  view.setUint32(14, opts.serial, true);
  view.setUint32(18, opts.seq, true);
  view.setUint32(22, 0, true); // CRC placeholder
  view.setUint8(26, lacing.length);
  page.set(lacing, 27);
  page.set(body, 27 + lacing.length);
  view.setUint32(22, oggCrc(page), true);
  return page;
}

const ascii = (s: string) => new TextEncoder().encode(s);

/** PCM → OGG/Opus voice note (mono, 20 ms frames). */
export function encodeOggOpus({ samples, sampleRate }: Pcm, bitrate = 32_000): Uint8Array {
  if (!(OPUS_RATES as readonly number[]).includes(sampleRate)) throw new Error(`Opus cannot encode ${sampleRate} Hz`);
  const encoder = new OpusScript(sampleRate as OpusRate, 1, OpusScript.Application.VOIP);
  try {
    encoder.setBitrate(bitrate);
    const frame = sampleRate / 50; // 20 ms
    const granulePerFrame = 960; // granule positions always count 48 kHz samples
    const preSkip = 312; // encoder lookahead, in 48 kHz samples
    const serial = (Math.random() * 0xffffffff) >>> 0;

    const head = new Uint8Array(19);
    const hv = new DataView(head.buffer);
    head.set(ascii('OpusHead'));
    hv.setUint8(8, 1); // version
    hv.setUint8(9, 1); // channels
    hv.setUint16(10, preSkip, true);
    hv.setUint32(12, sampleRate, true); // original input rate (informational)
    hv.setInt16(16, 0, true); // output gain
    hv.setUint8(18, 0); // mapping family 0: mono/stereo

    const vendor = ascii('polish-b1-bot');
    const tags = new Uint8Array(8 + 4 + vendor.length + 4);
    const tv = new DataView(tags.buffer);
    tags.set(ascii('OpusTags'));
    tv.setUint32(8, vendor.length, true);
    tags.set(vendor, 12);
    tv.setUint32(12 + vendor.length, 0, true); // no user comments

    const pages: Uint8Array[] = [
      oggPage({ packets: [head], granule: 0n, serial, seq: 0, flags: 0x02 }),
      oggPage({ packets: [tags], granule: 0n, serial, seq: 1, flags: 0 }),
    ];

    const frames = Math.max(1, Math.ceil(samples.length / frame));
    const finalGranule = BigInt(preSkip) + BigInt(Math.round((samples.length * 48000) / sampleRate));
    let pending: Uint8Array[] = [];
    let segments = 0;
    let seq = 2;
    const pcm = new Int16Array(frame);
    for (let i = 0; i < frames; i++) {
      pcm.fill(0);
      pcm.set(samples.subarray(i * frame, (i + 1) * frame));
      const packet = new Uint8Array(encoder.encode(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength), frame));
      const packetSegments = Math.floor(packet.length / 255) + 1;
      const last = i === frames - 1;
      if (segments + packetSegments > 255) {
        const granule = BigInt(i * granulePerFrame);
        pages.push(oggPage({ packets: pending, granule, serial, seq: seq++, flags: 0 }));
        pending = [];
        segments = 0;
      }
      pending.push(packet);
      segments += packetSegments;
      // ~1 s per page keeps pages small; the last page carries the end-of-stream flag
      // and a granule that trims the zero padding of the final frame.
      if (last || pending.length >= 50) {
        const decoded = BigInt((i + 1) * granulePerFrame);
        const granule = last && finalGranule < decoded ? finalGranule : decoded;
        pages.push(oggPage({ packets: pending, granule, serial, seq: seq++, flags: last ? 0x04 : 0 }));
        pending = [];
        segments = 0;
      }
    }
    return concat(pages);
  } finally {
    encoder.delete();
  }
}

export type VoiceClip = { bytes: Uint8Array; filename: string; seconds: number };

/** Best Telegram voice format we can make: OGG/Opus, or MP3 if Opus encoding fails. */
export function toVoiceClip(pcm: Pcm, name: string): VoiceClip {
  const seconds = Math.round(pcm.samples.length / pcm.sampleRate);
  try {
    return { bytes: encodeOggOpus(pcm), filename: `${name}.ogg`, seconds };
  } catch (error) {
    console.warn('Opus encoding failed, sending MP3', error);
    return { bytes: encodeMp3(pcm), filename: `${name}.mp3`, seconds };
  }
}
