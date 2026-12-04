<script setup lang="ts">
import memo from './components/memo.vue'
import { computed, markRaw, onMounted, reactive, watch } from 'vue'
import { useAppStore } from '@/stores/modules/app';
import { Api } from '@/api/modules'
import sutil from '@/utils/sutil'
import { Scope } from 'tools-vue3'
import type { EChartsOption } from 'echarts'
import { graphic } from 'echarts/core'
import basicChart from '@/components/echarts/basic-chart.vue'
import { ElMessage } from 'element-plus'
import System from '@/utils/System'
import { useConfigStore } from '@/stores/modules/config';
import { hasOperationAccess, resolveMenuLabelByKey } from '@/utils/access'
import i18n from '@/lang'

const sapp = useAppStore()
const sconfig = useConfigStore()
const canReadDashboard = computed(() => hasOperationAccess('dashboard', 'read'))
const canReadWebsite = computed(() => hasOperationAccess('website', 'read'))
const canReadDatabase = computed(() => hasOperationAccess('database', 'read'))
const canReadMonitor = computed(() => hasOperationAccess('monitoring', 'read', {
  scopes: ['monitor'],
  actions: ['monitor.read']
}))
const canWriteMemo = computed(() => hasOperationAccess('dashboard', 'write', {
  scopes: ['panelSettings'],
  actions: ['dashboard.write', 'panelSettings.write', 'system.settings.write']
}))

type MonitorType = 'network' | 'disk'

interface Options {
  label: string
  labelKey?: string
  value: string | number | object
}

interface HomeCategory {
  name: string
  nameKey: string
  icon: string
  value: string | number
  matrixKey?: string
  permissionKey?: string
  linkFn?: () => void
}

const t = (key: string, fallback?: string, params?: Record<string, any>) => {
  const value = (i18n.t as any)(key, params)
  return value && value !== key ? value : fallback || key
}

interface ChartData {
  times: string[]
  ascend: { value: number; strValue: string }[]
  descend: { value: number; strValue: string }[]
}

interface CpuSummary {
  total?: number
  used?: number
  available?: number
  usedPercent?: number
  logical_cores?: number
  physical_cores?: number
}

let latestSystemInfo: Awaited<ReturnType<typeof Api.getSysinfo>>['data']
let latestMonitor: Awaited<ReturnType<typeof Api.getSysMonitor>>['data']
const monitorChartMaxPoints = 60

const formatCoreValue = (value?: number, digits = 2) => {
  if (!Number.isFinite(value)) return '--'
  return `${Number(value).toFixed(digits)}${t('home.cores', '核')}`
}

const formatCoreCount = (value?: number) => {
  if (!Number.isFinite(value)) return '--'
  return `${Number(value)}${t('home.cores', '核')}`
}

