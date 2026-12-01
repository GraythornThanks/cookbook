import { getCurrentInstance, onUnmounted, ref } from 'vue'

export interface UseDragSortOptions<T> {
  /** 列表项统一的选择器，用于测量每项真实渲染高度与间距 */
  selector: string
  /** 默认预估间距（px），实测后会以真实 DOM 间距覆盖 */
  gap?: number
  /** 默认预估单行高度（px），实测后会以真实 DOM 高度覆盖 */
  defaultHeight?: number
  /** 获取当前列表数组 */
  getList: () => T[]
  /** 拖拽越过邻项中线时同步交换两项位置 */
  onSwap: (fromIdx: number, toIdx: number) => void
  /** 松手落地且顺序发生改变时持久化保存 */
  onDrop?: () => void | Promise<void>
}

export function useDragSort<T>(options: UseDragSortOptions<T>) {
  const instance = getCurrentInstance()
  const draggingIdx = ref(-1)
  const dragOffsetY = ref(0)

  let anchorY = 0
  let didSwap = false
  let itemHeights: number[] = []
  let measuredGap = options.gap ?? 12

  function hapticTick() {
    try {
      if (typeof uni !== 'undefined' && typeof uni.vibrateShort === 'function') {
        uni.vibrateShort({ type: 'light', fail: () => {} })
      }
    } catch {
      // 浏览器端忽略震动
    }
  }

  function measureRects() {
    if (typeof uni === 'undefined' || typeof uni.createSelectorQuery !== 'function') return
    try {
      const q = instance
        ? uni.createSelectorQuery().in(instance.proxy)
        : uni.createSelectorQuery()
      q.selectAll(options.selector)
        .boundingClientRect((res) => {
          const rects = Array.isArray(res) ? res : res ? [res] : []
          if (rects.length > 0) {
            itemHeights = rects.map(r => r.height || options.defaultHeight || 62)
            if (rects.length >= 2 && rects[1].top !== undefined && rects[0].bottom !== undefined) {
              const g = rects[1].top - rects[0].bottom
              if (g >= 0 && g < 60) {
                measuredGap = g
              }
            }
          }
        })
        .exec()
    } catch {
      // 回退默认高度计算
    }
  }

  function getHeight(idx: number): number {
    return itemHeights[idx] || options.defaultHeight || 62
  }

  function startAt(idx: number, clientY: number) {
    const list = options.getList()
    if (idx < 0 || idx >= list.length || list.length <= 1) return
    draggingIdx.value = idx
    anchorY = clientY
    dragOffsetY.value = 0
    didSwap = false
    itemHeights = list.map(() => options.defaultHeight ?? 62)
    hapticTick()
    measureRects()
  }

  function moveTo(clientY: number) {
    let idx = draggingIdx.value
    if (idx < 0) return
    const list = options.getList()

    while (idx < list.length - 1) {
      const nextStep = getHeight(idx + 1) + measuredGap
      if (clientY - anchorY > nextStep * 0.55) {
        const tmp = itemHeights[idx]
        itemHeights[idx] = itemHeights[idx + 1]
        itemHeights[idx + 1] = tmp
        options.onSwap(idx, idx + 1)
        anchorY += nextStep
        idx += 1
        draggingIdx.value = idx
        didSwap = true
        hapticTick()
      } else {
        break
      }
    }

    while (idx > 0) {
      const prevStep = getHeight(idx - 1) + measuredGap
      if (clientY - anchorY < -prevStep * 0.55) {
        const tmp = itemHeights[idx]
        itemHeights[idx] = itemHeights[idx - 1]
        itemHeights[idx - 1] = tmp
        options.onSwap(idx, idx - 1)
        anchorY -= prevStep
        idx -= 1
        draggingIdx.value = idx
        didSwap = true
        hapticTick()
      } else {
        break
      }
    }

    dragOffsetY.value = clientY - anchorY
  }

  async function finishDrag() {
    if (draggingIdx.value < 0) return
    const changed = didSwap
    draggingIdx.value = -1
    dragOffsetY.value = 0
    didSwap = false
    if (changed && options.onDrop) {
      await options.onDrop()
    }
  }

  function extractTouchY(e: unknown): number | null {
    const ev = e as {
      touches?: Array<{ clientY?: number; pageY?: number }>
      changedTouches?: Array<{ clientY?: number; pageY?: number }>
    }
    const pt = ev?.touches?.[0] || ev?.changedTouches?.[0]
    if (!pt) return null
    return pt.clientY ?? pt.pageY ?? null
  }

  function onTouchStart(idx: number, e: unknown) {
    const y = extractTouchY(e)
    if (y === null) return
    startAt(idx, y)
  }

  function onTouchMove(e: unknown) {
    if (draggingIdx.value < 0) return
    const y = extractTouchY(e)
    if (y === null) return
    moveTo(y)
  }

  function onTouchEnd() {
    finishDrag()
  }

  // 桌面浏览器鼠标拖拽支持
  let cleanupMouse: (() => void) | null = null

  function onMouseDown(idx: number, e: unknown) {
    if (typeof window === 'undefined') return
    const me = e as { clientY?: number }
    if (typeof me?.clientY !== 'number') return
    startAt(idx, me.clientY)

    const onWinMove = (ev: MouseEvent) => {
      if (draggingIdx.value < 0) return
      ev.preventDefault()
      moveTo(ev.clientY)
    }
    const onWinUp = () => {
      if (cleanupMouse) cleanupMouse()
      finishDrag()
    }
    cleanupMouse = () => {
      window.removeEventListener('mousemove', onWinMove)
      window.removeEventListener('mouseup', onWinUp)
      cleanupMouse = null
    }
    window.addEventListener('mousemove', onWinMove, { passive: false })
    window.addEventListener('mouseup', onWinUp)
  }

  onUnmounted(() => {
    if (cleanupMouse) cleanupMouse()
  })

  function getItemStyle(idx: number): Record<string, string | number> {
    if (draggingIdx.value === idx) {
      return {
        transform: `translate3d(0, ${dragOffsetY.value}px, 0) scale(1.02)`,
        zIndex: 30,
        position: 'relative',
        boxShadow: '0 12px 28px rgba(38, 35, 34, 0.14)',
        borderColor: '#e06d3b',
        backgroundColor: '#ffffff',
      }
    }
    return {
      transition: draggingIdx.value >= 0 ? 'transform 160ms ease' : 'none',
    }
  }

  return {
    draggingIdx,
    dragOffsetY,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onMouseDown,
    getItemStyle,
  }
}
