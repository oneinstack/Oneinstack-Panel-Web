<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage, FormInstance } from 'element-plus'
import { useRoute } from 'vue-router'
import { ChildEmits, ChildProps } from '../index.vue'
import CustomDrawer from '@/components/custom-drawer.vue'
import CustomForm, { type FormItem, type Props as FormProps } from '@/components/custom-form.vue'
import { HttpRequestError } from '@/api'
import { Api } from '@/api/modules'
import { useSoftwareTaskStore, type SoftwareTask } from '@/stores/modules/softwareTask';
import { useConfigStore } from '@/stores/modules/config'
import InstallTaskDrawer from './InstallTaskDrawer.vue'
import InstallResourceAdvice from './InstallResourceAdvice.vue'
import ServiceConfigDrawer from './ServiceConfigDrawer.vue'
import PanelPasswordPrompt from './PanelPasswordPrompt.vue'
import { describeOperationError, isOperationCancelled, submitOperation } from '@/utils/operationPreview'
import i18n from '@/lang'
import { hasSoftwareButtonAccess } from '../access'
import System from '@/utils/System'
import { hasOperationAccess } from '@/utils/access'
import { hasDatabaseButtonAccess } from '../../database/access'
import { hasWebsiteButtonAccess } from '../../website/access'
import { openPhpMyAdmin } from '@/utils/phpMyAdmin'

const softwareTaskStore = useSoftwareTaskStore()
const route = useRoute()
const passwordPrompt = ref<InstanceType<typeof PanelPasswordPrompt>>()

type ServiceAction = 'start' | 'stop' | 'restart' | 'reload'

interface ComponentServiceStatus {
  component: string
  softwareKey: string
  displayName: string
  serviceName: string
  manageScopes?: string[]
  canConfigure?: boolean
  installed: boolean
  recordedVersion?: string
  runtimeVersion?: string
  runtimeComponent?: string
  binaryPath?: string
  runtimeOwnership?: string
  managedRecordMismatch?: boolean
  packageSource?: string
  protectionWarning?: string
  state: 'not_installed' | 'running' | 'stopped' | 'failed' | 'transitioning' | 'unknown'
  activeState?: string
  subState?: string
  canReload: boolean
  availableActions: ServiceAction[]
  busy: boolean
  activeTaskId?: string
  probeError?: string
}

const emit = defineEmits<ChildEmits>()
const props = withDefaults(defineProps<ChildProps>(), {
  list: () => []
})

const t = (key: string, fallback?: string, params?: Record<string, any>) => {
  const value = (i18n.t as any)(key, params)
  const message = value && value !== key ? value : fallback || key
  return String(message).replace(/\{(\w+)\}/g, (_, name) => {
    const param = params?.[name]
    return param === undefined || param === null ? `{${name}}` : String(param)
  })
}

const softwareTagKeys: Record<string, string> = {
  运行环境: 'software.componentTags.runtime',
  数据库: 'software.componentTags.database',
  容器: 'software.componentTags.container',
  建站: 'software.componentTags.website',
  Web服务器: 'software.componentTags.webServer',
  缓存: 'software.componentTags.cache',
  实用工具: 'software.componentTags.utility',
  安全: 'software.componentTags.security',
  云存储: 'software.componentTags.cloudStorage',
  'AI / 大模型': 'software.componentTags.ai',
  其他: 'software.componentTags.other'
}

const softwareDescriptionKeys: Record<string, string> = {
  php: 'software.componentDescriptions.php',
  db: 'software.componentDescriptions.mysql',
  mysql: 'software.componentDescriptions.mysql',
  docker: 'software.componentDescriptions.docker',
  'docker-engine': 'software.componentDescriptions.docker'
}

const softwareDescriptionTextKeys: Record<string, string> = {
  'OneinStack PHP-FPM 运行环境': 'software.componentDescriptions.php',
  'MySQL 数据库，默认端口 3306，root 密码由 Panel 随机生成': 'software.componentDescriptions.mysql',
  '容器运行环境与 Docker 服务管理': 'software.componentDescriptions.docker'
}

const localizedSoftwareTags = (tags?: string) => {
  if (!tags) return ''
  return String(tags)
    .split(/[,，]/)
    .map((tag) => tag.trim())
    .filter(Boolean)
    .map((tag) => t(softwareTagKeys[tag] || '', tag))
    .join(', ')
}

const localizedSoftwareDescription = (item: any) => {
  if (item?.managementNotice) return String(item.managementNotice)
  const raw = String(item?.describe || '')
  const key = softwareDescriptionKeys[String(item?.key || '').toLowerCase()] || softwareDescriptionTextKeys[raw]
  return key ? t(key, raw) : raw
}

const formRef = ref<FormInstance | null>(null)
const installError = ref('')
const focusInstallField = (prop?: string) => nextTick(() => {
  const root = (formRef.value as any)?.$el as HTMLElement | undefined
  const fields = Array.from(root?.querySelectorAll<HTMLElement>('.el-form-item') || [])
  const field = fields.find(node => prop ? node.dataset.field === prop : node.classList.contains('is-error'))
  field?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  field?.querySelector<HTMLElement>('input:not([type=hidden]),textarea,select,[role=combobox]')?.focus({ preventScroll: true })
})
const submitting = ref(false)
const serviceLoading = ref(false)
const serviceStatuses = ref<Record<string, ComponentServiceStatus>>({})
const taskPopoverVisible = ref(false)
const taskDrawer = reactive({
  show: false,
  taskId: ''
})
const configDrawer = reactive({
  show: false,
  component: ''
})

const installForm = reactive<FormProps['data']>({
  value: {
    key: '',
    version: ''
  },
  items: []
})
const installVersions = ref<string[]>([])
const installRecommendedVersion = ref('')
function installVersionLabel(version: string) {
  const mysql = ['db', 'mysql'].includes(String(installForm.value.key))
  const release = mysql && /^(8\.4|9\.7)\./.test(version) ? `${version} LTS` : version
  return version === installRecommendedVersion.value
    ? `${release} (${t('software.recommended', 'Recommended')})`
    : release
}
const adviceEnabled = ref(false)
const adviceBlocked = ref(false)
const adviceValues = ref<Record<string, string>>({})
const adviceVersionField = computed(() => installForm.items.find(f => isSoftwareVersionField(f))?.prop || 'version')
function applyAdviceVersion(version: string, recommended: string, versions: string[]) {
  installVersions.value = versions
  installRecommendedVersion.value = recommended
  installForm.value[adviceVersionField.value] = version
}
function applyAdviceValues(values: Record<string, string>, blocked: boolean) {
  adviceValues.value = values
  adviceBlocked.value = blocked
}

const drawer = reactive({
  show: false,
  size: 'min(760px, 94vw)',
  title: t('software.install', 'Install'),
  onClose: () => {
    installError.value = ''
    formRef.value?.clearValidate()
    clearSecretFields()
    drawer.show = false
  },
  onConfirm: () => {
    formRef.value?.validate(async (valid: boolean, fields) => {
      if (!valid) {
        void focusInstallField(Object.keys(fields || {})[0])
        ElMessage.warning({ message: t('software.correctFormErrors', 'Complete the highlighted form fields before continuing.'), grouping: true })
        return
      }
      await handleInstall()
    })
  }
})

const recentTasks = computed(() => softwareTaskStore.recentTasks())
const canReadSoftware = computed(() => hasSoftwareButtonAccess('read'))
const canReadContainers = computed(() => hasOperationAccess('container', 'read'))
const canAccessPhpMyAdmin = computed(() => hasDatabaseButtonAccess('mysql.phpmyadmin'))
const canInstallSoftware = computed(() => hasSoftwareButtonAccess('install'))
const canUpdateSoftware = computed(() => hasSoftwareButtonAccess('update'))
const canUninstallSoftware = computed(() => hasSoftwareButtonAccess('uninstall'))
const canReadSoftwareService = computed(() => hasSoftwareButtonAccess('service.read'))
const canManageSoftwareService = computed(() => hasSoftwareButtonAccess('service.manage'))
const canReadSoftwareServiceConfig = computed(() => hasSoftwareButtonAccess('service.config.read'))
const canWriteSoftwareServiceConfig = computed(() => hasSoftwareButtonAccess('service.config.write'))
const canReadSoftwareTask = computed(() => hasSoftwareButtonAccess('task.read'))
const canCancelSoftwareTask = computed(() => hasSoftwareButtonAccess('task.cancel'))
const canRetrySoftwareTask = computed(() => hasSoftwareButtonAccess('task.retry'))
const canReadSoftwareTaskLog = computed(() => hasSoftwareButtonAccess('task.log'))

const activeTask = (item: any) => softwareTaskStore.activeForKey(item.key)

const latestTerminalTask = (softwareKey: string) =>
  softwareTaskStore.order
    .map((id) => softwareTaskStore.tasks[id])
    .filter((task): task is SoftwareTask =>
      !!task &&
      task.softwareKey === softwareKey &&
      softwareTaskStore.isTerminal(task.status)
    )
    .sort((left, right) =>
      Date.parse(right.updatedAt || right.finishedAt || right.createdAt) -
      Date.parse(left.updatedAt || left.finishedAt || left.createdAt)
    )[0]

const hasUnverifiedInstallResidue = (item: any) => {
  if (item.residueUnverified === true) return true
  const task = latestTerminalTask(item.key)
  return !isInstalled(item) && !!task && ['install', 'upgrade'].includes(task.operation) &&
    ['failed', 'interrupted'].includes(task.status) &&
    (task.rollbackStatus === 'failed' || task.recoveryStatus === 'recovery_required')
}

const shouldShowInstallFailure = (item: any) => {
  if (isInstalled(item)) return false
  if (item.status !== 3 && !hasUnverifiedInstallResidue(item)) return false

  const task = latestTerminalTask(item.key)
  if (!task) return true

  if (task.operation === 'uninstall' && task.status === 'succeeded') return false

  return ['install', 'upgrade'].includes(task.operation) &&
    ['failed', 'interrupted', 'canceled'].includes(task.status)
}

const statusBadge = (item: any) => {
  if (activeTask(item)) return null
  if (isExternalService(item)) {
    const status = serviceStatus(item)
    const failed = status?.state === 'failed'
    return {
      text: t('software.externalInstalled', '外部安装') + (failed ? ` · ${serviceStateLabel(status)}` : ''),
      className: failed ? 'error' : 'success'
    }
  }
  if (item.hostInstallation?.source === 'external') {
    return { text: t('software.externalInstalled', '外部安装'), className: 'success' }
  }
  if (isInstalled(item)) {
    return {
      text: item.status === 3
        ? t('software.installedWithFailure', 'Installed · operation failed')
        : t('software.installed', 'Installed'),
      className: item.status === 3 ? 'error' : 'success'
    }
  }

  if (shouldShowInstallFailure(item)) {
    return {
      text: t('software.installFailed', 'Install failed'),
      className: 'error'
    }
  }

  return null
}