const conf = reactive({
  themeColor: {
    light: ['#F7911C'],
    dark: ['#EAB170']
  },
  category: [
    {
      name: 'Websites',
      nameKey: 'home.websiteAll',
      icon: 'home-website',
      value: 0,
      matrixKey: 'website',
      permissionKey: 'layout.menu.website',
      linkFn: () => System.router.push('/website')
    },
    {
      name: 'Databases',
      nameKey: 'home.databaseAll',
      icon: 'home-data',
      value: 0,
      matrixKey: 'database',
      permissionKey: 'layout.menu.database',
      linkFn: () => System.router.push('/database')
    },
    {
      name: 'Security risks',
      nameKey: 'home.securityRisk',
      icon: 'home-software',
      value: '--',
      matrixKey: 'monitor',
      linkFn: () => System.router.push('/monitor')
    },
    {
      name: 'Memo',
      nameKey: 'home.memo',
      icon: 'home-mome',
      value: '',
      linkFn: () => conf.memo.open()
    }
  ] as HomeCategory[],
  handleCategoryClick: (item: HomeCategory) => {
    if (item.matrixKey && !sconfig.hasMenuAccess(item.matrixKey)) {
      const name = item.permissionKey ? t(item.permissionKey, item.name) : resolveMenuLabelByKey(item.matrixKey) || t(item.nameKey, item.name)
      ElMessage.warning(t('home.noMenuPermission', `当前账号暂无${name}菜单权限`, { name }))
      return
    }
    item.linkFn?.()
  },
  getSysCount: async () => {
    const [websiteCount, databaseCount] = await Promise.all([
      canReadWebsite.value ? Api.getWebsiteCount() : Promise.resolve({ data: '--' }),
      canReadDatabase.value ? Api.getDatabaseCount() : Promise.resolve({ data: '--' })
    ])
    conf.category[0].value = websiteCount.data
    conf.category[1].value = databaseCount.data
  },
  monitorData: {
    selectedType: 'network' as MonitorType,
    selectedCard: {
      label: 'all',
      value: 0
    },
    network: [
      {
        label: 'Upload',
        labelKey: 'home.upload',
        value: '--'
      },
      {
        label: 'Download',
        labelKey: 'home.download',
        value: '--'
      },
      {
        label: 'Total sent',
        labelKey: 'home.totalSent',
        value: '--'
      },
      {
        label: 'Total received',
        labelKey: 'home.totalReceived',
        value: '--'
      }
    ] as Options[],
    disk: [
      {
        label: 'Read',
        labelKey: 'home.read',
        value: '--'
      },
      {
        label: 'Write',
        labelKey: 'home.write',
        value: '--'
      },
      {
        label: 'IO count',
        labelKey: 'home.ioCount',
        value: '--'
      },
      {
        label: 'Average latency',
        labelKey: 'home.averageLatency',
        value: '--'
      }
    ] as Options[],
    options: [] as Options[],
    handleChangeType: (type: MonitorType) => {
      conf.monitorData.selectedType = type
      conf.monitorData.chartData = {
        times: [],
        ascend: [],
        descend: []
      }
      conf.monitorData.render(true)
    },
    handleChangeCard: () => conf.monitorData.render(),
    chartData: {
      times: [],
      ascend: [],
      descend: []
    } as ChartData,
    chartOptions: null as EChartsOption | null,
    draw: ({ ascend, descend }: { ascend: ChartData['ascend'][0]; descend: ChartData['descend'][0] }) => {
      conf.monitorData.chartData.times.push(new Date().toLocaleTimeString())
      conf.monitorData.chartData.ascend.push(ascend)
      conf.monitorData.chartData.descend.push(descend)
      const overflow = conf.monitorData.chartData.times.length - monitorChartMaxPoints
      if (overflow > 0) {
        conf.monitorData.chartData.times.splice(0, overflow)
        conf.monitorData.chartData.ascend.splice(0, overflow)
        conf.monitorData.chartData.descend.splice(0, overflow)
      }
      conf.monitorData.chartOptions = {
        color: ['#FFAD79', '#79D1FF'],
        tooltip: {
          trigger: 'axis',
          axisPointer: {
            type: 'cross',
            label: {
              backgroundColor: '#6a7985'
            }
          },
          formatter: (params: any) => {
            const { name, marker: marker1, data: data1, seriesName: seriesName1 } = params[0]
            const { marker: marker2, data: data2, seriesName: seriesName2 } = params[1]
            return `${name} </br> ${seriesName1} ${marker1} ${data1.strValue}/s </br> ${seriesName2} ${marker2} ${data2.strValue}/s`
          }
        },
        grid: {
          left: 0,
          right: '4%',
          top: '5%',
          bottom: '5% ',
          containLabel: true
        },
        xAxis: [
          {
            type: 'category',
            boundaryGap: false,
            data: conf.monitorData.chartData.times,
            axisLabel: {
              margin: 20,
              color: sapp.theme == 'light' ? '#A2A2A2' : '#A2A2A2'
            },
            axisLine: {
              show: false
            },
            axisTick: {
              show: false
            }
          }
        ],
        yAxis: [
          {
            type: 'value',
            axisLabel: {
              margin: 20,
              color: sapp.theme == 'light' ? '#A2A2A2' : '#A2A2A2'
            },
            splitLine: {
              lineStyle: {
                color: sapp.theme == 'light' ? '#D6D6D699' : '#435B7199',
                type: [5]
              }
            }
          }
        ],
        series: [
          {
            name: conf.monitorData.selectedType == 'network' ? t('home.upload', 'Upload') : t('home.read', 'Read'),
            type: 'line',
            smooth: 0.42,
            smoothMonotone: 'x',
            lineStyle: {
              width: 2.5,
              cap: 'round',
              join: 'round',
              color: '#FFAD79'
            },
            showSymbol: true,
            symbol: 'circle',
            symbolSize: 6,
            itemStyle: {
              color: '#FFAD79',
              borderColor: '#FFFFFF',
              borderWidth: 1.5
            },
            areaStyle: {
              opacity: 1,
              color: new graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: 'rgba(255, 173, 121, 0.42)' },
                { offset: 0.55, color: 'rgba(255, 173, 121, 0.16)' },
                { offset: 1, color: 'rgba(255, 173, 121, 0)' }
              ])
            },
            emphasis: {
              focus: 'series',
              scale: 1.35
            },
            animationDurationUpdate: 500,
            animationEasingUpdate: 'cubicOut',
            data: conf.monitorData.chartData.ascend
          },
          {
            name: conf.monitorData.selectedType == 'network' ? t('home.download', 'Download') : t('home.write', 'Write'),
            type: 'line',
            smooth: 0.42,
            smoothMonotone: 'x',
            lineStyle: {
              width: 2.5,
              cap: 'round',
              join: 'round',
              color: '#79D1FF'
            },
            showSymbol: true,
            symbol: 'circle',
            symbolSize: 6,
            itemStyle: {
              color: '#79D1FF',
              borderColor: '#FFFFFF',
              borderWidth: 1.5
            },
            areaStyle: {
              opacity: 1,
              color: new graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: 'rgba(121, 209, 255, 0.42)' },
                { offset: 0.55, color: 'rgba(121, 209, 255, 0.16)' },
                { offset: 1, color: 'rgba(121, 209, 255, 0)' }
              ])
            },
            emphasis: {
              focus: 'series',
              scale: 1.35
            },
            animationDurationUpdate: 500,
            animationEasingUpdate: 'cubicOut',
            data: conf.monitorData.chartData.descend
          }
        ]
      }
    },
    update: async () => {
      if (!canReadMonitor.value) return
      latestMonitor = (await Api.getSysMonitor()).data
      conf.monitorData.render()
    },
    render: (isCardChange = false) => {
      const res = latestMonitor
      if (!res || !canReadMonitor.value) return
      const devices = res[conf.monitorData.selectedType] as { Name: string }[]
      if (!conf.monitorData.options.length || isCardChange || !devices.some((item) => item.Name === conf.monitorData.selectedCard.label)) {
        conf.monitorData.options = (res[conf.monitorData.selectedType] as any[])
          .map((item: any, i: number) => {
            const option = { label: item.Name, value: i }
            if (item.Name == 'all') conf.monitorData.selectedCard = option
            return option
          })
          .sort((a, b) => a.label.localeCompare(b.label))
      }
      let ascend: ChartData['ascend'][0], descend: ChartData['descend'][0]
      switch (conf.monitorData.selectedType) {
        case 'network':
          {
            const { SendRate, RecvRate, BytesSent, BytesRecv } = res.network.find(
              (item: any) => item.Name == conf.monitorData.selectedCard.label
            )
            ascend = {
              value: parseFloat((SendRate / 1024 / 1024).toFixed(2)),
              strValue: sutil.bytesTransform(SendRate).strValue
            }
            descend = {
              value: parseFloat((RecvRate / 1024 / 1024).toFixed(2)),
              strValue: sutil.bytesTransform(RecvRate).strValue
            }
            conf.monitorData.network = [
              { label: 'Upload', labelKey: 'home.upload', value: `${sutil.bytesTransform(SendRate).strValue}/s` },
              { label: 'Download', labelKey: 'home.download', value: `${sutil.bytesTransform(RecvRate).strValue}/s` },
              { label: 'Total sent', labelKey: 'home.totalSent', value: sutil.bytesTransform(BytesSent).strValue },
              { label: 'Total received', labelKey: 'home.totalReceived', value: sutil.bytesTransform(BytesRecv).strValue }
            ]
          }
          break
        case 'disk':
          {
            const { ReadSpeed, WriteSpeed, ReadOpsPerSec, WriteOpsPerSec, AvgIoLatency } = res.disk.find(
              (item: any) => item.Name == conf.monitorData.selectedCard.label
            )
            ascend = {
              value: parseFloat((ReadSpeed / 1024 / 1024).toFixed(2)),
              strValue: sutil.bytesTransform(ReadSpeed).strValue
            }
            descend = {
              value: parseFloat((WriteSpeed / 1024 / 1024).toFixed(2)),
              strValue: sutil.bytesTransform(WriteSpeed).strValue
            }
            conf.monitorData.disk = [
              { label: 'Read', labelKey: 'home.read', value: sutil.bytesTransform(ReadSpeed).strValue },
              { label: 'Write', labelKey: 'home.write', value: sutil.bytesTransform(WriteSpeed).strValue },
              { label: 'IO count', labelKey: 'home.ioCount', value: `${ReadOpsPerSec + WriteOpsPerSec}${t('home.timesPerSecond', 'times/s')}` },
              { label: 'Average latency', labelKey: 'home.averageLatency', value: `${AvgIoLatency.toFixed(2)}ms` }
            ]
          }
          break
      }
      conf.monitorData.draw({ ascend, descend })
    }
  },
  statusData: {
    chartOptions: null as EChartsOption | null,
    draw: () => {
      const gaugeData = [
        {
          value: conf.statusData.usage.usedPercent,
          name: conf.statusData.getStatusLabel(conf.statusData.selected)
        }
      ]
      conf.statusData.chartOptions = {
        series: [
          {
            type: 'gauge',
            startAngle: 90,
            endAngle: -270,
            radius: '100%',
            zlevel: 2,
            pointer: {
              show: false
            },
            progress: {
              show: true,
              overlap: false,
              roundCap: true,
              clip: false,
              width: 22,
              itemStyle: {
                borderWidth: 0,
                color: conf.themeColor[sapp.theme][0]
              }
            },
            axisLine: {
              lineStyle: {
                width: 22,
                color: [[1, `rgb(${sutil.getCssVariable('--status-chart-track-color')})`]]
              }
            },
            splitLine: {
              show: false
            },
            axisTick: {
              show: false
            },
            axisLabel: {
              show: false,
              distance: 50
            },
            data: gaugeData,
            title: {
              fontSize: 14,
              color: sutil.getCssVariable('--font-color-gray-light'),
              offsetCenter: [0, '30%']
            },
            detail: {
              width: 200,
              height: 200,
              borderWidth: 0,
              offsetCenter: [0, '60%'],
              rich: {
                a: {
                  fontSize: 24,
                  color: sutil.getCssVariable('--font-color-black'),
                  fontWeight: 500
                },
                b: {
                  fontSize: 18,
                  color: sutil.getCssVariable('--font-color-black'),
                  fontWeight: 500,
                  padding: [5, 0, 0, 0]
                }
              },
              formatter: (value) => {
                const int = value.toFixed(2).split('.')[0]
                const flt = value.toFixed(2).split('.')[1]
                return `{a|${int}}{b|.${flt}%}`
              },
              valueAnimation: true
            }
          },
          {
            animationType: 'scale',
            color: `rgb(${sutil.getCssVariable('--status-chart-track-color')})`,
            name: 'Access From',
            type: 'pie',
            radius: '75%',
            label: {
              show: false
            },
            labelLine: {
              show: false
            },
            data: [{ value: 100, name: 'Search Engine' }]
          }
        ]
      }
    },
    selected: {
      value: 1,
      label: 'Memory',
      labelKey: 'home.memory'
    },
    options: markRaw([
      {
        value: 1,
        label: 'Memory',
        labelKey: 'home.memory'
      },
      {
        value: 2,
        label: 'Disk',
        labelKey: 'home.disk'
      },
      {
        value: 3,
        label: 'CPU',
        labelKey: 'home.cpu'
      }
    ]),
    usage: {
      total: '--',
      available: '--',
      used: '--',
      usedPercent: 0
    } as { total: string; available: string; used: string; usedPercent: number },
    cpuInfo: '',
    cpuMeta: {
      logicalCores: '--',
      physicalCores: '--'
    },
    getStatusLabel: (item: Options) => item.labelKey ? t(item.labelKey, item.label) : item.label,
    handleStatusChange: () => conf.statusData.render(),
    update: async () => {
      if (!canReadDashboard.value) return
      latestSystemInfo = (await Api.getSysinfo()).data
      const root = latestSystemInfo?.disk_usage?.find((disk: {path: string}) => disk.path === '/')
      conf.category[2].value = root ? (Number(root.usedPercent) >= 85 ? 1 : 0) : '--'
      conf.statusData.render()
    },
    render: () => {
      const res = latestSystemInfo
      if (!res || !canReadDashboard.value) return
      switch (conf.statusData.selected.value) {
        case 1:
          {
            const { total, used, available, usedPercent } = res.memory_usage
            conf.statusData.usage.total = sutil.bytesTransform(total).strValue
            conf.statusData.usage.used = sutil.bytesTransform(used).strValue
            conf.statusData.usage.available = sutil.bytesTransform(available).strValue
            conf.statusData.usage.usedPercent = usedPercent
          }
          break
        case 2:
          {
            const rootDisk = res.disk_usage.find((disk: { path: string }) => disk.path === '/')
            if (!rootDisk) {
              // 如果没找到根目录，使用第一个磁盘信息
              const { total, free, used, usedPercent } = res.disk_usage[0]
              conf.statusData.usage.total = sutil.bytesTransform(total).strValue
              conf.statusData.usage.used = sutil.bytesTransform(used).strValue
              conf.statusData.usage.available = sutil.bytesTransform(free).strValue
              conf.statusData.usage.usedPercent = usedPercent
            } else {
              // 使用根目录磁盘信息
              const { total, free, used, usedPercent } = rootDisk
              conf.statusData.usage.total = sutil.bytesTransform(total).strValue
              conf.statusData.usage.used = sutil.bytesTransform(used).strValue
              conf.statusData.usage.available = sutil.bytesTransform(free).strValue
              conf.statusData.usage.usedPercent = usedPercent
            }
          }
          break
        case 3:
          {
            const cpuSummary = (res.cpu_summary || {}) as CpuSummary
            const fallbackCpuInfo = Array.isArray(res.cpu_info) ? res.cpu_info[0] || {} : {}
            const usedPercent = Number(
              cpuSummary.usedPercent ?? res.cpu_usage?.[0] ?? 0
            )
            const physicalCores = Number(
              cpuSummary.physical_cores ?? fallbackCpuInfo.cores ?? 0
            )
            const logicalCores = Number(
              cpuSummary.logical_cores ?? fallbackCpuInfo.coreId ?? physicalCores ?? 0
            )
            conf.statusData.usage.total = formatCoreCount(cpuSummary.total)
            conf.statusData.usage.used = formatCoreValue(cpuSummary.used)
            conf.statusData.usage.available = formatCoreValue(cpuSummary.available)
            conf.statusData.usage.usedPercent = Number.isFinite(usedPercent) ? usedPercent : 0
            conf.statusData.cpuInfo = `${fallbackCpuInfo.modelName || fallbackCpuInfo.model || 'CPU'} ${formatCoreCount(physicalCores)}`
            conf.statusData.cpuMeta.logicalCores = formatCoreCount(logicalCores)
            conf.statusData.cpuMeta.physicalCores = formatCoreCount(physicalCores)
          }
          break
      }
      conf.statusData.draw()
    }
  },
  memo: {
    data: {
      id: 1,
      content: ''
    },
    show: false,
    open: async () => {
      if (!canReadDashboard.value) return
      await conf.memo.getData()
      conf.memo.show = true
    },
    close: () => (conf.memo.show = false),
    getData: async () => {
      if (!canReadDashboard.value) return
      const { data: res } = await Api.getSysRemark()
      conf.memo.data = res
      conf.category[3].value = res.content
    },
    update: async () => {
      if (!canWriteMemo.value) return
      await Api.updateSysRemark(conf.memo.data)
      ElMessage.success(t('home.saveSuccess', '保存成功'))
      conf.memo.getData()
      conf.memo.show = false
    }
  }
})

