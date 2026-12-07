<script setup lang="ts">
import { computed, reactive, toRaw } from 'vue'
import { Back, Connection, Delete, EditPen, Refresh } from '@element-plus/icons-vue'
import { HttpRequestError } from '@/api'
import { Api } from '@/api/modules'
import { ElMessage, ElMessageBox, FormInstance } from 'element-plus'
import { FormItem } from '@/components/custom-form.vue'
import System from '@/utils/System'
import i18n from '@/lang'
import { hasDatabaseButtonAccess } from './access'

const connectLocal = String(System.getRouterParams().local || '') === '1'
const requestedConnectionType = String(System.getRouterParams().type || 'mysql')
const connectionType = ['mysql', 'redis'].includes(requestedConnectionType)
  ? requestedConnectionType
  : 'mysql'
const t = (key: string, fallback: string, params?: Record<string, any>) => {
  const value = (i18n.t as any)(key, params)
  return value && value !== key ? value : fallback
}
const canReadRemote = computed(() => hasDatabaseButtonAccess('remote.read'))
const canCreateRemote = computed(() => hasDatabaseButtonAccess('remote.create'))
const canUpdateRemote = computed(() => hasDatabaseButtonAccess('remote.update'))
const canTestRemote = computed(() => hasDatabaseButtonAccess('remote.test'))
const canSyncRemote = computed(() => hasDatabaseButtonAccess('remote.sync'))
const canDeleteRemote = computed(() => hasDatabaseButtonAccess('remote.delete'))

