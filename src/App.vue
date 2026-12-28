<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import { Loader2 } from 'lucide-vue-next';
import DropZone, { type EncodeInputType } from './components/DropZone.vue';
import ModeTabs from './components/ModeTabs.vue';
import ParamPanel from './components/ParamPanel.vue';
import PreviewCompare, { type ResultPreview } from './components/PreviewCompare.vue';
import { useDuckWorker } from './composables/useDuckWorker';
import { classifyPayloadKind } from './core/codec';
import type { CodecMode, CompressLevel, PayloadKind } from './core/types';

const { isProcessing, progress, stage, encodePayload, decodeDuckPng } = useDuckWorker();

const mode = ref<CodecMode>('encode');
const encodeInputType = ref<EncodeInputType>('media');
const selectedFile = ref<File | null>(null);
const textInput = ref('');
const password = ref('');
const compress = ref<CompressLevel>(2);
const title = ref('');
const carrierFile = ref<File | null>(null);
const errorMessage = ref('');
const elapsedMs = ref<number | null>(null);

const sourceUrl = ref<string | null>(null);
const resultPreview = ref<ResultPreview | null>(null);
const lastEncodedBlob = ref<Blob | null>(null);

function revokeUrl(url: string | null) {
  if (url) URL.revokeObjectURL(url);
}

const sourceKind = computed<PayloadKind | null>(() => {
  if (mode.value === 'encode' && encodeInputType.value === 'text') {
    return textInput.value.trim() ? 'text' : null;
  }
  if (!selectedFile.value) return null;
  if (selectedFile.value.type.startsWith('video/')) return 'video';
  if (selectedFile.value.type.startsWith('image/')) return 'image';
  const ext = selectedFile.value.name.split('.').pop() ?? '';
  return classifyPayloadKind(ext);
});

const canRun = computed(() => {
  if (isProcessing.value) return false;
  if (mode.value === 'encode' && encodeInputType.value === 'text') {
    return textInput.value.trim().length > 0;
  }
  return selectedFile.value !== null;
});

watch(selectedFile, (file) => {
  revokeUrl(sourceUrl.value);
  sourceUrl.value = file ? URL.createObjectURL(file) : null;
  errorMessage.value = '';
  if (file && mode.value === 'encode') {
    const ext = file.name.split('.').pop() ?? '';
    if (file.type.startsWith('video/') || classifyPayloadKind(ext) === 'video') {
      compress.value = 8;
    }
  }
});

watch(mode, () => {
  errorMessage.value = '';
  elapsedMs.value = null;
});

onUnmounted(() => {
  revokeUrl(sourceUrl.value);
  revokeUrl(resultPreview.value?.url ?? null);
});

function getMimeType(ext: string, kind: PayloadKind): string {
  const e = ext.toLowerCase();
  if (kind === 'video') {
    if (e === 'webm') return 'video/webm';
    if (e === 'mov') return 'video/quicktime';
    if (e === 'ogv') return 'video/ogg';
    return 'video/mp4';
  }
  if (kind === 'image') {
    if (e === 'jpg' || e === 'jpeg') return 'image/jpeg';
    if (e === 'webp') return 'image/webp';
    if (e === 'gif') return 'image/gif';
    if (e === 'bmp') return 'image/bmp';
    if (e === 'svg') return 'image/svg+xml';
    return 'image/png';
  }
  if (kind === 'text') return 'text/plain;charset=utf-8';
  return 'application/octet-stream';
}

async function readCarrierRgba(
  file: File
): Promise<{ buffer: ArrayBuffer; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('无法初始化 Canvas 上下文');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return {
    buffer: imgData.data.slice().buffer,
    width: imgData.width,
    height: imgData.height,
  };
}

async function handleRun() {
  if (!canRun.value) return;
  errorMessage.value = '';
  elapsedMs.value = null;
  const t0 = performance.now();

  try {
    if (mode.value === 'encode') {
      let rawBuffer: ArrayBuffer;
      let ext: string;
      let payloadKind: PayloadKind;

      if (encodeInputType.value === 'text') {
        const bytes = new TextEncoder().encode(textInput.value);
        rawBuffer = bytes.buffer as ArrayBuffer;
        ext = 'txt';
        payloadKind = 'text';
      } else {
        const f = selectedFile.value!;
        rawBuffer = await f.arrayBuffer();
        const dotIdx = f.name.lastIndexOf('.');
        ext = dotIdx >= 0 ? f.name.slice(dotIdx + 1).toLowerCase() : 'png';
        payloadKind = sourceKind.value ?? classifyPayloadKind(ext);
      }

      let carrierOpts: { carrierBuffer?: ArrayBuffer; carrierWidth?: number; carrierHeight?: number } =
        {};
      if (carrierFile.value) {
        const c = await readCarrierRgba(carrierFile.value);
        carrierOpts = {
          carrierBuffer: c.buffer,
          carrierWidth: c.width,
          carrierHeight: c.height,
        };
      }

      const res = await encodePayload(rawBuffer, {
        password: password.value,
        compress: compress.value,
        title: title.value,
        ext,
        payloadKind,
        ...carrierOpts,
      });

      const blob = new Blob([res.pngBytes.buffer as ArrayBuffer], { type: 'image/png' });
      lastEncodedBlob.value = blob;
      revokeUrl(resultPreview.value?.url ?? null);

      const baseName =
        encodeInputType.value === 'text'
          ? 'duck_text'
          : (selectedFile.value?.name.replace(/\.[^.]+$/, '') || 'duck_payload');

      resultPreview.value = {
        mode: 'encode',
        url: URL.createObjectURL(blob),
        filename: `${baseName}_duck.png`,
        size: blob.size,
        kind: 'image',
        ext: 'png',
        lsbBits: res.lsbBits,
        width: res.width,
        height: res.height,
      };
    } else {
      const f = selectedFile.value!;
      const pngBuffer = await f.arrayBuffer();
      const res = await decodeDuckPng(pngBuffer, { password: password.value });

      const mime = getMimeType(res.ext, res.payloadKind);
      const blob = new Blob([res.data.buffer as ArrayBuffer], { type: mime });
      revokeUrl(resultPreview.value?.url ?? null);

      resultPreview.value = {
        mode: 'decode',
        url: URL.createObjectURL(blob),
        filename: `duck_recovered.${res.ext}`,
        size: blob.size,
        kind: res.payloadKind,
        ext: res.ext,
        lsbBits: res.lsbBits,
        hasPassword: res.hasPassword,
        textContent: res.textContent,
      };
    }

    elapsedMs.value = Math.round(performance.now() - t0);
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : '处理失败，请重试';
  }
}