const timer = Scope.Timer()
watch(
  () => sapp.theme,
  () => conf.statusData.draw()
)

onMounted(() => {
  timer.on(
    () => {
      conf.statusData.update()
      conf.monitorData.update()
    },
    5000,
    true
  )
  conf.monitorData.draw({ ascend: { value: 0, strValue: '0' }, descend: { value: 0, strValue: '0' } })
  conf.getSysCount()
  conf.memo.getData()
})
</script>

<template>
  <div class="home-container">
    <div class="column fit-height fit-width">
      <div class="col column fit-width">
        <div class="col relative fit-width">
          <div class="absolute fit-height fit-width flex column no-wrap" style="gap: 24px">
            <div class="dashboard-intro">
              <div>
                <!-- <div class="intro-eyebrow">{{ $t('home.overviewEyebrow') }}</div> -->
                <h2>{{ $t('home.overviewTitle') }}</h2>
                <p>{{ $t('home.overviewDescription') }}</p>
              </div>
              <div class="live-badge"><i></i> {{ $t('home.liveBadge') }}</div>
            </div>
            <el-row :gutter="20">
              <el-col v-for="item in conf.category" :key="item.name" :lg="6" :md="12" :sm="12" :xs="12">
                <div class="category-item" @click="conf.handleCategoryClick(item)">
                  <div class="icon">
                    <v-s-icon :name="item.icon" size="30" :color="conf.themeColor[sapp.theme]" />
                  </div>
                  <div class="text column items-center">
                    <span :class="{ 'link': typeof item.value === 'string' }">
                      {{ typeof item.value === 'string' && !item.value ? $t('home.emptyMemo') : item.value }}
                    </span>
                    <div class="name">{{ $t(item.nameKey) }}</div>
                  </div>
                </div>
              </el-col>
            </el-row>
            <el-row :gutter="24" style="flex: 1">
              <el-col :lg="16" :md="16" :sm="24">
                <div class="basic-card flex column no-wrap fit-height">
                  <div class="basic-card__header">
                    <div class="basic-card__title">{{ $t('home.monitor') }}</div>
                    <div class="miscellaneous">
                      <div class="switch">
                        <span>{{ conf.monitorData.selectedType == 'network' ? $t('home.networkCard') : $t('home.diskCard') }}</span>
                        <el-select
                          v-model="conf.monitorData.selectedCard"
                          :placeholder="$t('home.selectPlaceholder')"
                          style="width: 100%"
                          @change="conf.monitorData.handleChangeCard"
                        >
                          <el-option
                            v-for="item in conf.monitorData.options"
                            :key="item.label"
                            :label="item.label"
                            :value="item"
                          />
                        </el-select>
                      </div>
                      <div class="menu">
                        <div
                          class="item"
                          :class="conf.monitorData.selectedType == 'network' ? 'active' : ''"
                          @click="conf.monitorData.handleChangeType('network')"
                        >
                          {{ $t('home.traffic') }}
                        </div>
                        <div
                          class="item"
                          :class="conf.monitorData.selectedType == 'disk' ? 'active' : ''"
                          @click="conf.monitorData.handleChangeType('disk')"
                        >
                          {{ $t('home.diskIo') }}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div class="basic-card__body flex column no-wrap fit-height">
                    <div class="flow">
                      <el-space class="lefts" :size="20" spacer="|">
                        <div
                          v-for="item in conf.monitorData[conf.monitorData.selectedType]"
                          :key="item.label"
                          class="item"
                        >
                          <span class="label">{{ item.labelKey ? $t(item.labelKey) : item.label }}：</span>
                          <span class="value">{{ item.value }}</span>
                        </div>
                      </el-space>
                      <div class="rights">
                        <div class="upper">
                          <div class="yuan"></div>
                          <span>{{ conf.monitorData.selectedType == 'network' ? $t('home.upload') : $t('home.read') }}</span>
                        </div>
                        <div class="below">
                          <div class="yuan"></div>
                          <span>{{ conf.monitorData.selectedType == 'network' ? $t('home.download') : $t('home.write') }}</span>
                        </div>
                      </div>
                    </div>
                    <basic-chart
                      v-if="conf.monitorData.chartOptions"
                      :option="conf.monitorData.chartOptions as EChartsOption"
                      class="chart-box"
                    />
                  </div>
                </div>
              </el-col>
              <el-col :lg="8" :md="8" :sm="24">
                <div ref="statusCard" class="basic-card flex column no-wrap fit-height">
                  <div class="basic-card__header">
                    <div class="basic-card__title">{{ $t('home.status') }}</div>
                    <div class="status-right">
                      <el-select
                        v-model="conf.statusData.selected"
                        :placeholder="$t('home.selectStatus')"
                        style="width: 100px; margin-right: 10px"
                        @change="conf.statusData.handleStatusChange"
                      >
                        <el-option
                          v-for="item in conf.statusData.options"
                          :key="item.value"
                          :label="item.labelKey ? $t(item.labelKey) : item.label"
                          :value="item"
                        />
                      </el-select>
                    </div>
                  </div>
                  <div class="basic-card__body" style="flex: 1">
                    <div class="norule">
                      <basic-chart
                        v-if="conf.statusData.chartOptions"
                        :option="conf.statusData.chartOptions as EChartsOption"
                        style="width: 256px; height: 256px"
                      />
                      <div class="status-title">
                        <span v-if="conf.statusData.selected.value !== 3">
                          {{ conf.statusData.usage.used }} / {{ conf.statusData.usage.total }}
                        </span>
                        <span v-else>{{ conf.statusData.cpuInfo }}</span>
                      </div>
                      <div class="status-menu" style="margin-bottom: 20px">
                        <div class="b1">
                          {{
                            conf.statusData.selected.value === 3
                              ? $t('home.logicalCores', '逻辑核心')
                              : $t('home.total')
                          }}：
                          <span>{{
                            conf.statusData.selected.value === 3
                              ? conf.statusData.cpuMeta.logicalCores
                              : conf.statusData.usage.total
                          }}</span>
                        </div>
                        <div class="b2">
                          {{ $t('home.used') }}：
                          <span>{{ conf.statusData.usage.used }}</span>
                        </div>
                      </div>
                      <div class="status-menu">
                        <div class="b1">
                          {{
                            conf.statusData.selected.value === 3
                              ? $t('home.physicalCores', '物理核心')
                              : $t('home.available')
                          }}：
                          <span>{{
                            conf.statusData.selected.value === 3
                              ? conf.statusData.cpuMeta.physicalCores
                              : conf.statusData.usage.available
                          }}</span>
                        </div>
                        <div class="b2">
                          {{ $t('home.usage') }}：
                          <span>{{ conf.statusData.usage.usedPercent.toFixed(2) }} %</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </el-col>
            </el-row>
            <div class="basic-card" style="background: transparent" />
          </div>
        </div>
      </div>
    </div>
    <memo :show="conf.memo.show" :memo="conf.memo.data" :close="conf.memo.close" :update="conf.memo.update" />
  </div>
