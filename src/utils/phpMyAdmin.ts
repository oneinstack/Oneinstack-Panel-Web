import { ElMessage } from 'element-plus'
import { Api } from '@/api/modules'
import i18n from '@/lang'

// Both entry points use the server's native HTTP verification before opening.
export const openPhpMyAdmin = async (database?: string): Promise<boolean> => {
  const opened = window.open('about:blank', '_blank')
  if (opened) opened.opener = null
  try {
    const { data: entry } = await Api.getPhpMyAdminEntry()
    const port = Number(entry?.port)
    if (!['http', 'https'].includes(entry?.scheme) || !Number.isInteger(port) || port < 1 || port > 65535 || entry?.path !== '/phpMyAdmin/index.php') {
      throw new Error('Invalid phpMyAdmin entry')
    }
    const target = new URL(window.location.href)
    target.protocol = `${entry.scheme}:`
    target.port = String(port)
    target.pathname = entry.path
    target.search = ''
    target.hash = ''
    if (database) target.searchParams.set('db', database)
    if (!opened) {
      ElMessage.warning(i18n.t('database.phpMyAdmin.popupBlocked'))
      return false
    }
    opened.location.replace(target.toString())
    return true
  } catch {
    opened?.close()
    ElMessage.warning(i18n.t('database.phpMyAdmin.entryUnavailable'))
    return false
  }
}
