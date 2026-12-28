import { unzlibSync, zlibSync } from 'fflate';

/**
 * PNG 无损编解码与校验工具（零 DOM 依赖）。
 * 直接在字节层面编解码 RGB PNG，彻底避免浏览器 Canvas 的 Alpha 预乘、色彩空间转换与 gamma 舍入，
 * 保证 LSB 隐写数据 100% 比特级无损。
 */

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

// 预计算 CRC32 查找表
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function isPngBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  chunk[4] = type.charCodeAt(0);
  chunk[5] = type.charCodeAt(1);
  chunk[6] = type.charCodeAt(2);
  chunk[7] = type.charCodeAt(3);
  chunk.set(data, 8);
  const crc = crc32(chunk, 4, 8 + data.length);
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

/**
 * 将 RGB 像素缓冲区无损编码为标准 8-bit RGB PNG（ColorType=2）。
 */
export function encodeRgbPng(
  rgb: Uint8Array,
  width: number,
  height: number,
  compressionLevel: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 = 6
): Uint8Array {
  const rowBytes = width * 3;
  if (rgb.length !== rowBytes * height) {
    throw new Error(`RGB 数据长度不匹配：期望 ${rowBytes * height}，实际 ${rgb.length}`);
  }

  // 每行前加 1 字节滤波类型（使用 Sub 滤波可显著提升鸭子图压缩率，对 binpng 也友好）
  const raw = new Uint8Array((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    const srcRow = y * rowBytes;
    const dstRow = y * (rowBytes + 1);
    raw[dstRow] = 0; // Filter None: 最快，无 CPU 额外损耗
    raw.set(rgb.subarray(srcRow, srcRow + rowBytes), dstRow + 1);
  }

  const compressed = zlibSync(raw, { level: compressionLevel });

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const ihdrChunk = makeChunk('IHDR', ihdr);
  const idatChunk = makeChunk('IDAT', compressed);
  const iendChunk = makeChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(
    PNG_SIGNATURE.length + ihdrChunk.length + idatChunk.length + iendChunk.length
  );
  let pos = 0;
  out.set(PNG_SIGNATURE, pos);
  pos += PNG_SIGNATURE.length;
  out.set(ihdrChunk, pos);
  pos += ihdrChunk.length;
  out.set(idatChunk, pos);
  pos += idatChunk.length;
  out.set(iendChunk, pos);
  return out;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export interface DecodedPng {
  rgb: Uint8Array;
  width: number;
  height: number;
  colorType: number;
  hasAlpha: boolean;
}

/**
 * 纯 TS 无损解码 PNG 为 RGB 像素（支持 ColorType 0/2/3/4/6，8-bit 非隔行扫描）。
 * 跳过任何颜色配置/Alpha 预乘处理，直接还原原始 RGB 通道字节。
 */
export function decodePngToRgb(pngBytes: Uint8Array): DecodedPng {
  if (!isPngBytes(pngBytes)) {
    throw new Error('无效的 PNG 文件：缺少 PNG 文件头（图片可能已被转为 JPEG/WebP 压缩）');
  }

  const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette: Uint8Array | null = null;
  const idatChunks: Uint8Array[] = [];
  let totalIdatLen = 0;

  while (offset + 8 <= pngBytes.length) {
    const length = view.getUint32(offset, false);
    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7]
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > pngBytes.length) break;

    if (type === 'IHDR') {
      width = view.getUint32(dataStart, false);
      height = view.getUint32(dataStart + 4, false);
      bitDepth = pngBytes[dataStart + 8];
      colorType = pngBytes[dataStart + 9];
      interlace = pngBytes[dataStart + 12];
    } else if (type === 'PLTE') {
      palette = pngBytes.subarray(dataStart, dataEnd);
    } else if (type === 'IDAT') {
      idatChunks.push(pngBytes.subarray(dataStart, dataEnd));
      totalIdatLen += length;
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4;
  }

  if (width <= 0 || height <= 0 || idatChunks.length === 0) {
    throw new Error('PNG 文件结构不完整或已损坏');
  }
  if (bitDepth !== 8) {
    throw new Error(`暂不支持 ${bitDepth}-bit 位深的 PNG，仅支持标准 8-bit PNG`);
  }
  if (interlace !== 0) {
    throw new Error('暂不支持 Adam7 隔行扫描 PNG');
  }

  let bpp = 3;
  if (colorType === 0) bpp = 1;
  else if (colorType === 2) bpp = 3;
  else if (colorType === 3) bpp = 1;
  else if (colorType === 4) bpp = 2;
  else if (colorType === 6) bpp = 4;
  else throw new Error(`不支持的 PNG 色彩类型: ${colorType}`);

  const mergedIdat = new Uint8Array(totalIdatLen);
  let pos = 0;
  for (const c of idatChunks) {
    mergedIdat.set(c, pos);
    pos += c.length;
  }

  const inflated = unzlibSync(mergedIdat);
  const stride = width * bpp;
  const expectedLen = (stride + 1) * height;
  if (inflated.length < expectedLen) {
    throw new Error('PNG 图像数据被截断或损坏');
  }

  const recon = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filterType = inflated[y * (stride + 1)];
    const srcRow = y * (stride + 1) + 1;
    const dstRow = y * stride;
    const prevRow = (y - 1) * stride;

    if (filterType === 0) {
      recon.set(inflated.subarray(srcRow, srcRow + stride), dstRow);
    } else if (filterType === 1) {
      for (let x = 0; x < stride; x++) {
        const left = x >= bpp ? recon[dstRow + x - bpp] : 0;
        recon[dstRow + x] = (inflated[srcRow + x] + left) & 0xff;
      }
    } else if (filterType === 2) {
      for (let x = 0; x < stride; x++) {
        const up = y > 0 ? recon[prevRow + x] : 0;
        recon[dstRow + x] = (inflated[srcRow + x] + up) & 0xff;
      }
    } else if (filterType === 3) {
      for (let x = 0; x < stride; x++) {
        const left = x >= bpp ? recon[dstRow + x - bpp] : 0;
        const up = y > 0 ? recon[prevRow + x] : 0;
        recon[dstRow + x] = (inflated[srcRow + x] + ((left + up) >>> 1)) & 0xff;
      }
    } else if (filterType === 4) {
      for (let x = 0; x < stride; x++) {
        const left = x >= bpp ? recon[dstRow + x - bpp] : 0;
        const up = y > 0 ? recon[prevRow + x] : 0;
        const upLeft = y > 0 && x >= bpp ? recon[prevRow + x - bpp] : 0;
        recon[dstRow + x] = (inflated[srcRow + x] + paethPredictor(left, up, upLeft)) & 0xff;
      }
    } else {
      throw new Error(`未知 PNG 滤波器类型: ${filterType}`);
    }
  }

  let rgb: Uint8Array;
  if (colorType === 2) {
    rgb = recon;
  } else {
    rgb = new Uint8Array(width * height * 3);
    const totalPixels = width * height;
    if (colorType === 6) {
      for (let i = 0; i < totalPixels; i++) {
        const si = i * 4;
        const di = i * 3;
        rgb[di] = recon[si];
        rgb[di + 1] = recon[si + 1];
        rgb[di + 2] = recon[si + 2];
      }
    } else if (colorType === 0) {
      for (let i = 0; i < totalPixels; i++) {
        const v = recon[i];
        const di = i * 3;
        rgb[di] = v;
        rgb[di + 1] = v;
        rgb[di + 2] = v;
      }
    } else if (colorType === 4) {
      for (let i = 0; i < totalPixels; i++) {
        const v = recon[i * 2];
        const di = i * 3;
        rgb[di] = v;
        rgb[di + 1] = v;
        rgb[di + 2] = v;
      }
    } else if (colorType === 3) {
      if (!palette) throw new Error('索引色 PNG 缺少调色板 PLTE');
      for (let i = 0; i < totalPixels; i++) {
        const pi = recon[i] * 3;
        const di = i * 3;
        rgb[di] = palette[pi] ?? 0;
        rgb[di + 1] = palette[pi + 1] ?? 0;
        rgb[di + 2] = palette[pi + 2] ?? 0;
      }
    }
  }

  return {
    rgb,
    width,
    height,
    colorType,
    hasAlpha: colorType === 4 || colorType === 6,
  };
}

export function rgbaToRgb(rgba: Uint8Array | Uint8ClampedArray): Uint8Array {
  const pixelCount = Math.floor(rgba.length / 4);
  const rgb = new Uint8Array(pixelCount * 3);
  for (let i = 0; i < pixelCount; i++) {
    const si = i * 4;
    const di = i * 3;
    rgb[di] = rgba[si];
    rgb[di + 1] = rgba[si + 1];
    rgb[di + 2] = rgba[si + 2];
  }
  return rgb;
}
