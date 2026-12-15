import { h } from 'vue'
import { ElMessageBox } from 'element-plus'
import { Api } from '@/api/modules'
import OperationPreviewContent from '@/components/operation-preview-content.vue'
import i18n from '@/lang'

export interface OperationPreview {
  previewId: string
  operation: string
  summary?: string
  review: {
    required: boolean
    riskLevel: 'low' | 'medium' | 'high' | string
    reason?: string
  }
  target?: {
    component: string
    displayName?: string
    softwareVersion?: string
    componentPackageVersion?: string
    packageSHA256?: string
    system?: string
    architecture?: string
    action: string
  }
  packageChanges?: Array<{
    manager: string
    name: string
    action: string
  }>
  files?: Array<{
    path: string
    action: string
    role?: string
    changeSummary?: string
    diff?: string
  }>
  actions?: Array<{
    type: string
    name: string
    displayCommand?: string
    service?: string
    verb?: string
  }>
  prechecks?: Array<{
    code?: string
    name: string
    status: 'passed' | 'failed' | 'deferred' | string
    message?: string
  }>
  impact?: {
    writeFiles?: boolean
    modifyDatabase?: boolean
    restartService?: boolean
    reloadService?: boolean
    networkRisk?: boolean
  }
  rollback?: {
    supported: boolean
    strategy?: string
    summary?: string
    unrecoverable?: string[]
  }
  effectiveValues?: Array<{
    key: string
    value?: unknown
    sensitive?: boolean
    source?: string
  }>
  expiresAt?: string
  payload?: unknown
}

export const normalizeOperationPreview = (response: any): OperationPreview => {
  const payload = response?.data ?? response
  const preview = payload?.preview ?? payload
  const plan = preview?.plan ?? {}
  const review = preview?.review ?? {}
  const impact = preview?.impact ?? plan?.impact ?? {}
  const rollback = preview?.rollback ?? plan?.rollback
  const effectiveValues =
    preview?.effectiveValues ??
    preview?.effective_values ??
    plan?.effectiveValues ??
    plan?.effective_values ??
    []
  const target = preview?.target ?? plan?.target
  const packageChanges = preview?.packageChanges ?? preview?.package_changes ??
    plan?.packageChanges ?? plan?.package_changes ?? []

  return {
    ...preview,
    previewId: preview?.previewId ?? preview?.preview_id ?? preview?.id ?? '',
    operation: preview?.operation ?? '',
    summary: preview?.summary ?? plan?.summary ?? review?.summary,
    review: {
      ...review,
      required: Boolean(review?.required),
      riskLevel: review?.riskLevel ?? review?.risk_level ?? 'low',
      reason: review?.reason
    },
    target: target
      ? {
          ...target,
          componentPackageVersion: target?.componentPackageVersion ?? target?.component_package_version,
          packageSHA256: target?.packageSHA256 ?? target?.package_sha256,
          softwareVersion: target?.softwareVersion ?? target?.software_version
        }
      : undefined,
    packageChanges,
    files: preview?.files ?? plan?.files ?? [],
    actions: preview?.actions ?? plan?.actions ?? [],
    prechecks: preview?.prechecks ?? plan?.prechecks ?? [],
    impact: {
      ...impact,
      writeFiles: impact?.writeFiles ?? impact?.write_files,
      modifyDatabase: impact?.modifyDatabase ?? impact?.modify_database,
      restartService: impact?.restartService ?? impact?.restart_service,
      reloadService: impact?.reloadService ?? impact?.reload_service,
      networkRisk: impact?.networkRisk ?? impact?.network_risk
    },
    rollback: rollback
      ? {
          ...rollback,
          supported: Boolean(rollback?.supported),
          unrecoverable: rollback?.unrecoverable ?? rollback?.unrecoverable_changes
        }
      : undefined,
    effectiveValues: normalizeEffectiveValues(effectiveValues),
    expiresAt: preview?.expiresAt ?? preview?.expires_at
  }
}

const t = (key: string, fallback: string, params?: Record<string, any>) => {
  const value = (i18n.t as any)(key, params)
  return value && value !== key ? value : fallback
}

const normalizeEffectiveValues = (values: unknown) => {
  if (!Array.isArray(values)) return []
  return values.map((item) => {
    const raw = item && typeof item === 'object' ? item as Record<string, any> : {}
    const key = String(raw.key || '')
    const rootResetSwitch = /^reset-existing-root-password(?:-confirm)?$/i.test(key)
    const sensitive = raw.sensitive === true || (!rootResetSwitch && (
      raw.source === 'server_resolved' || /password|passwd|secret|token|credential|private.?key/i.test(key)
    ))
    if (sensitive) {
      return {
        key,
        sensitive: true,
        source: raw.source
      }
    }
    return {
      ...raw,
      key
    }
  })
}