function handleSendToDecode() {
  if (!lastEncodedBlob.value || !resultPreview.value) return;
  const duckFile = new File([lastEncodedBlob.value], resultPreview.value.filename, {
    type: 'image/png',
  });
  mode.value = 'decode';
  selectedFile.value = duckFile;
  revokeUrl(resultPreview.value.url);
  resultPreview.value = null;
}
</script>

<template>
  <div class="min-h-screen bg-[#f5f6f8] text-gray-900">
    <!-- 简洁顶部栏 -->
    <header class="border-b border-gray-200 bg-white">
      <div class="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
        <div class="flex items-baseline gap-3">
          <h1 class="text-base font-semibold text-gray-900">鸭鸭图工具</h1>
          <span class="hidden text-xs text-gray-400 sm:inline">
            兼容 SS_tools · 图片 / 视频 / 文本本地隐写
          </span>
        </div>
        <span class="text-xs text-gray-400">本地浏览器运行，不上传文件</span>
      </div>
    </header>

    <!-- 主体：左操作面板 + 右预览画布 -->
    <main class="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div class="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <!-- 左侧控制区 -->
        <section class="lg:col-span-5">
          <div class="rounded-xl border border-gray-200 bg-white">
            <div class="px-4 pt-2">
              <ModeTabs v-model="mode" :disabled="isProcessing" />
            </div>

            <div class="space-y-5 p-5">
              <DropZone
                :mode="mode"
                :file="selectedFile"
                :encode-input-type="encodeInputType"
                :text-input="textInput"
                :disabled="isProcessing"
                @select-file="selectedFile = $event"
                @update:encode-input-type="encodeInputType = $event"
                @update:text-input="textInput = $event"
              />

              <ParamPanel
                :mode="mode"
                :password="password"
                :compress="compress"
                :title="title"
                :carrier-file="carrierFile"
                :disabled="isProcessing"
                @update:password="password = $event"
                @update:compress="compress = $event"
                @update:title="title = $event"
                @select-carrier="carrierFile = $event"
              />

              <div class="space-y-2.5 pt-1">
                <button
                  type="button"
                  :disabled="!canRun"
                  class="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 text-sm font-medium text-white transition hover:bg-blue-700 cursor-pointer disabled:cursor-not-allowed disabled:bg-gray-300"
                  @click="handleRun"
                >
                  <Loader2 v-if="isProcessing" class="h-4 w-4 animate-spin" />
                  <span>
                    {{
                      isProcessing
                        ? stage || '处理中…'
                        : mode === 'encode'
                          ? '生成鸭鸭图'
                          : '开始解码'
                    }}
                  </span>
                </button>

                <!-- 进度条 -->
                <div v-if="isProcessing" class="space-y-1">
                  <div class="flex justify-between text-xs text-gray-500">
                    <span>{{ stage }}</span>
                    <span>{{ progress }}%</span>
                  </div>
                  <div class="h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
                    <div
                      class="h-full rounded-full bg-blue-600 transition-all duration-150"
                      :style="{ width: `${progress}%` }"
                    />
                  </div>
                </div>

                <!-- 耗时提示 -->
                <div v-else-if="elapsedMs !== null" class="text-right text-xs text-gray-400">
                  耗时 {{ elapsedMs }} ms
                </div>

                <!-- 错误提示 -->
                <div
                  v-if="errorMessage"
                  role="alert"
                  class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
                >
                  {{ errorMessage }}
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- 右侧预览区 -->
        <section class="lg:col-span-7">
          <PreviewCompare
            :mode="mode"
            :source-url="sourceUrl"
            :source-kind="sourceKind"
            :source-name="selectedFile?.name ?? null"
            :source-text="textInput"
            :result="resultPreview"
            @send-to-decode="handleSendToDecode"
          />
        </section>
      </div>
    </main>
  </div>
</template>
