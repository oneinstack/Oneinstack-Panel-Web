<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import i18n from '@/lang'
import type { TableColumnCtx } from 'element-plus'
import { Box } from '@element-plus/icons-vue'
import CustomTableColumn from '@/components/custom-table-column.vue'

defineOptions({ inheritAttrs: false })

export interface ColumnItem<T = any> {
  label?: string
  prop?: string
  type?: 'selection' | 'index' | 'expand'
  width?: string | number
  minWidth?: string | number
  placeholder?: string
  align?: 'left' | 'center' | 'right'
  fixed?: boolean | 'left' | 'right'
  className?: string
  showOverflowTooltip?: boolean
  sortable?: boolean
  sortMethod?: (a: any, b: any) => number
  formatter?: (row: T, column?: TableColumnCtx<any>, cellValue?: any, index?: number) => any
  slot?: string
  headerSlot?: string
  isShow?: boolean
  tag?: boolean
  enum?: Array<Record<string, any>>
  fieldNames?: { label?: string; value?: string }
  children?: ColumnItem<T>[]
  _children?: ColumnItem<T>[]
  selectable?: (row: T, index: number) => boolean
  reserveSelection?: boolean
  [key: string]: any
}

interface Props {
  loading?: boolean
  selection?: boolean
  selectionChange?: (newSelection: any[]) => void
  page?: number
  pageSize?: number
  pageSizes?: number[]
  pagination?: boolean
  paginationBackground?: boolean
  autoPagination?: boolean
  fixedHeader?: boolean
  fixedHeaderHeight?: string | number
  total?: number
  emptyText?: string
  columns?: ColumnItem[]
  data?: any[]
}

interface Emits {
  (e: 'update:page', page: number): void
  (e: 'update:pageSize', pageSize: number): void
  (e: 'selection-change', selection: any[]): void
}

const props = withDefaults(defineProps<Props>(), {
  loading: false,
  selection: false,
  page: 1,
  pageSize: 10,
  pageSizes: () => [10, 20, 50, 100],
  pagination: true,
  paginationBackground: true,
  total: 0,
  autoPagination: true,
  fixedHeader: false,
  fixedHeaderHeight: 520,
  data: () => [],
  columns: () => []
})

const emit = defineEmits<Emits>()
const actionColumnProps = new Set(['action', 'actions', 'actionColumn', 'operation', 'operations'])
const tableRef = ref<any>()
const compactViewport = ref(false)
let compactViewportMedia: MediaQueryList | undefined
const schemaMode = computed(() => props.columns.length > 0)
const resolvedColumns = computed<ColumnItem[]>(() => {
  if (!compactViewport.value) return props.columns
  const releaseFixedColumns = (columns: ColumnItem[]): ColumnItem[] => columns.map((column) => ({
    ...column,
    fixed: undefined,
    children: column.children ? releaseFixedColumns(column.children) : column.children,
    _children: column._children ? releaseFixedColumns(column._children) : column._children
  }))
  return releaseFixedColumns(props.columns)
})

const syncCompactViewport = (event?: MediaQueryListEvent) => {
  compactViewport.value = event?.matches ?? compactViewportMedia?.matches ?? false
}

onMounted(() => {
  compactViewportMedia = window.matchMedia('(max-width: 768px)')
  syncCompactViewport()
  compactViewportMedia.addEventListener('change', syncCompactViewport)
})

onBeforeUnmount(() => {
  compactViewportMedia?.removeEventListener('change', syncCompactViewport)
})

const t = (key: string, fallback?: string) => {
  const value = (i18n.t as any)(key)
  return value && value !== key ? value : fallback || key
}

const handleSelectionChange = (selection: any[]) => {
  props.selectionChange?.(selection)
  emit('selection-change', selection)
}

const pageModel = computed({
  get: () => props.page,
  set: (page: number) => emit('update:page', page)
})
const pageSizeModel = computed({
  get: () => props.pageSize,
  set: (pageSize: number) => emit('update:pageSize', pageSize)
})
const paginationTotal = computed(() => (props.autoPagination ? props.data.length : props.total))
const visibleData = computed(() => {
  if (!schemaMode.value || !props.autoPagination) return props.data
  const start = (pageModel.value - 1) * pageSizeModel.value
  return props.data.slice(start, start + pageSizeModel.value)
})

