import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeDuckPayload, encodeDuckPayload } from '../codec';
import { encodeRgbPng } from '../pngGuard';

const SS_TOOLS_DIR = process.env.SS_TOOLS_DIR ?? '';
const ENCODER_EXE = SS_TOOLS_DIR ? join(SS_TOOLS_DIR, 'duck_encoder.exe') : '';
const DECODER_EXE = SS_TOOLS_DIR ? join(SS_TOOLS_DIR, 'duck_decoder.exe') : '';
const TMP_DIR = join(tmpdir(), 'ss-tools-web-bidir-test');

const hasOfficialBinaries = Boolean(SS_TOOLS_DIR) && existsSync(ENCODER_EXE) && existsSync(DECODER_EXE);

function sha256Hex(buf: Uint8Array): string {
  return createHash('sha256').update(buf).digest('hex');
}

describe.skipIf(!hasOfficialBinaries)(
  'bidirectional interop with official copyangle/SS_tools binaries',
  () => {
    let origPng: Uint8Array;
    let origMp4: Uint8Array;
    let origPngPath: string;
    let origMp4Path: string;

    beforeAll(() => {
      mkdirSync(TMP_DIR, { recursive: true });

      // 构造 96×72 测试原图 PNG
      const w = 96;
      const h = 72;
      const rgb = new Uint8Array(w * h * 3);
      for (let i = 0; i < rgb.length; i++) rgb[i] = (i * 29 + 11) & 0xff;
      origPng = encodeRgbPng(rgb, w, h, 6);
      origPngPath = join(TMP_DIR, 'orig.png');
      writeFileSync(origPngPath, origPng);

      // 优先使用 ffmpeg 生成真实 H.264+AAC MP4，无 ffmpeg 时回退模拟流
      origMp4Path = join(TMP_DIR, 'orig.mp4');
      try {
        execFileSync(
          'ffmpeg',
          [
            '-y',
            '-v',
            'error',
            '-f',
            'lavfi',
            '-i',
            'testsrc=duration=1:size=160x120:rate=15',
            '-f',
            'lavfi',
            '-i',
            'sine=frequency=440:duration=1',
            '-c:v',
            'libx264',
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'aac',
            '-shortest',
            origMp4Path,
          ],
          { timeout: 15000 }
        );
        origMp4 = new Uint8Array(readFileSync(origMp4Path));
      } catch {
        origMp4 = new Uint8Array(64 * 1024);
        origMp4.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
        for (let i = 12; i < origMp4.length; i++) origMp4[i] = ((i * 37) % 255) + 1;
        writeFileSync(origMp4Path, origMp4);
      }
    });

    afterAll(() => {
      rmSync(TMP_DIR, { recursive: true, force: true });
    });

    it('Web 编码图片 (2-bit, 无密码) -> 官方 duck_decoder.exe 解码一致', () => {
      const encoded = encodeDuckPayload(origPng, {
        ext: 'png',
        payloadKind: 'image',
        compress: 2,
        title: 'Web2Official IMG',
      });
      const duckPath = join(TMP_DIR, 'web_img_duck.png');
      const outPath = join(TMP_DIR, 'decoded_by_official.png');
      writeFileSync(duckPath, encoded.pngBytes);

      execFileSync(DECODER_EXE, ['--duck', duckPath, '--out', outPath], { timeout: 30000 });
      const recovered = new Uint8Array(readFileSync(outPath));
      expect(sha256Hex(recovered)).toBe(sha256Hex(origPng));
    }, 35000);

    it('Web 编码视频 MP4 (8-bit, 密码 bidir2026) -> 官方 duck_decoder.exe 解码一致', () => {
      const encoded = encodeDuckPayload(origMp4, {
        ext: 'mp4',
        payloadKind: 'video',
        compress: 8,
        password: 'bidir2026',
        title: 'Web2Official MP4',
      });
      const duckPath = join(TMP_DIR, 'web_vid_duck.png');
      const outPath = join(TMP_DIR, 'decoded_by_official.mp4');
      writeFileSync(duckPath, encoded.pngBytes);

      execFileSync(DECODER_EXE, ['--duck', duckPath, '--out', outPath, '--password', 'bidir2026'], {
        timeout: 30000,
      });
      // 官方 duck_decoder.exe 解码 .binpng 视频时固定输出为 <duckPath>.mp4
      const actualOut = existsSync(outPath) ? outPath : `${duckPath}.mp4`;
      const recovered = new Uint8Array(readFileSync(actualOut));
      expect(sha256Hex(recovered)).toBe(sha256Hex(origMp4));
    }, 35000);

    it('官方 duck_encoder.exe 编码图片 (6-bit, 密码 official123) -> Web 解码一致', () => {
      const duckPath = join(TMP_DIR, 'official_img_duck.png');
      execFileSync(
        ENCODER_EXE,
        [
          origPngPath,
          '--password',
          'official123',
          '--title',
          'Official2Web IMG',
          '--compress',
          '6',
          '--out',
          duckPath,
        ],
        { timeout: 30000 }
      );

      const duckBytes = new Uint8Array(readFileSync(duckPath));
      const decoded = decodeDuckPayload({ pngBytes: duckBytes }, { password: 'official123' });
      expect(decoded.ext).toBe('png');
      expect(decoded.payloadKind).toBe('image');
      expect(decoded.lsbBits).toBe(6);
      expect(decoded.hasPassword).toBe(true);
      expect(sha256Hex(decoded.data)).toBe(sha256Hex(origPng));
    }, 35000);

    it('官方 duck_encoder.exe 编码视频 MP4 (8-bit, 密码 official_vid) -> Web 解码一致', () => {
      const duckPath = join(TMP_DIR, 'official_vid_duck.png');
      execFileSync(
        ENCODER_EXE,
        [
          origMp4Path,
          '--password',
          'official_vid',
          '--title',
          'Official2Web MP4',
          '--compress',
          '8',
          '--out',
          duckPath,
        ],
        { timeout: 30000 }
      );

      const duckBytes = new Uint8Array(readFileSync(duckPath));
      const decoded = decodeDuckPayload({ pngBytes: duckBytes }, { password: 'official_vid' });
      expect(decoded.ext).toBe('mp4');
      expect(decoded.payloadKind).toBe('video');
      expect(decoded.lsbBits).toBe(8);
      expect(decoded.hasPassword).toBe(true);
      expect(sha256Hex(decoded.data)).toBe(sha256Hex(origMp4));
    }, 35000);
  }
);
