import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CodecError,
  binPngBytesToRaw,
  bytesToBinPng,
  decodeDuckPayload,
  encodeDuckPayload,
} from '../codec';
import { decodePngToRgb, encodeRgbPng, isPngBytes } from '../pngGuard';
import { sha256 } from '../sha256';
import type { CompressLevel } from '../types';

describe('sha256', () => {
  it('matches Node crypto sha256 on empty, ASCII, and UTF-8 inputs', () => {
    const cases = ['', 'abc', '鸭鸭图测试密码123!@#', 'a'.repeat(1000)];
    for (const s of cases) {
      const input = new TextEncoder().encode(s);
      const actual = Buffer.from(sha256(input)).toString('hex');
      const expected = createHash('sha256').update(input).digest('hex');
      expect(actual).toBe(expected);
    }
  });
});

describe('pngGuard', () => {
  it('round-trips arbitrary RGB pixels losslessly', () => {
    const width = 37;
    const height = 29;
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0; i < rgb.length; i++) {
      rgb[i] = (i * 73 + 19) & 0xff;
    }

    const png = encodeRgbPng(rgb, width, height, 6);
    expect(isPngBytes(png)).toBe(true);

    const decoded = decodePngToRgb(png);
    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    expect(Buffer.from(decoded.rgb).equals(Buffer.from(rgb))).toBe(true);
  });
});