defineExpose({
  clearSelection: () => tableRef.value?.clearSelection(),
  getSelectionRows: () => tableRef.value?.getSelectionRows?.() || [],
  scrollTo: (...args: any[]) => tableRef.value?.scrollTo?.(...args),
  setCurrentRow: (...args: any[]) => tableRef.value?.setCurrentRow?.(...args),
  setScrollLeft: (left: number) => tableRef.value?.setScrollLeft?.(left),
  setScrollTop: (top: number) => tableRef.value?.setScrollTop?.(top),
  toggleAllSelection: () => tableRef.value?.toggleAllSelection?.(),
  toggleRowExpansion: (...args: any[]) => tableRef.value?.toggleRowExpansion?.(...args),
  toggleRowSelection: (...args: any[]) => tableRef.value?.toggleRowSelection?.(...args),
  get $el() {
    return tableRef.value?.$el
  }
})
</script>

<template>
  <div v-loading="loading" class="table-content">
    <el-table
      ref="tableRef"
      v-bind="$attrs"
      :data="visibleData"
      class="smart-table"
      style="width: 100%"
      :max-height="props.fixedHeader ? props.fixedHeaderHeight : undefined"
      @selection-change="handleSelectionChange"
      :empty-text="props.emptyText || t('common.noData', 'No data')"
    >
      <template #empty>
        <slot v-if="$slots.empty" name="empty" />
        <div v-else class="table-empty">
          <div class="table-empty__icon" aria-hidden="true">
            <el-icon><Box /></el-icon>
          </div>
          <strong>{{ props.emptyText || t('common.noData', 'No data') }}</strong>
          <p>{{ t('common.noDataDescription', 'No records match the current filters. Try adjusting search or filters.') }}</p>
        </div>
      </template>
      <slot v-if="!schemaMode" />
      <template v-else>
        <el-table-column v-if="selection" type="selection" width="55" />
        <custom-table-column
          v-for="(item, index) in resolvedColumns"
          :key="item.prop || item.type || index"
          :column="item"
          :action-column-props="actionColumnProps"
        >
          <template v-for="(_, slotName) in $slots" #[slotName]="scope">
            <slot :name="slotName" v-bind="scope" />
          </template>
        </custom-table-column>
      </template>
    </el-table>
    <div v-if="schemaMode && pagination && paginationTotal > 0" class="pagination" :class="{ 'has-summary': Boolean($slots.summary) }">
      <div v-if="$slots.summary" class="pagination__summary">
        <slot name="summary" />
      </div>
      <el-pagination
        v-model:current-page="pageModel"
        v-model:page-size="pageSizeModel"
        :background="paginationBackground"
        layout="total, sizes, prev, pager, next"
        :total="paginationTotal"
        :page-sizes="pageSizes"
        :pager-count="compactViewport ? 5 : 7"
      />
    </div>
  </div>
</template>

<style scoped lang="less">
.table-content {
  width: 100%;
  min-width: 0;
}

.pagination {
  padding-top: 16px;
  display: flex;
  justify-content: flex-end;
  margin-top: 14px;
}

.pagination.has-summary {
  align-items: center;
  justify-content: space-between;
  gap: 18px;
}

.pagination__summary {
  min-width: 0;
  color: var(--text-tertiary);
  font-size: 12px;
}

.table-empty {
  min-height: 180px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: var(--text-secondary);
  line-height: 1.4;
}

.table-empty__icon {
  width: 48px;
  height: 48px;
  display: grid;
  place-items: center;
  margin-bottom: 4px;
  border: 1px solid rgba(var(--primary-color), 0.12);
  border-radius: 12px;
  color: rgb(var(--primary-color));
  font-size: 25px;
  background: rgba(var(--primary-color), 0.06);
}

.table-empty strong {
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.5;
}

.table-empty p {
  margin: 0;
  color: var(--text-tertiary);
  font-size: 12px;
  line-height: 1.5;
}

