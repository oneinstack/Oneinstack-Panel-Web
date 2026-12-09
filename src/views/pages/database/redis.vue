<script setup lang="ts">
import { computed, reactive, onUnmounted } from 'vue'
import { ConfProps } from './index.vue'
import { Api } from '@/api/modules'
import { ElMessage } from 'element-plus'
import { submitOperation, isOperationCancelled } from '@/utils/operationPreview'
import { hasOperationAccess } from '@/utils/access'
import CustomDrawer from '@/components/custom-drawer.vue'
import { WarningFilled } from '@element-plus/icons-vue'
import System from '@/utils/System'
import DatabaseEnvironmentEmpty from './components/DatabaseEnvironmentEmpty.vue'
import i18n from '@/lang'
import { hasDatabaseButtonAccess } from './access'
import SectionTabs from '@/components/section-tabs.vue'

const { conf: parentConf } = defineProps<ConfProps>()
const t = (key: string, fallback: string, params?: Record<string, any>) => {
  const value = (i18n.t as any)(key, params)
  return value && value !== key ? value : fallback
}
let disposed = false
let serverRequestSequence = 0
onUnmounted(() => { disposed = true; serverRequestSequence++ })
const canReadDatabase = computed(() => hasDatabaseButtonAccess('redis.read'))
const canCreateRemoteDatabase = computed(() => hasDatabaseButtonAccess('remote.create'))

const canWriteKeys = computed(() => hasOperationAccess('database', 'write') && hasDatabaseButtonAccess('redis.write'))
const keyEditor = reactive({ show: false, loading: false, isNew: false, id: 0, db: 0, key: '', type: 'string', text: '', ttl: 0, revision: 'missing', truncated: false, cursor: 0, offset: 0 })
let keyRequestSequence = 0
const openKey = async (key?: string, nextPage = false) => {
  const sequence = ++keyRequestSequence
  keyEditor.loading = true
  try {
    if (!nextPage) {
      Object.assign(keyEditor, { show: true, isNew: !key, id: conf.list.params.id, db: Number(conf.list.params.r_db || 0), key: key || '', type: 'string', text: '', ttl: 0, revision: 'missing', truncated: false, cursor: 0, offset: 0 })
    }
    if (!key) return
    const { data } = await Api.getRedisKey({ id: keyEditor.id, db: keyEditor.db, key, cursor: nextPage ? keyEditor.cursor : 0, offset: nextPage ? keyEditor.offset : 0 })
    if (disposed || sequence !== keyRequestSequence || !keyEditor.show) return
    keyEditor.type = data.type
    keyEditor.text = data.type === 'string' ? data.value : JSON.stringify(data.value, null, 2)
    keyEditor.ttl = data.ttl > 0 ? data.ttl : 0
    keyEditor.revision = data.revision
    keyEditor.truncated = Boolean(data.truncated || nextPage)
    keyEditor.cursor = Number(data.nextCursor || 0)
    keyEditor.offset = data.truncated ? Number(data.nextOffset || 0) : 0
  } finally { if (sequence === keyRequestSequence) keyEditor.loading = false }
}
const waitForKeyTask = async (id: string) => {
  for (let attempt = 0; attempt < 40 && !disposed; attempt++) {
    const { data } = await Api.getDatabaseTask(id)
    if (data.status === 'succeeded') return true
    if (['failed', 'canceled', 'interrupted'].includes(data.status)) throw new Error(data.errorMessage || data.message)
    await new Promise(resolve => window.setTimeout(resolve, 500))
  }
  return false
}
const mutateKey = async (remove = false) => {
  if (!canWriteKeys.value || keyEditor.loading || (keyEditor.truncated && !remove)) return
  const sequence = keyRequestSequence
  keyEditor.loading = true
  try {
    let value: unknown
    if (!remove) {
      try { value = keyEditor.type === 'string' ? keyEditor.text : JSON.parse(keyEditor.text) }
      catch { ElMessage.error(t('database.redisKey.invalidJSON', 'Enter a valid JSON value for this type')); return }
    }
    const { data } = await submitOperation(remove ? 'redis.key.delete' : 'redis.key.set', { id: keyEditor.id, db: keyEditor.db, key: keyEditor.key, type: keyEditor.type, value, ttl: keyEditor.ttl, revision: keyEditor.revision }, { isCurrent: () => !disposed && keyEditor.show && sequence === keyRequestSequence })
    keyEditor.show = false
    const complete = await waitForKeyTask(data.taskId)
    if (disposed) return
    ElMessage.success(complete ? t('database.redisKey.completed', 'Redis key operation completed') : t('database.redisKey.queued', 'Task submitted. Check database tasks for the result.'))
    await conf.list.getData()
  } catch (error: any) {
    if (!isOperationCancelled(error)) ElMessage.error(error?.message || t('common.failed', 'Operation failed'))
  } finally { if (sequence === keyRequestSequence) keyEditor.loading = false }
}
const keyColumns = computed(() => [...conf.list.columns, { prop: 'action', label: t('common.action', 'Action'), width: 150 }])

