<script setup lang="ts">
import { computed, reactive, onUnmounted } from 'vue'
import { ConfProps } from './index.vue'
import { Api } from '@/api/modules'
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
        :columns="conf.list.columns"
        @update:page="conf.list.getData"
        @update:page-size="() => { conf.list.params.page = 1; conf.list.getData() }"
      >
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