</template>

<style scoped lang="less">
@media screen and (max-width: 1200px) {
  .category-item {
    margin-bottom: 16px;
  }
}

.home-container {
  width: 100%;
  height: 100%;
  padding-bottom: 50px;

  .basic-card {
    width: 100%;
    background: rgb(var(--bg-card-color));
    border-radius: 16px;
    padding: 21px 46px;

    &__title {
      display: flex;
      align-items: center;
      position: relative;
      font-family: PingFang SC;
      font-weight: 500;
      font-size: 16px;
      color: var(--font-color-black);

      &::before {
        content: '';
        background: var(--el-color-primary);
        width: 5px;
        height: 22px;
        margin-right: 18px;
      }
    }

    &__header {
      padding: 17px 0 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 2px solid rgb(var(--border-color-gray-light));
    }

    &__body {
      padding: 24px 0;
    }
  }

  .category-item {
    padding: 36px 32px;
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    background: rgb(var(--bg-card-color));
    border-radius: 16px;
    border: 2px solid transparent;
    transition: border-color 0.3s;

    &:hover {
      border-color: rgba(var(--primary-color), 0.88);

      .icon {
        border-color: rgba(var(--primary-color), 0.63);
      }
    }

    .icon {
      width: 102px;
      height: 102px;
      background: rgba(var(--category-item-bg-color), 0.88);
      border-radius: 50%;
      display: flex;
      justify-content: center;
      align-items: center;
      flex: 0 0 102px;
      border: 3px solid transparent;
    }

    .text {
      width: 100%;
      gap: 22px;

      span {
        font-weight: 500;
        font-size: 24px;
        color: var(--font-color-black);
        text-align: center;
        display: inline-block;
        width: 120px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;

        &.link {
          font-weight: 400;
          font-size: 16px;
          cursor: pointer;
          text-decoration: underline;
        }
      }

      .name {
        font-size: 16px;
        color: var(--font-color-gray-light);
      }
    }
  }

  .miscellaneous {
    height: 36px;
    display: flex;
    flex-direction: row;
    align-items: center;

    .switch {
      width: 202px;
      height: 100%;
      border-radius: 2px;
      border: 0.4px solid rgb(var(--border-color-gray));
      margin-right: 14px;
      border-radius: 2px;
      display: flex;
      align-items: center;
      justify-content: space-between;

      span {
        flex: 0 0 45px;
        color: var(--font-color-gray-light);
        border-right: 1px solid rgba(var(--border-color-gray), 0.5);
        padding: 0 5px 0 10px;
        margin-right: 10px;
      }
    }

    .menu {
      height: 100%;
      display: flex;
      color: var(--font-color-black);
      border-radius: 2px;
      border: 0.4px solid rgb(var(--border-color-gray));
      overflow: hidden;

      .item {
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 5px 10px;
        cursor: pointer;
      }

      .active {
        background: var(--el-color-primary);
        border: 1px solid var(--el-color-primary);
        color: var(--font-color-white);
      }
    }
  }

  .flow {
    width: 100%;
    display: flex;
    justify-content: space-between;

    .lefts {
      color: var(--font-color-gray);

      .value {
        color: var(--el-color-primary);
      }
    }

    .rights {
      display: flex;
      flex-direction: row;
      align-items: center;

      .upper,
      .below {
        display: flex;
        flex-direction: row;
        align-items: center;
        color: var(--font-color-gray-light);
        font-size: 14px;
        margin-right: 10px;

        .yuan {
          width: 10px;
          height: 10px;
          border-radius: 50%;
          background: rgb(var(--primary-color));
          margin-right: 10px;
        }
      }

      .below .yuan {
        background: rgb(var(--blue-color));
        margin-left: 5px;
      }
    }
  }

  .chart-box {
    margin-top: 24px;
    width: 100%;
    height: 100%;
  }

  .status-right {
    width: 97px;
    height: 36px;
    border-radius: 2px;
    border: 0.4px solid rgb(var(--border-color-gray));
  }

  .norule {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;

    .status-title {
      color: var(--font-color-black);
      margin-top: 26px;
      font-size: 18px;
      margin-bottom: 40px;
    }

    .status-menu {
      display: flex;

      .b1 {
        font-size: 14px;
        margin-right: 30px;
        padding-right: 20px;
        border-right: 1px solid rgba(var(--border-color-gray), 0.5);
        color: var(--font-color-gray);

        span {
          color: #EAB170;
        }
      }

      .b2 {
        font-size: 14px;
        color: var(--font-color-gray);

        span {
          color: #EAB170;
        }
      }
    }
  }

  :deep(.el-select) {
    &__placeholder {
      color: var(--font-color-black);
    }

    &__wrapper {
      border: none;
      background-color: transparent;
      box-shadow: none;
    }
  }

  .dashboard-intro {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 20px;

    .intro-eyebrow {
      margin-bottom: 7px;
      color: rgb(var(--primary-color));
      font-size: 10px;
      font-weight: 750;
      letter-spacing: 0.15em;
    }

    h2 {
      color: var(--text-primary);
      font-size: 24px;
      font-weight: 700;
      letter-spacing: -0.035em;
    }

    p {
      margin-top: 7px;
      color: var(--text-tertiary);
      font-size: 12px;
    }

    .live-badge {
      height: 34px;
      padding: 0 12px;
      display: flex;
      align-items: center;
      gap: 8px;
      border: 1px solid rgba(var(--success-color), 0.17);
      border-radius: 999px;
      color: rgb(var(--success-color));
      background: rgba(var(--success-color), 0.07);
      font-size: 10px;
      font-weight: 600;

      i {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: currentColor;
        box-shadow: 0 0 0 4px rgba(var(--success-color), 0.11);
      }
    }
  }

  .basic-card {
    padding: 20px 22px;
    border: 1px solid var(--border-subtle);
    border-radius: 16px;
    background: var(--surface-card);
    box-shadow: var(--shadow-xs);

    &__title {
      font-size: 14px;
      font-weight: 650;

      &::before {
        width: 3px;
        height: 16px;
        margin-right: 9px;
        border-radius: 99px;
      }
    }

    &__header {
      padding: 0 0 17px;
      border-bottom: 1px solid var(--border-subtle);
    }

    &__body {
      padding: 20px 0 0;
    }
  }

  .category-item {
    min-height: 124px;
    padding: 20px;
    justify-content: flex-start;
    gap: 17px;
    border: 1px solid var(--border-subtle);
    border-radius: 15px;
    background: var(--surface-card);
    box-shadow: var(--shadow-xs);
    cursor: pointer;
    transition:
      transform 0.2s ease,
      border-color 0.2s ease,
      box-shadow 0.2s ease;

    &:hover {
      transform: translateY(-3px);
      border-color: rgba(var(--primary-color), 0.26);
      box-shadow: var(--shadow-sm);

      .icon {
        border-color: transparent;
        background: rgba(var(--primary-color), 0.13);
      }
    }

    .icon {
      width: 56px;
      height: 56px;
      flex: 0 0 56px;
      border: 0;
      border-radius: 15px;
      background: rgba(var(--primary-color), 0.08);
      transition: background-color 0.2s ease;
    }

    .text {
      width: auto;
      align-items: flex-start;
      gap: 8px;

      span {
        width: auto;
        max-width: 150px;
        color: var(--text-primary);
        font-size: 21px;
        font-weight: 700;
        text-align: left;

        &.link {
          color: rgb(var(--primary-color));
          font-size: 13px;
          font-weight: 600;
          text-decoration: none;
        }
      }

      .name {
        color: var(--text-tertiary);
        font-size: 11px;
      }
    }
  }

  .miscellaneous {
    .switch,
    .menu {
      height: 36px;
      overflow: hidden;
      border: 1px solid var(--border-subtle);
      border-radius: 9px;
      background: var(--surface-subtle);
    }

    .switch {
      width: 190px;

      span {
        color: var(--text-tertiary);
        border-color: var(--border-subtle);
        font-size: 11px;
      }
    }

    .menu .item {
      min-width: 56px;
      color: var(--text-tertiary);
      font-size: 11px;
    }

    .menu .active {
      border: 0;
      border-radius: 7px;
      color: #fff;
      background: rgb(var(--primary-color));
    }
  }

  .flow {
    .lefts {
      color: var(--text-tertiary);
      font-size: 11px;
    }

    .rights {
      .upper,
      .below {
        color: var(--text-tertiary);
        font-size: 11px;
      }
    }
  }

  .status-right {
    display: flex;
    align-items: center;
    height: 36px;
    border: 1px solid var(--border-subtle);
    border-radius: 9px;
    background: var(--surface-subtle);

    :deep(.el-select),
    :deep(.el-select__wrapper) {
      height: 100%;
      min-height: 0;
    }

    :deep(.el-select__wrapper) {
      display: flex;
      align-items: center;
    }
  }

  .norule {
    .status-title {
      margin: 14px 0 26px;
      font-size: 17px;
      font-weight: 650;
    }

    .status-menu {
      width: 100%;
      justify-content: center;

      .b1,
      .b2 {
        min-width: 112px;
        color: var(--text-tertiary);
        font-size: 11px;

        span {
          color: rgb(var(--primary-color));
          font-weight: 650;
        }
      }

      .b1 {
        border-color: var(--border-subtle);
      }
    }
  }
}