const operationTitleKeys: Record<string, string> = {
  'website.create': 'common.operationPreview.operationTitles.websiteCreate',
  'website.update': 'common.operationPreview.operationTitles.websiteUpdate',
  'website.settings.update': 'common.operationPreview.operationTitles.websiteSettingsUpdate',
  'website.config.update': 'common.operationPreview.operationTitles.websiteConfigUpdate',
  'website.webserver.config.update': 'common.operationPreview.operationTitles.websiteWebServerConfigUpdate',
  'website.toggle': 'common.operationPreview.operationTitles.websiteToggle',
  'software.install': 'common.operationPreview.operationTitles.softwareInstall',
  'software.uninstall': 'common.operationPreview.operationTitles.softwareUninstall',
  'software.tengine_migrate': 'software.tengineMigration',
  'software.nginx_migrate': 'software.nginxMigration',
  'software.redis_migrate': 'software.redisMigration',
  'software.service_action': 'common.operationPreview.operationTitles.softwareServiceAction',
  'software.configure': 'common.operationPreview.operationTitles.softwareConfigure',
  'firewall.rule_change': 'common.operationPreview.operationTitles.firewallRuleChange',
  'firewall.port_forward': 'common.operationPreview.operationTitles.firewallPortForward',
  'firewall.toggle': 'common.operationPreview.operationTitles.firewallToggle',
  'fail2ban.policy_change': 'common.operationPreview.operationTitles.fail2banPolicyChange',
  'fail2ban.ban': 'common.operationPreview.operationTitles.fail2banBan',
  'fail2ban.unban': 'common.operationPreview.operationTitles.fail2banUnban',
  'panel.network': 'common.operationPreview.operationTitles.panelNetwork',
  'panel.port_update': 'common.operationPreview.operationTitles.panelPortUpdate'
}

const hasFailedPrecheck = (preview: OperationPreview) =>
  (preview.prechecks || []).some((item) => item.status === 'failed')

export const isOperationCancelled = (error: unknown) =>
  error === 'cancel' ||
  error === 'close' ||
  (typeof error === 'object' && error !== null && (error as any).operationCancelled === true)

const createOperationCancelledError = () => {
  const error = new Error('OPERATION_CANCELLED') as Error & { operationCancelled: true }
  error.operationCancelled = true
  return error
}

export const describeOperationError = (error: unknown) => {
  const data: any = (error as any)?.data
  const envelope: any = data?.error ?? data ?? {}
  const code = envelope.stableCode ?? envelope.code ?? (error as any)?.status
  const field = envelope.field
  const message = envelope.detail || envelope.message || (error as Error)?.message || t('common.operationPreview.executeFailed', 'The operation did not complete.')
  const suffix = [field, code ? `code ${code}` : ''].filter(Boolean).join(', ')
  return suffix ? `${message} (${suffix})` : message
}

const confirmOperationPreview = async (preview: OperationPreview, forceConfirm = false, previewTitle = '') => {
  if (!forceConfirm && !preview.review?.required) return
  try {
    await ElMessageBox.confirm(
      h(OperationPreviewContent, { preview }),
      previewTitle || (operationTitleKeys[preview.operation]
        ? t(operationTitleKeys[preview.operation], 'Operation preview')
        : t('common.operationPreview.title', 'Operation preview')),
      {
        confirmButtonText: hasFailedPrecheck(preview)
          ? t('common.operationPreview.precheckFailed', 'Precheck failed')
          : t('common.operationPreview.confirmExecute', 'Confirm execution'),
        cancelButtonText: t('common.cancel', 'Cancel'),
        showConfirmButton: !hasFailedPrecheck(preview),
        closeOnClickModal: false,
        closeOnPressEscape: true,
        customClass: 'operation-preview-message-box'
      }
    )
  } catch (error) {
    if (isOperationCancelled(error)) throw createOperationCancelledError()
    throw error
  }
}

export const createOperationPreview = async (operation: string, payload: unknown) => {
  const response = await Api.previewOperation({ operation, payload })
  return normalizeOperationPreview(response)
}

export const executeOperationPreview = async (
  preview: OperationPreview,
  options: { confirmPreview?: boolean; forceConfirm?: boolean; previewTitle?: string; isCurrent?: () => boolean } = {},
): Promise<any> => {
  if (options.isCurrent && !options.isCurrent()) throw createOperationCancelledError()
  if (options.confirmPreview !== false) {
    await confirmOperationPreview(preview, options.forceConfirm, options.previewTitle)
  }
  if (options.isCurrent && !options.isCurrent()) throw createOperationCancelledError()
  try {
    return await Api.executeOperation(preview.previewId)
  } catch (error) {
    if (isOperationCancelled(error)) throw error
    if (options.isCurrent && !options.isCurrent()) throw createOperationCancelledError()
    // Keep the confirmation result visible instead of letting the preview box
    // vanish with a silent 400. The server consumes the preview on execute, so
    // a retry rebuilds the preview from the original payload first.
    const retryable = preview.payload !== undefined
    const message = describeOperationError(error)
    let retry = false
    try {
      await ElMessageBox.confirm(
        message,
        t('common.operationPreview.executeFailedTitle', 'Execution failed'),
        {
          confirmButtonText: retryable
            ? t('common.operationPreview.retryExecution', 'Retry')
            : t('common.operationPreview.closeExecutionError', 'Close'),
          cancelButtonText: t('common.operationPreview.closeExecutionError', 'Close'),
          showCancelButton: retryable,
          type: 'error',
          customClass: 'operation-preview-message-box'
        }
      )
      retry = retryable
    } catch {
      retry = false
    }
    if (!retry) throw error
    if (options.isCurrent && !options.isCurrent()) throw createOperationCancelledError()
    const payload = preview.payload
    const next = await createOperationPreview(preview.operation, payload)
    next.payload = payload
    return executeOperationPreview(next, { ...options, confirmPreview: true, forceConfirm: true })
  }
}

export const submitOperation = async <T = any>(
  operation: string,
  payload: unknown,
  options: { confirmPreview?: boolean; forceConfirm?: boolean; previewTitle?: string; isCurrent?: () => boolean } = {},
) => {
  const preview = await createOperationPreview(operation, payload)
  preview.payload = payload
  return await executeOperationPreview(preview, options) as T
}
