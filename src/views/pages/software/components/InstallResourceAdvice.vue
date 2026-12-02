<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import i18n from '@/lang'
import { Api } from '@/api/modules'
import type { InstallAdvice } from '@/api/modules/software'

const props = defineProps<{ software: string; version: string; installDir: string; dataDir: string }>()
const emit = defineEmits<{
  selection: [version: string, recommended: string, options: string[]]
  state: [values: Record<string, string>, blocked: boolean]
}>()
const t = i18n.t as (key: string, values?: Record<string, unknown>) => string
const advice = ref<InstallAdvice>()
const edited = reactive<Record<string, string>>({})
const loading = ref(true)
const unavailable = ref(false)
const changedFields = ref(false)
let first = true
let sequence = 0
let timer: ReturnType<typeof setTimeout> | undefined

const values = computed(() => Object.fromEntries((advice.value?.fields || []).map(f =>
  [f.key, f.effective == null ? (edited[f.key] ?? String(f.suggested)) : String(f.effective)])))

function schedule() {
  const id = ++sequence
  clearTimeout(timer)
  loading.value = true
  emit('state', {}, true)
  timer = setTimeout(() => void refresh(id), 180)
}

async function refresh(id: number) {
  try {
    const { data } = await Api.getInstallAdvice({
      key: props.software, version: first ? '' : props.version,
      installDir: props.installDir, dataDir: props.dataDir, values: { ...edited }
    })
    if (id !== sequence) return
    const previous = advice.value
    if (!data.fields?.length && previous?.version === data.version && Object.keys(edited).length) {
      unavailable.value = true
      loading.value = false
      emit('state', {}, true)
      return
    }
    advice.value = data
    unavailable.value = false
    first = false
    if (previous?.version !== data.version) {
      for (const key of Object.keys(edited)) {
        const field = data.fields?.find(f => f.key === key)
        if (!field || Number(edited[key]) < field.min || Number(edited[key]) > field.max) {
          delete edited[key]
          changedFields.value = true
        }
      }
    }
    emit('selection', data.version, data.recommended, data.versions)
    if (id !== sequence) return
    loading.value = false
    emit('state', values.value, !!data.block)
  } catch {
    if (id !== sequence) return
    loading.value = false
    unavailable.value = true
    // A temporary outage must not turn an edited recommendation into a
    // silent installation with defaults. An old backend can still install.
    emit('state', {}, !!advice.value || Object.keys(edited).length > 0)
  }
}

watch(() => props.version, (version, previous) => {
  if (previous && version !== previous) first = false
}, { flush: 'sync' })
watch(() => [props.version, props.installDir, props.dataDir, {...edited}], schedule, { immediate: true, flush: 'sync' })
onBeforeUnmount(() => { ++sequence; clearTimeout(timer) })
</script>

<template>
  <section class="install-advice" :aria-busy="loading">
    <div v-if="unavailable">
      {{ t('software.advice.unavailable') }}
      <el-button link @click="schedule">{{ t('software.advice.retry') }}</el-button>
    </div>
    <template v-else-if="advice">
      <p><strong>{{ t('software.advice.title') }} · {{ advice.recommended }}</strong> · {{ t('software.advice.' + advice.reason) }}</p>
      <p v-if="advice.reasonMetric">{{ t('software.advice.' + advice.reasonMetric, { version: advice.channelVersion, value: advice.reasonThreshold }) }}</p>
      <p v-if="advice.cores > 0 && (!advice.block || advice.fields?.length)">{{ t('software.advice.host', { cores: advice.cores, ram: advice.availableMiB, disk: advice.installFreeMiB }) }} · {{ t('software.advice.buildDisk', { disk: advice.buildFreeMiB }) }}<span v-if="advice.dataFreeMiB != null"> · {{ t('software.advice.dataDisk', { disk: advice.dataFreeMiB }) }}</span></p>
      <p v-if="advice.buildPeakMiB">{{ t('software.advice.measuredBuild', { version: advice.version, peak: advice.buildPeakMiB, target: advice.preferredBuildDiskMiB }) }}</p>
      <label v-for="field in advice.fields" :key="field.key" class="resource-field">
        <span>{{ t('software.advice.' + field.key) }} {{ field.unit }}</span>
        <el-input :model-value="edited[field.key] ?? String(field.suggested)" inputmode="numeric"
          @update:model-value="edited[field.key] = String($event)" />
        <small v-if="field.effective != null">{{ t('software.advice.effective', { value: field.effective, unit: field.unit }) }}</small>
      </label>
      <p v-if="advice.fields?.length">{{ t('software.advice.reserveReason') }}</p>
      <p v-if="advice.remainingMiB != null">{{ t('software.advice.remaining', { ram: advice.remainingMiB }) }}</p>
      <p v-if="changedFields">{{ t('software.advice.changed') }}</p>
      <el-alert v-if="advice.block || advice.warning" :closable="false" :type="advice.block ? 'error' : 'warning'"
        :title="advice.block || t('software.advice.' + advice.warning)" />
    </template>
    <span v-else>{{ t('software.advice.loading') }}</span>
  </section>
</template>

<style scoped>
.install-advice { padding: 12px 16px; margin-bottom: 12px; border: 1px solid var(--el-border-color); border-radius: 6px; }
.install-advice p { margin: 4px 0 8px; }
.resource-field { display: grid; grid-template-columns: minmax(9em, 1fr) minmax(6em, 1fr); align-items: center; gap: 8px; margin: 6px 0; }
</style>
