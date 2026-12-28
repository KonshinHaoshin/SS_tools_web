<script setup lang="ts">
import type { CodecMode } from '../core/types';

defineProps<{
  modelValue: CodecMode;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: CodecMode): void;
}>();
</script>

<template>
  <div class="flex border-b border-gray-200" role="tablist" aria-label="功能切换">
    <button
      type="button"
      role="tab"
      :aria-selected="modelValue === 'encode'"
      :disabled="disabled"
      class="relative px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer disabled:opacity-50"
      :class="
        modelValue === 'encode'
          ? 'text-blue-600'
          : 'text-gray-500 hover:text-gray-800'
      "
      @click="emit('update:modelValue', 'encode')"
    >
      编码隐藏
      <span
        v-if="modelValue === 'encode'"
        class="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600"
      />
    </button>

    <button
      type="button"
      role="tab"
      :aria-selected="modelValue === 'decode'"
      :disabled="disabled"
      class="relative px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer disabled:opacity-50"
      :class="
        modelValue === 'decode'
          ? 'text-blue-600'
          : 'text-gray-500 hover:text-gray-800'
      "
      @click="emit('update:modelValue', 'decode')"
    >
      解码提取
      <span
        v-if="modelValue === 'decode'"
        class="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600"
      />
    </button>
  </div>
</template>
