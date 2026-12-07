<script setup lang="ts">
import { useAppStore } from '@/stores/modules/app';
import System from '@/utils/System'
import { ArrowDown, CircleClose, DataAnalysis, Delete, Files, FolderAdd, Key, Link, Lock, MoreFilled, Setting } from '@element-plus/icons-vue'
import type { ConfProps } from './index.vue'
import { Api } from '@/api/modules'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import DatabaseBackupDrawer from './components/DatabaseBackupDrawer.vue'
import i18n from '@/lang'
import DatabaseEnvironmentEmpty from './components/DatabaseEnvironmentEmpty.vue'
import { useSoftwareTaskStore } from '@/stores/modules/softwareTask';
import InstallTaskDrawer from '../software/components/InstallTaskDrawer.vue'
import PhpMyAdminDrawer from './components/PhpMyAdminDrawer.vue'
import { hasDatabaseButtonAccess } from './access'

const sapp = useAppStore()
const softwareTaskStore = useSoftwareTaskStore()

const { conf } = defineProps<ConfProps>()
// Browser history can mount this page without going through the tab click.
conf.tabs.activeIndex = 0
if (conf.list.params.type !== 'mysql') {
  conf.list.params = { type: 'mysql', page: 1, pageSize: 10 }
  conf.list.data = []
  conf.list.total = 0
}
const t = (key: string, fallback: string, params?: Record<string, any>) => {
  const value = (i18n.t as any)(key, params)
  return value && value !== key ? value : fallback
}
const canReadDatabase = computed(() => hasDatabaseButtonAccess('mysql.read'))
const canCreateDatabase = computed(() => hasDatabaseButtonAccess('mysql.create'))
const canReadAccount = computed(() => hasDatabaseButtonAccess('mysql.account.read'))
const canUpdateAccount = computed(() => hasDatabaseButtonAccess('mysql.account.update'))
const canBackupDatabase = computed(() => hasDatabaseButtonAccess('mysql.backup'))
const canRestoreDatabase = computed(() => hasDatabaseButtonAccess('mysql.restore'))
const canDeleteDatabase = computed(() => hasDatabaseButtonAccess('mysql.delete'))
const canManagePhpMyAdmin = computed(() => hasDatabaseButtonAccess('mysql.phpmyadmin'))
const canCreateRemoteDatabase = computed(() => hasDatabaseButtonAccess('remote.create'))
const canReadConnections = computed(() => hasDatabaseButtonAccess('remote.read'))
const hasMoreActions = computed(() => canBackupDatabase.value || canDeleteDatabase.value)
const phpMyAdminEntry = reactive({
  loading: true,
  available: false,
  refresh: async () => {
    if (!canManagePhpMyAdmin.value) { phpMyAdminEntry.loading = false; return }
    phpMyAdminEntry.loading = true
    try {
      await Api.getPhpMyAdminEntry()
      phpMyAdminEntry.available = true
    } catch {
      phpMyAdminEntry.available = false
    } finally { phpMyAdminEntry.loading = false }
  }
})

const phpMyAdminCatalog = reactive({
  loading: true,
  installing: false,
  items: [] as any[],
  getData: async () => {
    phpMyAdminCatalog.loading = true
    try {
      const { data } = await Api.getSoftList({ page: 1, pageSize: 100 })
      phpMyAdminCatalog.items = data?.data ?? []
    } finally {
      phpMyAdminCatalog.loading = false
    }
  }
})

