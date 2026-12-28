/// <reference lib="webworker" />
import { CodecError, decodeDuckPayload, encodeDuckPayload } from '../core/codec';
import { rgbaToRgb } from '../core/pngGuard';
import type { WorkerRequest, WorkerResponse } from '../core/types';

const ctx: DedicatedWorkerGlobalScope = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, mode, buffer, width, height, inputFormat, options } = event.data;

  const post = (msg: WorkerResponse, transfer: Transferable[] = []) => {
    ctx.postMessage(msg, transfer);
  };

  const onProgress = (percent: number, stage: string) => {
    post({ id, type: 'progress', percent, stage });
  };

  try {
    if (mode === 'encode') {
      const rawBytes = new Uint8Array(buffer);
      const result = encodeDuckPayload(rawBytes, options, onProgress);
      const outBuffer = result.pngBytes.buffer as ArrayBuffer;
      post(
        {
          id,
          type: 'encode-success',
          pngBuffer: outBuffer,
          width: result.width,
          height: result.height,
          lsbBits: result.lsbBits,
          payloadSize: result.payloadSize,
          ext: result.ext,
        },
        [outBuffer]
      );
    } else {
      const inputBytes = new Uint8Array(buffer);
      const result =
        inputFormat === 'rgba' && width && height
          ? decodeDuckPayload({ rgb: rgbaToRgb(inputBytes), width, height }, options, onProgress)
          : decodeDuckPayload({ pngBytes: inputBytes }, options, onProgress);

      const outBuffer = result.data.buffer as ArrayBuffer;
      post(
        {
          id,
          type: 'decode-success',
          dataBuffer: outBuffer,
          ext: result.ext,
          payloadKind: result.payloadKind,
          lsbBits: result.lsbBits,
          hasPassword: result.hasPassword,
          textContent: result.textContent,
        },
        [outBuffer]
      );
    }
  } catch (err) {
    const code = err instanceof CodecError ? err.code : 'UNKNOWN';
    const message =
      err instanceof Error ? err.message : '编解码失败，请检查图片是否被压缩或密码是否正确';
    post({
      id,
      type: 'error',
      message,
      code,
    });
  }
};
