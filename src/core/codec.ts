import { buildDuckCarrierRgb, prepareCustomCarrierRgb } from './duckCanvas';
import { decodePngToRgb, encodeRgbPng } from './pngGuard';
import { sha256 } from './sha256';
import type {
  CodecErrorCode,
  CodecOptions,
  CompressLevel,
  DecodeResult,
  EncodeResult,
  PayloadKind,
} from './types';

/**
 * 鸭鸭图核心编解码算法（100% 兼容 copyangle/SS_tools V1.2 格式）。
 * - 零 DOM 依赖，可在 Web Worker 与 Node.js/Vitest 直接运行。
 * - 支持图片、视频（.binpng 封装，无损保留音视频轨道）、文本及任意二进制文件。
 */

export const WATERMARK_SKIP_W_RATIO = 0.4;
export const WATERMARK_SKIP_H_RATIO = 0.08;
export const DUCK_CHANNELS = 3;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: false });

export class CodecError extends Error {
  code: CodecErrorCode;
  constructor(message: string, code: CodecErrorCode = 'UNKNOWN') {
    super(message);
    this.name = 'CodecError';
    this.code = code;
  }
}

export type ProgressFn = (percent: number, stage: string) => void;

const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'avi', 'mkv', 'm4v', 'ogv']);
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'svg']);
const TEXT_EXTS = new Set(['txt', 'md', 'json', 'csv', 'xml', 'html', 'log', 'yaml', 'yml']);

export function classifyPayloadKind(ext: string): PayloadKind {
  const clean = ext.toLowerCase().replace(/^\./, '');
  if (VIDEO_EXTS.has(clean)) return 'video';
  if (IMAGE_EXTS.has(clean)) return 'image';
  if (TEXT_EXTS.has(clean)) return 'text';
  return 'binary';
}

