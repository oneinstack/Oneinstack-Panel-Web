<script setup lang="ts">
import CardTabs from '@/components/card-tabs.vue'
import { computed, markRaw, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import AllSoft from './components/all.vue'
import SearchInput from '@/components/search-input.vue'
import { TabsPaneContext } from 'element-plus'
import { Api } from '@/api/modules'
import { ElMessage, ElMessageBox } from 'element-plus'
import i18n from '@/lang'
import { hasSoftwareButtonAccess } from './access'
import { useConfigStore } from '@/stores/modules/config'
import { useSoftwareTaskStore } from '@/stores/modules/softwareTask'
import { useRoute, useRouter } from 'vue-router'

export interface ChildProps {
  list: any[]
  hasFilters?: boolean
}

export interface ChildEmits {
  (event: 'refresh'): void
  (event: 'discover'): void
  (event: 'clearFilters'): void
}

interface SoftwareCategory {
  name: string
  value: string
  count: number
}

const t = (key: string, fallback?: string, params?: Record<string, any>) => {
  const value = (i18n.t as any)(key, params)
  return value && value !== key ? value : fallback || key
}

const pageLoading = ref(true)
const route = useRoute()
const router = useRouter()
const discoveryLoading = ref(false)
const canRefreshDiscovery = computed(() => useConfigStore().isAdministrator())
const refreshDiscovery = async (repairWebsites = false, configureLogRotation = false) => {
  if (discoveryLoading.value) return
  if (repairWebsites || configureLogRotation) {
    try {
      await ElMessageBox.confirm(
        configureLogRotation
          ? t('software.configureLogRotationConfirm', 'Configure daily rotation for website access/error logs and reopen them through the current verified service. Existing administrator rules are preserved. This action requires the OS logrotate package and does not rotate logs immediately.')
          : t('software.repairWebOwnershipConfirm', 'Migrate managed Nginx/OpenResty/Tengine site configurations to the current verified engine, validate and reload it, then update site ownership. Original configurations are retained for rollback. Apache, Caddy and adopted sites are not converted.'),
        configureLogRotation ? t('software.configureLogRotation', 'Configure log rotation') : t('software.repairWebOwnership', 'Repair website ownership'),
        { type: 'warning', confirmButtonText: t('common.confirm', 'Confirm'), cancelButtonText: t('common.cancel', 'Cancel') }
      )
    } catch { return }
  }
  discoveryLoading.value = true
  try {
    const { data } = await Api.refreshSoftwareDiscovery(repairWebsites, configureLogRotation)
    const task = data?.task
    if (task?.id) {
      useSoftwareTaskStore().upsert(task)
      useSoftwareTaskStore().connect(task.id)
      ElMessage.success(t('software.discoverySubmitted', 'Discovery task submitted. View progress in the task center.'))
    } else {
      ElMessage.success(t('software.discoveryComplete', 'Discovery complete.'))
    }
    await conf.list.getData()
  } finally {
    discoveryLoading.value = false
  }
}
const handleMaintenanceCommand = (command: string) => {
  void refreshDiscovery(command === 'repair', command === 'rotation').catch(() => undefined)
}
const canReadSoftware = computed(() => hasSoftwareButtonAccess('read'))
let latestListRequest = 0
let latestCategoryRequest = 0
let disposed = false
let initialCatalogPollTimer: number | undefined
let initialCatalogPollAttempts = 0
let catalogRefreshTimer: number | undefined
let catalogRefreshInFlight = false
let renderedCatalogSyncAt = ''

const stopInitialCatalogPolling = () => {
  if (initialCatalogPollTimer !== undefined) {
    window.clearTimeout(initialCatalogPollTimer)
    initialCatalogPollTimer = undefined
  }
}

const buildCategoryQuery = () => {
  if (conf.activeIndex === 1) return { installed: true }
  if (conf.activeIndex === 2) return { isUpdate: true }
  return undefined
}

const conf = reactive({
  dataTypelist: markRaw([
    {
      name: 'All',
      nameKey: 'software.tabs.all',
      index: 0,
      component: AllSoft
    },
    {
      name: 'Installed',
      nameKey: 'software.tabs.installed',
      index: 1,
      component: AllSoft
    },
    {
      name: 'Upgradeable',
      nameKey: 'software.tabs.upgradeable',
      index: 2,
      dot: false,
      component: AllSoft
    }
  ]),
  activeIndex: 0,
  tabs: {
    selected: '',
    list: [] as SoftwareCategory[],
    getLabel: (item: SoftwareCategory) => {
      return `${item.name}${typeof item.count === 'number' ? ` (${item.count})` : ''}`
    },
    handleClick: async ({ props }: TabsPaneContext) => {
      if (!canReadSoftware.value) return
      const tab = conf.tabs.list.find((item) => item.value === String(props.name))
      conf.list.params.page = 1
      conf.list.params.tags = tab?.value || undefined
      await commitFilters()
    },
    getData: async (query?: { installed?: boolean; isUpdate?: boolean }) => {
      const request = ++latestCategoryRequest
      if (!canReadSoftware.value) {
        conf.tabs.list = []
        conf.tabs.selected = ''
        return
      }
      const { data } = await Api.getSoftCategories(query)
      if (disposed || request !== latestCategoryRequest) return
      const categories = Array.isArray(data) ? data : []
      conf.tabs.list = categories
      const current = categories.find((item) => item.value === conf.list.params.tags)
      const fallback = categories[0]
      conf.tabs.selected = conf.list.params.tags ?? (current || fallback)?.value ?? ''
    }
  },
  catalog: {
    status: null as null | {
      enabled: boolean
      mode: string
      revision?: string
      productCount: number
      versionCount: number
      lastSyncedAt?: string
      lastError?: string
      stale: boolean
      channel: string
    },
    getStatus: async () => {
      const { data } = await Api.getSoftwareCatalogStatus()
      conf.catalog.status = data
    },
  },
  clickActive: (item: any) => {
    if (!canReadSoftware.value) return
    conf.activeIndex = item.index
    conf.list.params.isUpdate = item.index === 2 ? true : undefined
    conf.list.params.installed = item.index === 0 ? undefined : true
    conf.list.params.page = 1
    void commitFilters()
  },
  list: {
    loading: true,
    data: [],
    params: {
      tags: undefined as undefined | string,
      name: undefined as string | undefined,
      isUpdate: undefined as undefined | boolean,
      installed: undefined as undefined | boolean,
      page: 1,
      pageSize: 9
    },
    total: 0,
    getData: async () => {
      const requestId = ++latestListRequest
      if (!canReadSoftware.value) {
        conf.list.loading = false
        conf.list.data = []
        conf.list.total = 0
        return
      }
      conf.list.loading = true
      const params = { ...conf.list.params }
      try {
        const { data: res } = await Api.getSoftList(params)
        if (disposed || requestId !== latestListRequest) return
        const lastPage = Math.max(1, Math.ceil(res.total / params.pageSize))
        if (params.page > lastPage) {
          await router.replace({
            path: route.path,
            query: { ...route.query, page: lastPage > 1 ? String(lastPage) : undefined }
          })
          return
        }
        conf.list.total = res.total
        conf.list.data = (res.data ?? []).map((item: Record<string, any>) => {
          const port = item?.http_port ?? item?.httpPort
          if (port === undefined || port === null || port === '') return item
          return {
            ...item,
            port
          }
        })
      } finally {
        if (requestId === latestListRequest) {
          conf.list.loading = false
        }
      }
    },
    pageChange: (value: number) => {
      conf.list.params.page = value
      void commitFilters()
    },
    onSearch: () => {
      conf.list.params.page = 1
      conf.list.params.name = conf.list.params.name?.trim() || undefined
      void commitFilters()
    }
  },
  drawer: {
    show: false,
    title: '',
    onClose: () => {
      conf.drawer.show = false
    },
    onConfirm: () => {
      conf.drawer.show = false
    }
  }
})

const hasFilters = computed(() => !!conf.activeIndex || !!conf.list.params.tags || !!conf.list.params.name)
const selectedCategoryLabel = computed(() => conf.tabs.getLabel(
  conf.tabs.list.find(item => item.value === conf.tabs.selected) ||
  { name: t('software.tabs.all', 'All'), value: '', count: conf.list.total }
))
const applyRouteFilters = () => {
  const value = (key: string) => typeof route.query[key] === 'string' ? String(route.query[key]) : ''
  const index = value('status') === 'installed' ? 1 : value('status') === 'upgradeable' ? 2 : 0
  conf.activeIndex = index
  conf.list.params.installed = index === 0 ? undefined : true
  conf.list.params.isUpdate = index === 2 ? true : undefined
  conf.list.params.tags = value('category').slice(0, 128) || undefined
  conf.tabs.selected = conf.list.params.tags || ''
  const legacy: Record<string, string> = { mysql: 'MySQL', redis: 'Redis', php: 'PHP', phpmyadmin: 'phpMyAdmin', nginx: 'Nginx' }
  conf.list.params.name = value('q').slice(0, 300) || (!('q' in route.query) ? legacy[value('component').toLowerCase()] : undefined)
  const page = Number(value('page'))
  conf.list.params.page = Number.isSafeInteger(page) && page > 0 && page <= 100000 ? page : 1
}
const commitFilters = async () => {
  const query = {
    ...route.query,
    component: undefined,
    status: ['', 'installed', 'upgradeable'][conf.activeIndex] || undefined,
    category: conf.list.params.tags || undefined,
    q: conf.list.params.name?.slice(0, 300) || undefined,
    page: conf.list.params.page > 1 ? String(conf.list.params.page) : undefined
  }
  if (router.resolve({ path: route.path, query }).fullPath === route.fullPath) {
    await conf.list.getData()
  } else {
    await router.push({ path: route.path, query })
  }
}
const selectCategory = async (value: string) => {
  conf.tabs.selected = value
  conf.list.params.tags = value || undefined
  conf.list.params.page = 1
  await commitFilters()
}
const resetFilters = async () => {
  conf.activeIndex = 0
  conf.list.params.installed = conf.list.params.isUpdate = undefined
  conf.list.params.name = conf.list.params.tags = undefined
  conf.list.params.page = 1
  await commitFilters()
}

const reloadSoftwarePageData = async () => {
  if (disposed) return
  stopInitialCatalogPolling()
  initialCatalogPollAttempts = 0
  if (!canReadSoftware.value) {
    conf.catalog.status = null
    conf.tabs.list = []
    conf.tabs.selected = ''
    conf.list.data = []
    conf.list.total = 0
    pageLoading.value = false
    return
  }
  pageLoading.value = true
  try {
    await conf.catalog.getStatus()
    if (disposed) return
    await Promise.all([
      conf.tabs.getData(buildCategoryQuery()),
      conf.list.getData()
    ])
    renderedCatalogSyncAt = conf.catalog.status?.lastSyncedAt || ''
  } finally {
    pageLoading.value = false
    pollForInitialCatalogSync()
  }
}

const pollForInitialCatalogSync = () => {
  if (disposed) return
  const status = conf.catalog.status
  if (!status?.enabled || status.mode !== 'local-fallback' || status.lastError || initialCatalogPollAttempts >= 75) return
  stopInitialCatalogPolling()
  initialCatalogPollTimer = window.setTimeout(async () => {
    initialCatalogPollTimer = undefined
    initialCatalogPollAttempts += 1
    try {
      await conf.catalog.getStatus()
      if (conf.catalog.status?.mode === 'center') {
        await Promise.all([
          conf.tabs.getData(buildCategoryQuery()),
          conf.list.getData()
        ])
        renderedCatalogSyncAt = conf.catalog.status?.lastSyncedAt || ''
        return
      }
    } catch {
      stopInitialCatalogPolling()
      return
    }
    pollForInitialCatalogSync()
  }, 2000)
}

const refreshAfterCatalogSync = async () => {
  if (!canReadSoftware.value || catalogRefreshInFlight || document.visibilityState !== 'visible') return
  catalogRefreshInFlight = true
  try {
    await conf.catalog.getStatus()
    const currentSync = conf.catalog.status?.lastSyncedAt
    if (currentSync && currentSync !== renderedCatalogSyncAt) {
      await Promise.all([
        conf.tabs.getData(buildCategoryQuery()),
        conf.list.getData()
      ])
      renderedCatalogSyncAt = currentSync
    }
  } catch {
    // Keep the current catalog visible while Center or Panel is unavailable.
  } finally {
    catalogRefreshInFlight = false
  }
}

const handleCatalogVisibilityChange = () => {
  if (document.visibilityState === 'visible') void refreshAfterCatalogSync()
}

applyRouteFilters()

watch(() => JSON.stringify([route.query.status, route.query.category, route.query.q, route.query.page, route.query.component]), () => {
  applyRouteFilters()
  void Promise.all([conf.tabs.getData(buildCategoryQuery()), conf.list.getData()])
})

void reloadSoftwarePageData()

watch(
  () => i18n.locale,
  () => {
    void reloadSoftwarePageData()
  }
)

onMounted(() => {
  catalogRefreshTimer = window.setInterval(() => void refreshAfterCatalogSync(), 60_000)
  document.addEventListener('visibilitychange', handleCatalogVisibilityChange)
})

onUnmounted(() => {
  disposed = true
  latestListRequest++
  latestCategoryRequest++
  stopInitialCatalogPolling()
  if (catalogRefreshTimer !== undefined) window.clearInterval(catalogRefreshTimer)
  document.removeEventListener('visibilitychange', handleCatalogVisibilityChange)
})

const catalogLabel = computed(() => {
  const status = conf.catalog.status
  if (!status) return t('software.catalogReading', 'Reading store source')
  if (status.mode === 'center') return t('software.catalogCenterSynced', 'Center synced · {count} apps', { count: status.productCount })
  if (status.mode === 'center-cache') return t('software.catalogCenterCache', 'Center unavailable · using trusted cache')
  if (status.mode === 'center-cache-disabled') return t('software.catalogCenterCacheDisabled', 'Center sync disabled · using last cache')
  if (status.mode === 'local-fallback') return t('software.catalogLocalFallback', 'Center catalog unavailable · using local catalog')
  return t('software.catalogBuiltin', 'Built-in local catalog')
})

const catalogDetail = computed(() => {
  const status = conf.catalog.status
  if (!status) return ''
  if (status.lastError) {
    return t('software.lastSyncFailed', '最近同步失败：{message}', { message: status.lastError })
  }
  if (status.lastSyncedAt) {
    return t('software.catalogDetail', 'Channel {channel} · last synced {time}', {
      channel: status.channel,
      time: new Date(status.lastSyncedAt).toLocaleString()
    })
  }
  return status.enabled ? t('software.catalogWaitingFirstSync', 'Waiting for first sync') : t('software.catalogEnableHint', 'Enable Script Center in settings')
})

</script>

<template>
  <div class="software-container relative" >
    <div class="absolute fit-width software-content">
      <card-tabs :list="conf.dataTypelist" :activeIndex="conf.activeIndex" :clickActive="conf.clickActive" />
      <div
        v-loading="pageLoading || conf.list.loading"
        :element-loading-text="t('software.loading', 'Loading software data...')"
        class="box2 software-box"
        :aria-busy="pageLoading || conf.list.loading"
      >
        <div
          class="catalog-source"
          :class="{ warning: conf.catalog.status?.stale || !!conf.catalog.status?.lastError }"
        >
          <div class="catalog-source-copy">
            <span class="source-dot" :class="{ warning: conf.catalog.status?.stale || !!conf.catalog.status?.lastError }" />
            <span>
              <strong>{{ catalogLabel }}</strong>
              <small :class="{ 'source-error': !!conf.catalog.status?.lastError }">{{ catalogDetail }}</small>
            </span>
          </div>
        </div>
        <div class="category">
          <el-tabs class="category-tabs" v-model="conf.tabs.selected" @tab-click="conf.tabs.handleClick">
            <el-tab-pane
              v-for="item in conf.tabs.list"
              :key="item.value || item.name"
              :label="conf.tabs.getLabel(item)"
              :name="item.value"
            />
          </el-tabs>
          <el-select class="category-picker" popper-class="software-category-options" :model-value="conf.tabs.selected" :placeholder="selectedCategoryLabel" :aria-label="t('software.categorySelector', 'Software category')" @change="selectCategory">
            <el-option v-for="item in conf.tabs.list" :key="item.value || item.name" :value="item.value" :label="conf.tabs.getLabel(item)" />
          </el-select>
          <div class="search-wrap">
            <search-input v-model="conf.list.params.name" :placeholder="$t('common.searchKeywordPlaceholder')" @search="conf.list.onSearch" />
            <el-dropdown v-if="canRefreshDiscovery" trigger="click" :disabled="discoveryLoading" @command="handleMaintenanceCommand">
              <el-button :loading="discoveryLoading">{{ t('software.maintenance', 'Maintenance') }}</el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="discover">{{ t('software.refreshDiscovery', 'Refresh discovery') }}</el-dropdown-item>
                  <el-dropdown-item command="repair">{{ t('software.repairWebOwnership', 'Repair website ownership') }}</el-dropdown-item>
                  <el-dropdown-item command="rotation">{{ t('software.configureLogRotation', 'Configure log rotation') }}</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </div>
        <component
          :is="conf.dataTypelist[conf.activeIndex].component"
          :list="conf.list.data"
          :has-filters="hasFilters"
          @clear-filters="resetFilters"
          @refresh="conf.list.getData"
          @discover="handleMaintenanceCommand('discover')"
        />
        <div class="pagination">
          <el-pagination
            v-if="conf.list.total"
            background
            layout="prev, pager, next"
            :total="conf.list.total"
            :current-page="conf.list.params.page"
            :page-size="conf.list.params.pageSize"
            @current-change="conf.list.pageChange"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="less">
.software-content {
  width: 100%;
  min-width: 0;
  padding-bottom: 35px;
}

.software-box {
  padding: clamp(16px, 2vw, 22px) clamp(14px, 2vw, 22px) 24px;
}

.catalog-source {
  display: none;
}

.category {
  position: sticky;
  top: 0;
  z-index: 4;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(220px, 300px);
  min-height: 62px;
  padding: 0 12px;
  align-items: center;
  gap: 16px;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--border-subtle);
  border-radius: 12px;
  margin-bottom: 24px;
  background: var(--surface-subtle);
}
.category-picker { display: none; }