const conf = reactive({
  ...parentConf,
  server: {
    loading: true,
    options: [] as { label: string; value: number }[],
    getOptions: async () => {
      if (!canReadDatabase.value || disposed) return
      conf.server.loading = true
      try {
        const { data } = await Api.getConnlist({ type: 'redis' })
        if (disposed) return
        conf.server.options = data.map((item: any) => ({
          label: item.remark ? `${item.remark}(${item.addr})` : item.addr,
          value: item.id
        }))
        if (conf.server.options.length) {
          await conf.server.onChange(conf.server.options[0].value)
        } else {
          conf.list.params.id = 0
          conf.dbList.params.id = 0
          conf.dbList.data = []
          conf.list.data = []
        }
      } finally {
        conf.server.loading = false
      }
    },
    onChange: async (value: number) => {
      if (disposed) return
      const sequence = ++serverRequestSequence
      conf.list.params.id = value
      conf.dbList.params.id = value
      await conf.dbList.getData()
      if (disposed || sequence !== serverRequestSequence) return
      const firstDatabase = conf.dbList.data[0]
      if (firstDatabase) {
        await handleTabClick(firstDatabase.name)
      } else {
        conf.list.data = []
      }
    }
  },
  dbList: {
    params: {
      page: 1,
      pageSize: 999,
      id: 0,
      type: 'redis'
    },
    data: [] as any[],
    getData: async () => {
      if (!canReadDatabase.value) return
      const sequence = serverRequestSequence
      const { data: res } = await Api.getDatabaseList({ ...conf.dbList.params })
      if (disposed || sequence !== serverRequestSequence) return
      conf.dbList.data = res.data
    }
  }
})

conf.tabs.activeIndex = 3
conf.list.params = { type: 'redis', page: 1, pageSize: 10 }
conf.list.data = []
conf.list.total = 0
conf.list.loading = false

const redisDatabaseTabs = computed(() =>
  conf.dbList.data.map((item: any) => ({
    key: String(item.name),
    label: `DB${item.name}`
  }))
)

const handleTabClick = async (key: string | number | undefined) => {
  if (!canReadDatabase.value || disposed) return
  const database = Number(key ?? 0)
  if (!Number.isInteger(database) || database < 0) return
  conf.list.params.r_db = database
  conf.list.params.page = 1
  await conf.list.getData()
}

const showEnvironmentEmpty = computed(
  () => !conf.server.loading && conf.server.options.length === 0
)
const refreshAfterLocalRebuild = () => Promise.allSettled([parentConf.environment.getData(), conf.server.getOptions()])

void Promise.allSettled([parentConf.environment.getData(), conf.server.getOptions()])
</script>