const phpMyAdminItem = computed(() =>
  phpMyAdminCatalog.items.find((item: any) => item.key === 'phpmyadmin')
)
const phpItem = computed(() =>
  phpMyAdminCatalog.items.find((item: any) => item.key === 'php')
)
const webServerItem = computed(() =>
  phpMyAdminCatalog.items.find((item: any) =>
    ['webserver', 'openresty', 'apache', 'caddy'].includes(item.key) && item.installed
  )
)
const phpMyAdminInstalled = computed(() => phpMyAdminItem.value?.installed === true || phpMyAdminEntry.available)
const phpMyAdminTask = computed(() => softwareTaskStore.activeForKey('phpmyadmin'))
const phpMyAdminVersions = computed(() => (phpMyAdminItem.value?.versions ?? []) as string[])
const phpMyAdminRecommendedVersion = computed(() => {
  const versions = phpMyAdminVersions.value
  const phpVersion = String(phpItem.value?.install_version || '')
  const match = phpVersion.match(/^(\d+)\.(\d+)/)
  if (match) {
    const major = Number(match[1])
    const minor = Number(match[2])
    if (major < 7 || (major === 7 && minor <= 1)) {
      return versions.find((version) => version === '4.4.15.10') || versions[0] || ''
    }
  }
  return phpMyAdminItem.value?.recommendedVersion ||
    versions.find((version) => version === '5.2.3') || versions[0] || ''
})
const phpMyAdminSelectedVersion = ref('')
const phpMyAdminVersion = computed(() => phpMyAdminSelectedVersion.value || phpMyAdminRecommendedVersion.value)
const phpMyAdminDescription = computed(() => {
  if (phpMyAdminTask.value) return t('database.phpMyAdmin.taskRunning', 'The installation task is running in the background. Click to view realtime progress and logs.')
  if (phpMyAdminInstalled.value) {
    return t('database.phpMyAdmin.installedDescription', 'Installed {version}. You can open it directly or enter management for a database.', { version: phpMyAdminItem.value?.install_version || t('common.unknown', 'Unknown') })
  }
  if (!phpItem.value?.installed) return t('database.phpMyAdmin.phpRequired', 'Install the PHP runtime before installing phpMyAdmin.')
  if (!webServerItem.value) return t('database.phpMyAdmin.webServerRequired', 'Install Nginx, OpenResty, Apache, or Caddy before installing phpMyAdmin.')
  return t('database.phpMyAdmin.installDescription', 'phpMyAdmin {version}, compatible with PHP {phpVersion}, will be installed.', {
    phpVersion: phpItem.value.install_version || '',
    version: phpMyAdminVersion.value
  })
})

const phpMyAdminPanel = reactive({
  visible: false,
  activeTab: 'service'
})

const phpMyAdminTaskDrawer = reactive({
  visible: false,
  taskId: ''
})

const phpMyAdminStatus = computed(() => {
  if (phpMyAdminTask.value) return 'installing'
  return phpMyAdminInstalled.value ? 'installed' : 'notInstalled'
})

const openPhpMyAdminPanel = async () => {
  if (!canManagePhpMyAdmin.value) return
  phpMyAdminPanel.visible = true
  await Promise.allSettled([
    phpMyAdminCatalog.getData(),
    softwareTaskStore.loadAll()
  ])
}

const showPhpMyAdminTask = (taskId?: string) => {
  if (!taskId) return
  phpMyAdminTaskDrawer.taskId = taskId
  phpMyAdminTaskDrawer.visible = true
}

const routeToPrerequisite = async (name: string, component: string) => {
  try {
    await ElMessageBox.confirm(
      t('database.phpMyAdmin.prerequisiteConfirm', 'phpMyAdmin requires {name}. Go to Software store to install it?', { name }),
      t('database.phpMyAdmin.missingPrerequisite', 'Missing {name}', { name }),
      {
        type: 'warning',
        confirmButtonText: t('database.phpMyAdmin.installPrerequisite', 'Install {name}', { name }),
        cancelButtonText: t('database.phpMyAdmin.skipInstall', 'Not now')
      }
    )
  } catch {
    return false
  }
  System.router.push(`/software?component=${component}`)
  return false
}

const installPhpMyAdmin = async () => {
  if (!canManagePhpMyAdmin.value) return
  if (phpMyAdminTask.value) {
    showPhpMyAdminTask(phpMyAdminTask.value.id)
    return
  }
  const item = phpMyAdminItem.value
  if (!item) {
    ElMessage.warning(t('database.phpMyAdmin.packageUnavailable', 'Center does not currently provide a phpMyAdmin package. Sync Software store first.'))
    return
  }
  if (item.installable === false) {
    ElMessage.warning(t('database.phpMyAdmin.installPaused', 'Center has paused phpMyAdmin installation.'))
    return
  }
  if (!phpItem.value?.installed) {
    await routeToPrerequisite('PHP', 'php')
    return
  }
  if (!webServerItem.value) {
    await routeToPrerequisite('Web Server', 'nginx')
    return
  }
  if (!phpMyAdminVersion.value) {
    ElMessage.warning(t('database.phpMyAdmin.compatibleVersionUnavailable', 'Center does not provide a phpMyAdmin version compatible with the current PHP.'))
    return
  }

  phpMyAdminCatalog.installing = true
  try {
    const request = { key: item.key, version: phpMyAdminVersion.value }
    const { data: result } = await Api.installSoft(request)
    softwareTaskStore.acceptCreated(result, request)
    showPhpMyAdminTask(result.taskId)
    ElMessage.success(t('database.phpMyAdmin.taskCreated', 'phpMyAdmin installation task created'))
  } finally {
    phpMyAdminCatalog.installing = false
  }
}