.category :deep(.el-tabs) {
  min-width: 0;
}

.category :deep(.el-tabs__content) {
  display: none;
}

.search-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  width: 100%;
  padding: 0;
}

.search-wrap > :first-child {
  flex: 1;
  min-width: 0;
}

.pagination {
  display: flex;
  justify-content: flex-end;
  margin-top: 4px;
}

:deep(.el-tabs__nav-wrap) {
  &::after {
    background: transparent;
  }

  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

:deep(.el-tabs__header) {
  margin: 0;
  height: 62px;
  min-width: 0;
}

:deep(.el-tabs__nav-scroll) {
  min-width: 0;
}

:deep(.el-tabs__nav-wrap) {
  height: 62px;
  margin-bottom: 0;
}

.category :deep(.el-tabs__nav-wrap.is-scrollable) {
  box-sizing: border-box;
  padding: 0 44px !important;
}

.category :deep(.el-tabs__nav-prev),
.category :deep(.el-tabs__nav-next) {
  width: 30px !important;
  height: 30px !important;
  top: 50% !important;
  bottom: auto !important;
  display: flex !important;
  align-items: center;
  justify-content: center;
  transform: translateY(-50%) !important;
  border-radius: 9px;
  color: var(--text-tertiary);
  background: var(--surface-subtle);
  line-height: 30px !important;
  z-index: 2;
  transition:
    color 0.18s ease,
    background-color 0.18s ease,
    box-shadow 0.18s ease;

  &:hover {
    color: rgb(var(--primary-color)) !important;
    background: rgba(var(--primary-color), 0.1) !important;
    box-shadow: inset 0 0 0 1px rgba(var(--primary-color), 0.12);
  }
}

:deep(.el-tabs__nav-prev i),
:deep(.el-tabs__nav-next i) {
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  font-size: 14px;
}

:deep(.el-tabs__nav) {
  display: flex;
  flex-wrap: nowrap;
  gap: 0;
  min-width: max-content;
  padding: 0;
}

:deep(.el-tabs__active-bar) {
  display: block;
  bottom: 0;
  height: 3px;
  border-radius: 999px 999px 0 0;
  background: rgb(var(--primary-color));
}

:deep(.el-tabs__item) {
  flex: 0 0 auto;
  height: 62px;
  margin: 0;
  padding: 0 16px;
  color: var(--text-secondary) !important;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  transition:
    color 0.18s ease;

  &:hover {
    color: var(--text-primary) !important;
  }
}

:deep(.el-tabs__item.is-active) {
  color: rgb(var(--primary-color)) !important;
}

@media (max-width: 960px) {
  .category {
    display: flex;
    align-items: stretch;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px;
    overflow: visible;
  }

  .search-wrap {
    flex: 1 1 auto;
    width: 100%;
    padding: 0;
  }

  :deep(.el-tabs) {
    width: 100%;
  }

  :deep(.el-tabs__nav-prev),
  :deep(.el-tabs__nav-next) {
    top: 50% !important;
    transform: translateY(-50%) !important;
  }

  :deep(.el-tabs__nav-prev:hover),
  :deep(.el-tabs__nav-next:hover) {
    background: rgba(var(--primary-color), 0.12) !important;
  }
}

@media (max-width: 780px) {
  .category .category-tabs { display: none; }
  .category .category-picker { display: block; width: 100%; }
  .category-picker :deep(.el-select__wrapper) { min-height: 44px; }
  :global(.software-category-options .el-select-dropdown__item) { min-height: 44px; line-height: 44px; }
  .software-box {
    padding: 14px;
  }

  .category {
    padding: 10px 12px;
  }

  .pagination {
    justify-content: center;
  }

  :deep(.el-pagination) {
    flex-wrap: wrap;
    justify-content: center;
  }
}

@media (max-width: 560px) {
  .software-content {
    padding-bottom: 24px;
  }

  :deep(.el-tabs__item) {
    padding: 0 14px;
    font-size: 13px;
  }

  :deep(.el-tabs__header) {
    width: 100%;
  }
}
</style>