const taskStatusLabel = (task?: SoftwareTask) => {
  if (!task) return ''
  const labels: Record<string, string> = {
    queued: t('software.taskStatuses.queued', 'Queued'),
    resolving: t('software.taskStatuses.resolving', 'Resolving package'),
    prechecking: t('software.taskStatuses.prechecking', 'Environment precheck'),
    installing: t('software.taskStatuses.installing', 'Installing'),
    upgrading: t('software.taskStatuses.upgrading', 'Upgrading'),
    uninstalling: t('software.taskStatuses.uninstalling', 'Uninstalling'),
    starting: t('software.taskStatuses.starting', 'Starting'),
    stopping: t('software.taskStatuses.stopping', 'Stopping'),
    restarting: t('software.taskStatuses.restarting', 'Restarting'),
    reloading: t('software.taskStatuses.reloading', 'Reloading'),
    configuring: t('software.taskStatuses.configuring', 'Configuring'),
    verifying: t('software.taskStatuses.verifying', 'Verifying'),
    finalizing: t('software.taskStatuses.finalizing', 'Finalizing'),
    canceling: t('software.taskStatuses.canceling', 'Canceling'),
    rolling_back: t('software.taskStatuses.rollingBack', 'Rolling back')
  }
  return labels[task.status] || task.status
}

const serviceStatus = (item: any) => serviceStatuses.value[item.key]
const webVersions = (item: any) => {
  if (item.key !== 'webserver' && item.component !== 'nginx' && item.component !== 'tengine' && item.key !== 'tengine') return undefined
  const status = serviceStatus(item)
  const recorded = status?.recordedVersion || item.install_version
  const runtime = status?.runtimeVersion
  if (!recorded && !runtime) return undefined
  const names: Record<string, string> = { nginx: 'Nginx', tengine: 'Tengine', openresty: 'OpenResty' }
  const engine = status?.runtimeComponent || status?.component || item.component
  return {
    runtime: runtime ? [names[engine], runtime].filter(Boolean).join(' ') : '',
    recorded: recorded && (recorded !== runtime || status?.managedRecordMismatch) ? recorded : ''
  }
}
const isExternalService = (item: any) => serviceStatus(item)?.packageSource === 'external'
const isInstalled = (item: any) =>
  item.installed === true || serviceStatus(item)?.installed === true

const recommendedVersion = (item: any) =>
  item.recommendedVersion || item.versions?.[0] || ''

const componentPackageUpdate = (item: any) => item.updateReason === 'component_package'
const showPackageUpdateHint = ref(false)

const upgradeSummary = (item: any) => {
  if (item.updateReason === 'component_package' && item.latestPackageVersion) {
    return t('software.componentPackageUpgrade', '组件包：{installedVersion} → {latestVersion}', {
      installedVersion: item.installedPackageVersion || '-',
      latestVersion: item.latestPackageVersion
    })
  }
  if (item.updateReason === 'both' && item.latestPackageVersion) {
    return t('software.upgradeToWithPackage', '可升级至 {version}（组件包 {packageVersion}）', {
      version: recommendedVersion(item),
      packageVersion: item.latestPackageVersion
    })
  }
  return t('software.upgradeTo', '可升级至 {version}', {
    version: recommendedVersion(item)
  })
}

const isScriptAdopted = (item: any) => item.origin === 'oneinstack-script'

const hasUpgrade = (item: any) =>
  isInstalled(item) && item.isUpdate === true &&
  !!item.recommendedVersion && (componentPackageUpdate(item)
    ? !!item.installedPackageVersion && !!item.latestPackageVersion && item.installedPackageVersion !== item.latestPackageVersion
    : ['software_version', 'both'].includes(item.updateReason) && item.recommendedVersion !== item.install_version)

const serviceStateLabel = (status?: ComponentServiceStatus) => {
  if (!status) return t('software.statusReading', 'Reading status')
  if (status.probeError) return status.probeError
  const labels: Record<string, string> = {
    running: t('software.serviceStates.running', 'Running'),
    stopped: t('software.serviceStates.stopped', 'Stopped'),
    failed: t('software.serviceStates.failed', 'Failed'),
    transitioning: t('software.serviceStates.transitioning', 'Changing status'),
    unknown: t('software.serviceStates.unknown', 'Unknown status'),
    not_installed: t('software.serviceStates.notInstalled', 'Not installed')
  }
  return labels[status.state] || t('software.serviceStates.unknown', 'Unknown status')
}

const serviceStateType = (status?: ComponentServiceStatus) => {
  if (!status || status.state === 'unknown' || status.state === 'transitioning') return 'warning'
  if (status.state === 'running') return 'success'
  if (status.state === 'failed') return 'danger'
  return 'info'
}

const canManageService = (_item: any, status?: ComponentServiceStatus) =>
  canReadSoftware.value && canManageSoftwareService.value && !!status?.availableActions?.length

const canRefreshDiscovery = computed(() => useConfigStore().isAdministrator())

const loadServiceStatuses = async () => {
  if (!canReadSoftware.value || !canReadSoftwareService.value) {
    serviceStatuses.value = {}
    return
  }
  serviceLoading.value = true
  try {
    const { data } = await Api.getComponentServices()
    serviceStatuses.value = Object.fromEntries(
      ((data || []) as ComponentServiceStatus[]).map((status) => [status.softwareKey, status])
    )
  } finally {
    serviceLoading.value = false
  }
}

const refreshServiceOverview = () => {
  emit('refresh')
  void loadServiceStatuses().catch(() => undefined)
}

const serviceActionAllowed = (status: ComponentServiceStatus | undefined, action: ServiceAction) =>
  !!status?.availableActions?.includes(action) &&
  !(action === 'reload' && !status.canReload)

const canShowConfigureButton = (item: any, status?: ComponentServiceStatus) =>
  canReadSoftware.value && Boolean(status?.canConfigure) && canReadSoftwareServiceConfig.value

const waitForServiceTask = async (taskId: string, timeoutMs = 5 * 60 * 1000) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const { data: task } = await Api.getSoftwareTask(taskId)
    softwareTaskStore.upsert(task)
    if (softwareTaskStore.isTerminal(task.status)) return task as SoftwareTask
    await new Promise((resolve) => window.setTimeout(resolve, 800))
  }
  throw new Error(t('software.serviceActionTimeout', 'Timed out waiting for service operation. Check the result in the task center at the top right.'))
}

const handleServiceAction = async (item: any, action: ServiceAction) => {
  const status = serviceStatus(item)
  if (!status || !canManageService(item, status) || !serviceActionAllowed(status, action) || submitting.value) return
  if (status.activeTaskId) {
    showTask(status.activeTaskId)
    return
  }
  const actionLabels: Record<ServiceAction, string> = {
    start: t('software.actionLabels.start', 'Start'),
    stop: t('software.actionLabels.stop', 'Stop'),
    restart: t('software.actionLabels.restart', 'Restart'),
    reload: t('software.actionLabels.reload', 'Reload')
  }
  submitting.value = true
  try {
    const { data: result } = await submitOperation('software.service_action', {
      component: status.component,
      softwareKey: status.softwareKey,
      version: item.key === 'php' ? status.recordedVersion || item.install_version : undefined,
      action
    })
    softwareTaskStore.acceptCreated(result, {
      key: status.softwareKey,
      version: status.recordedVersion || item.install_version || '',
      action
    })
    serviceStatuses.value[status.softwareKey] = {
      ...status,
      busy: true,
      activeTaskId: result.taskId
    }
    if (action === 'restart') {
      const task = await waitForServiceTask(result.taskId)
      if (task.status === 'succeeded') {
        ElMessage.success(t('software.serviceActionSuccess', '{name} {action} succeeded', { name: status.displayName, action: actionLabels[action] }))
      } else {
        ElMessage.error(task.errorMessage || task.message || t('software.serviceActionFailed', '{name} {action} failed', { name: status.displayName, action: actionLabels[action] }))
      }
      await loadServiceStatuses()
      return
    }
    if (canReadSoftwareTask.value) {
      taskDrawer.taskId = result.taskId
      taskDrawer.show = true
    }
    ElMessage.success(t('software.serviceActionTaskCreated', '{action} task created and can continue in the background', { action: actionLabels[action] }))
  } catch (error) {
    if (!isOperationCancelled(error)) throw error
  } finally {
    submitting.value = false
  }
}

const openServiceConfiguration = (item: any) => {
  const status = serviceStatus(item)
  if (!canReadSoftware.value || !status || !canReadSoftwareServiceConfig.value) return
  const task = activeTask(item)
  if (task || status.activeTaskId) {
    if (canReadSoftwareTask.value) showTask(task?.id || status.activeTaskId!)
    return
  }
  configDrawer.component = status.component
  configDrawer.show = true
}

const handleConfigurationTaskCreated = (result: any) => {
  const status = Object.values(serviceStatuses.value)
    .find((candidate) => candidate.component === result.component)
  softwareTaskStore.acceptCreated(result, {
    key: result.softwareKey,
    version: result.version,
    action: result.operation || 'configure'
  })
  if (canReadSoftwareTask.value) {
    taskDrawer.taskId = result.taskId
    taskDrawer.show = true
  }
  if (status) {
    serviceStatuses.value[status.softwareKey] = {
      ...status,
      busy: true,
      activeTaskId: result.taskId
    }
  }
}

const handleInstallClick = (item: any) => {
  if (!canReadSoftware.value || !canInstallSoftware.value) return
  if (activeTask(item)) {
    showTask(activeTask(item)!.id)
    return
  }
  if (item.installable === false) {
    ElMessage.warning(t('software.installPaused', 'Center has paused installation for this software'))
    return
  }
  openInstallForm(item)
}

const parseParams = (params: any): any[] => {
  if (!params) return []
  if (Array.isArray(params)) return params
  try {
    return JSON.parse(params)
  } catch {
    return []
  }
}

const getInstallVersions = (item: any): string[] => Array.from(new Set<string>(
  ((Array.isArray(item?.versions) ? item.versions : []) as unknown[])
    .map((version: unknown) => String(version || '').trim())
    .filter(Boolean)
))

type SoftwareActionAvailability = { allowed: boolean; code?: string; message?: string }
const actionAvailability = (item: any, operation: 'install' | 'upgrade'): SoftwareActionAvailability | undefined =>
  operation === 'upgrade' ? item?.upgradeAvailability : item?.installAvailability

const unavailableActionReason = (item: any): string => {
  const availability = actionAvailability(item, isInstalled(item) ? 'upgrade' : 'install')
  if (!availability || availability.allowed || (availability.code === 'current_branch_latest' && !item.securityWarning)) return ''
  return availability.message || t('software.noAvailableVersion')
}