const health = reactive<Record<number, { state: 'checking' | 'healthy' | 'failed'; message: string }>>({})
const probeSequence: Record<number, number> = {}
let listGeneration = 0
const probeConnection = async (row: any, announce = false) => {
  if (!canTestRemote.value) return
  const sequence = (probeSequence[row.id] || 0) + 1
  probeSequence[row.id] = sequence
  health[row.id] = { state: 'checking', message: '' }
  try {
    await Api.testDatabaseConn({ ...row, password: '' }, true)
    if (probeSequence[row.id] !== sequence) return
    health[row.id] = { state: 'healthy', message: '最近一次探测成功' }
    if (announce) ElMessage.success(t('database.remote.testSuccess', 'Connection test succeeded'))
  } catch (error: any) {
    if (probeSequence[row.id] !== sequence) return
    health[row.id] = { state: 'failed', message: error?.message || '连接不可用，请编辑地址、端口或凭据后重新测试' }
    if (announce) ElMessage.warning(health[row.id].message)
  }
}
const conf: Record<string, any> = reactive({
  themeColor: {
    light: ['#F7911C'],
    dark: ['#EAB170']
  },
  list: {
    loading: true,
    syncingId: 0,
    data: [],
    params: {
      type: connectionType
    },
    columns: computed(() => [
      { prop: 'addr', label: t('database.remote.databaseAddress', 'Database address') },
      { prop: 'port', label: t('database.remote.port', 'Port') },
      { prop: 'root', label: t('common.username', 'Username') },
      { prop: 'passwordConfigured', label: t('database.remote.passwordStatus', 'Password status') },
      { prop: 'remark', label: t('common.remark', 'Remark') },
      ...(canTestRemote.value ? [{ prop: 'health', label: '连接健康', width: 130 }] : []),
      { prop: 'action', label: t('common.action', 'Action'), width: 360, fixed: 'right' }
    ]),
    getData: async () => {
      if (!canReadRemote.value) {
        conf.list.data = []
        conf.list.loading = false
        return
      }
      conf.list.loading = true
      try {
        const { data } = await Api.getConnlist(conf.list.params)
        conf.list.data = data ?? []
        // Bound concurrency so unreachable remote endpoints do not flood probes.
        const rows = [...conf.list.data]
        const generation = ++listGeneration
        void Promise.all(Array.from({ length: Math.min(3, rows.length) }, async () => {
          let row
          while (generation === listGeneration && (row = rows.shift())) await probeConnection(row)
        }))
      } finally {
        conf.list.loading = false
      }
    },
    syncData: async (id: number) => {
      if (!canSyncRemote.value || conf.list.syncingId) return
      conf.list.syncingId = id
      try {
        await Api.syncDatabaseConn({ id })
        ElMessage.success(t('database.remote.syncSuccess', 'Sync succeeded'))
      } finally {
        conf.list.syncingId = 0
      }
    },
    testData: async (row: any) => {
      if (!canTestRemote.value) return
      await probeConnection(row, true)
    },
    deleteData: async (row: any) => {
      if (!canDeleteRemote.value) return
      try {
        await ElMessageBox.confirm(
          t('database.remote.removeConfirmMessage', 'Remove {address} from the panel? This only deletes the connection and synced records in the panel, not the remote database.', { address: `${row.addr}:${row.port}` }),
          t('database.remote.removeConnection', 'Remove database connection'),
          {
            type: 'warning',
            confirmButtonText: t('database.remote.confirmRemove', 'Confirm removal'),
            cancelButtonText: t('common.cancel', 'Cancel')
          }
        )
        await Api.deleteDatabaseConn({ id: row.id })
        ElMessage.success(t('database.remote.connectionRemoved', 'Database connection removed'))
        await conf.list.getData()
      } catch (error: any) {
        if (error === 'cancel' || error === 'close') return
        throw error
      }
    }
  },
  drawer: {
    show: false,
    title: '',
    type: 'add',
    loading: false,
    errorMessage: '',
    errorDetail: '',
    errorCode: '',
    open: (type: 'add' | 'edit', row?: any) => {
      if (type === 'add' ? !canCreateRemote.value : !canUpdateRemote.value) return
      conf.drawer.title = t('database.remote.addRemoteDatabase', 'Add remote database')
      conf.drawer.errorMessage = ''
      conf.drawer.errorDetail = ''
      conf.drawer.errorCode = ''
      conf.form.errors.addr = ''
      conf.form.errors.port = ''
      conf.form.errors.root = ''
      conf.form.errors.password = ''
      if (type === 'edit') {
        conf.drawer.title = t('database.remote.editRemoteDatabase', 'Edit remote database')
        const cloneRow = structuredClone(toRaw(row))
        cloneRow.password = ''
        conf.form.data.value = cloneRow
      } else {
        conf.form.data.value = {
          type: connectionType,
          addr: connectLocal ? '127.0.0.1' : '',
          root: connectionType === 'mysql' ? 'root' : 'default',
          port: connectionType === 'mysql' ? '3306' : '6379'
        }
      }
      conf.drawer.type = type
      conf.drawer.show = true
    },
    onClose: () => {
      conf.drawer.errorMessage = ''
      conf.drawer.errorDetail = ''
      conf.drawer.errorCode = ''
      conf.form.errors.addr = ''
      conf.form.errors.port = ''
      conf.form.errors.root = ''
      conf.form.errors.password = ''
      conf.form.instance?.clearValidate()
      conf.form.instance?.resetFields()
      conf.drawer.show = false
    },
    onConfirm: () => {
      if (conf.drawer.type === 'add' ? !canCreateRemote.value : !canUpdateRemote.value) return
      conf.form.instance?.validate(async (valid: boolean) => {
        if (!valid) return
        conf.drawer.errorMessage = ''
        conf.drawer.errorDetail = ''
        conf.drawer.errorCode = ''
        conf.form.errors.addr = ''
        conf.form.errors.port = ''
        conf.form.errors.root = ''
        conf.form.errors.password = ''
        conf.drawer.loading = true
        try {
          const api = conf.drawer.type === 'add' ? Api.addDatabaseConn : Api.updateDatabaseConn
          await api(conf.form.data.value)
          conf.form.data.value.password = ''
          ElMessage.success(conf.drawer.type === 'add' ? t('database.remote.addSuccess', 'Connection tested and added') : t('database.remote.saveSuccess', 'Connection tested and saved'))
          await conf.list.getData()
          conf.drawer.show = false
        } catch (error: any) {
          const payload = error instanceof HttpRequestError && error.data && typeof error.data === 'object'
            ? error.data as any
            : null
          conf.drawer.errorMessage = error instanceof HttpRequestError
            ? error.message || t('database.remote.submitFailed', 'Failed to save the remote database connection')
            : t('database.remote.submitFailed', 'Failed to save the remote database connection')
          conf.drawer.errorDetail = payload?.error?.detail || ''
          conf.drawer.errorCode = String(payload?.error?.code ?? payload?.code ?? error?.code ?? '')
          const primaryField = payload?.error?.field || payload?.errors?.[0]?.field
          const message = payload?.error?.message || payload?.message || conf.drawer.errorMessage
          if (primaryField && conf.form.errors[primaryField] !== undefined) {
            conf.form.errors[primaryField] = message
          } else if (String(payload?.code ?? error?.code ?? '') === '4003') {
            conf.form.errors.addr = message
          }
        } finally {
          conf.drawer.loading = false
        }
      })
    }
  },
  form: {
    instance: null as FormInstance | null,
    errors: {
      addr: '',
      port: '',
      root: '',
      password: ''
    },
    data: {
      value: {
        type: connectionType,
        port: connectionType === 'mysql' ? '3306' : '6379'
      } as any,
      items: computed<FormItem[]>((): FormItem[] => {
        switch (conf.list.params.type) {
          case 'mysql':
          case 'redis':
            return [
              {
                label: t('database.remote.databaseAddress', 'Database address'),
                prop: 'addr',
                type: 'input',
                error: conf.form.errors.addr,
                rules: [{ required: true, message: t('database.remote.inputDatabaseAddress', 'Enter database address'), trigger: 'blur' }]
              },
              {
                label: t('database.remote.port', 'Port'),
                prop: 'port',
                type: 'input',
                error: conf.form.errors.port,
                rules: [{ required: true, message: t('database.remote.inputPort', 'Enter port'), trigger: 'blur' }]
              },
              {
                label: t('common.username', 'Username'),
                prop: 'root',
                type: 'input',
                error: conf.form.errors.root,
                rules: [{ required: true, message: t('database.remote.inputUsername', 'Enter username'), trigger: 'blur' }]
              },
              {
                label: t('common.password', 'Password'),
                prop: 'password',
                type: 'password',
                error: conf.form.errors.password,
                placeholder: conf.drawer.type === 'edit' ? t('database.remote.keepPasswordPlaceholder', 'Leave blank to keep existing password') : '',
                rules: [{
                  required: conf.list.params.type === 'mysql' && conf.drawer.type === 'add',
                  message: t('database.remote.inputPassword', 'Enter password'),
                  trigger: 'blur'
                }]
              },
              {
                label: t('common.remark', 'Remark'),
                prop: 'remark',
                type: 'textarea'
              }
            ]
          default:
            return []
        }
      })
    }
  }
})

