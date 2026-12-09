<script setup lang="ts">
import { Search, Refresh, View } from '@element-plus/icons-vue'
import type { ColumnItem } from '@/components/custom-table.vue'
import type { SystemProcessItem } from '@/api/modules'
import type { TagProps } from 'element-plus'

interface OptionItem {
  label: string
  value: string
}

interface ProcessFilters {
  keyword: string
  sort: string
  order: string
  page: number
  pageSize: number
}

interface Props {
  canControl: boolean
  controlReason: string
  actionLoading: boolean
  task: any
  onTerminate: (row: SystemProcessItem, tree?: boolean, force?: boolean) => void
  processError: string
  processLoading: boolean
  processFilters: ProcessFilters
  processSortOptions: OptionItem[]
  orderOptions: OptionItem[]
  processColumns: ColumnItem<SystemProcessItem>[]
  processes: SystemProcessItem[]
  processTotal: number
  onQuery: () => void
  onReset: () => void
  onRefresh: () => void
  onOpenDetail: (row: SystemProcessItem) => void
  onPageChange: () => void
  onPageSizeChange: () => void
  processStatusLabel: (status?: string) => string
  processStatusType: (status?: string) => TagProps['type']
  formatPercent: (value?: number, digits?: number) => string
  formatDateTime: (value?: number | string) => string
  formatBytes: (value?: number) => string
}

defineProps<Props>()
</script>

<template>
  <section class="system-card">
    <div class="section-heading">
      <div>
        <h2>{{ $t('systemManagement.processManagement') }}</h2>
        <p>{{ $t('systemManagement.processDescription') }}</p>
      </div>
      <el-button :icon="Refresh" @click="onRefresh">{{ $t('systemManagement.refreshProcesses') }}</el-button>
    </div>

    <el-alert v-if="processError" type="error" :closable="false" show-icon>
      <template #title>{{ processError }}</template>
    </el-alert>

    <el-alert v-if="controlReason" type="warning" :closable="false" :title="controlReason" />
    <el-alert v-if="task" :title="`任务 #${task.id}：${task.status}`" :description="task.output" :type="task.status === 'success' ? 'success' : task.status === 'failed' ? 'warning' : 'info'" :closable="true" />
    <el-alert type="info" :closable="false" title="结束操作需核对启动时间并预览确认。关键系统与受管服务进程受保护；服务重启、重载请使用软件管理中的服务控制。旧内核缺少 pidfd 时会明确拒绝操作。" />
    <div class="process-toolbar">
      <el-input
        v-model="processFilters.keyword"
        :placeholder="$t('systemManagement.processNamePlaceholder')"
        clearable
        @keyup.enter="onQuery"
      >
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>
      <el-select v-model="processFilters.sort" :placeholder="$t('systemManagement.sortFieldPlaceholder')">
        <el-option v-for="item in processSortOptions" :key="item.value" :label="item.label" :value="item.value" />
      </el-select>
      <el-select v-model="processFilters.order" :placeholder="$t('systemManagement.sortOrderPlaceholder')">
        <el-option v-for="item in orderOptions" :key="item.value" :label="item.label" :value="item.value" />
      </el-select>
      <el-button type="primary" @click="onQuery">{{ $t('common.query') }}</el-button>
      <el-button @click="onReset">{{ $t('common.reset') }}</el-button>
    </div>

    <custom-table
      v-loading="processLoading"
      :data="processes"
      :columns="processColumns"
      :pagination="false"
      :auto-pagination="false"
      class="data-table process-table"
      :empty-text="$t('systemManagement.noProcessData')"
      @row-click="onOpenDetail"
    >
      <template #username="{ row }">{{ row.username || '--' }}</template>
      <template #status="{ row }">
        <el-tag :type="processStatusType(row.status)" effect="light">{{ processStatusLabel(row.status) }}</el-tag>
      </template>
      <template #cpuPercent="{ row }">{{ formatPercent(row.cpuPercent) }}</template>
      <template #memoryRss="{ row }">{{ formatBytes(row.memoryRss) }}</template>
      <template #createTime="{ row }">{{ formatDateTime(row.createTime) }}</template>
      <template #actionColumn="{ row }">
        <el-button link type="primary" :icon="View" @click.stop="onOpenDetail(row)">{{ $t('common.detail') }}</el-button>
        <el-button v-if="canControl" link type="danger" :disabled="actionLoading || row.pid <= 2 || !row.createTime" @click.stop="onTerminate(row)">结束</el-button>
        <el-dropdown v-if="canControl" :disabled="actionLoading || row.pid <= 2 || !row.createTime" @command="(command: unknown) => onTerminate(row, command !== 'force', command !== 'tree')">
          <el-button link type="danger" :disabled="actionLoading || row.pid <= 2 || !row.createTime" @click.stop>更多结束选项</el-button>
          <template #dropdown><el-dropdown-menu><el-dropdown-item command="tree">结束进程树（SIGTERM）</el-dropdown-item><el-dropdown-item command="force">强制结束（SIGKILL）</el-dropdown-item><el-dropdown-item command="force-tree">强制结束进程树</el-dropdown-item></el-dropdown-menu></template>
        </el-dropdown>
      </template>
    </custom-table>

    <div class="table-footer">
      <span>{{ $t('systemManagement.totalProcesses', { count: processTotal }) }}</span>
      <el-pagination
        v-model:current-page="processFilters.page"
        v-model:page-size="processFilters.pageSize"
        layout="total, sizes, prev, pager, next"
        :page-sizes="[10, 20, 50, 100]"
        :total="processTotal"
        @current-change="onPageChange"
        @size-change="onPageSizeChange"
      />
    </div>
  </section>
