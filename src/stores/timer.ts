import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { deviceAdapter } from '@/adapters/device'

const TIMER_STORAGE_KEY = 'cookbook_active_timers_v1'

export interface GlobalCookingTimer {
  key: string
  recipeId: string
  recipeTitle: string
  stepNo: number
  label: string
  totalSec: number
  /** 运行态的目标结束毫秒时间戳（基于真实时钟，切后台或刷新页面均不丢秒） */
  endAtMs: number
  remainingSec: number
  paused: boolean
}

export function makeTimerKey(recipeId: string, segKey: string): string {
  return `${recipeId}::${segKey}`
}

export function formatClock(sec: number): string {
  const safe = Math.max(0, sec)
  const m = Math.floor(safe / 60).toString().padStart(2, '0')
  const s = (safe % 60).toString().padStart(2, '0')
  return `${m}:${s}`
}

export const useTimerStore = defineStore('timer', () => {
  const timers = ref<GlobalCookingTimer[]>([])
  const pageForceAwake = ref(false)
  const keepScreenAwake = ref(false)
  let tickerHandle: ReturnType<typeof setInterval> | null = null
  let initialized = false

  const hasTimers = computed(() => timers.value.length > 0)
  const hasRunningTimers = computed(() => timers.value.some(t => !t.paused && t.remainingSec > 0))

  function persistTimers() {
    try {
      uni.setStorageSync(TIMER_STORAGE_KEY, JSON.stringify(timers.value))
    } catch {
      // ignore storage quota errors
    }
  }

  async function syncWakeLock() {
    const shouldWake = pageForceAwake.value || hasRunningTimers.value
    if (shouldWake && !keepScreenAwake.value) {
      keepScreenAwake.value = await deviceAdapter.setKeepScreenOn(true)
    } else if (!shouldWake && keepScreenAwake.value) {
      await deviceAdapter.setKeepScreenOn(false)
      keepScreenAwake.value = false
    }
  }

  function tickNow() {
    const now = Date.now()
    const expired: GlobalCookingTimer[] = []

    for (const t of timers.value) {
      if (!t.paused) {
        const left = Math.max(0, Math.ceil((t.endAtMs - now) / 1000))
        t.remainingSec = left
        if (left === 0) {
          expired.push(t)
        }
      }
    }

    if (expired.length > 0) {
      deviceAdapter.vibrateAlert()
      for (const done of expired) {
        timers.value = timers.value.filter(item => item.key !== done.key)
        uni.showModal({
          title: '⏰ 烹饪计时完成！',
          content: `「${done.recipeTitle}」步骤 ${done.stepNo}（${done.label}）时间到啦！`,
          showCancel: false,
        })
      }
      persistTimers()
      syncWakeLock()
    }

    if (timers.value.length === 0 && tickerHandle) {
      clearInterval(tickerHandle)
      tickerHandle = null
    }
  }

  function ensureTicker() {
    if (tickerHandle) return
    tickerHandle = setInterval(tickNow, 500)
  }

  async function initTimers() {
    if (initialized) return
    initialized = true
    try {
      const raw = uni.getStorageSync(TIMER_STORAGE_KEY)
      if (raw) {
        const parsed = (typeof raw === 'string' ? JSON.parse(raw) : raw) as GlobalCookingTimer[]
        if (Array.isArray(parsed) && parsed.length > 0) {
          const now = Date.now()
          timers.value = parsed
            .map((t) => {
              if (t.paused) return t
              const left = Math.max(0, Math.ceil((t.endAtMs - now) / 1000))
              return { ...t, remainingSec: left }
            })
            .filter(t => t.remainingSec > 0)
          persistTimers()
        }
      }
    } catch {
      timers.value = []
    }

    if (timers.value.length > 0) {
      ensureTicker()
      await syncWakeLock()
    }
  }

  async function setPageKeepAwake(enable: boolean) {
    pageForceAwake.value = enable
    await syncWakeLock()
  }

  async function tapRecipeTimeTag(params: {
    recipeId: string
    recipeTitle: string
    stepNo: number
    segKey: string
    label: string
    seconds: number
  }) {
    await initTimers()
    const key = makeTimerKey(params.recipeId, params.segKey)
    const existing = timers.value.find(t => t.key === key)

    if (existing) {
      togglePause(key)
      return
    }

    const now = Date.now()
    timers.value.push({
      key,
      recipeId: params.recipeId,
      recipeTitle: params.recipeTitle,
      stepNo: params.stepNo,
      label: params.label,
      totalSec: params.seconds,
      endAtMs: now + params.seconds * 1000,
      remainingSec: params.seconds,
      paused: false,
    })

    persistTimers()
    ensureTicker()
    await syncWakeLock()
    uni.showToast({
      title: `已开启计时：${formatClock(params.seconds)}`,
      icon: 'none',
    })
  }

  async function togglePause(key: string) {
    const target = timers.value.find(t => t.key === key)
    if (!target) return

    if (target.paused) {
      target.paused = false
      target.endAtMs = Date.now() + target.remainingSec * 1000
      ensureTicker()
      uni.showToast({ title: '继续计时', icon: 'none' })
    } else {
      target.remainingSec = Math.max(1, Math.ceil((target.endAtMs - Date.now()) / 1000))
      target.paused = true
      uni.showToast({ title: '已暂停计时', icon: 'none' })
    }
    persistTimers()
    await syncWakeLock()
  }

  function addSeconds(key: string, deltaSec: number) {
    const target = timers.value.find(t => t.key === key)
    if (!target) return
    if (target.paused) {
      target.remainingSec = Math.max(5, target.remainingSec + deltaSec)
    } else {
      const now = Date.now()
      target.endAtMs = Math.max(now + 5000, target.endAtMs + deltaSec * 1000)
      target.remainingSec = Math.max(5, Math.ceil((target.endAtMs - now) / 1000))
    }
    persistTimers()
  }

  async function removeTimer(key: string) {
    timers.value = timers.value.filter(t => t.key !== key)
    persistTimers()
    await syncWakeLock()
  }

  function getTimer(recipeId: string, segKey: string): GlobalCookingTimer | undefined {
    return timers.value.find(t => t.key === makeTimerKey(recipeId, segKey))
  }

  return {
    timers,
    keepScreenAwake,
    hasTimers,
    hasRunningTimers,
    initTimers,
    setPageKeepAwake,
    tapRecipeTimeTag,
    togglePause,
    addSeconds,
    removeTimer,
    getTimer,
    formatClock,
  }
})