const ensureActionAvailable = (item: any, operation: 'install' | 'upgrade'): boolean => {
  const availability = actionAvailability(item, operation)
  // Existing same-version configuration and PHP runtime maintenance also use
  // this form. "Latest" is informational; task admission validates the action.
  if ((availability?.allowed !== false || availability?.code === 'current_branch_latest') && getInstallVersions(item).length > 0) return true
  ElMessage.warning({
    message: availability?.message || t('software.noAvailableVersion'),
    duration: 10000,
    showClose: true
  })
  return false
}

const isSoftwareVersionField = (field: any) => {
  const key = String(field?.key || field?.prop || '').toLowerCase()
  return key === 'software-version' || key === 'software_version' || key === 'softwareversion'
}

const installFieldType = (field: any): FormItem['type'] => {
  if (isSoftwareVersionField(field)) return 'custom'
  if (String(field?.type || '').toLowerCase() === 'boolean') return 'checkbox'
  if (String(field?.type || '').toLowerCase() === 'password' || isPasswordInstallField(field)) {
    return 'password'
  }
  return 'input'
}

const isPasswordInstallField = (field: any) => {
  if (String(field?.type || '').toLowerCase() === 'boolean') return false
  const candidates = [
    field?.key,
    field?.type,
    field?.name,
    field?.value
  ]
    .map((value) => String(value || '').toLowerCase())
    .filter(Boolean)

  return candidates.some((value) =>
    ['pwd', 'password', 'secret', 'token'].some((keyword) =>
      value.includes(keyword)
    )
  )
}

const installFieldLabelKeys: Record<string, string> = {
  管理员密码: 'software.installFields.adminPassword',
  密码: 'software.installFields.password',
  安装目录: 'software.installFields.installDirectory',
  日志目录: 'software.installFields.logDirectory',
  运行账号: 'software.installFields.runningAccount',
  运行用户组: 'software.installFields.runningUserGroup',
  组件状态目录: 'software.installFields.componentStatusDirectory',
  组件状态路径: 'software.installFields.componentStatusDirectory',
  php内存限制: 'software.installFields.phpMemoryLimit',
  迁移外部phpfpm: 'software.installFields.migrateExternalPhpFpm',
  确认迁移外部phpfpm: 'software.installFields.confirmExternalPhpFpmMigration',
  卸载数据策略: 'software.installFields.uninstallDataPolicy',
  确认删除php组件数据: 'software.installFields.confirmDeleteComponentData',
  adminpassword: 'software.installFields.adminPassword',
  rootpassword: 'software.installFields.adminPassword',
  password: 'software.installFields.password',
  installdirectory: 'software.installFields.installDirectory',
  installpath: 'software.installFields.installDirectory',
  logdirectory: 'software.installFields.logDirectory',
  logpath: 'software.installFields.logDirectory',
  phpfpmsocket: 'software.installFields.phpFpmSocket',
  socket: 'software.installFields.phpFpmSocket',
  runningaccount: 'software.installFields.runningAccount',
  runuser: 'software.installFields.runningAccount',
  runningusergroup: 'software.installFields.runningUserGroup',
  runusergroup: 'software.installFields.runningUserGroup',
  componentstatusdirectory: 'software.installFields.componentStatusDirectory',
  componentstatuspath: 'software.installFields.componentStatusDirectory',
  phpmemorylimit: 'software.installFields.phpMemoryLimit',
  migrateexternalphpfpm: 'software.installFields.migrateExternalPhpFpm',
  confirmmigrationexternalphpfpm: 'software.installFields.confirmExternalPhpFpmMigration',
  uninstalldatapolicy: 'software.installFields.uninstallDataPolicy',
  confirmdeletingphpcomponentdata: 'software.installFields.confirmDeleteComponentData'
}

const normalizeInstallFieldToken = (value: unknown) =>
  String(value || '').trim().toLowerCase().replace(/[\s_\-()/.]+/g, '')

const installFieldLabel = (field: any) => {
  const rawLabel = String(field?.name || field?.value || field?.key || '').trim()
  const candidates = [field?.key, field?.name, field?.value]
    .map(normalizeInstallFieldToken)
    .filter(Boolean)
  const translationKey = candidates
    .map((candidate) => installFieldLabelKeys[candidate])
    .find(Boolean)
  return translationKey ? t(translationKey, rawLabel) : rawLabel
}

const installFieldToken = (field: any) => normalizeInstallFieldToken(field?.key || field?.prop)

const isInstallPortField = (field: any) => String(field?.type || '').toLowerCase() === 'port'

const isInstallPathField = (field: any) => String(field?.type || '').toLowerCase() === 'path'

const isInstallUsernameField = (field: any) => {
  const token = installFieldToken(field)
  return String(field?.type || '').toLowerCase() === 'username' ||
    ['runuser', 'rungroup', 'mysqlusername', 'databaseusername'].includes(token)
}

const isInstallAddressField = (field: any) => {
  const token = installFieldToken(field)
  return token === 'mysqlbindaddress' || token === 'mariadbbindaddress'
}

const isValidIPv4 = (value: string) => {
  const parts = value.split('.')
  return parts.length === 4 && parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false
    const number = Number(part)
    return number >= 0 && number <= 255
  })
}

const isValidIPv6 = (value: string) => {
  if (!/^[0-9a-f:.]+$/i.test(value) || value.includes('...')) return false
  const sections = value.split('::')
  if (sections.length > 2) return false
  const countGroups = (part: string) => part
    .split(':')
    .filter(Boolean)
    .every((group) => /^[0-9a-f]{1,4}$/i.test(group))
    ? part.split(':').filter(Boolean).length
    : -1
  const left = countGroups(sections[0] || '')
  const right = countGroups(sections[1] || '')
  if (left < 0 || right < 0) return false
  return sections.length === 2 ? left + right < 8 : left === 8
}

const isValidIPAddress = (value: string) => isValidIPv4(value) || isValidIPv6(value)

const isNormalizedInstallPath = (value: string) => {
  if (!value.startsWith('/') || value === '/' || value.endsWith('/')) return false
  if (value.includes('//') || value.includes('/./') || value.includes('/../') || value.endsWith('/.') || value.endsWith('/..')) {
    return false
  }
  return !['/usr', '/usr/local', '/etc', '/var', '/data', '/home', '/root'].includes(value)
}

const isValidInstallAccount = (value: string) => /^[a-z_][a-z0-9_-]{0,31}$/.test(value)