</template>

<style scoped lang="less">
.system-card {
  padding: 22px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  border: 1px solid var(--border-subtle);
  border-radius: 16px;
  background: var(--surface-raised);
  box-shadow: var(--shadow-card);
}

.section-heading,
.process-toolbar,
.table-footer {
  display: flex;
  align-items: center;
}

.section-heading {
  justify-content: space-between;
  gap: 16px;

  h2 {
    margin: 0;
    color: var(--text-primary);
    font-size: 18px;
  }

  p {
    margin: 8px 0 0;
    color: var(--text-secondary);
    line-height: 1.7;
  }
}

.process-toolbar {
  padding: 16px;
  // border: 1px solid var(--border-subtle);
  border-radius: 18px;
  background: var(--surface-raised);
  // background:
  //   linear-gradient(180deg, rgba(255, 255, 255, 0.03), rgba(255, 255, 255, 0.015)),
  //   rgba(11, 18, 30, 0.78);
  // box-shadow:
  //   inset 0 1px 0 rgba(255, 255, 255, 0.04),
  //   0 12px 28px rgba(0, 0, 0, 0.14);
  gap: 12px;
  flex-wrap: wrap;

  .el-input {
    width: 320px;
    max-width: 100%;
  }

  .el-select {
    width: 160px;
  }
}

.data-table {
  width: 100%;
  overflow: hidden;
  border: 1px solid rgba(120, 141, 179, 0.16);
  border-radius: 18px;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.02), rgba(255, 255, 255, 0)),
    rgba(11, 18, 30, 0.74);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.04),
    0 18px 38px rgba(0, 0, 0, 0.16);
}

.process-table :deep(.el-table__row) {
  cursor: pointer;
}

// .process-toolbar :deep(.el-input__wrapper),
// .process-toolbar :deep(.el-select__wrapper) {
//   background: rgba(10, 16, 28, 0.88);
//   box-shadow:
//     inset 0 0 0 1px rgba(120, 141, 179, 0.18),
//     inset 0 1px 0 rgba(255, 255, 255, 0.04);
// }

.process-toolbar :deep(.el-input__inner),
.process-toolbar :deep(.el-select__selected-item),
.process-toolbar :deep(.el-select__placeholder),
.process-toolbar :deep(.el-input__prefix-inner),
.process-toolbar :deep(.el-select__icon) {
  color: var(--text-primary);
}

.process-toolbar :deep(.el-input__inner::placeholder) {
  color: var(--text-tertiary);
}

.process-toolbar :deep(.el-button:not(.el-button--primary)) {
  background: rgba(255, 255, 255, 0.03);
  border-color: rgba(120, 141, 179, 0.18);
  color: var(--text-secondary);
}

.process-toolbar :deep(.el-button:not(.el-button--primary):hover) {
  border-color: rgba(var(--primary-color), 0.28);
  color: var(--text-primary);
}

.process-toolbar :deep(.el-button--primary) {
  --el-button-bg-color: rgb(var(--primary-color));
  --el-button-border-color: rgb(var(--primary-color));
  --el-button-hover-text-color: #ffffff;
  --el-button-hover-bg-color: color-mix(in srgb, rgb(var(--primary-color)) 88%, var(--surface-card));
  --el-button-hover-border-color: color-mix(in srgb, rgb(var(--primary-color)) 88%, var(--surface-card));
  --el-button-active-bg-color: color-mix(in srgb, rgb(var(--primary-color)) 82%, var(--surface-card));
  --el-button-active-border-color: color-mix(in srgb, rgb(var(--primary-color)) 82%, var(--surface-card));
  box-shadow: 0 8px 18px rgba(var(--primary-color), 0.12);
}

.process-toolbar :deep(.el-button--primary:hover),
.process-toolbar :deep(.el-button--primary:focus-visible) {
  box-shadow: 0 10px 22px rgba(var(--primary-color), 0.18);
}

.data-table :deep(.table-container) {
  background: transparent;
}

.data-table :deep(.el-table),
.data-table :deep(.el-table__inner-wrapper),
.data-table :deep(.el-table tr),
.data-table :deep(.el-table th.el-table__cell),
.data-table :deep(.el-table td.el-table__cell) {
  background: transparent;
}

.data-table :deep(.el-table th.el-table__cell) {
  color: var(--text-secondary);
}

.data-table :deep(.el-table td.el-table__cell) {
  border-bottom-color: rgba(120, 141, 179, 0.12);
}

.data-table :deep(.el-table__row:hover > td.el-table__cell) {
  background: rgba(255, 255, 255, 0.03) !important;
}

.table-footer :deep(.el-pagination) {
  --el-pagination-bg-color: transparent;
  --el-pagination-button-bg-color: rgba(255, 255, 255, 0.03);
  --el-pagination-button-disabled-bg-color: rgba(255, 255, 255, 0.02);
  --el-pagination-hover-color: rgb(var(--primary-color));
  --el-pagination-text-color: var(--text-secondary);
}

.table-footer {
  padding-top: 2px;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  color: var(--text-secondary);
}

@media (max-width: 768px) {
  .section-heading {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