@media (max-width: 991px) {
  .home-container .basic-card__body > .chart-box {
    height: 240px;
    min-height: 240px;
    flex: 0 0 240px;
  }
}

@media (max-width: 900px) {
  .home-container {
    .dashboard-intro {
      align-items: flex-start;
      flex-direction: column;
    }

    .miscellaneous {
      height: auto;
      align-items: stretch;
      flex-direction: column;
      gap: 8px;
    }
  }
}

@media (max-width: 600px) {
  .home-container {
    .dashboard-intro {
      h2 {
        font-size: 21px;
      }
    }

    .basic-card {
      padding: 16px;
    }

    .category-item {
      min-height: 96px;
      margin-bottom: 12px;
      padding: 12px;
      gap: 10px;

      .icon {
        width: 32px;
        height: 40px;
        flex-basis: 32px;
      }

      .text {
        min-width: 0;

        span {
          max-width: 100%;
          overflow-wrap: anywhere;
        }
      }
    }

    .flow {
      align-items: flex-start;
      flex-direction: column;
      gap: 12px;

      .lefts {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        width: 100%;
        gap: 12px !important;

        :deep(> span) {
          display: none;
        }

        :deep(.el-space__item) {
          min-width: 0;
          overflow-wrap: anywhere;
        }
      }
    }

    .basic-card__body > .chart-box {
      height: 220px;
      min-height: 220px;
      flex: 0 0 220px;
    }

    .status-right {
      width: 140px;

      .el-select {
        width: 100% !important;
        margin-right: 0 !important;
      }
    }
  }
}
</style>
