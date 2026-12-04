const CHUNK_RELOAD_FLAG = '__oneinstack_chunk_reload__'
const CHUNK_RELOAD_TARGET = '__oneinstack_chunk_reload_target__'
const CHUNK_RELOAD_SOURCE = '__oneinstack_chunk_reload_source__'
const CHUNK_RELOAD_TIME = '__oneinstack_chunk_reload_time__'
const MAX_RECOVERY_AGE_MS = 30_000
const CHUNK_RELOAD_ATTEMPTS = '__oneinstack_chunk_reload_attempts__'
const NAVIGATION_STALL_TARGET = '__oneinstack_navigation_stall_target__'
const MAX_CHUNK_RELOAD_ATTEMPTS = 1

const normalizeTarget = (target?: string) => {
  const value = String(target || '').trim()
  return value.startsWith('/') && !value.startsWith('//') ? value : ''
}

export const isDynamicImportError = (reason: unknown) => {
  if (!reason) return false
  const message =
    reason instanceof Error
      ? reason.message
      : typeof reason === 'string'
        ? reason
        : typeof reason === 'object' && reason && 'message' in reason
          ? String((reason as { message?: unknown }).message || '')
          : ''

  const normalizedMessage = message.toLowerCase()
  return [
    'Failed to fetch dynamically imported module',
    'error loading dynamically imported module',
    'Importing a module script failed',
    'Failed to load module script',
    'ChunkLoadError',
    'Loading chunk',
    'Unable to preload CSS'
  ].some((text) => normalizedMessage.includes(text.toLowerCase())) || normalizedMessage === 'load failed'
}

export const canReloadForChunkFailure = (target?: string) => {
  try {
    const normalizedTarget = normalizeTarget(target || window.location.hash.slice(1) || '/')
    const previousTarget = sessionStorage.getItem(CHUNK_RELOAD_TARGET) || ''
    if (sessionStorage.getItem(CHUNK_RELOAD_FLAG)) return false
    return normalizedTarget !== previousTarget || Number(sessionStorage.getItem(CHUNK_RELOAD_ATTEMPTS) || 0) < MAX_CHUNK_RELOAD_ATTEMPTS
  } catch {
    return false
  }
}

export const reloadOnceForChunkFailure = (target?: string) => {
  if (!canReloadForChunkFailure(target)) return false
  const normalizedTarget = normalizeTarget(target || window.location.hash.slice(1) || '/')
  const previousTarget = sessionStorage.getItem(CHUNK_RELOAD_TARGET) || ''
  if (normalizedTarget && normalizedTarget !== previousTarget) {
    sessionStorage.setItem(CHUNK_RELOAD_TARGET, normalizedTarget)
    sessionStorage.removeItem(CHUNK_RELOAD_ATTEMPTS)
  }
  if (sessionStorage.getItem(CHUNK_RELOAD_FLAG)) return false

  const attempts = Number(sessionStorage.getItem(CHUNK_RELOAD_ATTEMPTS) || 0)
  if (attempts >= MAX_CHUNK_RELOAD_ATTEMPTS) return false

  sessionStorage.setItem(CHUNK_RELOAD_ATTEMPTS, String(attempts + 1))
  sessionStorage.setItem(CHUNK_RELOAD_SOURCE, normalizeTarget(window.location.hash.slice(1)) || '/')
  sessionStorage.setItem(CHUNK_RELOAD_TIME, String(Date.now()))
  sessionStorage.setItem(CHUNK_RELOAD_FLAG, '1')
  window.location.reload()
  return true
}

export const getPendingChunkReloadTarget = () => {
  const source = normalizeTarget(window.location.hash.slice(1)) || '/'
  const createdAt = Number(sessionStorage.getItem(CHUNK_RELOAD_TIME) || 0)
  if (sessionStorage.getItem(CHUNK_RELOAD_FLAG) !== '1' ||
      sessionStorage.getItem(CHUNK_RELOAD_SOURCE) !== source ||
      !Number.isFinite(createdAt) || createdAt <= 0 ||
      Date.now() - createdAt < 0 || Date.now() - createdAt > MAX_RECOVERY_AGE_MS) return ''
  return normalizeTarget(sessionStorage.getItem(CHUNK_RELOAD_TARGET) || '')
}

export const clearChunkReloadFlag = () => {
  sessionStorage.removeItem(CHUNK_RELOAD_FLAG)
}

export const clearChunkReloadRecovery = () => {
  sessionStorage.removeItem(CHUNK_RELOAD_FLAG)
  sessionStorage.removeItem(CHUNK_RELOAD_TARGET)
  sessionStorage.removeItem(CHUNK_RELOAD_SOURCE)
  sessionStorage.removeItem(CHUNK_RELOAD_TIME)
  sessionStorage.removeItem(CHUNK_RELOAD_ATTEMPTS)
}

const contentRetryKey = (target: string, content: string) =>
  `${CHUNK_RELOAD_ATTEMPTS}:content:${normalizeTarget(target)}:${content}`

export const canReloadChunkContent = (target: string, content: string) => {
  try {
    return !sessionStorage.getItem(CHUNK_RELOAD_FLAG) && Number(sessionStorage.getItem(contentRetryKey(target, content)) || 0) < MAX_CHUNK_RELOAD_ATTEMPTS
  } catch {
    return false
  }
}

export const reloadChunkContentOnce = (target: string, content: string) => {
  if (!canReloadChunkContent(target, content)) return false
  try {
    sessionStorage.setItem(contentRetryKey(target, content), '1')
    sessionStorage.setItem(CHUNK_RELOAD_TARGET, normalizeTarget(window.location.hash.slice(1)) || normalizeTarget(target))
    sessionStorage.setItem(CHUNK_RELOAD_SOURCE, normalizeTarget(window.location.hash.slice(1)) || '/')
    sessionStorage.setItem(CHUNK_RELOAD_TIME, String(Date.now()))
    sessionStorage.setItem(CHUNK_RELOAD_FLAG, '1')
    window.location.reload()
    return true
  } catch {
    return false
  }
}

export const clearChunkContentRecovery = (target: string, content: string) => {
  try {
    sessionStorage.removeItem(contentRetryKey(target, content))
  } catch {
    // Loading the content does not depend on browser storage availability.
  }
}

export const getPendingNavigationStallTarget = () =>
  normalizeTarget(sessionStorage.getItem(NAVIGATION_STALL_TARGET) || '')

export const reloadOnceForNavigationStall = (target?: string) => {
  const normalizedTarget = normalizeTarget(target)
  if (!normalizedTarget || getPendingNavigationStallTarget() === normalizedTarget) return false

  sessionStorage.setItem(NAVIGATION_STALL_TARGET, normalizedTarget)
  window.location.hash = normalizedTarget
  window.location.reload()
  return true
}

export const clearNavigationStallRecovery = () => {
  sessionStorage.removeItem(NAVIGATION_STALL_TARGET)
}