describe('duck codec — image, video (.binpng), text, and password', () => {
  it('round-trips UTF-8 text across compress levels 2, 6, and 8', () => {
    const text = '你好，鸭鸭图 Web 版！\n支持图片、视频、文本隐写 🦆';
    const raw = new TextEncoder().encode(text);

    for (const compress of [2, 6, 8] as CompressLevel[]) {
      const encoded = encodeDuckPayload(raw, {
        ext: 'txt',
        payloadKind: 'text',
        compress,
        title: `Test ${compress}bit`,
      });
      expect(isPngBytes(encoded.pngBytes)).toBe(true);
      expect(encoded.lsbBits).toBe(compress);

      const decoded = decodeDuckPayload({ pngBytes: encoded.pngBytes });
      expect(decoded.ext).toBe('txt');
      expect(decoded.payloadKind).toBe('text');
      expect(decoded.lsbBits).toBe(compress);
      expect(decoded.hasPassword).toBe(false);
      expect(decoded.textContent).toBe(text);
    }
  });

  it('round-trips image PNG payload with password protection and rejects wrong/missing password', () => {
    // 生成一张 64×64 测试 PNG 图片作为载荷
    const sampleRgb = new Uint8Array(64 * 64 * 3);
    for (let i = 0; i < sampleRgb.length; i++) sampleRgb[i] = (i * 17) & 0xff;
    const samplePng = encodeRgbPng(sampleRgb, 64, 64, 6);

    const encoded = encodeDuckPayload(samplePng, {
      ext: 'png',
      payloadKind: 'image',
      password: 'my-secret-password',
      compress: 6,
    });

    // 无密码应报 PASSWORD_REQUIRED
    try {
      decodeDuckPayload({ pngBytes: encoded.pngBytes, }, { password: '' });
      expect.unreachable('Should throw PASSWORD_REQUIRED');
    } catch (err) {
      expect(err).toBeInstanceOf(CodecError);
      expect((err as CodecError).code).toBe('PASSWORD_REQUIRED');
    }

    // 错误密码应报 WRONG_PASSWORD
    try {
      decodeDuckPayload({ pngBytes: encoded.pngBytes }, { password: 'wrong-password' });
      expect.unreachable('Should throw WRONG_PASSWORD');
    } catch (err) {
      expect(err).toBeInstanceOf(CodecError);
      expect((err as CodecError).code).toBe('WRONG_PASSWORD');
    }

    // 正确密码应比特级无损还原
    const decoded = decodeDuckPayload(
      { pngBytes: encoded.pngBytes },
      { password: 'my-secret-password' }
    );
    expect(decoded.ext).toBe('png');
    expect(decoded.payloadKind).toBe('image');
    expect(decoded.hasPassword).toBe(true);
    expect(Buffer.from(decoded.data).equals(Buffer.from(samplePng))).toBe(true);
  });

  it('round-trips video (.mp4) via .binpng container losslessly with and without password', () => {
    // 构造模拟 MP4 二进制流（以 ftyp box 开头，尾部非 0x00，约 120KB）
    const mp4Bytes = new Uint8Array(120 * 1024);
    const ftypHeader = [0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32];
    mp4Bytes.set(ftypHeader, 0);
    for (let i = ftypHeader.length; i < mp4Bytes.length; i++) {
      mp4Bytes[i] = ((i * 31 + 7) % 255) + 1;
    }

    // 单独验证 .binpng 包装与解包
    const binPng = bytesToBinPng(mp4Bytes, 512);
    expect(isPngBytes(binPng)).toBe(true);
    const unpacked = binPngBytesToRaw(binPng);
    expect(Buffer.from(unpacked).equals(Buffer.from(mp4Bytes))).toBe(true);

    // 完整视频编码 -> 鸭鸭图 PNG -> 鸭鸭图解码 -> 还原 MP4（带密码，8-bit 模式）
    const encoded = encodeDuckPayload(mp4Bytes, {
      ext: 'mp4',
      payloadKind: 'video',
      compress: 8,
      password: 'video-pass-2026',
      title: 'MP4 Video Test',
    });
    expect(encoded.ext).toBe('mp4.binpng');
    expect(isPngBytes(encoded.pngBytes)).toBe(true);

    const decoded = decodeDuckPayload(
      { pngBytes: encoded.pngBytes },
      { password: 'video-pass-2026' }
    );
    expect(decoded.ext).toBe('mp4');
    expect(decoded.payloadKind).toBe('video');
    expect(decoded.lsbBits).toBe(8);
    expect(decoded.hasPassword).toBe(true);
    expect(Buffer.from(decoded.data).equals(Buffer.from(mp4Bytes))).toBe(true);
  });

  it('supports custom carrier image and auto-scales when payload exceeds initial capacity', () => {
    const carrierW = 80;
    const carrierH = 60;
    const carrierRgba = new Uint8ClampedArray(carrierW * carrierH * 4);
    for (let i = 0; i < carrierRgba.length; i += 4) {
      carrierRgba[i] = 40;
      carrierRgba[i + 1] = 120;
      carrierRgba[i + 2] = 200;
      carrierRgba[i + 3] = 255;
    }

    const payload = new Uint8Array(15000);
    for (let i = 0; i < payload.length; i++) payload[i] = (i * 13 + 5) & 0xff;

    const encoded = encodeDuckPayload(payload, {
      ext: 'webm',
      payloadKind: 'video',
      compress: 6,
      carrierBuffer: carrierRgba.buffer,
      carrierWidth: carrierW,
      carrierHeight: carrierH,
    });

    expect(encoded.width).toBeGreaterThanOrEqual(carrierW);
    const decoded = decodeDuckPayload({ pngBytes: encoded.pngBytes });
    expect(decoded.ext).toBe('webm');
    expect(decoded.payloadKind).toBe('video');
    expect(Buffer.from(decoded.data).equals(Buffer.from(payload))).toBe(true);
  });

  it('decodes official copyangle/SS_tools test.png if present', () => {
    const ssDir = process.env.SS_TOOLS_DIR;
    if (!ssDir) return;
    const officialTestPng = `${ssDir}/test.png`;
    if (!existsSync(officialTestPng)) return;

    const pngBytes = new Uint8Array(readFileSync(officialTestPng));
    const decoded = decodeDuckPayload({ pngBytes });
    expect(decoded.data.length).toBeGreaterThan(0);
    expect(['image', 'video', 'text', 'binary']).toContain(decoded.payloadKind);
    console.log(
      `[SS_tools official test.png] decoded OK: ext=${decoded.ext}, kind=${decoded.payloadKind}, lsb=${decoded.lsbBits}-bit, size=${decoded.data.length} bytes`
    );
  });
});