const openPhpMyAdmin = async (database?: string) => {
  if (!canManagePhpMyAdmin.value) return
  if (!phpMyAdminInstalled.value) {
    void installPhpMyAdmin()
    return
  }
  const opened = window.open('about:blank', '_blank')
  if (opened) opened.opener = null
  try {
    const { data: entry } = await Api.getPhpMyAdminEntry()
    const target = new URL(window.location.href)
    target.protocol = `${entry.scheme}:`
  target.port = String(entry.port)
  target.pathname = entry.path
  target.search = ''
  target.hash = ''
  if (database) target.searchParams.set('db', database)
    if (opened) opened.location.replace(target.toString())
    else ElMessage.warning(t('database.phpMyAdmin.popupBlocked', 'Allow pop-ups in your browser and try again.'))
  } catch (error) {
    opened?.close()
    phpMyAdminPanel.visible = false
    ElMessage.warning(t('database.phpMyAdmin.entryUnavailable', 'phpMyAdmin entry is unavailable. Repair it from Software store and check the default site and PHP-FPM.'))
  }
}

const connectionState = reactive({
  loading: true,
  data: [] as any[],
  getData: async () => {
    connectionState.loading = true
    try {
      const { data } = await Api.getConnlist({ type: 'mysql' })
      connectionState.data = data ?? []
    } finally {
      connectionState.loading = false
    }
  }
})

const showEnvironmentEmpty = computed(() => {
  if (connectionState.loading || conf.environment.loading) return false
  // A configured connection is usable for database operations regardless of
  // whether the local server itself is managed by the Panel.
  return connectionState.data.length === 0
})
const refreshAfterLocalRebuild = () => Promise.allSettled([conf.environment.getData(), connectionState.getData(), conf.list.getData()])

const hasDatabaseRecords = computed(() => Array.isArray(conf.list.data) && conf.list.data.length > 0)
const hasLocalConnection = computed(() => connectionState.data.some((item: any) => {
  const address = String(item.addr || '').trim().toLowerCase()
  return address === '127.0.0.1' || address === 'localhost' || address === '::1'
}))
const databaseEnvironmentNotice = computed(() => {
  if (connectionState.loading || conf.environment.loading) return ''
  const status = conf.environment.mysqlStatus
  if (status?.state === 'unmanaged' && (
    hasLocalConnection.value ||
    hasDatabaseRecords.value ||
    Number(status.libraryCount || 0) > 0
  )) {
    return t(
      'database.environment.unmanagedNotice',
      '已检测到本机数据库或已有数据库记录，但 MySQL 未纳入面板管理。软件商城显示“未安装”是受管状态，不代表数据库文件不存在；当前可继续使用已配置连接。'
    )
  }
  if (!conf.environment.mysql && hasDatabaseRecords.value) {
    return t(
      'database.environment.unmanagedNotice',
      '已检测到已有数据库记录，但 MySQL 未纳入面板管理。软件商城显示“未安装”是受管状态，不代表数据库文件不存在。'
    )
  }
  return ''
})
const addDatabaseDisabledReason = computed(() => {
  if (!showEnvironmentEmpty.value) return ''
  if (databaseEnvironmentNotice.value) {
    return t(
      'database.environment.addDisabledUnmanaged',
      '当前没有可用于新增数据库的连接；已有数据库记录不等于 MySQL 已纳入面板管理，请先安装/接管 MySQL，或添加并测试一个数据库连接。'
    )
  }
  if (conf.environment.mysql) {
    return t(
      'database.environment.addDisabledNoConnection',
      'MySQL 已纳入面板管理，但尚未记录可用连接，请先刷新或添加一个数据库连接。'
    )
  }
  return t(
    'database.environment.addDisabledNotInstalled',
    '未检测到受面板管理的 MySQL 或可用数据库连接，请先安装/接管 MySQL，或添加并测试一个数据库连接。'
  )
})

void Promise.allSettled([
  conf.environment.getData(),
  connectionState.getData(),
  conf.list.getData(),
  phpMyAdminCatalog.getData(),
  phpMyAdminEntry.refresh()
])

