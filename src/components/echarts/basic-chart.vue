<script lang="ts">
import { init, use } from 'echarts/core'
import { GaugeChart, LineChart, PieChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent, VisualMapPiecewiseComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
use([CanvasRenderer, LineChart, GaugeChart, PieChart, GridComponent, LegendComponent, TooltipComponent, VisualMapPiecewiseComponent])
</script>

<script setup lang="ts">
import { watch, onMounted, onUnmounted, useTemplateRef } from 'vue'
import type { EChartsOption } from 'echarts'
import type { EChartsType } from 'echarts/core'

interface Props {
  option?: EChartsOption | null
  onInit?: (instance: EChartsType) => void
}

const props = defineProps<Props>()

const chartBox = useTemplateRef('chartBox')
let chartInstance: EChartsType

watch(
  () => props.option,
  (newVal) => {
    newVal && chartInstance?.setOption(newVal, true)
  }
)

const observer = new ResizeObserver(() => chartInstance.resize())
onMounted(() => {
  if (!chartBox.value) return
  chartInstance = init(chartBox.value)
  props.onInit?.(chartInstance)
  if (props.option) chartInstance.setOption(props.option, true)
  observer.observe(chartBox.value as HTMLElement)
})

onUnmounted(() => {
  chartInstance?.dispose()
  observer.disconnect()
})
</script>

<template>
  <div ref="chartBox" class="chart-box" />
</template>

<style scoped lang="less">
.chart-box {
  width: 100%;
  height: 100%;
}
</style>
