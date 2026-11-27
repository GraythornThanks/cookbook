import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { repository } from '@/adapters/repository'
import { aggregateShoppingList } from '@/core/aggregator'
import { DEFAULT_PANTRY_STAPLES, normalizeIngredient } from '@/core/dict/ingredients'
import { matchRecipesByFridge } from '@/core/matcher'
import { detectRecipeTabooConflicts, type TabooConflict } from '@/core/taboo'
import type {
  EventStatus,
  FridgeItem,
  MealEvent,
  MealSlot,
  ShoppingItem,
} from '@/types/domain'
import { useAuthStore } from './auth'
import { useRecipeStore } from './recipe'

export interface EventConflictSummary {
  recipeId: string
  recipeTitle: string
  conflicts: TabooConflict[]
}

export const useKitchenStore = defineStore('kitchen', () => {
  const events = ref<MealEvent[]>([])
  const activeEventId = ref<string>('')
  const fridgeItems = ref<FridgeItem[]>([])
  const shoppingItems = ref<ShoppingItem[]>([])
  const pantryStaples = ref<string[]>([...DEFAULT_PANTRY_STAPLES])
  const dinerNickname = ref<string>('')
  const initialized = ref(false)

  const recipeStore = useRecipeStore()
  const authStore = useAuthStore()

  const ongoingEvents = computed(() => events.value.filter(e => e.status !== 'done'))
  const archivedEvents = computed(() => events.value.filter(e => e.status === 'done'))

  const activeEvent = computed<MealEvent | null>(() => {
    if (events.value.length === 0) return null
    return (
      events.value.find(e => e.id === activeEventId.value)
      || ongoingEvents.value[0]
      || events.value[0]
      || null
    )
  })

  const activeOrderedIds = computed(
    () => new Set(activeEvent.value?.orderedDishes.map(d => d.recipeId) || []),
  )

  // 当前正在进行中的点菜饭局（供私房菜本首页「+」快捷加菜优先定位）
  const orderingEvent = computed<MealEvent | null>(() => {
    if (activeEvent.value && activeEvent.value.status !== 'done') {
      return activeEvent.value
    }
    return ongoingEvents.value[0] || null
  })

  const orderingDishIds = computed(
    () => new Set(orderingEvent.value?.orderedDishes.map(d => d.recipeId) || []),
  )

  const activeEventTabooSummary = computed<EventConflictSummary[]>(() => {
    const evt = activeEvent.value
    if (!evt) return []
    const result: EventConflictSummary[] = []
    for (const dish of evt.orderedDishes) {
      const recipe = recipeStore.getById(dish.recipeId)
      if (!recipe) continue
      const conflicts = detectRecipeTabooConflicts(recipe, authStore.friendTaboos)
      if (conflicts.length > 0) {
        result.push({
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          conflicts,
        })
      }
    }
    return result
  })

  const fridgeMatches = computed(() =>
    matchRecipesByFridge(recipeStore.visibleRecipes, fridgeItems.value, pantryStaples.value),
  )

  const groupedShopping = computed(() => {
    const groups = new Map<string, ShoppingItem[]>()
    for (const item of shoppingItems.value) {
      const groupName = item.isStaple ? '常备调料（可核对）' : item.category
      const arr = groups.get(groupName) || []
      arr.push(item)
      groups.set(groupName, arr)
    }
    return Array.from(groups.entries())
  })

  function syncOrderTabBadge(): void {
    if (typeof uni === 'undefined') return
    const count = orderingEvent.value?.orderedDishes.length || 0
    try {
      if (count > 0 && typeof uni.setTabBarBadge === 'function') {
        uni.setTabBarBadge({ index: 1, text: String(count), fail: () => {} })
      } else if (count === 0 && typeof uni.removeTabBarBadge === 'function') {
        uni.removeTabBarBadge({ index: 1, fail: () => {} })
      }
    } catch {
      // 非 TabBar 页面或单元测试环境下静默忽略
    }
  }

  async function persistEvents(): Promise<void> {
    await repository.saveEvents(events.value)
    if (activeEventId.value) {
      await repository.saveActiveEventId(activeEventId.value)
    }
    syncOrderTabBadge()
  }

  async function ensureInitialized(): Promise<void> {
    if (initialized.value) return
    await Promise.all([recipeStore.ensureLoaded(), authStore.initAuth()])
    const [loadedEvents, savedActiveId, loadedFridge, loadedShopping] = await Promise.all([
      repository.listEvents(),
      repository.getActiveEventId(),
      repository.listFridgeItems(),
      repository.getShoppingList(),
    ])
    events.value = loadedEvents
    activeEventId.value =
      loadedEvents.some(e => e.id === savedActiveId)
        ? savedActiveId
        : loadedEvents[0]?.id || ''
    fridgeItems.value = loadedFridge
    shoppingItems.value = loadedShopping
    initialized.value = true
    syncOrderTabBadge()
  }

  async function selectEvent(eventId: string): Promise<void> {
    await ensureInitialized()
    if (events.value.some(e => e.id === eventId)) {
      activeEventId.value = eventId
      await repository.saveActiveEventId(eventId)
    }
  }

  async function createEvent(payload: {
    eventType: 'daily' | 'gathering'
    title: string
    mealDate: string
    mealSlot: MealSlot
    headcount?: number
  }): Promise<MealEvent> {
    await ensureInitialized()
    const cleanTitle =
      payload.title.trim()
      || (payload.eventType === 'gathering' ? '好友聚餐点菜局' : `${payload.mealSlot}备餐`)
    const created: MealEvent = {
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      eventType: payload.eventType,
      title: cleanTitle,
      mealDate: payload.mealDate || new Date().toISOString().slice(0, 10),
      mealSlot: payload.mealSlot,
      headcount: payload.headcount && payload.headcount > 0 ? payload.headcount : undefined,
      orderedDishes: [],
      status: 'open',
      createdAt: new Date().toISOString().slice(0, 10),
    }
    events.value.unshift(created)
    activeEventId.value = created.id
    await persistEvents()
    return created
  }

  async function updateEventMeta(
    eventId: string,
    patch: {
      eventType?: 'daily' | 'gathering'
      title?: string
      mealDate?: string
      mealSlot?: MealSlot
      headcount?: number | undefined
    },
  ): Promise<void> {
    const target = events.value.find(e => e.id === eventId)
    if (!target) return
    if (patch.eventType) target.eventType = patch.eventType
    if (patch.title !== undefined && patch.title.trim()) target.title = patch.title.trim()
    if (patch.mealDate) target.mealDate = patch.mealDate
    if (patch.mealSlot) target.mealSlot = patch.mealSlot
    if ('headcount' in patch) {
      target.headcount = patch.headcount && patch.headcount > 0 ? patch.headcount : undefined
    }
    await persistEvents()
  }

  async function setEventStatus(eventId: string, nextStatus: EventStatus): Promise<void> {
    const target = events.value.find(e => e.id === eventId)
    if (!target) return
    target.status = nextStatus
    await persistEvents()
  }

  async function cloneEventAsNew(sourceEventId: string): Promise<MealEvent | null> {
    const src = events.value.find(e => e.id === sourceEventId)
    if (!src) return null
    const cloned: MealEvent = {
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      eventType: src.eventType,
      title: `${src.title.replace(/（复刻）$/, '')}（复刻）`,
      mealDate: new Date().toISOString().slice(0, 10),
      mealSlot: src.mealSlot,
      headcount: src.headcount,
      orderedDishes: src.orderedDishes.map(d => ({
        recipeId: d.recipeId,
        portions: d.portions && d.portions > 0 ? d.portions : 1,
        orderedBy: d.orderedBy,
        note: d.note,
      })),
      status: 'open',
      createdAt: new Date().toISOString().slice(0, 10),
    }
    events.value.unshift(cloned)
    activeEventId.value = cloned.id
    await persistEvents()
    return cloned
  }

  async function deleteEvent(eventId: string): Promise<void> {
    events.value = events.value.filter(e => e.id !== eventId)
    if (events.value.length === 0) {
      await createEvent({
        eventType: 'gathering',
        title: '新一场点菜局',
        mealDate: new Date().toISOString().slice(0, 10),
        mealSlot: '家宴聚餐',
      })
      return
    }
    if (!events.value.some(e => e.id === activeEventId.value)) {
      activeEventId.value = ongoingEvents.value[0]?.id || events.value[0].id
    }
    await persistEvents()
  }

  function resolveDefaultOrderer(fallback?: string): string {
    if (fallback?.trim()) return fallback.trim()
    if (dinerNickname.value.trim()) return dinerNickname.value.trim()
    return authStore.isOwner ? '主理人' : '好友'
  }

  async function addDishToEvent(
    recipeId: string,
    orderedBy?: string,
    note = '',
  ): Promise<'added' | 'exists' | 'locked'> {
    await ensureInitialized()
    // 若当前查看的是已归档历史饭局，优先切到进行中的第一场饭局或自动新建
    let targetEvt = activeEvent.value
    if (!targetEvt || targetEvt.status === 'done') {
      if (ongoingEvents.value.length > 0) {
        targetEvt = ongoingEvents.value[0]
        activeEventId.value = targetEvt.id
      } else {
        targetEvt = await createEvent({
          eventType: 'daily',
          title: '今日菜单',
          mealDate: new Date().toISOString().slice(0, 10),
          mealSlot: '晚餐',
        })
      }
    }

    if (targetEvt.status === 'locked') {
      return 'locked'
    }

    const existing = targetEvt.orderedDishes.find(d => d.recipeId === recipeId)
    if (existing) {
      if (note.trim()) existing.note = note.trim()
      await persistEvents()
      return 'exists'
    }

    targetEvt.orderedDishes.push({
      recipeId,
      portions: 1,
      orderedBy: resolveDefaultOrderer(orderedBy),
      note: note.trim() || undefined,
    })
    await persistEvents()
    return 'added'
  }

  async function toggleDishInActiveEvent(
    recipeId: string,
    orderedBy?: string,
  ): Promise<'added' | 'removed' | 'locked'> {
    await ensureInitialized()
    const evt = activeEvent.value
    if (!evt || evt.status !== 'open') return 'locked'

    const exists = evt.orderedDishes.some(d => d.recipeId === recipeId)
    if (exists) {
      evt.orderedDishes = evt.orderedDishes.filter(d => d.recipeId !== recipeId)
      await persistEvents()
      return 'removed'
    }

    evt.orderedDishes.push({
      recipeId,
      portions: 1,
      orderedBy: resolveDefaultOrderer(orderedBy),
    })
    await persistEvents()
    return 'added'
  }

  async function quickToggleDishForOngoingEvent(
    recipeId: string,
    orderedBy?: string,
  ): Promise<{ action: 'added' | 'removed' | 'locked'; eventTitle: string }> {
    await ensureInitialized()
    let target = orderingEvent.value
    if (!target) {
      target = await createEvent({
        eventType: 'gathering',
        title: '今日点菜局',
        mealDate: new Date().toISOString().slice(0, 10),
        mealSlot: '家宴聚餐',
      })
    } else if (activeEventId.value !== target.id) {
      activeEventId.value = target.id
    }

    if (target.status === 'locked') {
      return { action: 'locked', eventTitle: target.title }
    }

    const exists = target.orderedDishes.some(d => d.recipeId === recipeId)
    if (exists) {
      target.orderedDishes = target.orderedDishes.filter(d => d.recipeId !== recipeId)
      await persistEvents()
      return { action: 'removed', eventTitle: target.title }
    }

    target.orderedDishes.push({
      recipeId,
      portions: 1,
      orderedBy: resolveDefaultOrderer(orderedBy),
    })
    await persistEvents()
    return { action: 'added', eventTitle: target.title }
  }

  async function adjustDishPortions(recipeId: string, delta: number): Promise<void> {
    const evt = activeEvent.value
    if (!evt || evt.status !== 'open') return
    const dish = evt.orderedDishes.find(d => d.recipeId === recipeId)
    if (!dish) return
    const current = dish.portions && dish.portions > 0 ? dish.portions : 1
    const next = current + delta
    if (next <= 0) {
      evt.orderedDishes = evt.orderedDishes.filter(d => d.recipeId !== recipeId)
    } else {
      dish.portions = Math.min(next, 10)
    }
    await persistEvents()
  }

  async function updateDishOrderInfo(
    recipeId: string,
    patch: { orderedBy?: string; note?: string },
  ): Promise<void> {
    const evt = activeEvent.value
    if (!evt) return
    const dish = evt.orderedDishes.find(d => d.recipeId === recipeId)
    if (!dish) return
    if (patch.orderedBy !== undefined) {
      dish.orderedBy = patch.orderedBy.trim() || resolveDefaultOrderer()
    }
    if (patch.note !== undefined) {
      dish.note = patch.note.trim() || undefined
    }
    await persistEvents()
  }

  async function moveOrderedDish(idx: number, delta: number): Promise<void> {
    const evt = activeEvent.value
    if (!evt || evt.status !== 'open') return
    const targetIdx = idx + delta
    if (targetIdx < 0 || targetIdx >= evt.orderedDishes.length) return
    const temp = evt.orderedDishes[idx]
    evt.orderedDishes[idx] = evt.orderedDishes[targetIdx]
    evt.orderedDishes[targetIdx] = temp
    await persistEvents()
  }

  async function removeDishFromEvent(recipeId: string): Promise<void> {
    const evt = activeEvent.value
    if (!evt || evt.status !== 'open') return
    evt.orderedDishes = evt.orderedDishes.filter(d => d.recipeId !== recipeId)
    await persistEvents()
  }

  function buildEventShareText(evt: MealEvent | null = activeEvent.value): string {
    if (!evt) return ''
    const headStr = evt.headcount ? ` · ${evt.headcount}人` : ''
    const statusMap: Record<EventStatus, string> = {
      open: '点菜中',
      locked: '已截单',
      done: '已归档',
    }
    const header = `【${evt.title}】(${statusMap[evt.status]})\n日期：${evt.mealDate} · ${evt.mealSlot}${headStr}`

    const dishLines = evt.orderedDishes.map((d, idx) => {
      const r = recipeStore.getById(d.recipeId)
      const name = r?.title || d.recipeId
      const sig = r?.isSignature ? ' [招牌]' : ''
      const portionStr = d.portions && d.portions > 1 ? ` ×${d.portions}份` : ''
      const notePart = d.note ? `：${d.note}` : ''
      return `${idx + 1}. ${name}${sig}${portionStr}（${d.orderedBy}${notePart}）`
    })

    const conflictLines = activeEventTabooSummary.value.map((c) => {
      const detail = c.conflicts
        .map(hit => `${hit.person}[${hit.reason}]含${hit.matchedItems.join('/')}`)
        .join('；')
      return `⚠️ ${c.recipeTitle}：${detail}`
    })

    const sections = [
      header,
      dishLines.length > 0 ? dishLines.join('\n') : '（暂未点菜，快来挑想吃的拿手菜！）',
    ]
    if (conflictLines.length > 0) {
      sections.push(conflictLines.join('\n'))
    }
    sections.push(`共 ${evt.orderedDishes.length} 道菜`)
    return sections.join('\n──────────\n')
  }

  async function rebuildShoppingFromEvent(eventId?: string): Promise<void> {
    await ensureInitialized()
    const target = eventId
      ? events.value.find(e => e.id === eventId)
      : activeEvent.value
    if (!target) return

    const plans = target.orderedDishes
      .map((dish) => {
        const recipe = recipeStore.getById(dish.recipeId)
        if (!recipe) return null
        return {
          recipe,
          portions: dish.portions && dish.portions > 0 ? dish.portions : 1,
        }
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))

    shoppingItems.value = aggregateShoppingList(plans, pantryStaples.value, fridgeItems.value)
    await repository.saveShoppingList(shoppingItems.value)
  }

  async function toggleShoppingCheck(id: string): Promise<void> {
    const target = shoppingItems.value.find(i => i.id === id)
    if (target) {
      target.checked = !target.checked
      await repository.saveShoppingList(shoppingItems.value)
    }
  }

  async function restockCheckedToFridge(): Promise<number> {
    const checkedGoods = shoppingItems.value.filter(i => i.checked && !i.isStaple)
    if (checkedGoods.length === 0) return 0

    for (const good of checkedGoods) {
      const norm = normalizeIngredient(good.standardName)
      const expire = new Date()
      expire.setDate(expire.getDate() + norm.defaultShelfDays)
      const expireDate = expire.toISOString().slice(0, 10)

      const exist = fridgeItems.value.find(f => f.standardName === good.standardName)
      if (exist) {
        exist.quantity += good.totalAmount || 1
        exist.expireDate = expireDate
      } else {
        fridgeItems.value.unshift({
          id: `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          standardName: good.standardName,
          category: good.category,
          quantity: good.totalAmount || 1,
          unit: good.unit || '份',
          expireDate,
        })
      }
    }

    shoppingItems.value = shoppingItems.value.filter(i => !i.checked)
    await repository.saveFridgeItems(fridgeItems.value)
    await repository.saveShoppingList(shoppingItems.value)
    return checkedGoods.length
  }

  async function addQuickFridgeItem(rawName: string, quantity = 1, unit = '份'): Promise<void> {
    const norm = normalizeIngredient(rawName)
    const expire = new Date()
    expire.setDate(expire.getDate() + norm.defaultShelfDays)
    fridgeItems.value.unshift({
      id: `f-${Date.now()}`,
      standardName: norm.standardName,
      category: norm.category,
      quantity,
      unit,
      expireDate: expire.toISOString().slice(0, 10),
    })
    await repository.saveFridgeItems(fridgeItems.value)
  }

  async function removeFridgeItem(id: string): Promise<void> {
    fridgeItems.value = fridgeItems.value.filter(i => i.id !== id)
    await repository.saveFridgeItems(fridgeItems.value)
  }

  return {
    events,
    activeEventId,
    ongoingEvents,
    archivedEvents,
    activeEvent,
    activeOrderedIds,
    orderingEvent,
    orderingDishIds,
    activeEventTabooSummary,
    dinerNickname,
    fridgeItems,
    shoppingItems,
    pantryStaples,
    fridgeMatches,
    groupedShopping,
    ensureInitialized,
    syncOrderTabBadge,
    selectEvent,
    createEvent,
    updateEventMeta,
    setEventStatus,
    cloneEventAsNew,
    deleteEvent,
    addDishToEvent,
    toggleDishInActiveEvent,
    quickToggleDishForOngoingEvent,
    adjustDishPortions,
    updateDishOrderInfo,
    moveOrderedDish,
    removeDishFromEvent,
    buildEventShareText,
    rebuildShoppingFromEvent,
    toggleShoppingCheck,
    restockCheckedToFridge,
    addQuickFridgeItem,
    removeFridgeItem,
  }
})