watch(
  () => softwareTaskStore.terminalRevision,
  () => void Promise.allSettled([phpMyAdminCatalog.getData(), phpMyAdminEntry.refresh()])
)

watch(
  [phpMyAdminRecommendedVersion, phpMyAdminVersions],
  ([recommendedVersion, versions]) => {
    if (!phpMyAdminSelectedVersion.value || !versions.includes(phpMyAdminSelectedVersion.value)) {
      phpMyAdminSelectedVersion.value = recommendedVersion
    }
  },
  { immediate: true }
)

onMounted(() => {
  void softwareTaskStore.loadAll().catch(() => undefined)
})

const backupPanel = reactive({
  visible: false,
  library: null as any
})

const verifyPanelPasswordDialog = reactive({
  visible: false,
  title: '',
  password: '',
  loading: false,
  error: '',
  resolve: null as null | ((value: string) => void),
  reject: null as null | ((reason?: string) => void)
})

const credentialPasswordDialog = reactive({
  visible: false,
  title: '',
  password: '',
  resolve: null as null | ((value: string) => void),
  reject: null as null | ((reason?: string) => void)
})

const openBackupPanel = (row: any) => {
  if (!canBackupDatabase.value) return
  backupPanel.library = row
  backupPanel.visible = true
}

const createBackup = async (row: any) => {
  if (!canBackupDatabase.value) return
  const databaseName = row.name || row.databaseName || row.id || t('database.database', '数据库')

  try {
    await ElMessageBox.confirm(
      t('database.backup.createConfirmMessage', '确认立即备份数据库“{name}”吗？备份任务创建后会在后台执行。', { name: databaseName }),
      t('database.backup.createConfirmTitle', '备份确认'),
      {
        confirmButtonText: t('database.backup.confirmCreate', '确认备份'),
        cancelButtonText: t('common.cancel', '取消'),
        type: 'warning'
      }
    )
  } catch (error: any) {
    if (error === 'cancel' || error === 'close') return
    throw error
  }

  await Api.createDatabaseBackup({ libraryId: row.id })
  ElMessage.success(t('database.backup.backupTaskCreated', 'Backup task created'))
  openBackupPanel(row)
}

const closeVerifyPanelPasswordDialog = (reason: 'cancel' | 'close' = 'close') => {
  const reject = verifyPanelPasswordDialog.reject
  verifyPanelPasswordDialog.visible = false
  verifyPanelPasswordDialog.title = ''
  verifyPanelPasswordDialog.password = ''
  verifyPanelPasswordDialog.resolve = null
  verifyPanelPasswordDialog.reject = null
  reject?.(reason)
}

const confirmVerifyPanelPasswordDialog = async () => {
  if (verifyPanelPasswordDialog.loading) return
  const password = verifyPanelPasswordDialog.password
  const pendingResolve = verifyPanelPasswordDialog.resolve
  if (!password) {
    ElMessage.warning(t('database.security.inputPanelPassword', 'Enter current panel login password'))
    return
  }
  verifyPanelPasswordDialog.loading = true
  verifyPanelPasswordDialog.error = ''
  try {
    await Api.verifyPanelPassword({ password })
    if (!verifyPanelPasswordDialog.visible || verifyPanelPasswordDialog.resolve !== pendingResolve) return
    const resolve = verifyPanelPasswordDialog.resolve
    verifyPanelPasswordDialog.resolve = null
    verifyPanelPasswordDialog.reject = null
    verifyPanelPasswordDialog.visible = false
    verifyPanelPasswordDialog.password = ''
    resolve?.(password)
  } catch (error: any) {
    if (!verifyPanelPasswordDialog.visible || verifyPanelPasswordDialog.resolve !== pendingResolve) return
    verifyPanelPasswordDialog.password = ''
    verifyPanelPasswordDialog.error = error?.status === 401 || error?.status === 403 || error?.response?.status === 401 || error?.response?.status === 403
      ? t('database.security.panelPasswordIncorrect', 'Current panel login password is incorrect')
      : t('database.security.verificationFailed', 'Verification failed. Please try again.')
  } finally {
    if (!verifyPanelPasswordDialog.resolve || verifyPanelPasswordDialog.resolve === pendingResolve) verifyPanelPasswordDialog.loading = false
  }
}

