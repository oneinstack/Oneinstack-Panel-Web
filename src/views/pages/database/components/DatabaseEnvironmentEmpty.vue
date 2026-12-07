<script setup lang="ts">
import { Connection, Download, WarningFilled } from '@element-plus/icons-vue'
import System from '@/utils/System'
import { computed, ref } from 'vue'
import i18n from '@/lang'
import { Api } from '@/api/modules'
import { useConfigStore } from '@/stores/modules/config'
import { ElMessage, ElMessageBox } from 'element-plus'

const props = defineProps<{
  type: 'mysql' | 'redis'
  installed: boolean
  reason?: string
  canRemoteCreate?: boolean
}>()
const emit = defineEmits<{ repaired: [] }>()
const config = useConfigStore()
const rebuilding = ref(false)
const canRebuildLocal = computed(() => props.installed && props.canRemoteCreate !== false && config.userInfo?.user?.isSuperAdmin)

const displayName = computed(() => (props.type === 'mysql' ? 'MySQL' : 'Redis'))
const t = (key: string, fallback: string, params?: Record<string, any>) => {
  const value = (i18n.t as any)(key, params)
  return value && value !== key ? value : fallback
}
const title = computed(() =>
  props.installed
    ? t('database.environment.connectionMissingTitle', '未检测到可用的 {name} 连接', { name: displayName.value })
    : t('database.environment.notInstalledTitle', '当前未安装 {name} 环境，也没有远程数据库', { name: displayName.value })
)
const description = computed(() =>
  props.reason || (props.installed
    ? t('database.environment.connectionMissingDescription', '本机服务已安装，但连接尚未就绪。可以添加当前或远程服务器连接。')
    : t('database.environment.notInstalledDescription', '安装本机 {name}，或连接一台已有的远程服务器后即可开始管理。', { name: displayName.value }))
)

const openRemote = () => System.router.push(`/database/remote?type=${props.type}${props.installed ? '&local=1' : ''}`)
const openSoftware = () => System.router.push(`/software?component=${props.type}`)
const rebuildLocal = async () => {
  if (rebuilding.value || !canRebuildLocal.value) return
  try {
    await ElMessageBox.confirm(
      t('database.environment.rebuildLocalConfirm', '将使用面板已保存的凭据；MySQL 还可读取本机 root 专用客户端配置中的已有凭据，仅在本机验证并加密保存连接。不会重置数据库密码或返回密码明文。'),
      t('database.environment.rebuildLocal', '重建本机连接'),
      { type: 'warning' }
    )
  } catch { return }
  rebuilding.value = true
  try {
    await Api.rebuildLocalDatabaseConnection(props.type)
    ElMessage.success(t('database.environment.rebuildLocalSuccess', '本机连接已就绪'))
    emit('repaired')
  } finally { rebuilding.value = false }
}
</script>

<template>
  <div class="environment-empty">
    <div class="environment-icon">
      <el-icon><WarningFilled /></el-icon>
    </div>
    <div class="environment-copy">
      <strong>{{ title }}</strong>
      <span>{{ description }}</span>
    </div>
    <div class="environment-actions">
      <el-button v-if="canRebuildLocal" type="primary" :loading="rebuilding" @click="rebuildLocal">{{ t('database.environment.rebuildLocal', '重建本机连接') }}</el-button>
      <el-button v-if="canRemoteCreate !== false" :icon="Connection" @click="openRemote">{{ installed ? t('database.environment.connectLocalDatabase', '连接本机数据库') : t('database.environment.addRemoteDatabase', '添加远程数据库') }}</el-button>
      <el-button type="primary" :icon="Download" @click="openSoftware">
        {{ installed ? t('database.environment.viewSoftware', '查看 {name}', { name: displayName }) : t('database.environment.installSoftware', '安装 {name}', { name: displayName }) }}
      </el-button>
    </div>
  </div>
</template>

<style scoped lang="less">
.environment-empty {
  width: min(760px, calc(100% - 48px));
  min-height: 108px;
  margin: 52px auto;
  padding: 22px 24px;
  display: grid;
  grid-template-columns: 46px minmax(220px, 1fr) auto;
  align-items: center;
  gap: 16px;
  border: 1px solid color-mix(in srgb, var(--el-color-warning) 30%, var(--border-subtle));
  border-radius: 14px;
  background: color-mix(in srgb, var(--el-color-warning) 5%, var(--surface-card));
  box-shadow: var(--shadow-xs);
}

.environment-icon {
  width: 46px;
  height: 46px;
  display: grid;
  place-items: center;
  border-radius: 12px;
  color: var(--el-color-warning);
  background: color-mix(in srgb, var(--el-color-warning) 12%, var(--surface-card));

  .el-icon {
    font-size: 23px;
  }
}

.environment-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 7px;
  text-align: left;

  strong {
    color: var(--text-primary);
    font-size: 15px;
    font-weight: 650;
  }

  span {
    color: var(--text-tertiary);
    font-size: 13px;
    line-height: 1.55;
  }
}

.environment-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

@media (max-width: 860px) {
  .environment-empty {
    grid-template-columns: 44px minmax(0, 1fr);
  }

  .environment-actions {
    grid-column: 1 / -1;
    justify-content: flex-end;
  }
}
</style>
