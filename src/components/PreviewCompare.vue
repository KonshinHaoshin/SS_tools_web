<script setup lang="ts">
import { ref } from 'vue';
import { Check, Copy, Download } from 'lucide-vue-next';
import type { CodecMode, PayloadKind } from '../core/types';

export interface ResultPreview {
  mode: CodecMode;
  url: string;
  filename: string;
  size: number;
  kind: PayloadKind;
  ext: string;
  lsbBits: number;
  width?: number;
  height?: number;
  hasPassword?: boolean;
  textContent?: string;
}

const props = defineProps<{
  mode: CodecMode;
  sourceUrl: string | null;
  sourceKind: PayloadKind | null;
  sourceName: string | null;
  sourceText: string;
  result: ResultPreview | null;
}>();

const emit = defineEmits<{
  (e: 'send-to-decode'): void;
}>();

const copied = ref(false);
const activeTab = ref<'result' | 'source'>('result');

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function copyText() {
  if (!props.result?.textContent) return;
  await navigator.clipboard.writeText(props.result.textContent);
  copied.value = true;
  setTimeout(() => (copied.value = false), 1800);
}
</script>

<template>
  <div class="flex h-full flex-col rounded-xl border border-gray-200 bg-white">
    <!-- 顶部切换与元信息 -->
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-4 py-2.5">
      <div class="flex items-center gap-1 text-xs">
        <button
          type="button"
          class="rounded-md px-2.5 py-1 font-medium cursor-pointer"
          :class="
            activeTab === 'result' || !sourceUrl
              ? 'bg-gray-100 text-gray-900'
              : 'text-gray-500 hover:text-gray-800'
          "
          @click="activeTab = 'result'"
        >
          {{ mode === 'encode' ? '输出结果' : '解码结果' }}
        </button>
        <button
          type="button"
          class="rounded-md px-2.5 py-1 font-medium cursor-pointer"
          :class="
            activeTab === 'source' && (sourceUrl || sourceText)
              ? 'bg-gray-100 text-gray-900'
              : 'text-gray-500 hover:text-gray-800'
          "
          @click="activeTab = 'source'"
        >
          原始输入
        </button>
      </div>

      <div v-if="result && activeTab === 'result'" class="text-xs text-gray-500">
        {{ result.ext.toUpperCase() }} · {{ result.lsbBits }}-bit · {{ formatBytes(result.size) }}
        <template v-if="result.width && result.height">
          · {{ result.width }}×{{ result.height }}
        </template>
      </div>
      <div v-else-if="sourceName && activeTab === 'source'" class="max-w-[240px] truncate text-xs text-gray-500">
        {{ sourceName }}
      </div>
    </div>

    <!-- 预览画布区 -->
    <div class="checkerboard flex min-h-[360px] flex-1 items-center justify-center p-4">
      <!-- 结果视图 -->
      <template v-if="activeTab === 'result'">
        <template v-if="result">
          <video
            v-if="result.kind === 'video'"
            :src="result.url"
            controls
            playsinline
            class="max-h-[420px] w-full rounded-md bg-black"
          />
          <img
            v-else-if="result.kind === 'image'"
            :src="result.url"
            alt="处理结果预览"
            class="max-h-[420px] max-w-full rounded-md object-contain shadow-xs"
          />
          <pre
            v-else-if="result.kind === 'text'"
            class="max-h-[400px] w-full overflow-auto whitespace-pre-wrap break-all rounded-md border border-gray-200 bg-white p-4 font-mono text-sm text-gray-800"
            >{{ result.textContent }}</pre
          >
          <div v-else class="text-center text-sm text-gray-600">
            <p class="font-medium">{{ result.filename }}</p>
            <p class="mt-1 text-xs text-gray-400">二进制文件已还原，请点击下方下载</p>
          </div>
        </template>
        <!-- 尚未生成结果时，如果已选原文件，直接展示原文件预览方便用户确认 -->
        <template v-else-if="sourceUrl && sourceKind === 'video'">
          <video
            :src="sourceUrl"
            controls
            playsinline
            class="max-h-[420px] w-full rounded-md bg-black"
          />
        </template>
        <template v-else-if="sourceUrl && sourceKind === 'image'">
          <img
            :src="sourceUrl"
            alt="原始输入预览"
            class="max-h-[420px] max-w-full rounded-md object-contain"
          />
        </template>
        <div v-else class="text-center text-sm text-gray-400">
          在左侧选择文件后，这里将显示预览与结果
        </div>
      </template>

      <!-- 原始输入视图 -->
      <template v-else>
        <video
          v-if="sourceUrl && sourceKind === 'video'"
          :src="sourceUrl"
          controls
          playsinline
          class="max-h-[420px] w-full rounded-md bg-black"
        />
        <img
          v-else-if="sourceUrl && sourceKind === 'image'"
          :src="sourceUrl"
          alt="原始输入预览"
          class="max-h-[420px] max-w-full rounded-md object-contain"
        />
        <pre
          v-else-if="sourceKind === 'text' && sourceText"
          class="max-h-[400px] w-full overflow-auto whitespace-pre-wrap break-all rounded-md border border-gray-200 bg-white p-4 font-mono text-sm text-gray-800"
          >{{ sourceText }}</pre
        >
        <div v-else class="text-center text-sm text-gray-400">
          暂无原始输入
        </div>
      </template>
    </div>

    <!-- 底部下载栏 -->
    <div
      v-if="result"
      class="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-gray-50/70 px-4 py-3"
    >
      <div class="truncate text-xs text-gray-600">
        {{ result.filename }}
      </div>
      <div class="flex items-center gap-2">
        <button
          v-if="result.kind === 'text'"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
          @click="copyText"
        >
          <Check v-if="copied" class="h-3.5 w-3.5 text-green-600" />
          <Copy v-else class="h-3.5 w-3.5" />
          <span>{{ copied ? '已复制' : '复制' }}</span>
        </button>

        <button
          v-if="mode === 'encode'"
          type="button"
          class="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
          @click="emit('send-to-decode')"
        >
          去解码验证
        </button>

        <a
          :href="result.url"
          :download="result.filename"
          class="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
        >
          <Download class="h-3.5 w-3.5" />
          <span>下载文件</span>
        </a>
      </div>
    </div>
  </div>
</template>