const requestPanelPassword = async (title: string) => {
  return await new Promise<string>((resolve, reject) => {
    verifyPanelPasswordDialog.visible = true
    verifyPanelPasswordDialog.title = title
    verifyPanelPasswordDialog.error = ''
    verifyPanelPasswordDialog.loading = false
    verifyPanelPasswordDialog.password = ''
    verifyPanelPasswordDialog.resolve = resolve
    verifyPanelPasswordDialog.reject = reject
  })
}

const verifyPanelPassword = async (title: string) => {
  const password = await requestPanelPassword(title)
  return password
}

const closeCredentialPasswordDialog = (reason: 'cancel' | 'close' = 'close') => {
  const reject = credentialPasswordDialog.reject
  credentialPasswordDialog.visible = false
  credentialPasswordDialog.title = ''
  credentialPasswordDialog.password = ''
  credentialPasswordDialog.resolve = null
  credentialPasswordDialog.reject = null
  reject?.(reason)
}

const confirmCredentialPasswordDialog = () => {
  const password = credentialPasswordDialog.password.trim()
  if (password && (password.length < 12 || password.length > 128)) {
    ElMessage.warning(t('database.security.passwordLengthWarning', 'Password length must be 12-128 characters'))
    return
  }
  const resolve = credentialPasswordDialog.resolve
  credentialPasswordDialog.visible = false
  credentialPasswordDialog.title = ''
  credentialPasswordDialog.password = ''
  credentialPasswordDialog.resolve = null
  credentialPasswordDialog.reject = null
  resolve?.(password)
}

const requestCredentialPassword = async (title: string) => {
  return await new Promise<string>((resolve, reject) => {
    credentialPasswordDialog.visible = true
    credentialPasswordDialog.title = title
    credentialPasswordDialog.password = ''
    credentialPasswordDialog.resolve = resolve
    credentialPasswordDialog.reject = reject
  })
}

const viewCredential = async (row: any) => {
  if (!canReadAccount.value) return
  try {
    const panelPassword = await verifyPanelPassword(t('database.security.viewDatabaseAccount', 'View database account'))
    const { data } = await Api.revealDatabaseCredential(row.id, { panelPassword })
    conf.credential.open(data)
  } catch (error: any) {
    if (error === 'cancel' || error === 'close') return
    if (error?.status === 401 || error?.response?.status === 401) {
      ElMessage.error(t('database.security.panelPasswordIncorrect', 'Current panel login password is incorrect'))
      return
    }
    throw error
  }
}

const updateCredential = async (row: any) => {
  if (!canUpdateAccount.value) return
  try {
    const panelPassword = await verifyPanelPassword(t('database.security.modifyDatabasePassword', 'Modify database password'))
    const password = await requestCredentialPassword(t('database.security.modifyAccountPasswordTitle', 'Modify account password for {name}', { name: row.name }))
    const { data } = await Api.updateDatabaseCredential(row.id, {
      panelPassword,
      password: password || undefined
    })
    ElMessage.success(t('database.security.passwordUpdated', 'Database account password updated'))
    conf.credential.open(data)
  } catch (error: any) {
    if (error === 'cancel' || error === 'close') return
    if (error?.status === 401 || error?.response?.status === 401) {
      ElMessage.error(t('database.security.panelPasswordIncorrect', 'Current panel login password is incorrect'))
      return
    }
    throw error
  }
}

const deleteDatabase = async (row: any) => {
  if (!canDeleteDatabase.value) return
  try {
    const { value } = await ElMessageBox.prompt(
      t('database.deleteConfirmMessage', 'This permanently deletes database "{name}" and its dedicated user, but does not delete existing backups. Enter the database name to confirm:', { name: row.name }),
      t('database.deleteDatabase', 'Delete database'),
      {
        type: 'warning',
        confirmButtonText: t('database.permanentlyDelete', 'Permanently delete'),
        cancelButtonText: t('common.cancel', 'Cancel'),
        inputPlaceholder: row.name,
        inputValidator: (value: string) => value === row.name || t('database.backup.databaseNameMismatch', 'Database name does not match')
      }
    )
    await Api.deleteDatabaseLib({ id: row.id, confirmName: value })
    ElMessage.success(t('database.deleteSuccess', 'Database and dedicated user deleted'))
    await conf.list.getData()
  } catch (error: any) {
    if (error === 'cancel' || error === 'close') return
    throw error
  }
}

const handleMoreAction = async (command: string, row: any) => {
  switch (command) {
    case 'backup':
      await createBackup(row)
      break
    case 'backup-manager':
      openBackupPanel(row)
      break
    case 'delete':
      await deleteDatabase(row)
      break
  }
}
</script>