export function normalizeLsbBits(compress?: number): CompressLevel {
  if (compress !== undefined && compress >= 8) return 8;
  if (compress !== undefined && compress >= 6) return 6;
  return 2;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function randomBytes(length: number): Uint8Array {
  const arr = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < length; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return arr;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/**
 * 与 SS_tools `_generate_key_stream` 完全一致：
 * key_material = utf8(password + salt.hex())
 * block[c] = SHA-256(key_material + utf8(str(c)))
 */
export function generateKeyStream(
  password: string,
  salt: Uint8Array,
  length: number,
  onProgress?: ProgressFn
): Uint8Array {
  const keyMaterial = textEncoder.encode(password + bytesToHex(salt));
  const out = new Uint8Array(length);
  let pos = 0;
  let counter = 0;
  const combined = new Uint8Array(keyMaterial.length + 16);
  combined.set(keyMaterial, 0);

  const reportInterval = Math.max(4096, Math.floor(length / 32 / 10));

  while (pos < length) {
    const cStr = String(counter);
    for (let i = 0; i < cStr.length; i++) {
      combined[keyMaterial.length + i] = cStr.charCodeAt(i);
    }
    const digest = sha256(combined.subarray(0, keyMaterial.length + cStr.length));
    const take = Math.min(32, length - pos);
    out.set(digest.subarray(0, take), pos);
    pos += take;
    counter++;

    if (onProgress && counter % reportInterval === 0) {
      const ratio = pos / length;
      onProgress(Math.round(20 + ratio * 25), '正在执行流密码加解密…');
    }
  }
  return out;
}

/**
 * 构建与 SS_tools `_build_file_header` 完全一致的载荷头：
 * [has_pwd:1][pwd_hash:32?][salt:16?][ext_len:1][ext:ext_len][data_len:4BE][payload:data_len]
 */
export function buildFileHeader(
  raw: Uint8Array,
  password = '',
  ext = 'png',
  onProgress?: ProgressFn
): Uint8Array {
  const hasPwd = password.length > 0;
  let payload: Uint8Array;
  let salt = new Uint8Array(0);
  let pwdHash = new Uint8Array(0);

  if (hasPwd) {
    salt = randomBytes(16);
    pwdHash = sha256(textEncoder.encode(password + bytesToHex(salt)));
    const keyStream = generateKeyStream(password, salt, raw.length, onProgress);
    payload = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      payload[i] = raw[i] ^ keyStream[i];
    }
  } else {
    payload = raw;
  }

  const extBytes = textEncoder.encode(ext);
  if (extBytes.length > 255) {
    throw new CodecError('扩展名过长', 'INVALID_FORMAT');
  }

  const headerSize = 1 + (hasPwd ? 32 + 16 : 0) + 1 + extBytes.length + 4 + payload.length;
  const header = new Uint8Array(headerSize);
  const view = new DataView(header.buffer);
  let pos = 0;

  header[pos++] = hasPwd ? 1 : 0;
  if (hasPwd) {
    header.set(pwdHash, pos);
    pos += 32;
    header.set(salt, pos);
    pos += 16;
  }
  header[pos++] = extBytes.length;
  header.set(extBytes, pos);
  pos += extBytes.length;
  view.setUint32(pos, payload.length, false);
  pos += 4;
  header.set(payload, pos);

  return header;
}

export interface ParsedHeader {
  data: Uint8Array;
  ext: string;
  hasPassword: boolean;
}

/**
 * 解析 SS_tools 文件头（对齐 `_parse_header`）。
 */
export function parseFileHeader(
  header: Uint8Array,
  password = '',
  onProgress?: ProgressFn
): ParsedHeader {
  let idx = 0;
  if (header.length < 1) {
    throw new CodecError('文件头损坏', 'INVALID_FORMAT');
  }
  const flag = header[idx++];
  if (flag !== 0 && flag !== 1) {
    throw new CodecError('文件头标识异常', 'INVALID_FORMAT');
  }
  const hasPwd = flag === 1;
  let pwdHash = new Uint8Array(0);
  let salt = new Uint8Array(0);

  if (hasPwd) {
    if (header.length < idx + 48) {
      throw new CodecError('加密头信息不完整', 'INVALID_FORMAT');
    }
    pwdHash = header.subarray(idx, idx + 32);
    idx += 32;
    salt = header.subarray(idx, idx + 16);
    idx += 16;
  }

  if (header.length < idx + 1) {
    throw new CodecError('文件头扩展名长度缺失', 'INVALID_FORMAT');
  }
  const extLen = header[idx++];
  if (extLen === 0 || extLen > 64 || header.length < idx + extLen + 4) {
    throw new CodecError('文件头扩展名信息异常', 'INVALID_FORMAT');
  }
  const ext = textDecoder.decode(header.subarray(idx, idx + extLen));
  idx += extLen;

  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const dataLen = view.getUint32(idx, false);
  idx += 4;

  const data = header.subarray(idx);
  if (data.length !== dataLen) {
    throw new CodecError('载荷数据长度不匹配', 'INVALID_FORMAT');
  }

  if (!hasPwd) {
    return { data: new Uint8Array(data), ext, hasPassword: false };
  }

  if (!password) {
    throw new CodecError('此鸭鸭图已加密，请输入正确密码后重试', 'PASSWORD_REQUIRED');
  }

  const checkHash = sha256(textEncoder.encode(password + bytesToHex(salt)));
  if (!bytesEqual(checkHash, pwdHash)) {
    throw new CodecError('密码错误，无法解密该鸭鸭图', 'WRONG_PASSWORD');
  }

  const ks = generateKeyStream(password, salt, data.length, onProgress);
  const plain = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    plain[i] = data[i] ^ ks[i];
  }
  return { data: plain, ext, hasPassword: true };
}

/**
 * 计算与 SS_tools `_required_canvas_size` 一致的方形鸭子图边长（最小 640，步进 64）。
 */
export function requiredCanvasSize(bitLen: number, lsbBits: CompressLevel): number {
  let side = 640;
  while (true) {
    const skipW = Math.floor(side * WATERMARK_SKIP_W_RATIO);
    const skipH = Math.floor(side * WATERMARK_SKIP_H_RATIO);
    const excluded = skipW * skipH;
    const usableBits = (side * side - excluded) * DUCK_CHANNELS * lsbBits;
    if (usableBits >= bitLen) return side;
    side += 64;
  }
}

/**
 * 将任意二进制数据（如 MP4/WebM 视频）打包为无损 RGB PNG（对齐 SS_tools `_bytes_to_binary_image`）。
 */
