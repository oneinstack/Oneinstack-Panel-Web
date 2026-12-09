<script setup lang="ts">
interface Props {
  placeholder?: string
}

interface Emits {
  (event: 'search', value: string): void
}

const emit = defineEmits<Emits>()

withDefaults(defineProps<Props>(), {
  placeholder: 'Please Input'
})

const searchValue = defineModel('modelValue', {
  type: String,
  default: ''
})

const handleSearch = () => {
  emit('search', searchValue.value)
}
const clearSearch = () => {
  searchValue.value = ''
  emit('search', '')
}
</script>

<template>
  <el-input
    v-model="searchValue"
    type="text"
    name="oneinstack-search"
    autocomplete="off"
    :placeholder="placeholder"
    @keydown.enter="handleSearch"
  >
    <template #suffix>
      <button v-if="searchValue" type="button" class="search-action" :aria-label="$t('common.reset')" @click="clearSearch">×</button>
      <button type="button" class="search-action" :aria-label="$t('common.search')" @click="handleSearch"><v-s-icon name="search" size="16" /></button>
    </template>
  </el-input>
</template>

<style scoped lang="less">
.el-input {
  --el-input-width: 280px;
  --el-input-height: 40px;
  --el-input-text-color: var(--text-primary);
  font-size: 13px;

  :deep(.el-input__wrapper) {
    padding-inline: 14px;
    border-radius: 10px;
    background: var(--surface-card);
    box-shadow: 0 0 0 1px var(--border-default) inset;

    &:hover {
      box-shadow: 0 0 0 1px var(--border-strong) inset;
    }

    &.is-focus {
      box-shadow:
        0 0 0 1px rgb(var(--primary-color)) inset,
        0 0 0 4px var(--focus-ring);
    }
  }

  :deep(.el-input__suffix-inner) {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
}
.search-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 32px;
  min-height: 32px;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 20px;
}
@media (pointer: coarse) {
  .search-action { min-width: 44px; min-height: 44px; }
}

@media (max-width: 600px) {
  .search-action { min-width: 44px; min-height: 44px; }
  .el-input {
    --el-input-width: 100%;
  }
}
</style>