<template>
  <div v-if="conf.showTips" class="tip">
    <div class="flex items-center fit-width">
      <v-s-icon name="warning" size="22" :color="conf.themeColor[sapp.theme]" />
      <span class="ellipsis" style="margin-left: 32px; flex: 1;">
        {{ t('database.backupScheduleTipPrefix', '请在添加数据库后，务必到[') }}
        <span style="color: var(--el-color-primary)"><a @click="System.router.push('/task')">{{ t('layout.menu.cron', '计划任务') }}</a></span>
        {{ t('database.backupScheduleTipSuffix', ']添加定时备份任务，以确保您的数据安全。温馨提示：通过第三方或者 MySQL 命令行创建的数据库需要点击“从服务器获取”才能在计划任务中备份') }}
      </span>
    </div>
    <el-icon class="cursor-pointer" size="26" color="#A2A2A2" @click="conf.showTips = false" style="margin-left: 24px;"><CircleClose /></el-icon>
  </div>
  <div class="container">
    <el-alert
      v-if="databaseEnvironmentNotice"
      class="database-environment-notice"
      type="warning"
      :closable="false"
      show-icon
      :title="databaseEnvironmentNotice"
    />
    <el-alert type="info" :closable="false" show-icon :title="t('database.networkNotice', 'Connections use the actual server listener. Local-only binding prevents inbound remote access; outbound connections are independent. Change binding only through the component configuration after reviewing access controls.')" />
    <el-alert type="info" :closable="false" :title="t('database.capacityNotice', 'Capacity is cached MySQL statistics, not an exact measurement. InnoDB statistics can lag after writes; refresh the server statistics through your normal maintenance process, then sync.')" />
    <div class="tool-bar">
      <el-space class="btn-group" :size="14">
        <el-tooltip v-if="canCreateDatabase" :content="addDatabaseDisabledReason" :disabled="!addDatabaseDisabledReason" placement="top">
          <span>
            <el-button type="primary" :disabled="showEnvironmentEmpty" @click="conf.drawer.open('add')">{{ t('database.addDatabase', '添加数据库') }}</el-button>
          </span>
        </el-tooltip>
        <el-button v-if="canReadConnections" type="primary" @click="System.router.push('/database/remote?type=mysql')">{{ t('database.manageConnections', '连接管理与健康检查') }}</el-button>
        <el-button v-if="canManagePhpMyAdmin" :icon="DataAnalysis" @click="openPhpMyAdminPanel">
          phpMyAdmin
          <span
            class="phpmyadmin-button__status"
            :class="`phpmyadmin-button__status--${phpMyAdminStatus}`"
          />
        </el-button>
      </el-space>
      <div class="demo-form-inline">
        <search-input
          v-model="conf.list.params.name"
          :placeholder="t('database.searchDatabasePlaceholder', '请输入数据库名称')"
          style="margin-right: 18px"
          @search="conf.list.getData"
        />
      </div>
    </div>
    <div class="box2">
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
        <template #capacity="{ row }">
          <el-tooltip :content="row.capacitySource === 'allocated_lower_bound' ? t('database.allocatedCapacity', 'At least the allocated space of dedicated InnoDB tablespaces; shared tablespaces are excluded.') : t('database.capacityNotice', 'Cached MySQL statistics; refresh server statistics before syncing.')">
            <span>{{ row.capacitySource === 'allocated_lower_bound' ? '≥ ' : '≈ ' }}{{ row.capacity || '--' }}</span>
          </el-tooltip>
        </template>
        <template #empty>
          <database-environment-empty
            v-if="showEnvironmentEmpty"
            type="mysql"
            :installed="conf.environment.mysql"
            :reason="databaseEnvironmentNotice || addDatabaseDisabledReason"
            :can-remote-create="canCreateRemoteDatabase"
            @repaired="refreshAfterLocalRebuild"
          />
          <div v-else style="margin-top: 40px">
            <span v-if="canCreateDatabase">
              {{ t('database.emptyListPrefix', '您的数据库列表为空，您可以') }}
              <a
                class="cursor-pointer"
                style="color: var(--el-color-primary); text-decoration: underline"
                @click="conf.drawer.open('add')"
              >
                {{ t('database.emptyListAction', '添加一个数据库') }}
              </a>
            </span>
            <span v-else>{{ t('database.emptyListNoPermission', '暂无可显示的数据库') }}</span>
          </div>
        </template>
        <template #action="{ row }">
          <div class="database-row-actions table-row-actions">
            <el-tooltip v-if="canManagePhpMyAdmin" :disabled="phpMyAdminEntry.available" :content="phpMyAdminEntry.loading ? t('common.loading', '加载中') : (phpMyAdminInstalled ? t('database.phpMyAdmin.entryUnavailable', 'phpMyAdmin 入口不可用，请在软件商店修复') : t('database.phpMyAdmin.installFirst', '请先安装 phpMyAdmin，再使用快捷管理'))">
              <span><el-button
                type="primary"
                link
                :disabled="!phpMyAdminEntry.available"
                :icon="Link"
                @click="openPhpMyAdmin(row.name)"
              >{{ t('database.quickManage', '快捷管理') }}</el-button></span>
            </el-tooltip>
            <el-button v-if="canReadAccount" type="primary" link :icon="Key" @click="viewCredential(row)">{{ t('database.viewAccount', '查看账号') }}</el-button>
            <el-button v-if="canUpdateAccount" type="primary" link :icon="Lock" @click="updateCredential(row)">{{ t('database.modifyPassword', '修改密码') }}</el-button>
            <el-dropdown v-if="hasMoreActions" trigger="click" popper-class="table-action-popper" @command="(command: string) => handleMoreAction(command, row)">
              <el-button type="primary" link :icon="MoreFilled">
                {{ t('database.more', '更多') }}
                <el-icon class="el-icon--right"><ArrowDown /></el-icon>
              </el-button>
              <template #dropdown>
                <el-dropdown-menu class="table-action-menu">
                  <el-dropdown-item v-if="canBackupDatabase" command="backup"><el-icon><FolderAdd /></el-icon>{{ t('database.backup.backupNow', '立即备份') }}</el-dropdown-item>
                  <el-dropdown-item v-if="canBackupDatabase" command="backup-manager"><el-icon><Files /></el-icon>{{ t('database.backup.manageBackups', '备份管理') }}</el-dropdown-item>
                  <el-dropdown-item v-if="canDeleteDatabase" class="table-action-menu__danger database-delete-action" command="delete" divided>
                    <el-icon class="database-delete-action__icon"><Delete /></el-icon>
                    <span class="database-delete-action__label">{{ t('database.deleteDatabase', '删除数据库') }}</span>
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </template>
      </custom-table>
    </div>
    <database-backup-drawer
      v-model="backupPanel.visible"
      :library="backupPanel.library"
      :can-read="canBackupDatabase"
      :can-backup="canBackupDatabase"
      :can-restore="canRestoreDatabase"
    />
    <custom-dialog
      v-model:show="verifyPanelPasswordDialog.visible"
      :title="verifyPanelPasswordDialog.title"
      width="560px"
      :show-close="false"
      :on-close="() => closeVerifyPanelPasswordDialog('close')"
    >
      <div class="verify-password-dialog">
        <div class="verify-password-dialog__desc">
          {{ t('database.security.verifyPanelPasswordTip', '为保护数据库密码，请输入当前面板登录密码完成二次认证。') }}
        </div>
        <el-input
          v-model="verifyPanelPasswordDialog.password"
          type="password"
          show-password
          autocomplete="current-password"
          :placeholder="t('database.security.panelPasswordPlaceholder', '请输入当前面板登录密码')"
          @keyup.enter="confirmVerifyPanelPasswordDialog"
        />
        <el-alert v-if="verifyPanelPasswordDialog.error" :title="verifyPanelPasswordDialog.error" type="error" :closable="false" />
      </div>
      <template #footer>
        <el-button :disabled="verifyPanelPasswordDialog.loading" @click="closeVerifyPanelPasswordDialog('cancel')">{{ t('common.cancel', '取消') }}</el-button>
        <el-button type="primary" :loading="verifyPanelPasswordDialog.loading" @click="confirmVerifyPanelPasswordDialog">{{ t('common.confirm', '确定') }}</el-button>
      </template>
    </custom-dialog>
    <custom-dialog
      v-model:show="credentialPasswordDialog.visible"
      :title="credentialPasswordDialog.title"
      width="620px"
      :show-close="false"
      :on-close="() => closeCredentialPasswordDialog('close')"
    >
      <div class="credential-password-dialog">
        <div class="credential-password-dialog__desc">
          {{ t('database.security.newPasswordTip', '输入 12–128 位新密码；留空则由服务端生成高强度随机密码。') }}
        </div>
        <el-input
          v-model="credentialPasswordDialog.password"
          type="password"
          show-password
          autocomplete="new-password"
          :placeholder="t('database.security.newPasswordPlaceholder', '请输入新密码，留空则自动生成随机密码')"
          @keyup.enter="confirmCredentialPasswordDialog"
        />
        <div
          v-if="
            credentialPasswordDialog.password &&
            (credentialPasswordDialog.password.trim().length < 12 ||
              credentialPasswordDialog.password.trim().length > 128)
          "
          class="credential-password-dialog__error"
        >
          {{ t('database.security.passwordLengthWarning', '密码长度必须为 12–128 位') }}
        </div>
      </div>
      <template #footer>
        <el-button @click="closeCredentialPasswordDialog('cancel')">{{ t('common.cancel', '取消') }}</el-button>
        <el-button type="primary" @click="confirmCredentialPasswordDialog">{{ t('database.modifyPassword', '修改密码') }}</el-button>
      </template>
    </custom-dialog>
    <php-my-admin-drawer
      v-model="phpMyAdminPanel.visible"
      v-model:selected-version="phpMyAdminSelectedVersion"
      v-model:active-tab="phpMyAdminPanel.activeTab"
      :loading="phpMyAdminCatalog.loading"
      :installing="phpMyAdminCatalog.installing"
      :installed="phpMyAdminInstalled"
      :task-id="phpMyAdminTask?.id"
      :software="phpMyAdminItem"
      :php-runtime="phpItem"
      :web-server="webServerItem"
      :versions="phpMyAdminVersions"
      :recommended-version="phpMyAdminRecommendedVersion"
      :description="phpMyAdminDescription"
      :can-manage="canManagePhpMyAdmin"
      @install="installPhpMyAdmin"
      @open="openPhpMyAdmin()"
      @view-task="showPhpMyAdminTask"
      @go-detail="System.router.push('/software?component=phpmyadmin')"
    />
    <install-task-drawer
      v-model="phpMyAdminTaskDrawer.visible"
      :task-id="phpMyAdminTaskDrawer.taskId"
      :close-on-click-modal="true"
      @retry="installPhpMyAdmin"
    />
  </div>
