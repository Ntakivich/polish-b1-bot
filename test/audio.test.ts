import OpusScript from 'opusscript';
import { describe, expect, it } from 'vitest';
import { decodeTtsAudio, encodeMp3, encodeOggOpus, oggCrc, toVoiceClip } from '../src/audio.js';
import { joinPcm } from '../src/gemini.js';

function sine(seconds: number, sampleRate = 24000, freq = 440): Int16Array {
  const n = Math.round(seconds * sampleRate);
  const s = new Int16Array(n);
  for (let i = 0; i < n; i++) s[i] = Math.round(8000 * Math.sin((2 * Math.PI * freq * i) / sampleRate));
  return s;
}

function wav(samples: Int16Array, sampleRate: number): Uint8Array {
  const buf = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(buf.buffer);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, s, true));
  return buf;
}

type Page = { flags: number; granule: bigint; seq: number; packets: Uint8Array[] };

/** Minimal Ogg demuxer for the test: checks every page CRC and reassembles packets. */
function parseOgg(bytes: Uint8Array): Page[] {
  const pages: Page[] = [];
  let off = 0;
  while (off < bytes.length) {
    const v = new DataView(bytes.buffer, bytes.byteOffset + off);
    expect(String.fromCharCode(...bytes.subarray(off, off + 4))).toBe('OggS');
    const nseg = v.getUint8(26);
    const lacing = [...bytes.subarray(off + 27, off + 27 + nseg)];
    const size = 27 + nseg + lacing.reduce((a, b) => a + b, 0);
    const page = bytes.slice(off, off + size);
    const crc = new DataView(page.buffer).getUint32(22, true);
    new DataView(page.buffer).setUint32(22, 0, true);
    expect(oggCrc(page)).toBe(crc);

    const packets: Uint8Array[] = [];
    let pos = off + 27 + nseg;
    let current: number[] = [];
    for (const l of lacing) {
      current.push(...bytes.subarray(pos, pos + l));
      pos += l;
      if (l < 255) {
        packets.push(Uint8Array.from(current));
        current = [];
      }
    }
    pages.push({ flags: v.getUint8(5), granule: v.getBigInt64(6, true), seq: v.getUint32(18, true), packets });
    off += size;
  }
  return pages;
}

describe('decodeTtsAudio', () => {
  it('reads a WAV file', () => {
    const s = sine(0.1);
    const pcm = decodeTtsAudio(wav(s, 24000));
    expect(pcm.sampleRate).toBe(24000);
    expect(pcm.samples).toEqual(s);
  });

  it('reads raw L16 with the rate from the MIME type', () => {
    const s = sine(0.1, 16000);
    const bytes = new Uint8Array(s.buffer.slice(0));
    const pcm = decodeTtsAudio(bytes, 'audio/L16;codec=pcm;rate=16000');
    expect(pcm.sampleRate).toBe(16000);
    expect(pcm.samples.length).toBe(s.length);
  });
});

describe('encodeOggOpus', () => {
  const samples = sine(3.37);
  const ogg = encodeOggOpus({ samples, sampleRate: 24000 });
  const pages = parseOgg(ogg);

  it('writes valid header pages', () => {
    expect(pages[0]!.flags).toBe(0x02);
    expect(String.fromCharCode(...pages[0]!.packets[0]!.subarray(0, 8))).toBe('OpusHead');
    expect(pages[0]!.packets[0]![9]).toBe(1); // mono
    expect(String.fromCharCode(...pages[1]!.packets[0]!.subarray(0, 8))).toBe('OpusTags');
    pages.forEach((p, i) => expect(p.seq).toBe(i));
  });

  it('ends with an EOS page whose granule matches the duration', () => {
    const last = pages.at(-1)!;
    expect(last.flags).toBe(0x04);
    expect(last.granule).toBe(312n + BigInt(Math.round(samples.length * 2)));
  });

  it('round-trips through libopus', () => {
    const decoder = new OpusScript(24000, 1);
    const audio = pages.slice(2).flatMap((p) => p.packets);
    expect(audio.length).toBe(Math.ceil(samples.length / 480));
    let decoded = 0;
    let energy = 0;
    for (const packet of audio) {
      const out = decoder.decode(Buffer.from(packet));
      const pcm = new Int16Array(out.buffer, out.byteOffset, out.byteLength / 2);
      decoded += pcm.length;
      for (const x of pcm) energy += x * x;
    }
    decoder.delete();
    expect(decoded).toBe(audio.length * 480);
    const rms = Math.sqrt(energy / decoded);
    expect(rms).toBeGreaterThan(3000); // a 8000-amplitude sine has RMS ≈ 5657
    expect(rms).toBeLessThan(8000);
  });
});

describe('voice clips', () => {
  it('prefers OGG/Opus', () => {
    const clip = toVoiceClip({ samples: sine(1), sampleRate: 24000 }, 'x');
    expect(clip.filename).toBe('x.ogg');
    expect(clip.seconds).toBe(1);
  });

  it('falls back to MP3 for rates Opus cannot encode', () => {
    const clip = toVoiceClip({ samples: sine(1, 22050), sampleRate: 22050 }, 'x');
    expect(clip.filename).toBe('x.mp3');
    expect(encodeMp3({ samples: sine(0.2), sampleRate: 24000 }).length).toBeGreaterThan(0);
  });

  it('joins clips with silence', () => {
    const a = { samples: sine(0.5), sampleRate: 24000 };
    const joined = joinPcm([a, a], 0.25);
    expect(joined.samples.length).toBe(12000 * 2 + 6000);
  });
});
