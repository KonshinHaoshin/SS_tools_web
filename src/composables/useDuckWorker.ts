import { onUnmounted, ref } from 'vue';
import type {
  CodecErrorCode,
  CodecOptions,
  DecodeResult,
  EncodeResult,
  WorkerRequest,
  WorkerResponse,
} from '../core/types';

export class WorkerCodecError extends Error {
  code: CodecErrorCode;
  constructor(message: string, code: CodecErrorCode = 'UNKNOWN') {
    super(message);
    this.name = 'WorkerCodecError';
    this.code = code;
  }
}

interface PendingTask {
  resolve: (value: EncodeResult | DecodeResult) => void;
  reject: (err: Error) => void;
}

export function useDuckWorker() {
  const isProcessing = ref(false);
  const progress = ref(0);
  const stage = ref('');

  const worker = new Worker(new URL('../workers/codec.worker.ts', import.meta.url), {
    type: 'module',
  });

  const pending = new Map<string, PendingTask>();

  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const msg = event.data;
    const task = pending.get(msg.id);
    if (!task) return;

    if (msg.type === 'progress') {
      progress.value = msg.percent;
      stage.value = msg.stage;
      return;
    }

    pending.delete(msg.id);
    isProcessing.value = pending.size > 0;

    if (msg.type === 'encode-success') {
      progress.value = 100;
      stage.value = '编码完成';
      task.resolve({
        pngBytes: new Uint8Array(msg.pngBuffer),
        width: msg.width,
        height: msg.height,
        lsbBits: msg.lsbBits,
        payloadSize: msg.payloadSize,
        ext: msg.ext,
      });
    } else if (msg.type === 'decode-success') {
      progress.value = 100;
      stage.value = '解码完成';
      task.resolve({
        data: new Uint8Array(msg.dataBuffer),
        ext: msg.ext,
        payloadKind: msg.payloadKind,
        lsbBits: msg.lsbBits,
        hasPassword: msg.hasPassword,
        textContent: msg.textContent,
      });
    } else {
      progress.value = 0;
      stage.value = '';
      task.reject(new WorkerCodecError(msg.message, msg.code));
    }
  };

  worker.onerror = (err) => {
    pending.forEach((task) => task.reject(new WorkerCodecError(err.message || 'Worker 运行异常')));
    pending.clear();
    isProcessing.value = false;
    progress.value = 0;
    stage.value = '';
  };

  function encodePayload(rawBuffer: ArrayBuffer, options: CodecOptions = {}): Promise<EncodeResult> {
    const id = crypto.randomUUID();
    const bufferCopy = rawBuffer.slice(0);
    const transfer: Transferable[] = [bufferCopy];

    const optsCopy: CodecOptions = { ...options };
    if (options.carrierBuffer) {
      const carrierCopy = options.carrierBuffer.slice(0);
      optsCopy.carrierBuffer = carrierCopy;
      transfer.push(carrierCopy);
    }

    isProcessing.value = true;
    progress.value = 2;
    stage.value = '正在提交编码任务…';

    const request: WorkerRequest = {
      id,
      mode: 'encode',
      buffer: bufferCopy,
      inputFormat: 'raw',
      options: optsCopy,
    };

    return new Promise((resolve, reject) => {
      pending.set(id, {
        resolve: resolve as (v: EncodeResult | DecodeResult) => void,
        reject,
      });
      worker.postMessage(request, transfer);
    });
  }

  function decodeDuckPng(pngBuffer: ArrayBuffer, options: CodecOptions = {}): Promise<DecodeResult> {
    const id = crypto.randomUUID();
    const bufferCopy = pngBuffer.slice(0);

    isProcessing.value = true;
    progress.value = 2;
    stage.value = '正在提交解码任务…';

    const request: WorkerRequest = {
      id,
      mode: 'decode',
      buffer: bufferCopy,
      inputFormat: 'png',
      options,
    };

    return new Promise((resolve, reject) => {
      pending.set(id, {
        resolve: resolve as (v: EncodeResult | DecodeResult) => void,
        reject,
      });
      worker.postMessage(request, [bufferCopy]);
    });
  }

  onUnmounted(() => {
    worker.terminate();
  });

  return {
    isProcessing,
    progress,
    stage,
    encodePayload,
    decodeDuckPng,
  };
}
