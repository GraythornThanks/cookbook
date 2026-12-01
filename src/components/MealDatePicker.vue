<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'

const props = withDefaults(
  defineProps<{
    modelValue: string
    variant?: 'soft' | 'white'
  }>(),
  {
    variant: 'soft',
  },
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
}>()

const WEEK_HEADERS = ['一', '二', '三', '四', '五', '六', '日'] as const
const WEEK_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const

const open = ref(false)
const viewYear = ref(2026)
const viewMonth = ref(12) // 1-12

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function toYmd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

function parseYmd(raw: string): Date {
  const m = raw?.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) {
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  }
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

function getTodayDate(): Date {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

function addDays(base: Date, delta: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + delta)
}

const todayYmd = computed(() => toYmd(getTodayDate()))

const displaySuffix = computed(() => {
  const target = parseYmd(props.modelValue)
  const today = getTodayDate()
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000)
  const wk = WEEK_NAMES[target.getDay()]
  if (diffDays === 0) return `今天 · ${wk}`
  if (diffDays === 1) return `明天 · ${wk}`
  if (diffDays === 2) return `后天 · ${wk}`
  return wk
})

const quickPresets = computed(() => {
  const today = getTodayDate()
  // 计算即将到来的周六与周日（周一至周五指向本周六/日；周六当天显示周六/周日；周日显示今天与下周六）
  const dayOfWeek = today.getDay() // 0=周日, 6=周六
  const daysUntilSat = dayOfWeek === 0 ? 6 : 6 - dayOfWeek
  const satDate = addDays(today, daysUntilSat)
  const sunDate = dayOfWeek === 0 ? today : addDays(satDate, 1)

  const list: Array<{ label: string; ymd: string }> = [
    { label: '今天', ymd: toYmd(today) },
    { label: '明天', ymd: toYmd(addDays(today, 1)) },
    { label: '后天', ymd: toYmd(addDays(today, 2)) },
  ]

  const existing = new Set(list.map(i => i.ymd))
  const satYmd = toYmd(satDate)
  if (!existing.has(satYmd)) {
    list.push({ label: '周六', ymd: satYmd })
    existing.add(satYmd)
  }
  const sunYmd = toYmd(sunDate)
  if (!existing.has(sunYmd)) {
    list.push({ label: '周日', ymd: sunYmd })
  }
  return list
})

interface CalendarCell {
  ymd: string
  day: number
  inMonth: boolean
  isToday: boolean
  isSelected: boolean
  isWeekend: boolean
}

const calendarCells = computed<CalendarCell[]>(() => {
  const y = viewYear.value
  const m = viewMonth.value // 1-12
  const firstOfMonth = new Date(y, m - 1, 1)
  // 转换为周一起始偏移：周一=0 ... 周日=6
  const startOffset = (firstOfMonth.getDay() + 6) % 7
  const gridStart = new Date(y, m - 1, 1 - startOffset)

  const daysInMonth = new Date(y, m, 0).getDate()
  const totalCells = startOffset + daysInMonth > 35 ? 42 : 35

  const cells: CalendarCell[] = []
  for (let i = 0; i < totalCells; i += 1) {
    const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i)
    const ymd = toYmd(d)
    const dow = d.getDay()
    cells.push({
      ymd,
      day: d.getDate(),
      inMonth: d.getMonth() === m - 1 && d.getFullYear() === y,
      isToday: ymd === todayYmd.value,
      isSelected: ymd === props.modelValue,
      isWeekend: dow === 0 || dow === 6,
    })
  }
  return cells
})

function syncViewToValue() {
  const d = parseYmd(props.modelValue)
  viewYear.value = d.getFullYear()
  viewMonth.value = d.getMonth() + 1
}

watch(
  () => props.modelValue,
  () => {
    if (!open.value) syncViewToValue()
  },
  { immediate: true },
)

function openPicker() {
  syncViewToValue()
  open.value = true
}

function shiftMonth(delta: number) {
  const next = new Date(viewYear.value, viewMonth.value - 1 + delta, 1)
  viewYear.value = next.getFullYear()
  viewMonth.value = next.getMonth() + 1
}

function selectDate(ymd: string) {
  emit('update:modelValue', ymd)
  open.value = false
}
</script>