:deep(.smart-table) {
  --el-table-border-color: transparent;
  // --el-table-row-hover-bg-color: rgba(var(--primary-color), 0.045);
  --el-table-header-bg-color: #f7f9fc;
  --el-table-bg-color: transparent;
  --el-table-tr-bg-color: var(--surface-card);
  overflow: hidden;
  border-radius: 16px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.98), rgba(251, 252, 255, 0.98));
  box-shadow:
    inset 0 0 0 1px rgba(148, 163, 184, 0.14),
    0 10px 26px rgba(15, 23, 42, 0.04);
}

:deep(.smart-table th.el-table__cell) {
  height: 46px;
  padding: 0;
  border-bottom: 1px solid var(--border-subtle) !important;
  color: #64748b;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
  background: var(--surface-page) !important;
}

:deep(.smart-table td.el-table__cell) {
  height: 48px;
  padding: 0;
  border-bottom: 1px solid var(--border-subtle) !important;
}

:global(:root:root.dark .smart-table th.el-table__cell),
:global(:root:root.dark .smart-table td.el-table__cell) {
  border-bottom-color: transparent !important;
}

:deep(.smart-table td.el-table-fixed-column--left),
:deep(.smart-table td.el-table-fixed-column--right) {
  background-color: var(--el-table-tr-bg-color);
}

:deep(.smart-table .el-table__body tr:hover > td.el-table-fixed-column--left),
:deep(.smart-table .el-table__body tr:hover > td.el-table-fixed-column--right),
:deep(.smart-table .el-table__body tr.hover-row > td.el-table-fixed-column--left),
:deep(.smart-table .el-table__body tr.hover-row > td.el-table-fixed-column--right) {
  background-color: var(--el-table-row-hover-bg-color);
}

:deep(.smart-table .el-table__body tr:hover > td){
  background-color: var(--surface-page) !important;
}

:deep(.smart-table .cell) {
  padding: 0 16px;
}

:deep(.smart-table .el-table__inner-wrapper::before) {
  display: none;
}

:deep(.smart-table .el-table__body tr:last-child td.el-table__cell) {
  border-bottom: none;
}

:deep(.smart-table .el-table__empty-block) {
  min-height: 190px;
  background: transparent;
}

:deep(.pagination .el-pagination.is-background .btn-next),
:deep(.pagination .el-pagination.is-background .btn-prev),
:deep(.pagination .el-pagination.is-background .el-pager li) {
  min-width: 36px;
  height: 36px;
  border-radius: 12px;
  border: none;
  background: #fff;
  box-shadow: inset 0 0 0 1px rgba(226, 232, 240, 0.95);
}

:deep(.pagination .el-pagination.is-background .el-pager li.is-active) {
  color: #fff;
  background: linear-gradient(135deg, rgb(var(--primary-color)), var(--primary-color-light));
  box-shadow: 0 10px 20px rgba(var(--primary-color), 0.2);
}

@media (max-width: 768px) {
  :deep(.smart-table) {
    border-radius: 12px;
  }

  :deep(.smart-table th.el-table__cell) {
    height: 42px;
  }

  :deep(.smart-table td.el-table__cell) {
    height: 44px;
  }

  :deep(.smart-table .el-button) {
    min-height: 44px !important;
    min-width: 44px !important;
  }

  :deep(.smart-table .cell) {
    padding: 0 10px;
  }

  .table-empty {
    min-height: 150px;
    padding: 20px 12px;

    p {
      max-width: 260px;
    }
  }

  .pagination {
    width: 100%;
    min-width: 0;
    overflow: hidden;
    justify-content: center;
  }

  .pagination.has-summary {
    align-items: flex-start;
    flex-direction: column;
  }

  :deep(.pagination .el-pagination) {
    max-width: 100%;
    flex-wrap: wrap;
    justify-content: center;
    row-gap: 8px;
  }
}

@media (max-width: 560px) {
  :deep(.pagination .el-pagination__total),
  :deep(.pagination .el-pagination__sizes) {
    display: none;
  }

  :deep(.pagination .el-pagination.is-background .btn-next),
  :deep(.pagination .el-pagination.is-background .btn-prev),
  :deep(.pagination .el-pagination.is-background .el-pager li) {
    min-width: 44px;
    height: 44px;
    border-radius: 10px;
  }
}
</style>