<template>
  <div class="container">
    <div class="tool-bar">
      <el-space class="btn-group">
        <el-button v-if="canWriteKeys" :disabled="!conf.list.params.id" type="primary" @click="openKey()">{{ t('database.redisKey.add', 'Add key') }}</el-button>
        <el-button v-if="canCreateRemoteDatabase" type="primary" @click="System.router.push('/database/remote?type=redis')">{{ t('database.remote.remoteDatabase', '远程数据库') }}</el-button>
      </el-space>
      <div class="demo-form-inline flex" style="gap: 16px">
        <span class="flex items-center" style="color: var(--el-color-primary); gap: 8px">
          <el-icon :size="18"><WarningFilled /></el-icon>
          {{ t('database.redisPanel.currentServerHint', '当前远程 Redis 服务器') }}
        </span>
        <el-select
          v-model="conf.list.params.id"
          :placeholder="t('database.redisPanel.selectServer', '请选择服务器')"
          style="width: 200px"
          :no-data-text="t('common.noData', '暂无数据')"
          :loading="conf.server.loading"
          @change="conf.server.onChange"
        >
          <el-option v-for="item in conf.server.options" v-bind="item" />
        </el-select>
      </div>
    </div>
    <div class="box2">
      <section-tabs
        v-if="conf.dbList.data.length"
        :active-key="String(conf.list.params.r_db ?? 0)"
        :items="redisDatabaseTabs"
        :aria-label="t('database.redisPanel.databaseTabsLabel', 'Redis 数据库选择')"
        class="redis-database-tabs"
        @update:active-key="handleTabClick"
      />
      <custom-table
        v-model:page="conf.list.params.page"
        v-model:page-size="conf.list.params.pageSize"
        :loading="conf.list.loading"
        :data="conf.list.data"
        :auto-pagination="false"
        :total="conf.list.total"
        :columns="keyColumns"
        @update:page="conf.list.getData"
        @update:page-size="() => { conf.list.params.page = 1; conf.list.getData() }"
      >
        <template #key="{ row }"><el-button link type="primary" @click="openKey(row.key)">{{ row.key }}</el-button></template>
        <template #action="{ row }"><el-button link type="primary" @click="openKey(row.key)">{{ t('database.redisKey.view', 'View / edit') }}</el-button></template>
        <template #empty>
          <database-environment-empty
            v-if="showEnvironmentEmpty"
            type="redis"
            :installed="parentConf.environment.redis"
            :can-remote-create="canCreateRemoteDatabase"
            @repaired="refreshAfterLocalRebuild"
          />
          <div v-else class="no-data">
            <img src="/static/images/empty.webp" alt="" />
            <span>{{ t('database.redisPanel.emptyKeys', '暂无 Redis Key') }}</span>
          </div>
        </template>
      </custom-table>
    </div>
    <CustomDrawer v-model:visible="keyEditor.show" :title="t('database.redisKey.title', 'Redis key')" size="680px" :loading="keyEditor.loading"
      :show-confirm="canWriteKeys" :confirm-disabled="keyEditor.truncated || keyEditor.type === 'none'" :confirm-text="t('common.operationPreview.title', 'Operation preview')" :on-confirm="() => mutateKey()"
      :on-close="() => { keyEditor.show = false; keyRequestSequence++ }">
      <el-form label-position="top">
        <el-form-item :label="t('database.redisKey.database', 'Logical database')"><span>DB{{ keyEditor.db }}</span></el-form-item>
        <el-form-item label="Key"><el-input v-model="keyEditor.key" :disabled="!keyEditor.isNew" maxlength="1024" /></el-form-item>
        <el-form-item :label="t('common.type', 'Type')"><el-select v-model="keyEditor.type" :disabled="!canWriteKeys || keyEditor.truncated"><el-option v-for="kind in ['string', 'hash', 'list', 'set', 'zset']" :key="kind" :value="kind" :label="kind" /></el-select></el-form-item>
        <el-alert :closable="false" type="info" :title="t('database.redisKey.format', 'string: plain text; hash: JSON object; list/set: JSON string array; zset: member-to-score JSON object. Limit: 1 MB / 1000 collection entries.')" />
        <el-form-item :label="t('database.redisKey.value', 'Value')"><el-input v-model="keyEditor.text" type="textarea" :rows="12" :readonly="!canWriteKeys || keyEditor.truncated" /></el-form-item>
        <el-form-item :label="t('database.redisKey.ttl', 'TTL in seconds (0 = permanent)')"><el-input-number v-model="keyEditor.ttl" :min="0" :max="315360000" :disabled="!canWriteKeys || keyEditor.truncated" /></el-form-item>
        <el-alert v-if="keyEditor.truncated" :closable="false" type="warning" :title="t('database.redisKey.pagedReadOnly', 'This is a partial view. Editing is disabled to prevent replacing the full collection with one page.')" />
        <el-space>
          <el-button v-if="keyEditor.cursor || keyEditor.offset" @click="openKey(keyEditor.key, true)">{{ t('database.redisKey.next', 'Next values') }}</el-button>
          <el-button v-if="!keyEditor.isNew && canWriteKeys && keyEditor.type !== 'none'" type="danger" @click="mutateKey(true)">{{ t('database.redisKey.delete', 'Delete key') }}</el-button>
        </el-space>
      </el-form>
    </CustomDrawer>
  </div>
</template>

<style scoped lang="less">
.no-data {
  width: 100%;
  display: flex;
  flex-flow: column nowrap;
  justify-content: center;
  align-items: center;
  color: var(--font-color-gray-light);
}

.redis-database-tabs {
  margin-bottom: 16px;
}
</style>