export function bytesToBinPng(data: Uint8Array, width = 512): Uint8Array {
  const pixels = Math.ceil(data.length / 3);
  const height = Math.max(1, Math.ceil(pixels / width));
  const totalBytes = width * height * 3;
  const rgb = new Uint8Array(totalBytes);
  rgb.set(data, 0);
  // 级别 1 压缩：速度极快（对已压缩的 MP4 流无需浪费 CPU 跑 level 9），完全符合标准 PNG 规范
  return encodeRgbPng(rgb, width, height, 1);
}

/**
 * 从 `.binpng` 无损还原原始视频字节（对齐 SS_tools `binpng_bytes_to_mp4_bytes`）。
 */
export function binPngBytesToRaw(pngBytes: Uint8Array): Uint8Array {
  const { rgb } = decodePngToRgb(pngBytes);
  let end = rgb.length;
  while (end > 0 && rgb[end - 1] === 0) {
    end--;
  }
  return rgb.slice(0, end);
}

/**
 * 将 fileHeader 嵌入 RGB 缓冲区的最低 `lsbBits` 位（原地修改 rgb，返回同一缓冲区）。
 * 与 SS_tools `_embed_payload_lsb` 比特级 100% 一致（含左上 40%×8% 跳过区与纹理平铺伪装）。
 */
export function embedPayloadLsb(
  rgb: Uint8Array,
  width: number,
  height: number,
  fileHeader: Uint8Array,
  lsbBits: CompressLevel,
  onProgress?: ProgressFn
): Uint8Array {
  const skipW = Math.floor(width * WATERMARK_SKIP_W_RATIO);
  const skipH = Math.floor(height * WATERMARK_SKIP_H_RATIO);
  const usableChannels = (width * height - skipW * skipH) * 3;
  const totalBytes = 4 + fileHeader.length;
  const totalBits = totalBytes * 8;

  if (totalBits > usableChannels * lsbBits) {
    throw new CodecError('数据过大，载体图像容量不足', 'CAPACITY_EXCEEDED');
  }

  // 构造 4 字节大端长度前缀 + fileHeader
  const payloadWithLen = new Uint8Array(totalBytes);
  new DataView(payloadWithLen.buffer).setUint32(0, fileHeader.length, false);
  payloadWithLen.set(fileHeader, 4);

  const mask = (1 << lsbBits) - 1;
  const clearMask = ~mask & 0xff;

  let byteIdx = 0;
  let bitBuf = 0;
  let bitCount = 0;
  let bitsConsumed = 0;

  const progressRowStep = Math.max(1, Math.floor(height / 15));

  outer: for (let y = 0; y < height; y++) {
    const startX = y < skipH ? skipW : 0;
    const rowBase = y * width * 3;
    for (let x = startX; x < width; x++) {
      const pixIdx = rowBase + x * 3;
      for (let c = 0; c < 3; c++) {
        if (bitsConsumed >= totalBits) break outer;

        while (bitCount < lsbBits) {
          const nextByte = byteIdx < totalBytes ? payloadWithLen[byteIdx++] : 0;
          bitBuf = (bitBuf << 8) | nextByte;
          bitCount += 8;
        }
        bitCount -= lsbBits;
        const val = (bitBuf >>> bitCount) & mask;
        bitsConsumed += lsbBits;

        rgb[pixIdx + c] = (rgb[pixIdx + c] & clearMask) | val;
      }
    }
    if (onProgress && y % progressRowStep === 0) {
      const ratio = Math.min(1, bitsConsumed / totalBits);
      onProgress(Math.round(50 + ratio * 30), '正在写入 LSB 隐写数据…');
    }
  }

  // 左上角水印跳过区域视觉伪装（对齐 SS_tools：从右侧相邻块水平平铺覆盖）
  if (skipW > 0 && skipH > 0) {
    const srcW = Math.max(0, width - skipW);
    if (srcW > 0) {
      const blockW = Math.min(skipW, srcW);
      for (let y = 0; y < skipH; y++) {
        const rowBase = y * width * 3;
        for (let x = 0; x < skipW; x++) {
          const srcX = skipW + (x % blockW);
          const dstIdx = rowBase + x * 3;
          const srcIdx = rowBase + srcX * 3;
          rgb[dstIdx] = rgb[srcIdx];
          rgb[dstIdx + 1] = rgb[srcIdx + 1];
          rgb[dstIdx + 2] = rgb[srcIdx + 2];
        }
      }
    }
  }

  return rgb;
}