conf.list.getData()
if (connectLocal && canCreateRemote.value) conf.drawer.open('add')
</script>

<template>
  <div class="database-container">
    <div class="container">
      <div class="tool-bar">
        <div class="btn-group">
          <el-button v-if="canCreateRemote" type="primary" @click="conf.drawer.open('add')">{{ t('database.remote.addRemoteDatabase', '添加远程数据库') }}</el-button>
        </div>
      </div>
      <div class="box2">
        <div class="drawerHeader">
          <div class="back" @click="System.router.back()">
            <el-icon><Back /></el-icon>
            <span>{{ t('common.back', '返回') }}</span>
          </div>
          <span class="title">{{ t('database.remote.remoteDatabase', '远程数据库') }}</span>
        </div>
        <custom-table :loading="conf.list.loading" :data="conf.list.data" :columns="conf.list.columns">
          <template #empty>
            <div style="margin-top: 40px">
              <span v-if="canCreateRemote">
                {{ t('database.remote.emptyPrefix', '暂无远程数据库连接，您可以') }}
                <a
                  class="cursor-pointer"
                  style="color: var(--el-color-primary); text-decoration: underline"
                  v-if="canCreateRemote"
                  @click="conf.drawer.open('add')"
                >
                  {{ t('database.remote.emptyAction', '添加远程数据库') }}
                </a>
              </span>
              <span v-else>{{ t('database.remote.emptyNoPermission', '暂无可显示的远程数据库连接') }}</span>
            </div>
          </template>
          <template #health="{ row }">
            <el-tooltip :content="health[row.id]?.message || '等待检测；状态来自实际连接探测'">
              <el-tag :type="health[row.id]?.state === 'healthy' ? 'success' : health[row.id]?.state === 'failed' ? 'danger' : 'info'">{{ health[row.id]?.state === 'healthy' ? '可用' : health[row.id]?.state === 'failed' ? '异常，请编辑' : '检测中' }}</el-tag>
            </el-tooltip>
          </template>
          <template #passwordConfigured="{ row }">
            <el-tag :type="row.passwordConfigured ? 'success' : 'info'">
              {{ row.passwordConfigured ? t('database.remote.passwordConfigured', '已配置') : t('database.notConfigured', '未配置') }}
            </el-tag>
          </template>
          <template #action="{ row }">
            <div class="table-row-actions">
              <el-button v-if="canUpdateRemote" type="primary" link :icon="EditPen" @click="conf.drawer.open('edit', row)">{{ t('common.edit', '编辑') }}</el-button>
              <el-button v-if="canTestRemote" type="primary" link :icon="Connection" @click="conf.list.testData(row)">{{ t('database.remote.test', '测试') }}</el-button>
              <el-button v-if="canSyncRemote" type="primary" link :icon="Refresh" :loading="conf.list.syncingId === row.id" :disabled="Boolean(conf.list.syncingId)" @click="conf.list.syncData(row.id)">{{ t('common.sync', '同步') }}</el-button>
              <el-button v-if="canDeleteRemote" type="danger" link :icon="Delete" @click="conf.list.deleteData(row)">{{ t('common.remove', '移除') }}</el-button>
            </div>
          </template>
        </custom-table>
      </div>
    </div>

    <custom-drawer
      :visible="conf.drawer.show"
      :title="conf.drawer.title"
      :loading="conf.drawer.loading"
      :on-close="conf.drawer.onClose"
      :on-confirm="conf.drawer.onConfirm"
    >
      <template v-if="conf.drawer.type === 'add' || conf.drawer.type === 'edit'">
        <el-alert
          v-if="conf.drawer.errorMessage"
          class="drawer-error-alert"
          :title="conf.drawer.errorMessage"
          type="error"
          show-icon
          :closable="false"
        >
          <template v-if="conf.drawer.errorCode || conf.drawer.errorDetail" #default>
            <div class="drawer-error-alert__detail">
              <div v-if="conf.drawer.errorCode">
                {{ t('database.remote.errorCodeLabel', '错误码') }}: {{ conf.drawer.errorCode }}
              </div>
              <div v-if="conf.drawer.errorDetail">
                {{ conf.drawer.errorDetail }}
              </div>
            </div>
          </template>
        </el-alert>
        <custom-form :data="conf.form.data" :on-init="(el) => (conf.form.instance = el)"></custom-form>
      </template>
    </custom-drawer>
  </div>
</template>

<style scoped lang="less">
.drawer-error-alert {
  margin-bottom: 16px;
}

.drawer-error-alert__detail {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.5;
}

.drawerHeader {
  padding: 20px 0;
  display: flex;
  flex-direction: row;
  align-items: center;

  .back {
    margin-right: 20px;
    display: flex;
    align-items: center;
    color: var(--font-color-gray);
    cursor: pointer;
    border-right: 0.4px solid var(--font-color-gray);
    padding-right: 10px;

    span {
      margin-left: 5px;
    }
  }

  .title {
    font-size: 16px;
    font-weight: 600;
    color: var(--font-color-black);
  }
}
</style>
