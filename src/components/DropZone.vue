<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { FileImage, Film, Upload, X } from 'lucide-vue-next';
import type { CodecMode } from '../core/types';

export type EncodeInputType = 'media' | 'text';

const props = defineProps<{
  mode: CodecMode;
  file: File | null;
  encodeInputType: EncodeInputType;
  textInput: string;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  (e: 'select-file', file: File | null): void;
  (e: 'update:encodeInputType', val: EncodeInputType): void;
  (e: 'update:textInput', val: string): void;
}>();

const isDragging = ref(false);
const fileInputRef = ref<HTMLInputElement | null>(null);

const acceptAttr = computed(() =>
  props.mode === 'encode'
    ? 'image/*,video/mp4,video/webm,video/quicktime,video/x-msvideo,video/x-matroska,.mp4,.webm,.mov,.avi,.mkv'
    : 'image/png,.png'
);

const fileKindLabel = computed(() => {
  if (!props.file) return '';
  if (props.file.type.startsWith('video/') || /\.(mp4|webm|mov|avi|mkv)$/i.test(props.file.name)) {
    return '视频';
  }
  if (props.file.type.startsWith('image/')) return '图片';
  return '文件';
});

const isNonPngInDecode = computed(() => {
  if (props.mode !== 'decode' || !props.file) return false;
  return props.file.type !== 'image/png' && !props.file.name.toLowerCase().endsWith('.png');
});

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function handleFiles(files: FileList | null) {
  if (!files || files.length === 0 || props.disabled) return;
  emit('select-file', files[0]);
}

function onDrop(e: DragEvent) {
  isDragging.value = false;
  handleFiles(e.dataTransfer?.files ?? null);
}

function onInputChange(e: Event) {
  const input = e.target as HTMLInputElement;
  handleFiles(input.files);
  input.value = '';
}

function onPaste(e: ClipboardEvent) {
  if (props.disabled) return;
  const target = e.target as HTMLElement | null;
  if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) {
    return;
  }
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.kind === 'file') {
      const f = item.getAsFile();
      if (f) {
        if (props.mode === 'encode' && props.encodeInputType === 'text') {
          emit('update:encodeInputType', 'media');
        }
        emit('select-file', f);
        e.preventDefault();
        return;
      }
    }
  }
}

onMounted(() => {
  window.addEventListener('paste', onPaste);
});

onUnmounted(() => {
  window.removeEventListener('paste', onPaste);
});
</script>

<template>
  <div class="space-y-2.5">
    <div v-if="mode === 'encode'" class="flex items-center justify-between">
      <div class="inline-flex rounded-md bg-gray-100 p-0.5 text-xs">
        <button
          type="button"
          class="rounded px-2.5 py-1 font-medium transition cursor-pointer"
          :class="
            encodeInputType === 'media'
              ? 'bg-white text-gray-900 shadow-xs'
              : 'text-gray-600 hover:text-gray-900'
          "
          @click="emit('update:encodeInputType', 'media')"
        >
          图片 / 视频
        </button>
        <button
          type="button"
          class="rounded px-2.5 py-1 font-medium transition cursor-pointer"
          :class="
            encodeInputType === 'text'
              ? 'bg-white text-gray-900 shadow-xs'
              : 'text-gray-600 hover:text-gray-900'
          "
          @click="emit('update:encodeInputType', 'text')"
        >
          纯文本
        </button>
      </div>
      <span class="text-xs text-gray-400">支持拖拽或 Ctrl+V</span>
    </div>

    <div v-if="mode === 'encode' && encodeInputType === 'text'">
      <textarea
        :value="textInput"
        :disabled="disabled"
        rows="5"
        placeholder="输入要隐藏的文本内容…"
        class="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15 resize-y"
        @input="emit('update:textInput', ($event.target as HTMLTextAreaElement).value)"
      />
      <div class="mt-1 flex justify-between text-xs text-gray-400">
        <span>UTF-8 编码写入 .txt</span>
        <span>{{ textInput.length }} 字</span>
      </div>
    </div>

    <div
      v-else
      class="rounded-lg border border-dashed p-5 transition-colors cursor-pointer"
      :class="[
        isDragging
          ? 'border-blue-500 bg-blue-50/60'
          : 'border-gray-300 bg-gray-50/70 hover:border-gray-400 hover:bg-gray-50',
        disabled ? 'pointer-events-none opacity-60' : '',
      ]"
      @dragover.prevent="isDragging = true"
      @dragleave.prevent="isDragging = false"
      @drop.prevent="onDrop"
      @click="fileInputRef?.click()"
    >
      <input
        ref="fileInputRef"
        type="file"
        class="hidden"
        :accept="acceptAttr"
        @change="onInputChange"
      />

      <div v-if="!file" class="flex flex-col items-center justify-center py-3 text-center">
        <Upload class="mb-2 h-6 w-6 text-gray-400" />
        <p class="text-sm text-gray-700">
          {{
            mode === 'encode'
              ? '点击选择或拖入图片 / 视频文件'
              : '点击选择或拖入鸭鸭图（PNG）'
          }}
        </p>
        <p class="mt-1 text-xs text-gray-400">
          {{
            mode === 'encode'
              ? '支持 PNG / JPG / WebP / MP4 / WebM / MOV'
              : '请使用未压缩的原图 PNG，自动识别 2/6/8-bit'
          }}
        </p>
      </div>

      <div v-else class="flex items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white border border-gray-200 text-gray-600">
            <Film v-if="fileKindLabel === '视频'" class="h-4 w-4" />
            <FileImage v-else class="h-4 w-4" />
          </div>
          <div class="min-w-0">
            <p class="truncate text-sm font-medium text-gray-800">{{ file.name }}</p>
            <p class="text-xs text-gray-500">
              {{ fileKindLabel }} · {{ formatBytes(file.size) }}
            </p>
          </div>
        </div>

        <button
          type="button"
          title="移除文件"
          class="rounded p-1 text-gray-400 hover:bg-gray-200/70 hover:text-gray-700 cursor-pointer"
          @click.stop="emit('select-file', null)"
        >
          <X class="h-4 w-4" />
        </button>
      </div>
    </div>

    <p
      v-if="isNonPngInDecode"
      class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
    >
      当前文件不是 PNG 格式，经过有损压缩的图片通常会丢失隐写数据。
    </p>
  </div>
</template>