<template>
  <view class="inline-block">
    <!-- 日期触发胶囊 -->
    <view
      class="date-trigger rounded-xl px-3 py-1.5 text-sm text-ink font-medium inline-flex items-center gap-1.5 border"
      :class="
        variant === 'white'
          ? 'bg-white border-gray-200'
          : 'bg-gray-50 border-gray-200'
      "
      @click="openPicker"
    >
      <AppIcon name="calendar" :size="16" color="#e06d3b" />
      <text class="tabular-nums font-semibold">{{ modelValue }}</text>
      <text class="text-xs text-muted">{{ displaySuffix }}</text>
    </view>

    <!-- 定制暖色中文月历弹层 -->
    <view
      v-if="open"
      class="cal-mask"
      @click="open = false"
      @touchmove.stop.prevent
    >
      <view class="cal-sheet" @click.stop>
        <!-- 顶部快捷日期芯片 + 关闭 -->
        <view class="cal-preset-bar flex items-center justify-between gap-2">
          <view class="flex items-center gap-1.5 flex-wrap">
            <text
              v-for="p in quickPresets"
              :key="p.ymd"
              class="cal-preset-chip"
              :class="{ 'is-active': modelValue === p.ymd }"
              @click="selectDate(p.ymd)"
            >
              {{ p.label }}
            </text>
          </view>
          <view class="cal-nav-btn" @click="open = false">
            <AppIcon name="close" :size="16" color="#7a736e" />
          </view>
        </view>

        <!-- 月份切换栏 -->
        <view class="flex items-center justify-between px-1 pt-2 pb-1">
          <view class="cal-nav-btn" @click="shiftMonth(-1)">
            <AppIcon name="arrow-left" :size="17" color="#262322" />
          </view>
          <text class="text-base font-bold text-ink tabular-nums tracking-wide">
            {{ viewYear }}年 {{ viewMonth }}月
          </text>
          <view class="cal-nav-btn" @click="shiftMonth(1)">
            <AppIcon name="arrow-right" :size="17" color="#262322" />
          </view>
        </view>

        <!-- 星期表头（周一起始） -->
        <view class="cal-grid cal-week-head">
          <text
            v-for="(wk, idx) in WEEK_HEADERS"
            :key="wk"
            class="cal-week-label"
            :class="{ 'is-weekend': idx >= 5 }"
          >
            {{ wk }}
          </text>
        </view>

        <!-- 日期网格：单击即选并关闭 -->
        <view class="cal-grid">
          <view
            v-for="cell in calendarCells"
            :key="cell.ymd"
            class="cal-day-cell"
            :class="{
              'is-outside': !cell.inMonth,
              'is-today': cell.isToday && !cell.isSelected,
              'is-selected': cell.isSelected,
              'is-weekend': cell.isWeekend && cell.inMonth && !cell.isSelected,
            }"
            @click="selectDate(cell.ymd)"
          >
            <text class="tabular-nums">{{ cell.day }}</text>
            <view v-if="cell.isToday" class="cal-today-dot" />
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.date-trigger:active {
  background-color: #fff3ec;
  border-color: #e06d3b;
}

.cal-mask {
  position: fixed;
  inset: 0;
  z-index: 999;
  background-color: rgba(38, 35, 34, 0.36);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  box-sizing: border-box;
}

.cal-sheet {
  width: 100%;
  max-width: 340px;
  background-color: #ffffff;
  border-radius: 24px;
  padding: 16px;
  box-shadow: 0 18px 42px rgba(38, 35, 34, 0.18);
  border: 1px solid #ede8e0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  box-sizing: border-box;
  animation: cal-pop 0.16s cubic-bezier(0.2, 0.8, 0.2, 1);
}

@keyframes cal-pop {
  from {
    opacity: 0;
    transform: scale(0.96) translateY(6px);
  }
  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}

.cal-preset-bar {
  padding-bottom: 10px;
  border-bottom: 1px solid #f2eee8;
}

.cal-preset-chip {
  padding: 5px 11px;
  border-radius: 9999px;
  font-size: 13px;
  font-weight: 600;
  color: #57524e;
  background-color: #f5f2ed;
}

.cal-preset-chip.is-active {
  background-color: #e06d3b;
  color: #ffffff;
}

.cal-nav-btn {
  width: 34px;
  height: 34px;
  border-radius: 12px;
  background-color: #f6f3ee;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.cal-nav-btn:active {
  background-color: #fff3ec;
}

.cal-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
}

.cal-week-head {
  padding: 4px 0 2px;
}

.cal-week-label {
  text-align: center;
  font-size: 12px;
  font-weight: 600;
  color: #8a827c;
}

.cal-week-label.is-weekend {
  color: #c96438;
}

.cal-day-cell {
  position: relative;
  height: 40px;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  font-size: 15px;
  font-weight: 600;
  color: #262322;
  box-sizing: border-box;
}

.cal-day-cell:active {
  background-color: #fff3ec;
}

.cal-day-cell.is-weekend {
  color: #b85328;
}

.cal-day-cell.is-outside {
  color: #cfc8c0;
  font-weight: 400;
}

.cal-day-cell.is-today {
  background-color: #fff3ec;
  color: #e06d3b;
  border: 1.5px solid rgba(224, 109, 59, 0.45);
  font-weight: 700;
}

.cal-day-cell.is-selected {
  background-color: #e06d3b;
  color: #ffffff;
  font-weight: 700;
  box-shadow: 0 4px 10px rgba(224, 109, 59, 0.28);
}

.cal-today-dot {
  position: absolute;
  bottom: 4px;
  width: 4px;
  height: 4px;
  border-radius: 9999px;
  background-color: currentColor;
}
</style>
