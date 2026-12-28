<script setup lang="ts">
import { ref } from 'vue';
import { Eye, EyeOff, X } from 'lucide-vue-next';
import type { CodecMode, CompressLevel } from '../core/types';

defineProps<{
  mode: CodecMode;
  password: string;
  compress: CompressLevel;
  title: string;
  carrierFile: File | null;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  (e: 'update:password', val: string): void;
  (e: 'update:compress', val: CompressLevel): void;
  (e: 'update:title', val: string): void;
  (e: 'select-carrier', file: File | null): void;
}>();

const showPassword = ref(false);
const carrierInputRef = ref<HTMLInputElement | null>(null);

const compressOptions: { value: CompressLevel; label: string; hint: string }[] = [
  { value: 2, label: '2-bit', hint: '画质优先' },
  { value: 6, label: '6-bit', hint: '均衡' },
  { value: 8, label: '8-bit', hint: '体积最小' },
];

function onCarrierChange(e: Event) {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0] ?? null;
  if (f) emit('select-carrier', f);
  input.value = '';
}
</script>

<template>
  <div class="space-y-4">
    <!-- 密码 -->
    <div>
      <label class="mb-1.5 block text-xs font-medium text-gray-700">
        {{ mode === 'encode' ? '密码（可选）' : '解压密码（若已加密）' }}
      </label>
      <div class="relative">
        <input
          :type="showPassword ? 'text' : 'password'"
          :value="password"
          :disabled="disabled"
          autocomplete="off"
          :placeholder="mode === 'encode' ? '留空则不加密' : '无密码可留空'"
          class="w-full rounded-lg border border-gray-300 bg-white py-2 pl-3 pr-9 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15"
          @input="emit('update:password', ($event.target as HTMLInputElement).value)"
        />
        <button
          type="button"
          class="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
          @click="showPassword = !showPassword"
        >
          <EyeOff v-if="showPassword" class="h-4 w-4" />
          <Eye v-else class="h-4 w-4" />
        </button>
      </div>
    </div>

    <template v-if="mode === 'encode'">
      <!-- 隐写位宽 -->
      <div>
        <label class="mb-1.5 block text-xs font-medium text-gray-700">
          压缩档位（LSB 位宽）
        </label>
        <div class="grid grid-cols-3 gap-2">
          <button
            v-for="opt in compressOptions"
            :key="opt.value"
            type="button"
            :disabled="disabled"
            class="rounded-lg border px-2.5 py-2 text-center transition cursor-pointer disabled:opacity-50"
            :class="
              compress === opt.value
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
            "
            @click="emit('update:compress', opt.value)"
          >
            <div class="text-xs font-semibold">{{ opt.label }}</div>
            <div class="text-[11px] text-gray-500">{{ opt.hint }}</div>
          </button>
        </div>
      </div>

      <!-- 标题 -->
      <div>
        <label class="mb-1.5 block text-xs font-medium text-gray-700">
          封面标题（可选）
        </label>
        <input
          type="text"
          :value="title"
          :disabled="disabled || Boolean(carrierFile)"
          maxlength="30"
          placeholder="显示在默认鸭子图左上角"
          class="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/15 disabled:bg-gray-100 disabled:text-gray-400"
          @input="emit('update:title', ($event.target as HTMLInputElement).value)"
        />
      </div>

      <!-- 自定义载体图 -->
      <div>
        <label class="mb-1.5 block text-xs font-medium text-gray-700">
          伪装封面图（可选）
        </label>
        <input
          ref="carrierInputRef"
          type="file"
          accept="image/*"
          class="hidden"
          @change="onCarrierChange"
        />
        <div class="flex items-center gap-2">
          <button
            type="button"
            :disabled="disabled"
            class="flex-1 truncate rounded-lg border border-gray-300 bg-white px-3 py-2 text-left text-sm text-gray-600 hover:bg-gray-50 cursor-pointer disabled:opacity-50"
            @click="carrierInputRef?.click()"
          >
            {{ carrierFile ? carrierFile.name : '默认卡通鸭子图' }}
          </button>
          <button
            v-if="carrierFile"
            type="button"
            title="恢复默认"
            class="rounded-lg border border-gray-300 bg-white p-2 text-gray-500 hover:bg-gray-50 hover:text-gray-800 cursor-pointer"
            @click="emit('select-carrier', null)"
          >
            <X class="h-4 w-4" />
          </button>
        </div>
      </div>
    </template>
  </div>
</template>