</template>

<style scoped lang="less">
.database-container {
  .tip {
    width: 100%;
    min-height: 60px;
    margin-top: 20px;
    padding: 14px 18px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    border: 1px solid var(--border-subtle);
    border-radius: 12px;
    background: var(--surface-card);
    box-shadow: var(--shadow-xs);

    span {
      color: var(--text-tertiary);
      font-size: 13px;
    }
  }

  .database-row-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: nowrap;
    gap: 6px;
    width: 100%;
    min-width: 0;
    white-space: nowrap;

    :deep(.el-button) {
      margin-left: 0;
      padding-inline: 4px;
    }

    :deep(.el-dropdown) {
      display: inline-flex;
      align-items: center;
      flex: 0 0 auto;
    }
  }
}

.phpmyadmin-button__status {
  width: 7px;
  height: 7px;
  margin-left: 8px;
  display: inline-block;
  border-radius: 50%;
  background: var(--text-placeholder);

  &--installed {
    background: rgb(var(--success-color));
  }

  &--installing {
    background: rgb(var(--warning-color));
  }
}


.verify-password-dialog {
  &__desc {
    margin-bottom: 18px;
    color: var(--text-secondary);
    line-height: 1.7;
  }
}

.credential-password-dialog {
  &__desc {
    margin-bottom: 18px;
    color: var(--text-secondary);
    line-height: 1.7;
  }

  &__error {
    margin-top: 10px;
    color: var(--el-color-danger);
    font-size: 13px;
    line-height: 1.6;
  }
}

:global(.table-action-menu .database-delete-action),
:global(.table-action-menu .database-delete-action .el-icon),
:global(.table-action-menu .database-delete-action__icon),
:global(.table-action-menu .database-delete-action__label),
:global(.table-action-menu .database-delete-action:not(.is-disabled):hover),
:global(.table-action-menu .database-delete-action:not(.is-disabled):focus) {
  color: var(--el-color-danger) !important;
}

:global(.table-action-menu .database-delete-action:not(.is-disabled):hover),
:global(.table-action-menu .database-delete-action:not(.is-disabled):focus) {
  background: rgba(var(--error-color), 0.12) !important;
}
</style>