const installPasswordSymbols = '_ @ % + = : , . ! # ? -'
const installPasswordCharacters = /^[A-Za-z0-9_@%+=:,.!#?-]+$/
const installPasswordPolicies: Record<string, { min: number; optional?: boolean; mixed?: boolean; bytes?: boolean }> = {
  mysqlpassword: { min: 12, optional: true },
  redispassword: { min: 8, optional: true },
  opensearchinitialadminpassword: { min: 12, mixed: true },
  mongodbadminpassword: { min: 12, bytes: true }
}

const installPasswordAsciiHint = (min: number) =>
  t('software.installPasswords.asciiRule', undefined, { min, symbols: installPasswordSymbols })

const installPasswordHint = (field: any, operation: 'install' | 'upgrade') => {
  if (!isPasswordInstallField(field)) return undefined
  const token = installFieldToken(field)
  const policy = installPasswordPolicies[token]
  if (!policy) return field.placeholder
  if (policy.bytes) return t('software.installPasswords.mongoRule')

  const format = installPasswordAsciiHint(policy.min)
  if (policy.mixed) return `${format} ${t('software.installPasswords.composition')}`
  if (token === 'redispassword') return `${format} ${t('software.installPasswords.redisOptional')}`
  if (token === 'mysqlpassword' && operation === 'install') {
    return `${format} ${t('software.installPasswords.mysqlGenerated')}`
  }
  return format
}

const buildInstallFieldRules = (field: any) => {
  const label = installFieldLabel(field)
  const ruleText = String(field?.rule || '').trim()
  const passwordPolicy = installPasswordPolicies[installFieldToken(field)]
  const hasRequiredValue = field.required !== undefined && field.required !== null && field.required !== ''
  const required = hasRequiredValue
    ? field.required === true || field.required === 'true'
    : isPasswordInstallField(field) && !passwordPolicy?.optional

  const rules: any[] = []
  if (required) {
    rules.push({
      required: true,
      message: t('software.inputField', 'Enter {field}', { field: label }),
      trigger: 'blur'
    })
  }

  const addValidator = (validator: (value: string) => string, preserveWhitespace = false) => {
    rules.push({
      validator: (_rule: unknown, value: unknown, callback: (error?: Error) => void) => {
        const text = preserveWhitespace ? String(value ?? '') : String(value ?? '').trim()
        if (!text) {
          callback()
          return
        }
        const message = validator(text)
        if (message) {
          callback(new Error(message))
          return
        }
        callback()
      },
      trigger: 'blur'
    })
  }

  if (isInstallPortField(field)) {
    addValidator((value) => {
      if (!/^\d+$/.test(value)) return t('software.portRange', '{field}必须是 1 到 65535 之间的端口', { field: label })
      const port = Number(value)
      return port >= 1 && port <= 65535
        ? ''
        : t('software.portRange', '{field}必须是 1 到 65535 之间的端口', { field: label })
    })
  } else if (isInstallPathField(field)) {
    addValidator((value) => isNormalizedInstallPath(value)
      ? ''
      : t('software.pathFormat', '{field}必须是具体的规范绝对路径', { field: label }))
  } else if (isInstallUsernameField(field)) {
    addValidator((value) => isValidInstallAccount(value)
      ? ''
      : t('software.usernameFormat', '{field}只能包含小写字母、数字、下划线和连字符，长度为 1-32 位', { field: label }))
  } else if (isInstallAddressField(field)) {
    addValidator((value) => isValidIPAddress(value)
      ? ''
      : t('software.ipFormat', '{field}必须是合法 IPv4 或 IPv6 地址', { field: label }))
  }

  if (passwordPolicy) {
    addValidator((value) => {
      if (passwordPolicy.bytes) {
        const length = new TextEncoder().encode(value).length
        if (Array.from(value).length < passwordPolicy.min || length > 128 || /[\r\n\u0000]/.test(value)) {
          return t('software.installPasswords.mongoRule')
        }
        return ''
      }
      if (value.length < passwordPolicy.min || value.length > 128 || !installPasswordCharacters.test(value)) {
        return installPasswordAsciiHint(passwordPolicy.min)
      }
      if (passwordPolicy.mixed && !(/[A-Z]/.test(value) && /[a-z]/.test(value) && /[0-9]/.test(value) && /[_@%+=:,.!#?-]/.test(value))) {
        return t('software.installPasswords.composition')
      }
      return ''
    })
    return rules
  }
  if (installFieldToken(field) === 'miniorootpassword') {
    addValidator((value) => /^[A-Za-z0-9._@+=:,%^*!\/-]{12,128}$/.test(value)
      ? ''
      : t('software.minioPasswordFormat', '{field}需为 12–128 位，仅可使用英文字母、数字和符号 ._{\'@\'}+=:,%^*!/-', { field: label }), true)
  }
  if (installFieldToken(field) === 'webdavpassword') {
    addValidator((value) => /^[A-Za-z0-9._@%+=!#?-]{12,72}$/.test(value)
      ? ''
      : t('software.webdavPasswordFormat', '{field}必须为 12-72 位，且只能包含字母、数字或 ._@%+=!#?-', { field: label }), true)
  }

  if (!ruleText) return rules

  ruleText.split('|').forEach((segment) => {
    const [rawName, rawValue] = String(segment).split(':')
    const name = String(rawName || '').trim().toLowerCase()
    const value = Number(String(rawValue || '').trim())
    if (!Number.isFinite(value)) return

    if (name === 'min') {
      rules.push({
        min: value,
        message: t('software.fieldMinLength', '{field}至少 {count} 位', {
          field: label,
          count: value
        }),
        trigger: 'blur'
      })
    }

    if (name === 'max') {
      rules.push({
        max: value,
        message: t('software.fieldMaxLength', '{field}最多 {count} 位', {
          field: label,
          count: value
        }),
        trigger: 'blur'
      })
    }
  })

  return rules
}

const credentialFieldValue = (field: any, credentials: Record<string, string>) => {
  const target = normalizeInstallFieldToken(field?.key || field?.prop)
  const entry = Object.entries(credentials).find(([key]) => normalizeInstallFieldToken(key) === target)
  return entry?.[1] || ''
}

const defaultInstallFieldValue = (field: any, credentials: Record<string, string> = {}) => {
  if (/^reset-existing-root-password(?:-confirm)?$/i.test(String(field?.key || ''))) return false
  // A firewall backend takeover must be an explicit choice on every run,
  // including upgrades from packages whose old manifest default was true.
  if (/^migrate-external-firewall$/i.test(String(field?.key || ''))) return false
  if (isPasswordInstallField(field)) return credentialFieldValue(field, credentials)
  const value = field?.default ?? field?.defaultValue ?? field?.default_value
  if (value === undefined || value === null) return ''
  if (String(field?.type || '').toLowerCase() === 'boolean') {
    return value === true || String(value).toLowerCase() === 'true'
  }
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

const installFieldPlaceholder = (field: any) => {
  const defaultValue = defaultInstallFieldValue(field)
  if (defaultValue !== '' && !isPasswordInstallField(field)) {
    return t('software.recommendedValue', 'Recommended: {value}', { value: defaultValue })
  }
  return t('software.inputField', 'Enter {field}', {
    field: installFieldLabel(field)
  })
}

const openInstallForm = (
  item: any,
  requestedVersion = '',
  operation: 'install' | 'upgrade' = 'install',
  credentials: Record<string, string> = {},
  parallelPHP = false
) => {
  installError.value = ''
  if (!item || !ensureActionAvailable(item, operation)) return
  showPackageUpdateHint.value = operation === 'upgrade' && componentPackageUpdate(item)
  adviceEnabled.value = operation === 'install' && ['redis', 'db', 'php'].includes(item.key) && !isInstalled(item)
  adviceBlocked.value = adviceEnabled.value
  adviceValues.value = {}
  installVersions.value = getInstallVersions(item)
  const explicitSecurityMigration = operation === 'upgrade' && !!item.securityWarning && !item.recommendedVersion
  const chooseVersionExplicitly = explicitSecurityMigration || (parallelPHP && !requestedVersion)
  installRecommendedVersion.value = chooseVersionExplicitly ? '' : String(recommendedVersion(item) || '').trim()
  const preferredVersion = requestedVersion || item.install_version || recommendedVersion(item)
  const version = chooseVersionExplicitly ? '' : installVersions.value.includes(preferredVersion)
    ? preferredVersion
    : installVersions.value[0] || ''
  Object.keys(installForm.value).forEach((key) => {
    delete installForm.value[key]
  })
  installForm.value.key = item.key
  installForm.value.version = version
  if (parallelPHP) installForm.value['parallel-runtime'] = 'true'
  const parallelFields = ['parallelruntime', 'migrateexternalphp', 'migrateexternalconfirm', 'installdir', 'logdir', 'socketpath']
  const config = parseParams(item.params).filter(field =>
    !parallelPHP || !parallelFields.includes(normalizeInstallFieldToken(field?.key))
  )
  if ((explicitSecurityMigration || adviceEnabled.value || parallelPHP) && !config.some(isSoftwareVersionField)) {
    config.unshift({ key: 'software-version', name: t('software.selectVersion', 'Select an available software version'), required: true })
  }
  installForm.items = config
    .filter((field: any) => field?.key)
    .map<FormItem>((field: any) => {
      installForm.value[field.key] = isSoftwareVersionField(field)
        ? version
        : defaultInstallFieldValue(field, credentials)
      return {
        label: installFieldLabel(field),
        type: installFieldType(field),
        prop: field.key,
        placeholder: installFieldPlaceholder(field),
        hint: installPasswordHint(field, operation),
        rules: buildInstallFieldRules(field),
        change: () => {
          installError.value = ''
          const current = installForm.items.find((item) => item.prop === field.key)
          if (current) current.error = ''
        }
      }
    })
  if (installForm.items.length === 0) {
    void handleInstall()
    return
  }
  drawer.size = installForm.items.length <= 2
    ? 'min(620px, 94vw)'
    : 'min(760px, 94vw)'
  drawer.title = parallelPHP ? t('software.installParallelPhp') : showPackageUpdateHint.value ? t('software.updateComponentPackage', 'Update component') : t(
    operation === 'upgrade' ? 'software.upgradeTitle' : 'software.installTitle',
    operation === 'upgrade' ? 'Upgrade {name}' : 'Install {name}',
    { name: item.name }
  )
  drawer.show = true
}

const hasPasswordInstallField = (item: any) =>
  parseParams(item?.params).some((field: any) => isPasswordInstallField(field))

const requestUpgradeCredentials = async (item: any): Promise<Record<string, string> | null> => {
  if (!item?.credentialConfigured) return {}
  try {
    const value = await passwordPrompt.value?.open({
      title: t('software.config.verifyPasswordTitle', 'Verify Panel password'),
      message: t('software.config.upgradeVerifyPasswordMessage', 'Verify your current Panel password before opening an upgrade form with managed credentials.'),
      placeholder: t('software.config.panelPasswordPlaceholder', 'Current Panel password'),
      requiredMessage: t('software.config.panelPasswordRequired', 'Enter your current Panel password'),
      confirmText: t('software.config.verifyAndContinue', 'Verify and continue'),
      cancelText: t('common.cancel', 'Cancel')
    })
    if (value === null || value === undefined) return null
    const component = serviceStatus(item)?.component || item.component || item.key
    const { data } = await Api.revealComponentServiceCredentials(String(component), {
      panelPassword: value
    })
    return Object.fromEntries(
      ((data?.fields || []) as Array<{ key: string; value: string; secret?: boolean }>)
        .filter((field) => field.secret && field.value)
        .map((field) => [field.key, field.value])
    )
  } catch (error: any) {
    if (error !== 'cancel' && error !== 'close') {
      ElMessage.error(error?.message || t('software.config.credentialRevealFailed', 'Unable to read managed credentials'))
    }
    return null
  }
}

const openUpgradeForm = async (item: any, requestedVersion = ''): Promise<boolean> => {
  if (!item || !ensureActionAvailable(item, 'upgrade')) return false
  const credentials = await requestUpgradeCredentials(item)
  if (credentials === null) return false
  if (!item?.credentialConfigured && hasPasswordInstallField(item)) {
    ElMessage.info(t('software.config.credentialNotManagedUpgrade', 'Historical credentials are not managed. Enter the required password again to continue.'))
  }
  openInstallForm(item, requestedVersion, 'upgrade', credentials)
  return true
}

const buildInstallPayload = (request: Record<string, any>) => {
  const { key, version, ...rawParameters } = request
  const parameters = Object.fromEntries(
    Object.entries(rawParameters).filter(([fieldKey]) => !isSoftwareVersionField({ key: fieldKey }))
  )
  return { key, version, parameters }
}

const handleInstall = async () => {
  if ((adviceEnabled.value && adviceBlocked.value) || submitting.value || !canReadSoftware.value || !canInstallSoftware.value) return
  const request = { ...installForm.value }
  const versionField = installForm.items.find((field) => isSoftwareVersionField(field))
  if (versionField) {
    request.version = String(request[versionField.prop] ?? '').trim()
    if (!installVersions.value.includes(request.version)) {
      ElMessage.warning(t('software.selectVersion', 'Select an available software version'))
      return
    }
  }
  submitting.value = true
  installError.value = ''
  const payload = buildInstallPayload(request)
  if (adviceEnabled.value) Object.assign(payload.parameters, adviceValues.value)
  try {
    const { data: result } = await submitOperation('software.install', payload, {
      forceConfirm: true,
      previewTitle: `${drawer.title} · ${t('common.operationPreview.title', '操作预览')}`
    })
    softwareTaskStore.acceptCreated(result, payload)
    if (canReadSoftwareTask.value) {
      taskDrawer.taskId = result.taskId
      taskDrawer.show = true
    }
    drawer.show = false
    clearSecretFields()
  } catch (error) {
    if (!isOperationCancelled(error) && !showInstallParameterError(error)) {
      installError.value = describeOperationError(error)
    }
  } finally {
    submitting.value = false
  }
}

const showInstallParameterError = (error: unknown) => {
  if (!(error instanceof HttpRequestError) || !error.data || typeof error.data !== 'object') return
  const payload = error.data as any
  const field = String(payload.field || payload.error?.field || '').trim()
  if (!field) return
  const target = installForm.items.find((item) => normalizeInstallFieldToken(item.prop) === normalizeInstallFieldToken(field))
  if (!target) return
  target.error = payload.error?.message || payload.message || error.message
  void focusInstallField(target.prop)
  return true
}

const clearSecretFields = () => {
  Object.keys(installForm.value).forEach((key) => {
    const normalized = key.toLowerCase()
    if (normalized.includes('pwd') || normalized.includes('password') ||
      normalized.includes('secret') || normalized.includes('token')) {
      installForm.value[key] = ''
    }
  })
}

const showTask = (taskId: string) => {
  if (!canReadSoftware.value || !canReadSoftwareTask.value) return
  taskPopoverVisible.value = false
  taskDrawer.taskId = taskId
  taskDrawer.show = true
}

const findSoftwareItem = async (softwareKey: string) => {
  const matchesSoftwareKey = (item: any) => String(item?.key || '') === String(softwareKey || '')
  const currentItem = props.list.find(matchesSoftwareKey)
  if (currentItem) return currentItem

  const { data: result } = await Api.getSoftList({ page: 1, pageSize: 100 })
  const items = Array.isArray(result) ? result : result?.data
  return (Array.isArray(items) ? items : []).find(matchesSoftwareKey)
}

const retryTask = async (taskId: string): Promise<boolean> => {
  if (!canRetrySoftwareTask.value) return false
  const task = softwareTaskStore.tasks[taskId]
  if (!task) return false
  const canRetryOperation = task.operation === 'upgrade'
    ? canUpdateSoftware.value
    : canInstallSoftware.value
  if (!canRetryOperation) return false

  let item
  try {
    item = await findSoftwareItem(task.softwareKey)
  } catch {
    ElMessage.warning(t('software.retryUnavailable', 'Unable to restore the installation parameters. Refresh the Software store and try again.'))
    return false
  }

  if (!item) {
    ElMessage.warning(t('software.retryUnavailable', 'Unable to restore the installation parameters. Refresh the Software store and try again.'))
    return false
  }

  if (task.operation === 'upgrade') {
    if (!await openUpgradeForm(item, task.requestedVersion)) return false
  } else {
    openInstallForm(item, task.requestedVersion, 'install')
  }
  taskDrawer.show = false
  return true
}

const retryTaskFromRoute = async (taskId: string) => {
  if (!taskId) return

  if (!softwareTaskStore.tasks[taskId]) {
    try {
      await softwareTaskStore.loadAll()
    } catch {
      ElMessage.warning(t('software.retryUnavailable', 'Unable to restore the installation parameters. Refresh the Software store and try again.'))
      return
    }
  }

  if (!softwareTaskStore.tasks[taskId]) {
    ElMessage.warning(t('software.retryUnavailable', 'Unable to restore the installation parameters. Refresh the Software store and try again.'))
    return
  }

  const restored = await retryTask(taskId)
  if (!restored) return

  const query = { ...route.query }
  delete query.retryTaskId
  await System.router.replace({ path: route.path, query }).catch(() => undefined)
}

const supportsArchiveRetention = (item: any) => {
  return item.archiveRetentionSupported === true
}

const uninstallOptions = reactive({
  show: false,
  item: null as any,
  error: '',
  dataPolicy: 'preserve' as 'preserve' | 'delete',
  archiveRetentionDays: 30 as 30 | 0
})

const executeUninstall = async (item: any, dataPolicy: 'preserve' | 'delete', archiveRetentionDays: 30 | 0) => {
  if (submitting.value || !canReadSoftware.value || !canUninstallSoftware.value) return
  const version = item.install_version || item.versions?.[0] || ''
  submitting.value = true
  uninstallOptions.error = ''
  try {
    const request = {
      name: item.key,
      key: item.key,
      version,
      dataPolicy,
      confirmDataDeletion: dataPolicy === 'delete',
      archiveRetentionDays,
      confirmArchiveRetention: archiveRetentionDays === 30
    }
    const { data: result } = await submitOperation('software.uninstall', request)
    softwareTaskStore.acceptCreated(result, request)
    if (canReadSoftwareTask.value) {
      taskDrawer.taskId = result.taskId
      taskDrawer.show = true
    }
    ElMessage.success(t('software.uninstallTaskCreated', 'Uninstall task created and can continue in the background'))
    uninstallOptions.show = false
  } catch (error) {
    if (!isOperationCancelled(error)) uninstallOptions.error = describeOperationError(error)
  } finally {
    submitting.value = false
  }
}

const handleUninstall = async (item: any) => {
  if (submitting.value || !canReadSoftware.value || !canUninstallSoftware.value) return
  uninstallOptions.item = item
  uninstallOptions.error = ''
  if (isScriptAdopted(item)) return executeUninstall(item, 'preserve', 0)
  uninstallOptions.dataPolicy = 'preserve'
  uninstallOptions.archiveRetentionDays = 30
  uninstallOptions.show = true
}

const previewUninstall = async () => {
  const item = uninstallOptions.item
  if (!item || submitting.value) return
  const { dataPolicy, archiveRetentionDays } = uninstallOptions
  await executeUninstall(item, dataPolicy, supportsArchiveRetention(item) ? archiveRetentionDays : 0)
}

const openAdoptedPHPInstall = (item: any) => {
  const capability = item.phpParallelInstall
  if (!canReadSoftware.value || !canInstallSoftware.value || !capability?.versions?.length || activeTask(item)) return
  // The backend qualifies this separate parallel-install capability; the
  // adopted runtime's ordinary-upgrade block still applies to its own actions.
  openInstallForm({ ...item, versions: capability.versions, recommendedVersion: capability.recommendedVersion,
    installAvailability: { allowed: true } }, capability.recommendedVersion || '', 'install', {}, true)
}

const canMigratePHPWebsites = computed(() => hasWebsiteButtonAccess('read') && hasWebsiteButtonAccess('settings'))
const checkingPHPMigration = ref(false)
const openPHPWebsiteMigration = async () => {
  if (!canMigratePHPWebsites.value || checkingPHPMigration.value) return
  checkingPHPMigration.value = true
  try {
    const { data } = await Api.getWebsitePhpRuntimes()
    if (!Array.isArray(data) || !data.some(runtime => runtime.ready && runtime.parallel)) {
      ElMessage.info(t('software.phpMigrationNeedsRuntime'))
      return
    }
    await System.router.push({ path: '/website', query: { phpMigration: '1' } })
  } finally {
    checkingPHPMigration.value = false
  }
}

const canMigrateWebServer = (item: any) =>
  isScriptAdopted(item) && canReadSoftware.value && canUpdateSoftware.value &&
  (item.component === 'nginx' || (item.component === 'tengine' && !!item.tengineMigrationVersion))

const handleWebServerMigration = async (item: any) => {
  if (!canMigrateWebServer(item) || submitting.value) return
  const operation = item.component === 'tengine' ? 'software.tengine_migrate' : 'software.nginx_migrate'
  submitting.value = true
  try {
    const { data: result } = await submitOperation(operation, {})
    softwareTaskStore.acceptCreated(result, { key: item.key })
    if (canReadSoftwareTask.value) showTask(result.taskId)
  } catch (error) {
    if (!isOperationCancelled(error)) throw error
  } finally {
    submitting.value = false
  }
}

const webSwitchTarget = (item: any) => {
  if (!canReadSoftware.value || !canUpdateSoftware.value || !hasWebsiteButtonAccess('settings') ||
      serviceStatus(item)?.state !== 'running') return ''
  if (item.component === 'nginx') return 'tengine'
  if (item.component === 'tengine') return 'nginx'
  return ''
}

const handleWebServerSwitch = async (item: any) => {
  const target = webSwitchTarget(item)
  if (!target || submitting.value) return
  submitting.value = true
  try {
    const { data: result } = await submitOperation('software.web_switch', { target })
    softwareTaskStore.acceptCreated(result, { key: target === 'nginx' ? 'webserver' : target })
    if (canReadSoftwareTask.value) showTask(result.taskId)
  } catch (error) {
    if (!isOperationCancelled(error)) throw error
  } finally {
    submitting.value = false
  }
}

const handleRedisMigration = async (item: any) => {
  if (!isScriptAdopted(item) || item.component !== 'redis' || submitting.value || !canUpdateSoftware.value) return
  submitting.value = true
  try {
    const { data: result } = await submitOperation('software.redis_migrate', {})
    softwareTaskStore.acceptCreated(result, { key: item.key, version: item.install_version || '' })
    if (canReadSoftwareTask.value) showTask(result.taskId)
  } catch (error) {
    if (!isOperationCancelled(error)) throw error
  } finally {
    submitting.value = false
  }
}

const handleUpgrade = async (item: any) => {
  if (isScriptAdopted(item) || !hasUpgrade(item) || !canReadSoftware.value || !canUpdateSoftware.value) return
  const task = activeTask(item)
  if (task) {
    showTask(task.id)
    return
  }
  await openUpgradeForm(item, recommendedVersion(item))
}

const handlePHPMaintenance = async (action: 'upgrade' | 'uninstall', configuration: any) => {
  const item = props.list.find((candidate: any) => candidate.key === 'php')
  const version = String(configuration.softwareVersion || '')
  if (!item || !version) return
  const selected = { ...item, install_version: version }
  if (action === 'uninstall') {
    await handleUninstall(selected)
    return
  }
  if (!canUpdateSoftware.value) return
  const line = version.split('.').slice(0, 2).join('.') + '.'
  selected.versions = getInstallVersions(item).filter((value: string) =>
    value.startsWith(line) && /^\d+\.\d+\.\d+$/.test(value) &&
    Number(value.split('.')[2]) >= Number(version.split('.')[2])
  )
  // The card describes the primary runtime. This maintenance action targets
  // the selected runtime and still uses only backend-qualified versions.
  if (['current_branch_latest', 'upgrade_branch_unavailable'].includes(String(item.upgradeAvailability?.code || ''))) {
    selected.upgradeAvailability = selected.versions.length > 0
      ? { allowed: true }
      : { ...item.upgradeAvailability, allowed: false, code: 'upgrade_branch_unavailable' }
  }
  const installed = new Map((configuration.installParameters || []).map((field: any) => [field.key, field.value]))
  selected.params = parseParams(item.params).map((field: any) => installed.has(field.key) ? { ...field, default: installed.get(field.key) } : field)
  configDrawer.show = false
  const recommended = String(recommendedVersion(item) || '')
  selected.recommendedVersion = recommended.startsWith(line) ? recommended : selected.versions[0] || version
  await openUpgradeForm(selected, selected.recommendedVersion)
}

watch(() => route.path, () => {
  clearSecretFields()
  drawer.show = false
})

onBeforeUnmount(clearSecretFields)

watch(
  () => softwareTaskStore.terminalRevision,
  () => {
    emit('refresh')
    if (canReadSoftwareService.value) {
      void loadServiceStatuses().catch(() => undefined)
    }
  }
)

onMounted(() => {
  if (canReadSoftware.value && canReadSoftwareTask.value) {
    void softwareTaskStore.loadAll()
  }
  if (canReadSoftware.value && canReadSoftwareService.value) {
    void loadServiceStatuses().catch(() => undefined)
  }
})

watch(
  () => route.query.retryTaskId,
  (value) => {
    const taskId = Array.isArray(value) ? value[0] : value
    if (taskId) void retryTaskFromRoute(String(taskId))
  },
  { immediate: true }
)

watch(
  () => i18n.locale,
  () => {
    if (canReadSoftware.value && canReadSoftwareTask.value) {
      void softwareTaskStore.loadAll()
    }
    if (canReadSoftware.value && canReadSoftwareService.value) {
      void loadServiceStatuses().catch(() => undefined)
    }
  }
)
</script>

<template>
  <div>
    <div class="section-header">
      <div class="title">{{ t('software.apps', 'Apps') }}</div>
      <el-popover
        v-if="canReadSoftwareTask"
        v-model:visible="taskPopoverVisible"
        placement="bottom-end"
        width="360"
        trigger="click"
        popper-class="software-task-popover"
        @show="softwareTaskStore.loadAll()"
      >
        <template #reference>
          <el-button plain>
            {{ t('software.softwareTasks', 'Software tasks') }}
            <el-badge
              :value="recentTasks.filter((task) => !softwareTaskStore.isTerminal(task.status)).length"
              :hidden="!recentTasks.some((task) => !softwareTaskStore.isTerminal(task.status))"
              class="task-badge"
            />
          </el-button>
        </template>
        <div class="task-center-list">
          <el-empty v-if="!recentTasks.length && !softwareTaskStore.loading" :description="t('common.noData')" :image-size="60" />
          <div v-if="softwareTaskStore.stats" class="task-stats">
            <span>{{ t('software.recentTaskCount', '{count} tasks in the last 30 days', { count: softwareTaskStore.stats.total }) }}</span>
            <strong>{{ t('software.successRate', 'Success rate {rate}%', { rate: softwareTaskStore.stats.successRate }) }}</strong>
          </div>
          <div class="task-center-scroll">
            <button
              v-for="task in recentTasks"
              :key="task.id"
              class="task-center-item"
              type="button"
              @click="showTask(task.id)"
            >
              <span>
                <strong>{{ task.component }}</strong>
                <small>{{ task.requestedVersion }} · {{ task.message }}</small>
              </span>
              <span>{{ task.progress }}%</span>
            </button>
          </div>
        </div>
      </el-popover>
    </div>

    <CustomDrawer
      v-model:visible="uninstallOptions.show"
      :title="t('software.uninstallDataPolicyTitle')"
      :confirm-text="t('software.previewUninstall')"
      :on-confirm="previewUninstall"
      :loading="submitting"
      :destroy-on-close="true"
      :append-to-body="true"
    >
      <el-form label-position="top">
        <el-alert v-if="uninstallOptions.error" :title="uninstallOptions.error" type="error" :closable="false" show-icon role="alert" />
        <el-form-item :label="t('software.uninstallDataPolicyTitle')">
          <el-radio-group v-model="uninstallOptions.dataPolicy">
            <el-radio value="preserve">{{ t('software.preserveDataAndUninstall') }}</el-radio>
            <el-radio value="delete">{{ t('software.deleteDataAndUninstall') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-alert :title="t('software.uninstallDataPolicyMessage')" :type="uninstallOptions.dataPolicy === 'delete' ? 'error' : 'info'" :closable="false" />
        <el-form-item v-if="uninstallOptions.item && supportsArchiveRetention(uninstallOptions.item)" :label="t('software.archiveRetentionTitle')" style="margin-top: 20px">
          <el-radio-group v-model="uninstallOptions.archiveRetentionDays">
            <el-radio :value="30">{{ t('software.archiveRetentionEnable') }}</el-radio>
            <el-radio :value="0">{{ t('software.archiveRetentionKeep') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-alert v-if="uninstallOptions.item && supportsArchiveRetention(uninstallOptions.item)" :title="t('software.archiveRetentionMessage')" type="info" :closable="false" />
      </el-form>
    </CustomDrawer>

    <div class="list">
      <template v-if="list.length">
        <div v-for="item in list" :key="item.key" class="item">
          <div class="item-inner">
            <el-alert
              v-if="!drawer.show && installForm.value.key === item.key && installError"
              class="software-card-error"
              :title="installError"
              type="error"
              :closable="false"
              show-icon
              role="alert"
            />
            <el-alert
              v-if="uninstallOptions.item?.key === item.key && isScriptAdopted(item) && uninstallOptions.error"
              class="software-card-error"
              :title="uninstallOptions.error"
              type="error"
              :closable="false"
              show-icon
              role="alert"
            />
            <div class="sundry">
              <div class="icon">
                <img v-if="item.icon" :src="item.icon" alt="" />
                <span v-else class="icon-fallback">{{ item.name?.slice(0, 1)?.toUpperCase() }}</span>
              </div>
              <div class="content">
                <div>
                  <span class="menuTitle">{{ item.name }}</span>
                  <span v-if="item.tags" class="remark">（{{ localizedSoftwareTags(item.tags) }}）</span>
                  <span
                    v-if="activeTask(item) && canReadSoftwareTask"
                    class="status installing"
                    role="button"
                    tabindex="0"
                    @click.stop="showTask(activeTask(item)!.id)"
                    @keydown.enter="showTask(activeTask(item)!.id)"
                    @keydown.space.prevent="showTask(activeTask(item)!.id)"
                  >
                    {{ taskStatusLabel(activeTask(item)) }} {{ activeTask(item)!.progress }}%
                  </span>
                  <span
                    v-else-if="!activeTask(item) && statusBadge(item)"
                    class="status"
                    :class="statusBadge(item)?.className"
                  >
                    {{ statusBadge(item)?.text }}
                  </span>
                </div>
                <el-tooltip
                  :content="localizedSoftwareDescription(item)"
                  placement="top-start"
                  :show-after="200"
                  :disabled="!localizedSoftwareDescription(item)"
                  popper-class="software-description-tooltip"
                >
                  <div class="tip">{{ localizedSoftwareDescription(item) }}</div>
                </el-tooltip>
              </div>
            </div>

            <p v-if="serviceStatus(item)?.binaryPath" class="tip" style="overflow-wrap:anywhere">
              {{ serviceStatus(item)?.runtimeOwnership === 'external' ? '外部服务' : '组件服务' }} · {{ serviceStatus(item)?.serviceName }} · {{ serviceStatus(item)?.binaryPath }}
            </p>
            <el-alert v-if="item.containerInstanceCount" :title="`检测到 ${item.containerInstanceCount} 个运行中的容器实例；宿主机组件安装状态单独展示，请确认是否仍需安装。`" type="info" :closable="false" show-icon class="security-warning" />
            <el-alert
              v-if="item.securityWarning || unavailableActionReason(item)"
              :title="item.securityWarning || unavailableActionReason(item)"
              :description="item.securityWarning ? unavailableActionReason(item) : undefined"
              type="warning"
              :closable="false"
              show-icon
              class="security-warning"
            />
            <el-alert
              v-if="serviceStatus(item)?.protectionWarning"
              :title="serviceStatus(item)?.protectionWarning"
              type="warning"
              :closable="false"
              show-icon
              class="security-warning"
            >
              <template #default>
                <el-button v-if="isScriptAdopted(item) && canRefreshDiscovery" type="primary" link :disabled="submitting || !!activeTask(item)" @click="emit('discover')">{{ t('software.refreshDiscovery') }}</el-button>
                <el-button v-if="item.key === 'fail2ban' && canUpdateSoftware && !activeTask(item)" type="primary" link :disabled="submitting" @click="openInstallForm(item, item.install_version || '', 'upgrade'); installForm.value['enable-sshd-jail'] = 'true'">{{ t('software.configureSshProtection') }}</el-button>
              </template>
            </el-alert>

            <el-progress
              v-if="activeTask(item) && canReadSoftwareTask"
              class="card-progress"
              :percentage="activeTask(item)!.progress"
              :stroke-width="6"
              :show-text="false"
            />
            <div
              v-if="isInstalled(item) && serviceStatus(item) && canReadSoftwareService"
              class="service-control"
            >
              <div class="service-overview">
                <span>
                  <el-tag
                    size="small"
                    :type="serviceStateType(serviceStatus(item))"
                    effect="light"
                  >
                    {{ serviceStateLabel(serviceStatus(item)) }}
                  </el-tag>
                  <small v-if="serviceStatus(item)?.runtimeVersion">
                    {{ t('software.runtimeVersion', 'Runtime version {version}', { version: serviceStatus(item)?.runtimeVersion }) }}
                  </small>
                  <small v-else-if="serviceStatus(item)?.subState">
                    {{ serviceStatus(item)?.subState }}
                  </small>
                </span>
                <el-button
                  link
                  type="primary"
                  :loading="serviceLoading"
                  @click="refreshServiceOverview"
                >
                  {{ t('common.refresh', 'Refresh') }}
                </el-button>
              </div>
              <div
                v-if="canManageService(item, serviceStatus(item)) || canShowConfigureButton(item, serviceStatus(item)) || webSwitchTarget(item)"
                class="service-actions"
              >
                <el-button
                  v-if="webSwitchTarget(item)"
                  size="small"
                  type="primary"
                  plain
                  :disabled="submitting || !!activeTask(item) || serviceStatus(item)?.busy"
                  @click="handleWebServerSwitch(item)"
                >
                  {{ t('software.switchWebEngineTo', 'Switch Web engine', { engine: webSwitchTarget(item) === 'nginx' ? 'Nginx' : 'Tengine' }) }}
                </el-button>
                <el-button
                  v-if="canShowConfigureButton(item, serviceStatus(item))"
                  size="small"
                  type="primary"
                  plain
                  :disabled="!!activeTask(item) || serviceStatus(item)?.busy"
                  @click="openServiceConfiguration(item)"
                >
                  {{ t('software.configure', 'Configure') }}
                </el-button>
                <template v-if="canManageService(item, serviceStatus(item))">
                  <el-button
                    v-if="serviceStatus(item)?.state !== 'running'"
                    size="small"
                    :disabled="!!activeTask(item) || serviceStatus(item)?.busy || !serviceActionAllowed(serviceStatus(item), 'start')"
                    @click="handleServiceAction(item, 'start')"
                  >
                    {{ t('software.actionLabels.start', 'Start') }}
                  </el-button>
                  <el-button
                    v-if="serviceStatus(item)?.state === 'running'"
                    size="small"
                    :disabled="!!activeTask(item) || serviceStatus(item)?.busy || !serviceActionAllowed(serviceStatus(item), 'stop')"
                    @click="handleServiceAction(item, 'stop')"
                  >
                    {{ t('software.actionLabels.stop', 'Stop') }}
                  </el-button>
                  <el-button
                    size="small"
                    :disabled="!!activeTask(item) || serviceStatus(item)?.busy || !serviceActionAllowed(serviceStatus(item), 'restart')"
                    @click="handleServiceAction(item, 'restart')"
                  >
                    {{ t('software.actionLabels.restart', 'Restart') }}
                  </el-button>
                  <el-button
                    v-if="serviceActionAllowed(serviceStatus(item), 'reload')"
                    size="small"
                    :disabled="
                      serviceStatus(item)?.state !== 'running' ||
                      !!activeTask(item) ||
                      serviceStatus(item)?.busy
                    "
                    @click="handleServiceAction(item, 'reload')"
                  >
                    {{ t('software.reload', 'Reload') }}
                  </el-button>
                </template>
              </div>
            </div>
            <div v-else class="divider" />

            <div class="below">
              <div class="version-info">
                <template v-if="webVersions(item)">
                  {{ webVersions(item)?.runtime ? t('software.detectedWebVersion', undefined, { version: webVersions(item)?.runtime }) : t('software.externalVersionUnknown') }}
                  <span v-if="webVersions(item)?.recorded"> · {{ t('software.recordedWebVersion', undefined, { version: webVersions(item)?.recorded }) }}</span>
                </template>
                <template v-else-if="item.hostInstallation?.source === 'external' || isExternalService(item)">
                  {{ serviceStatus(item)?.runtimeVersion || item.runtimeVersion || t('software.externalVersionUnknown', '运行版本未确认') }}
                </template>
                <template v-else-if="hasUnverifiedInstallResidue(item)">{{ t('software.installResidueUnverified', 'Host resources need ownership verification') }}</template>
                <template v-else-if="!isInstalled(item)">{{ t('software.notInstalled', 'Not installed') }}</template>
                <template v-else>
                  {{ t('software.installedVersion', 'Installed version: {version}', { version: serviceStatus(item) ? (serviceStatus(item)?.runtimeVersion || t('software.externalVersionUnknown', '运行版本未确认')) : (item.runtimeVersion || item.install_version || t('software.externalVersionUnknown', '运行版本未确认')) }) }}
                </template>
                <template v-if="item.hostInstallation?.source !== 'external' && !isExternalService(item) && !hasUnverifiedInstallResidue(item) && isInstalled(item)">
                  <span v-if="item.port !== undefined && item.port !== null && item.port !== ''">
                    · {{ t('software.servicePort', 'Service port: {port}', { port: item.port }) }}
                  </span>
                  <span v-if="hasUpgrade(item)"> · {{ upgradeSummary(item) }}</span>
                </template>
              </div>
              <div class="software-card-actions">
                <button
                  v-if="activeTask(item) && canReadSoftwareTask"
                  type="button"
                  class="btn task"
                  @click="showTask(activeTask(item)!.id)"
                >
                  {{ t('software.viewProgress', 'View progress') }}
                </button>
                <template v-else-if="!activeTask(item) && (item.hostInstallation?.source === 'external' || isExternalService(item))">
                  <el-button v-if="item.hostInstallation?.source === 'external' && canReadContainers" link type="primary" @click="System.router.push('/container')">
                    {{ t('software.manageExternalDocker', '容器管理') }}
                  </el-button>
                </template>
                <template v-else-if="!activeTask(item) && isInstalled(item)">
                  <el-button v-if="item.key === 'phpmyadmin' && canAccessPhpMyAdmin" type="primary" link @click="openPhpMyAdmin()">{{ $t('database.phpMyAdmin.open') }}</el-button>
                  <button v-if="item.key === 'php' && !isScriptAdopted(item) && canInstallSoftware" type="button" class="btn" :disabled="item.installable === false || submitting" @click="openInstallForm(item); installForm.value['parallel-runtime'] = 'true'">{{ t('software.installParallelPhp') }}</button>
                  <template v-if="item.key === 'php' && isScriptAdopted(item)">
                    <button v-if="item.phpParallelInstall?.versions?.length && canInstallSoftware" type="button" class="btn" :disabled="submitting" @click="openAdoptedPHPInstall(item)">{{ t('software.installParallelPhp') }}</button>
                    <button v-if="canMigratePHPWebsites" type="button" class="btn" :disabled="checkingPHPMigration" @click="openPHPWebsiteMigration">{{ t('software.phpMigrateWebsites') }}</button>
                  </template>
                  <button
                    v-if="canMigrateWebServer(item)"
                    type="button"
                    class="btn upgrade"
                    :disabled="submitting"
                    @click="handleWebServerMigration(item)"
                  >
                    {{ item.component === 'tengine' ? t('software.tengineMigration') : t('software.nginxMigration') }}
                  </button>
                  <button
                    v-if="isScriptAdopted(item) && item.component === 'redis' && canUpdateSoftware"
                    type="button"
                    class="btn upgrade"
                    :disabled="submitting"
                    @click="handleRedisMigration(item)"
                  >
                    {{ t('software.redisMigration') }}
                  </button>
                  <button
                    v-if="!isScriptAdopted(item) && hasUpgrade(item) && canUpdateSoftware"
                    type="button"
                    class="btn upgrade"
                    :disabled="submitting || item.upgradeAvailability?.allowed === false || getInstallVersions(item).length === 0"
                    :title="unavailableActionReason(item)"
                    @click="handleUpgrade(item)"
                  >
                    {{ item.upgradeAvailability?.allowed === false ? t('software.upgradeUnavailable', 'Upgrade unavailable') : componentPackageUpdate(item) ? t('software.updateComponentPackage', 'Update component') : t('software.upgrade', 'Upgrade') }}
                  </button>
                  <button
                    v-if="canUninstallSoftware"
                    type="button"
                    class="btn uninstall"
                    :disabled="submitting"
                    @click="handleUninstall(item)"
                  >
                    {{ isScriptAdopted(item) ? t('software.uninstallAdoptedPreserve') : t('software.uninstall', 'Uninstall') }}
                  </button>
                </template>
                <template v-else-if="!activeTask(item) && !isInstalled(item)">
                  <button
                    v-if="canInstallSoftware"
                    type="button"
                    class="btn"
                    :disabled="item.installable === false || item.installAvailability?.allowed === false"
                    :title="unavailableActionReason(item)"
                    :class="{ disabled: item.installable === false }"
                    @click="handleInstallClick(item)"
                  >
                    {{ item.installable === false ? t('software.disabled', 'Disabled') : t('software.install', 'Install') }}
                  </button>
                </template>
              </div>
            </div>
          </div>
        </div>
      </template>
      <div v-else class="no-data">
        <img src="/static/images/empty.webp" alt="" />
        <strong>{{ t('software.noApps', 'No apps') }}</strong>
        <small v-if="props.hasFilters">{{ t('software.emptySearchHint', 'Try another keyword or clear the current filters.') }}</small>
        <el-button v-if="props.hasFilters" @click="emit('clearFilters')">{{ t('software.clearFilters', 'Clear filters') }}</el-button>
        <el-button v-else @click="emit('refresh')">{{ t('common.refresh', 'Refresh') }}</el-button>
      </div>
    </div>

    <custom-drawer
      :visible="drawer.show"
      :title="drawer.title"
      :on-close="drawer.onClose"
      :on-confirm="drawer.onConfirm"
      :loading="submitting"
      :confirm-disabled="submitting || (adviceEnabled && adviceBlocked)"
      :close-disabled="submitting"
      :close-on-click-modal="!submitting"
      :close-on-press-escape="!submitting"
      :size="drawer.size"
      body-mode="compact"
    >
      <div class="software-install-panel">
        <el-alert v-if="installError" :title="installError" type="error" :closable="false" show-icon role="alert" />
        <InstallResourceAdvice v-if="drawer.show && adviceEnabled" :key="String(installForm.value.key)"
          :software="String(installForm.value.key)" :version="String(installForm.value[adviceVersionField] || '')"
          :install-dir="String(installForm.value['install-dir'] || installForm.value.INSTALL_DIR || '')"
          :data-dir="String(installForm.value['data-dir'] || installForm.value.DATA_DIR || '')"
          @selection="applyAdviceVersion" @state="applyAdviceValues" />
        <el-alert
          v-if="showPackageUpdateHint"
          type="warning"
          :closable="false"
          show-icon
          :title="t('software.componentPackageUpdateHint', 'The software version is unchanged. The component package contains installation and maintenance scripts. Updating reruns the component upgrade process and may replace program files, apply configuration, or restart services. Review the operation preview before continuing.')"
        />
        <custom-form
          class="software-install-form"
          :data="installForm"
          :on-init="(el) => (formRef = el)"
        >
          <template #software-version="{ row }">
            <div class="software-version-control">
              <el-select
                v-model="installForm.value[row.prop]"
                :placeholder="row.placeholder"
                :disabled="installVersions.length === 0"
                style="width: 100%"
                @change="row.change"
              >
                <el-option
                  v-for="version in installVersions"
                  :key="version"
                  :label="installVersionLabel(version)"
                  :value="version"
                />
              </el-select>
            </div>
          </template>
        </custom-form>
      </div>
    </custom-drawer>

    <install-task-drawer
      v-model="taskDrawer.show"
      :task-id="taskDrawer.taskId"
      :can-cancel="canCancelSoftwareTask"
      :can-retry="canRetrySoftwareTask"
      :can-log="canReadSoftwareTaskLog"
      @retry="retryTask"
    />
    <service-config-drawer
      v-model="configDrawer.show"
      :component="configDrawer.component"
      :can-read="canReadSoftwareServiceConfig"
      :can-write="canWriteSoftwareServiceConfig"
      :can-control="canManageSoftwareService"
      :can-upgrade="canUpdateSoftware"
      :can-uninstall="canUninstallSoftware"
      @php-maintenance="handlePHPMaintenance"
      @task-created="handleConfigurationTaskCreated"
    />
    <panel-password-prompt ref="passwordPrompt" />
  </div>
</template>

<style scoped lang="less">
.section-header,
.below,
.sundry,
.task-center-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.section-header {
  min-height: 34px;
}

.title {
  color: var(--text-primary);
  font-size: 17px;
  font-weight: 650;
}

.task-badge {
  margin-left: 8px;
}

.task-center-list {
  display: flex;
  flex-direction: column;
  max-height: min(520px, calc(100vh - 120px));
  overflow: visible;
}

.task-center-scroll {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
  max-height: min(450px, calc(100vh - 190px));
  padding: 8px 4px 12px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;

  &::-webkit-scrollbar {
    width: 8px;
  }

  &::-webkit-scrollbar-thumb {
    border-radius: 999px;
    background: rgba(148, 163, 184, 0.45);
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }
}

.task-stats {
  display: flex;
  flex: 0 0 auto;
  padding: 6px 10px 10px;
  align-items: center;
  justify-content: space-between;
  color: var(--font-color-gray-light);
  font-size: 12px;
  border-bottom: 1px solid rgba(128, 128, 128, 0.18);

  strong {
    color: var(--el-color-success);
  }
}

.task-center-item {
  width: 100%;
  min-height: 60px;
  padding: 10px;
  color: var(--font-color-black);
  text-align: left;
  border: 0;
  border-radius: 9px;
  background: transparent;
  cursor: pointer;

  &:hover {
    background: rgba(var(--category-item-bg-color), 0.8);
  }

  span:first-child {
    display: flex;
    min-width: 0;
    flex-direction: column;
  }

  small {
    max-width: 250px;
    margin-top: 4px;
    overflow: hidden;
    color: var(--font-color-gray-light);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  strong,
  small,
  span:last-child {
    color: inherit;
  }
}

:global(.software-task-popover.el-popper) {
  max-height: calc(100vh - 96px);
  overflow: hidden;
}

:global(html.dark .software-task-popover.el-popper) {
  border: 1px solid var(--border-default);
  background:
    linear-gradient(180deg, rgba(18, 27, 41, 0.98), rgba(12, 19, 31, 0.98));
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.03),
    0 18px 40px rgba(0, 0, 0, 0.32);
}

:global(html.dark .software-task-popover.el-popper .el-popper__arrow::before) {
  border-color: var(--border-default);
  background: #152033;
}

:global(html.dark .software-task-popover .task-stats) {
  color: #c7d2e1;
  border-bottom-color: rgba(148, 163, 184, 0.16);
}

:global(html.dark .software-task-popover .task-stats strong) {
  color: #86efac;
}

:global(html.dark .software-task-popover .task-center-scroll) {
  scrollbar-color: rgba(148, 163, 184, 0.36) transparent;
}

:global(html.dark .software-task-popover .task-center-item) {
  color: #e5edf8;
  border: 1px solid transparent;
  background:
    linear-gradient(180deg, rgba(19, 29, 45, 0.66), rgba(15, 23, 42, 0.66));
}

:global(html.dark .software-task-popover .task-center-item small) {
  color: #93a4ba;
}

:global(html.dark .software-task-popover .task-center-item span:last-child) {
  color: #cdd8e7;
  font-weight: 700;
}

:global(html.dark .software-task-popover .task-center-item:hover) {
  border-color: rgba(var(--primary-color), 0.24);
  background:
    linear-gradient(180deg, rgba(var(--primary-color), 0.14), rgba(30, 41, 59, 0.82));
}

.list {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  width: 100%;
  margin-top: 20px;
}

.item {
  width: auto;
  min-width: 0;
  min-height: 226px;
  margin: 0;
  overflow: hidden;
  border: 1px solid var(--border-subtle);
  border-radius: 14px;
  background: var(--surface-card);
  box-shadow: var(--shadow-xs);
  transition:
    transform 0.2s ease,
    border-color 0.2s ease,
    box-shadow 0.2s ease;

  &:hover {
    transform: translateY(-3px);
    border-color: rgba(var(--primary-color), 0.3);
    box-shadow: var(--shadow-sm);
  }

}

.item-inner {
  display: flex;
  height: 100%;
  padding: 22px;
  box-sizing: border-box;
  flex-direction: column;
}

.software-card-error {
  flex: none;
  margin-bottom: 12px;
}

.sundry {
  justify-content: flex-start;
  margin-bottom: 20px;
}

.icon {
  width: 64px;
  height: 64px;
  overflow: hidden;
  flex: 0 0 auto;
  border: 1px solid var(--border-subtle);
  border-radius: 13px;
  background: #fff;

  img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
}

.icon-fallback {
  display: flex;
  width: 100%;
  height: 100%;
  align-items: center;
  justify-content: center;
  color: rgb(var(--primary-color));
  background: rgba(var(--primary-color), 0.08);
  font-size: 24px;
  font-weight: 750;
}

.content {
  min-width: 0;
  margin-left: 16px;
}

.menuTitle {
  color: var(--text-primary);
  font-size: 17px;
  font-weight: 650;
}

.remark {
  display: inline-block;
  margin-top: 3px;
  color: rgb(var(--primary-color));
  font-size: 11px;
}

.security-warning {
  margin-top: 12px;
  overflow-wrap: anywhere;
}

.tip {
  width: 100%;
  margin-top: 14px;
  color: var(--font-color-gray-light);
  font-size: 12px;
  line-height: 1.5;
  display: -webkit-box;
  overflow: hidden;
  text-overflow: ellipsis;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

:global(.software-description-tooltip.el-popper) {
  max-width: min(420px, calc(100vw - 32px));
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.status {
  display: inline-block;
  margin-left: 8px;
  padding: 2px 8px;
  border: 1px solid;
  border-radius: 20px;
  font-size: 12px;

  &.error {
    color: rgb(var(--error-color));
    border-color: rgb(var(--error-color));
  }

  &.success {
    color: rgb(var(--success-color));
    border-color: rgb(var(--success-color));
  }

  &.installing {
    color: rgb(var(--primary-color));
    border-color: rgb(var(--primary-color));
    cursor: pointer;
  }
}

.divider {
  border-bottom: 1px solid var(--border-subtle);
}

.card-progress {
  height: 1px;
  margin: 0 0 5px;
}

.service-control {
  min-height: 66px;
  padding: 12px 0;
  border-top: 1px solid var(--border-subtle);
  border-bottom: 1px solid var(--border-subtle);
}

.service-overview,
.service-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.service-overview {
  small {
    margin-left: 8px;
    color: var(--font-color-gray-light);
  }
}

.service-actions {
  margin-top: 10px;
  justify-content: flex-start;
  flex-wrap: wrap;
  gap: 8px;
}

.below {
  align-items: flex-start;
  gap: 14px;
  margin-top: auto;
  padding-top: 20px;
  flex-wrap: wrap;
  color: var(--text-tertiary);
  font-size: 11px;
}

.version-info {
  min-width: 0;
  flex: 1;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.software-card-actions {
  display: flex;
  flex: 0 0 auto;
  min-width: 0;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

.btn {
  display: flex;
  min-width: 68px;
  height: 36px;
  padding: 0 14px;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  white-space: nowrap;
  color: var(--el-color-primary);
  border: 1px solid var(--el-color-primary);
  border-radius: 9px;
  background: transparent;
  cursor: pointer;

  &:hover {
    color: #fff;
    background: rgb(var(--primary-color));
    box-shadow: 0 5px 12px rgba(var(--primary-color), 0.16);
  }

  &:disabled,
  &.disabled {
    cursor: not-allowed;
    opacity: 0.58;
  }

  &.upgrade {
    color: #fff;
    border-color: var(--el-color-success);
    background: var(--el-color-success);
  }

  &.uninstall {
    color: var(--el-color-danger);
    border-color: color-mix(in srgb, var(--el-color-danger) 50%, var(--border-subtle));
    background: transparent;

    &:hover:not(:disabled) {
      color: #fff;
      border-color: var(--el-color-danger);
      background: var(--el-color-danger);
      box-shadow: 0 5px 12px color-mix(in srgb, var(--el-color-danger) 18%, transparent);
    }
  }

  &.task {
    color: #fff;
    background: rgb(var(--primary-color));
  }
}

.no-data {
  grid-column: 1 / -1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 8px 12px 16px;
  text-align: center;
  color: var(--font-color-gray-light);

  img {
    width: 76px;
    height: 52px;
    object-fit: contain;
  }

  strong {
    color: var(--text-primary);
    font-size: 15px;
    font-weight: 600;
  }

  small {
    font-size: 13px;
    line-height: 1.5;
  }

  .el-button {
    margin-top: 4px;
  }
}

.software-install-panel {
  :deep(.custom-form) {
    padding: 0;
  }

  :deep(.el-form-item) {
    display: grid;
    grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
    column-gap: 20px;
    align-items: start;
    min-width: 0;
    margin: 0;
    padding: 16px 0;
    border-bottom: 1px solid color-mix(in srgb, var(--border-subtle) 88%, transparent);
  }

  :deep(.el-form-item:last-child) {
    border-bottom: 0;
  }

  :deep(.el-form-item__label) {
    width: auto !important;
    max-width: 100%;
    min-width: 0;
    height: auto;
    margin: 0;
    padding: 0;
    color: var(--text-secondary) !important;
    font-size: 14px;
    font-weight: 650;
    line-height: 1.45;
    text-align: right;
    white-space: normal !important;
    overflow-wrap: anywhere;
    word-break: break-word;
    justify-content: flex-end;
  }

  :deep(.el-form-item__content) {
    display: block;
    width: 100%;
    min-width: 0;
    margin-left: 0 !important;
    line-height: normal;
  }

  :deep(.el-form-item__error) {
    position: static;
    overflow-wrap: anywhere;
  }

  :deep(.el-input__wrapper),
  :deep(.el-select__wrapper) {
    min-height: 48px;
    border-radius: 11px;
    box-shadow: 0 0 0 1px var(--border-default) inset;

    &:hover {
      box-shadow: 0 0 0 1px rgba(var(--primary-color), 0.46) inset;
    }
  }

  :deep(.custom-form-checkbox-item) {
    display: block;
    padding: 16px 0;
  }

  :deep(.el-checkbox) {
    max-width: 100%;
    align-items: flex-start;
    color: var(--text-secondary);
    line-height: 1.45;
    white-space: normal;
  }

  :deep(.el-checkbox__label) {
    min-width: 0;
    padding-left: 9px;
    color: inherit;
    white-space: normal;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
}

.software-version-control {
  width: 100%;
}

@media (max-width: 900px) {
  .section-header {
    gap: 12px;
    align-items: stretch;
    flex-direction: column;
  }

  .section-header :deep(.el-button) {
    width: 100%;
    justify-content: center;
  }

  .task-stats {
    gap: 6px;
    align-items: flex-start;
    flex-direction: column;
  }

  .task-center-item {
    gap: 10px;
    align-items: flex-start;
    flex-direction: column;

    small {
      max-width: 100%;
    }
  }

  .service-overview {
    gap: 10px;
    align-items: flex-start;
    flex-direction: column;
  }
}

@media (max-width: 640px) {
  .software-install-panel {
    :deep(.el-form-item) {
      grid-template-columns: 1fr;
      row-gap: 8px;
      padding: 13px 0;
    }

    :deep(.el-form-item__label) {
      text-align: left;
      font-size: 13px;
      justify-content: flex-start;
    }
  }
}

@media (max-width: 1200px) {
  .list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 680px) {
  .list {
    grid-template-columns: 1fr;
  }

  .item-inner {
    padding: 18px;
  }

  .sundry {
    align-items: flex-start;
  }

  .content {
    margin-left: 14px;
  }

  .menuTitle {
    font-size: 16px;
    line-height: 1.4;
  }

  .status {
    margin-top: 8px;
    margin-left: 0;
  }

  .below {
    align-items: stretch;
    flex-direction: column;
  }

  .version-info {
    overflow: visible;
    white-space: normal;
  }

  .software-card-actions {
    justify-content: flex-start;
  }
}

@media (max-width: 560px) {
  .item-inner button, .item-inner :deep(.el-button) { min-height: 44px !important; min-width: 44px; }
  .item {
    min-height: 0;
  }

  .item-inner {
    padding: 16px;
  }

  .sundry {
    gap: 12px;
    flex-direction: column;
  }

  .content {
    width: 100%;
    margin-left: 0;
  }

  .service-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .service-actions :deep(.el-button) {
    width: 100%;
    margin-left: 0;
  }

  .software-card-actions {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .btn {
    width: 100%;
    min-width: 0;
    padding: 0 10px;
  }

}

:global(.uninstall-data-policy-message-box) {
  width: 520px;
  max-width: calc(100vw - 32px);
}

:global(.uninstall-data-policy-message-box .el-message-box__btns) {
  display: grid;
  grid-template-columns: repeat(2, max-content);
  gap: 10px;
  justify-content: end;
}

:global(.uninstall-data-policy-message-box .el-message-box__btns .el-button) {
  margin-left: 0;
}

@media (max-width: 768px) {
  :global(.uninstall-data-policy-message-box .el-message-box__btns) {
    grid-template-columns: 1fr;
  }

  :global(.uninstall-data-policy-message-box .el-message-box__btns .el-button) {
    width: 100%;
    height: auto;
    min-height: 32px;
    white-space: normal;
  }
}
</style>
