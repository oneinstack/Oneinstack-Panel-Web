<script setup lang="ts">
import { computed } from 'vue'
import { ArrowDown } from '@element-plus/icons-vue'
import i18n from '@/lang'

type SupportedLocale = 'zh-CN' | 'en-US'

const currentLanguage = computed<SupportedLocale>(() => i18n.locale === 'en-US' ? 'en-US' : 'zh-CN')

const languageOptions = computed<Array<{ label: string; value: SupportedLocale; mark: string }>>(() => [
  { label: '中文', value: 'zh-CN', mark: '中' },
  { label: 'English', value: 'en-US', mark: 'EN' }
])

const activeLanguage = computed(
  () => languageOptions.value.find((item) => item.value === currentLanguage.value) || languageOptions.value[0]
)

const setLanguage = async (lang: SupportedLocale) => {
  if (lang === currentLanguage.value) return
  await i18n.setLang(lang)
  // Reload so every page recalculates translated content and layout dimensions.
  window.location.reload()
}

const handleChange = async (event: Event) => {
  await setLanguage((event.target as HTMLSelectElement).value as SupportedLocale)
}
</script>

<template>
  <label class="language-switch">
    <span class="language-switch__mark" aria-hidden="true">{{ activeLanguage.mark }}</span>
    <span class="language-switch__text" aria-hidden="true">{{ activeLanguage.label }}</span>
    <el-icon class="language-switch__chevron" aria-hidden="true"><ArrowDown /></el-icon>
    <select class="language-switch__native" :value="currentLanguage" :aria-label="$t('common.switchLanguage')" @change="handleChange">
      <option v-for="item in languageOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
    </select>
  </label>
</template>

<style scoped lang="less">
.language-switch {
  position: relative;
  min-width: 112px;
  height: 44px;
  padding: 0 10px 0 7px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 1px solid var(--border-subtle);
  border-radius: 11px;
  color: var(--text-secondary);
  background: var(--surface-subtle);
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  transition: all 0.18s ease;

  &:hover {
    border-color: rgba(var(--primary-color), 0.35);
    color: rgb(var(--primary-color));
    background: rgba(var(--primary-color), 0.07);
  }
}

.language-switch:focus-within {
  outline: 2px solid rgb(var(--primary-color));
  outline-offset: 3px;
}
.language-switch__native {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}

.language-switch__mark {
  width: 24px;
  height: 24px;
  flex: 0 0 24px;
  display: grid;
  place-items: center;
  border-radius: 8px;
  color: #fff;
  background: linear-gradient(145deg, var(--primary-color-light), var(--primary-gradient-end));
  font-size: 11px;
  font-weight: 760;
  line-height: 1;
  box-shadow: 0 5px 12px rgba(var(--primary-color), 0.18);
}

.language-switch__text {
  white-space: nowrap;
}

.language-switch__chevron {
  color: var(--text-placeholder);
  font-size: 14px;
}

@media (max-width: 760px) {
  .language-switch {
    min-width: 44px;
    width: 44px;
    padding: 0;
  }

  .language-switch__text,
  .language-switch__chevron {
    display: none;
  }
}
</style>