/**
 * 使用指定位宽 k 从 RGB 图像提取载荷头字节（对齐 SS_tools `_extract_payload_with_k`）。
 */
export function extractPayloadWithK(
  rgb: Uint8Array,
  width: number,
  height: number,
  k: CompressLevel
): Uint8Array {
  const skipW = Math.floor(width * WATERMARK_SKIP_W_RATIO);
  const skipH = Math.floor(height * WATERMARK_SKIP_H_RATIO);
  const usableChannels = (width * height - skipW * skipH) * 3;
  const usableBits = usableChannels * k;

  if (usableBits < 32) {
    throw new CodecError('图像尺寸过小，不含有效数据', 'INVALID_FORMAT');
  }

  const mask = (1 << k) - 1;
  let bitBuf = 0;
  let bitCount = 0;

  let headerLen = -1;
  let out: Uint8Array | null = null;
  let outPos = 0;
  const lenBytes = new Uint8Array(4);
  let lenPos = 0;

  for (let y = 0; y < height; y++) {
    const startX = y < skipH ? skipW : 0;
    const rowBase = y * width * 3;
    for (let x = startX; x < width; x++) {
      const pixIdx = rowBase + x * 3;
      for (let c = 0; c < 3; c++) {
        bitBuf = (bitBuf << k) | (rgb[pixIdx + c] & mask);
        bitCount += k;

        while (bitCount >= 8) {
          bitCount -= 8;
          const byteVal = (bitBuf >>> bitCount) & 0xff;
          if (headerLen < 0) {
            lenBytes[lenPos++] = byteVal;
            if (lenPos === 4) {
              headerLen = new DataView(lenBytes.buffer).getUint32(0, false);
              if (headerLen <= 0 || 32 + headerLen * 8 > usableBits) {
                throw new CodecError('载荷长度异常', 'INVALID_FORMAT');
              }
              out = new Uint8Array(headerLen);
            }
          } else {
            out![outPos++] = byteVal;
            if (outPos === headerLen) {
              return out!;
            }
          }
        }
      }
    }
  }

  throw new CodecError('未能完整读取载荷数据', 'INVALID_FORMAT');
}

/**
 * 鸭鸭编码主入口：支持图片 / 视频 / 文本 / 任意二进制文件 -> 无损鸭鸭图 PNG。
 */
export function encodeDuckPayload(
  rawBytes: Uint8Array,
  options: CodecOptions = {},
  onProgress: ProgressFn = () => {}
): EncodeResult {
  const password = options.password ?? '';
  const lsbBits = normalizeLsbBits(options.compress);
  const title = options.title ?? '';
  const rawExt = (options.ext ?? 'png').toLowerCase().replace(/^\./, '') || 'bin';
  const kind = options.payloadKind ?? classifyPayloadKind(rawExt);

  let payloadBytes = rawBytes;
  let storedExt = rawExt;

  // 视频文件按 copyangle/SS_tools 标准先封装为无损 RGB .binpng，完整保留音视频轨道
  if (kind === 'video' && !rawExt.endsWith('.binpng')) {
    onProgress(8, '正在将视频无损封装为二进制图像（.binpng）…');
    payloadBytes = bytesToBinPng(rawBytes, 512);
    storedExt = `${rawExt}.binpng`;
  } else {
    onProgress(10, '正在准备载荷数据…');
  }

  onProgress(18, password ? '正在加密载荷并生成校验头…' : '正在生成载荷文件头…');
  const fileHeader = buildFileHeader(payloadBytes, password, storedExt, onProgress);

  const requiredBits = (fileHeader.length + 4) * 8;
  let rgb: Uint8Array;
  let width: number;
  let height: number;

  if (options.carrierBuffer && options.carrierWidth && options.carrierHeight) {
    onProgress(45, '正在准备自定义伪装载体图…');
    const prepared = prepareCustomCarrierRgb(
      new Uint8ClampedArray(options.carrierBuffer),
      options.carrierWidth,
      options.carrierHeight,
      requiredBits,
      lsbBits,
      WATERMARK_SKIP_W_RATIO,
      WATERMARK_SKIP_H_RATIO
    );
    rgb = prepared.rgb;
    width = prepared.width;
    height = prepared.height;
  } else {
    const side = requiredCanvasSize(requiredBits, lsbBits);
    onProgress(45, `正在绘制 ${side}×${side} 鸭鸭图载体…`);
    rgb = buildDuckCarrierRgb(side, title);
    width = side;
    height = side;
  }

  embedPayloadLsb(rgb, width, height, fileHeader, lsbBits, onProgress);

  onProgress(86, '正在无损封装 PNG 图像…');
  // 视频载荷体积大时使用较快压缩等级，避免浏览器等待过久
  const pngLevel = rgb.length > 6 * 1024 * 1024 ? 1 : 6;
  const pngBytes = encodeRgbPng(rgb, width, height, pngLevel);

  onProgress(100, '编码完成');
  return {
    pngBytes,
    width,
    height,
    lsbBits,
    payloadSize: rawBytes.length,
    ext: storedExt,
  };
}

