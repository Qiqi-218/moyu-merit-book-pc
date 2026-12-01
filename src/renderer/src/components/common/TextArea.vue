<script setup lang="ts">
withDefaults(
  defineProps<{
    modelValue: string
    placeholder?: string
    maxlength?: number
    rows?: number
    invalid?: boolean
    describedBy?: string
    disabled?: boolean
  }>(),
  { placeholder: '', rows: 4, invalid: false, disabled: false }
)
const emit = defineEmits<{ (event: 'update:modelValue', value: string): void }>()

function onInput(event: Event): void {
  emit('update:modelValue', (event.target as HTMLTextAreaElement).value)
}
</script>

<template>
  <textarea
    :value="modelValue"
    :placeholder="placeholder"
    :maxlength="maxlength"
    :rows="rows"
    :disabled="disabled"
    :aria-invalid="invalid"
    :aria-describedby="describedBy || undefined"
    class="text-area"
    :class="{ 'text-area--invalid': invalid }"
    @input="onInput"
  />
</template>

<style scoped>
.text-area {
  width: 100%;
  min-height: 120px;
  padding: var(--sp-2) var(--sp-3);
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: var(--fs-base);
  line-height: var(--lh-relaxed);
  resize: vertical;
  transition: border-color var(--dur-1) var(--ease-out), box-shadow var(--dur-1) var(--ease-out);
}

.text-area::placeholder {
  color: var(--placeholder);
}

.text-area:focus {
  outline: none;
  border-color: var(--green-500);
  box-shadow: var(--focus-ring);
}

.text-area:disabled {
  background: var(--disabled-bg);
  color: var(--disabled-text);
  cursor: not-allowed;
}

.text-area--invalid {
  border-color: var(--danger);
}
</style>