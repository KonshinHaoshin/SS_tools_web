export type CodecMode = 'encode' | 'decode';

export type PayloadKind = 'image' | 'video' | 'text' | 'binary';

export type CompressLevel = 2 | 6 | 8;

export interface CodecOptions {
  /** 可选密码（与 copyangle/SS_tools 密钥派生完全对齐） */
  password?: string;
  /** 编码强度 / LSB 位宽：2（画质最佳）、6（均衡）、8（最小体积） */
  compress?: CompressLevel;
  /** 鸭鸭图标题（绘制在鸭子图左上/顶部区域） */
  title?: string;
  /** 原始载荷扩展名（如 png / jpg / mp4 / webm / mov / txt） */
  ext?: string;
  /** 载荷类型 */
  payloadKind?: PayloadKind;
  /** 可选伪装载体图 RGBA 像素数据（零拷贝 Transferable） */
  carrierBuffer?: ArrayBuffer;
  carrierWidth?: number;
  carrierHeight?: number;
}

export interface WorkerRequest {
  id: string;
  mode: CodecMode;
  /**
   * - encode 模式：原始文件字节（图片/视频/UTF-8 文本）
   * - decode 模式：鸭鸭图 PNG 原始字节（无损直接解析，规避 Canvas Alpha 预乘失真）
   */
  buffer: ArrayBuffer;
  /** decode 模式可选：如果外部直接传入 RGBA 像素而非 PNG 文件 */
  width?: number;
  height?: number;
  inputFormat?: 'png' | 'rgba' | 'raw';
  options: CodecOptions;
}

export type CodecErrorCode =
  | 'PASSWORD_REQUIRED'
  | 'WRONG_PASSWORD'
  | 'INVALID_FORMAT'
  | 'CAPACITY_EXCEEDED'
  | 'UNKNOWN';

export type WorkerResponse =
  | {
      id: string;
      type: 'progress';
      percent: number;
      stage: string;
    }
  | {
      id: string;
      type: 'encode-success';
      pngBuffer: ArrayBuffer;
      width: number;
      height: number;
      lsbBits: CompressLevel;
      payloadSize: number;
      ext: string;
    }
  | {
      id: string;
      type: 'decode-success';
      dataBuffer: ArrayBuffer;
      ext: string;
      payloadKind: PayloadKind;
      lsbBits: CompressLevel;
      hasPassword: boolean;
      textContent?: string;
    }
  | {
      id: string;
      type: 'error';
      message: string;
      code: CodecErrorCode;
    };

export interface EncodeResult {
  pngBytes: Uint8Array;
  width: number;
  height: number;
  lsbBits: CompressLevel;
  payloadSize: number;
  ext: string;
}

export interface DecodeResult {
  data: Uint8Array;
  ext: string;
  payloadKind: PayloadKind;
  lsbBits: CompressLevel;
  hasPassword: boolean;
  textContent?: string;
}