/**
 * 鸭鸭解码主入口：从鸭鸭图 PNG（或 RGB 像素）自动探测位宽 (2/6/8) 并还原图片/视频/文本。
 */
export function decodeDuckPayload(
  input: { pngBytes?: Uint8Array; rgb?: Uint8Array; width?: number; height?: number },
  options: CodecOptions = {},
  onProgress: ProgressFn = () => {}
): DecodeResult {
  const password = options.password ?? '';

  let rgb: Uint8Array;
  let width: number;
  let height: number;

  if (input.pngBytes) {
    onProgress(10, '正在无损解析 PNG 像素通道…');
    const decoded = decodePngToRgb(input.pngBytes);
    rgb = decoded.rgb;
    width = decoded.width;
    height = decoded.height;
  } else if (input.rgb && input.width && input.height) {
    rgb = input.rgb;
    width = input.width;
    height = input.height;
  } else {
    throw new CodecError('缺少有效的输入图像数据', 'INVALID_FORMAT');
  }

  const candidates: CompressLevel[] = [2, 6, 8];
  let parsed: ParsedHeader | null = null;
  let matchedK: CompressLevel = 2;
  let priorityError: CodecError | null = null;

  for (let i = 0; i < candidates.length; i++) {
    const k = candidates[i];
    onProgress(20 + i * 18, `正在探测 ${k}-bit LSB 隐写载荷…`);
    try {
      const header = extractPayloadWithK(rgb, width, height, k);
      parsed = parseFileHeader(header, password, onProgress);
      matchedK = k;
      break;
    } catch (err) {
      if (
        err instanceof CodecError &&
        (err.code === 'PASSWORD_REQUIRED' || err.code === 'WRONG_PASSWORD')
      ) {
        priorityError = err;
        break;
      }
    }
  }

  if (priorityError) {
    throw priorityError;
  }
  if (!parsed) {
    throw new CodecError(
      '未检测到有效的鸭鸭图载荷。请确认上传的是未经过二次压缩（如微信压缩/转为JPG）的原图 PNG。',
      'INVALID_FORMAT'
    );
  }

  let finalData = parsed.data;
  let finalExt = parsed.ext.toLowerCase().replace(/^\./, '');

  // 自动解包 SS_tools 视频 .binpng 容器
  if (finalExt.endsWith('.binpng')) {
    onProgress(82, '检测到视频容器（.binpng），正在还原完整视频流…');
    finalData = binPngBytesToRaw(parsed.data);
    finalExt = finalExt.slice(0, -'.binpng'.length) || 'mp4';
  }

  const payloadKind = classifyPayloadKind(finalExt);
  let textContent: string | undefined;
  if (payloadKind === 'text') {
    textContent = textDecoder.decode(finalData);
  }

  onProgress(100, '解码完成');
  return {
    data: finalData,
    ext: finalExt,
    payloadKind,
    lsbBits: matchedK,
    hasPassword: parsed.hasPassword,
    textContent,
  };
}
