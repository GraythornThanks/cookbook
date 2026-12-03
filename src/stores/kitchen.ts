import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  repository,
  STORAGE_KEYS,
  type FriendOrderMutateParams,
  type InviteLandingPayload,
} from '@/adapters/repository'
import { aggregateShoppingList } from '@/core/aggregator'
import {
  AISLE_ORDER,
  classifyShoppingMisc,
  DEFAULT_PANTRY_STAPLES,
  inferDefaultStorageZone,
  isNonStockableMisc,
  normalizeIngredient,
  QUICK_FRIDGE_PICKS,
  QUICK_SHOPPING_MISC,
} from '@/core/dict/ingredients'
import { matchRecipesByFridge } from '@/core/matcher'
import { parseFreeIngredientLine } from '@/core/parser'
import { detectRecipeTabooConflicts, type TabooConflict } from '@/core/taboo'
import type {
  AisleCategory,
  EventStatus,
  FridgeItem,
  MealEvent,
  MealSlot,
  ShoppingItem,
  StorageZone,
} from '@/types/domain'
import { useAuthStore } from './auth'
import { useRecipeStore } from './recipe'

export interface EventConflictSummary {
  recipeId: string
  recipeTitle: string
  conflicts: TabooConflict[]
}

const STORAGE_ZONES: StorageZone[] = ['冷藏', '冷冻', '常温']

export const useKitchenStore = defineStore('kitchen', () => {
  const events = ref<MealEvent[]>([])
  const activeEventId = ref<string>('')
  const fridgeItems = ref<FridgeItem[]>([])
  const shoppingItems = ref<ShoppingItem[]>([])
  const pantryStaples = ref<string[]>([...DEFAULT_PANTRY_STAPLES])
  const quickMiscItems = ref<string[]>([...QUICK_SHOPPING_MISC])
  const quickFridgePicks = ref<Record<StorageZone, string[]>>({
    冷藏: [...QUICK_FRIDGE_PICKS.冷藏],
    冷冻: [...QUICK_FRIDGE_PICKS.冷冻],
    常温: [...QUICK_FRIDGE_PICKS.常温],
  })
  const aisleCategories = ref<string[]>([...AISLE_ORDER])
  const ingredientZoneMap = ref<Record<string, AisleCategory>>({})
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
    matchRecipesByFridge(recipeStore.browseableRecipes, fridgeItems.value, []),
  )

  const fridgeNameSet = computed(
    () => new Set(fridgeItems.value.map(i => i.standardName)),
  )

  const fridgeByZone = computed(() => {
    return STORAGE_ZONES.map((zone) => {
      const list = fridgeItems.value
        .filter(item => (item.zone || inferDefaultStorageZone(item.standardName, item.category)) === zone)
        .sort((a, b) => Number(Boolean(b.urgent)) - Number(Boolean(a.urgent)))
      return { zone, items: list }
    }).filter(g => g.items.length > 0)
  })

  // 待买超市分区清单（已取消常备底料自动折叠，全部直接按区域归组展示）
  const activeShoppingItems = computed(() => shoppingItems.value)

  const stapleShoppingItems = computed<ShoppingItem[]>(() => [])

  const groupedShopping = computed(() => {
    const groups = new Map<AisleCategory, ShoppingItem[]>()
    for (const item of activeShoppingItems.value) {
      const arr = groups.get(item.category) || []
      arr.push(item)
      groups.set(item.category, arr)
    }
    const orderedKeys: string[] = [...aisleCategories.value]
    for (const key of groups.keys()) {
      if (!orderedKeys.includes(key)) {
        orderedKeys.push(key)
      }
    }
    return orderedKeys
      .filter(cat => groups.has(cat))
      .map(cat => [cat, groups.get(cat)!] as [AisleCategory, ShoppingItem[]])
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
      // 非 TabBar 页面或单测环境下静默忽略
    }
  }

  async function persistEvents(): Promise<void> {
    await repository.saveActiveEventId(activeEventId.value)
    await repository.saveEvents(events.value)
    syncOrderTabBadge()
  }

  let storageListenerBound = false

  function bindCrossTabSyncIfH5(): void {
    if (storageListenerBound || typeof window === 'undefined') return
    storageListenerBound = true
    window.addEventListener('storage', async (e) => {
      if (
        e.key === STORAGE_KEYS.EVENTS
        || e.key === STORAGE_KEYS.TABOOS
        || e.key === STORAGE_KEYS.RECIPES
        || e.key === STORAGE_KEYS.PANTRY_STAPLES
        || e.key === STORAGE_KEYS.HIDE_DEMOS
      ) {
        await refreshEventsAndTaboos()
      }
    })
  }

  async function refreshEventsAndTaboos(): Promise<void> {
    const [
      latestEvents,
      latestTaboos,
      latestRecipes,
      latestStaples,
      latestQuickMisc,
      latestQuickFridge,
      latestAisles,
      latestZoneMap,
      latestHideDemos,
    ] = await Promise.all([
      repository.listEvents(),
      repository.listFriendTaboos(),
      repository.listRecipes(),
      repository.listPantryStaples(),
      repository.listQuickMiscItems(),
      repository.listQuickFridgePicks(),
      repository.listAisleCategories(),
      repository.listIngredientZoneMap(),
      repository.getHideDemoRecipes(),
    ])
    events.value = latestEvents
    authStore.friendTaboos = latestTaboos
    recipeStore.recipes = latestRecipes
    pantryStaples.value = latestStaples
    quickMiscItems.value = latestQuickMisc
    quickFridgePicks.value = latestQuickFridge
    aisleCategories.value = latestAisles
    ingredientZoneMap.value = latestZoneMap
    recipeStore.hideDemoRecipes = latestHideDemos
    if (!events.value.some(evt => evt.id === activeEventId.value)) {
      activeEventId.value = ongoingEvents.value[0]?.id || events.value[0]?.id || ''
    }
    syncOrderTabBadge()
  }

  async function loadAllKitchenState(): Promise<void> {
    const [
      loadedEvents,
      savedActiveId,
      loadedFridge,
      loadedShopping,
      loadedStaples,
      loadedQuickMisc,
      loadedQuickFridge,
      loadedAisles,
      loadedZoneMap,
    ] = await Promise.all([
      repository.listEvents(),
      repository.getActiveEventId(),
      repository.listFridgeItems(),
      repository.getShoppingList(),
      repository.listPantryStaples(),
      repository.listQuickMiscItems(),
      repository.listQuickFridgePicks(),
      repository.listAisleCategories(),
      repository.listIngredientZoneMap(),
    ])
    events.value = loadedEvents
    activeEventId.value =
      loadedEvents.some(e => e.id === savedActiveId)
        ? savedActiveId
        : loadedEvents[0]?.id || ''
    fridgeItems.value = loadedFridge
    shoppingItems.value = loadedShopping
    pantryStaples.value = loadedStaples
    quickMiscItems.value = loadedQuickMisc
    quickFridgePicks.value = loadedQuickFridge
    aisleCategories.value = loadedAisles
    ingredientZoneMap.value = loadedZoneMap
    dinerNickname.value = repository.getDinerNickname()
    initialized.value = true
    syncOrderTabBadge()
  }

  authStore.onRoleChanged(async () => {
    if (initialized.value) {
      await loadAllKitchenState()
    }
  })

  async function ensureInitialized(): Promise<void> {
    bindCrossTabSyncIfH5()
    if (initialized.value) return
    await Promise.all([recipeStore.ensureLoaded(), authStore.initAuth()])
    await loadAllKitchenState()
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
      activeEventId.value = ''
      await persistEvents()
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

  function swapOrderedDish(fromIdx: number, toIdx: number): void {
    const evt = activeEvent.value
    if (!evt || evt.status !== 'open') return
    if (
      fromIdx < 0
      || toIdx < 0
      || fromIdx >= evt.orderedDishes.length
      || toIdx >= evt.orderedDishes.length
    ) {
      return
    }
    const temp = evt.orderedDishes[fromIdx]
    evt.orderedDishes[fromIdx] = evt.orderedDishes[toIdx]
    evt.orderedDishes[toIdx] = temp
  }

  async function persistOrderedDishes(): Promise<void> {
    await persistEvents()
  }

  async function moveOrderedDish(idx: number, delta: number): Promise<void> {
    const evt = activeEvent.value
    if (!evt || evt.status !== 'open') return
    const targetIdx = idx + delta
    if (targetIdx < 0 || targetIdx >= evt.orderedDishes.length) return
    swapOrderedDish(idx, targetIdx)
    await persistEvents()
  }

  async function removeDishFromEvent(recipeId: string): Promise<void> {
    const evt = activeEvent.value
    if (!evt || evt.status !== 'open') return
    evt.orderedDishes = evt.orderedDishes.filter(d => d.recipeId !== recipeId)
    await persistEvents()
  }

  function saveDinerName(name: string): void {
    const clean = name.trim()
    dinerNickname.value = clean
    repository.saveDinerNickname(clean)
  }

  function buildInvitePagePath(eventId?: string): string {
    const targetId = eventId || activeEvent.value?.id || ''
    const token = authStore.inviteToken
    return `/pages-event/invite/index?eventId=${encodeURIComponent(targetId)}&token=${encodeURIComponent(token)}`
  }

  function buildH5InviteUrl(eventId?: string): string {
    const mpPath = buildInvitePagePath(eventId)
    if (typeof window !== 'undefined' && window.location) {
      const base = `${window.location.origin}${window.location.pathname}`
      return `${base}#${mpPath}`
    }
    return mpPath
  }

  async function enterSharedInvite(
    eventId: string,
    inviteToken: string,
    nickname?: string,
  ): Promise<InviteLandingPayload> {
    bindCrossTabSyncIfH5()
    const payload = await repository.enterEventInvite(eventId, inviteToken, nickname)
    if (payload.ok) {
      if (payload.role) authStore.role = payload.role
      if (payload.inviteToken) authStore.inviteToken = payload.inviteToken
      if (payload.friendTaboos) authStore.friendTaboos = payload.friendTaboos
      if (payload.recipes) {
        recipeStore.recipes = payload.recipes
      }
      if (payload.tags && payload.tags.length > 0) {
        recipeStore.managedTags = payload.tags
      }
      if (payload.pantryStaples) {
        pantryStaples.value = payload.pantryStaples
      }
      if (typeof payload.hideDemoRecipes === 'boolean') {
        recipeStore.hideDemoRecipes = payload.hideDemoRecipes
      }
      if (payload.events) {
        events.value = payload.events
      }
      if (payload.event) {
        const idx = events.value.findIndex(e => e.id === payload.event!.id)
        if (idx >= 0) events.value[idx] = payload.event
        else events.value.unshift(payload.event)
        activeEventId.value = payload.event.id
      }
      initialized.value = true
      syncOrderTabBadge()
    }
    return payload
  }

  async function mutateSharedEventOrder(
    params: FriendOrderMutateParams,
  ): Promise<{ ok: boolean; message?: string }> {
    if (params.orderedBy?.trim()) {
      saveDinerName(params.orderedBy)
    }
    const res = await repository.friendMutateOrder(params)
    if (res.ok) {
      if (res.event) {
        const idx = events.value.findIndex(e => e.id === res.event!.id)
        if (idx >= 0) events.value[idx] = res.event
        else events.value.unshift(res.event)
      }
      if (res.friendTaboos) {
        authStore.friendTaboos = res.friendTaboos
      }
      syncOrderTabBadge()
    }
    return { ok: res.ok, message: res.message }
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

  // ==================== Tab 3: 智能买菜清单 ====================

  function resolveIngredientZone(rawName: string, fallback: AisleCategory): AisleCategory {
    const clean = rawName.trim()
    const map = ingredientZoneMap.value
    const exact = map[clean]
    if (exact && aisleCategories.value.includes(exact)) {
      return exact
    }
    // 支持按最长自定义关键词匹配（如绑定「丸子 → 冷冻区」，则「牛肉丸子」也自动进入该区）
    const customKeys = Object.keys(map).sort((a, b) => b.length - a.length)
    for (const k of customKeys) {
      if (k && clean.includes(k) && aisleCategories.value.includes(map[k])) {
        return map[k]
      }
    }
    return aisleCategories.value.includes(fallback)
      ? fallback
      : (aisleCategories.value[aisleCategories.value.length - 1] || fallback)
  }

  async function rebuildShoppingFromEvent(eventId?: string): Promise<void> {
    await ensureInitialized()
    const target = eventId
      ? events.value.find(e => e.id === eventId)
      : activeEvent.value
    if (!target) return

    // 记录旧清单中的手动添项、勾选状态与主动移入待买的常备调料状态，避免重新汇总时丢失
    const prevByName = new Map<string, ShoppingItem>()
    const pureManualItems: ShoppingItem[] = []
    for (const prev of shoppingItems.value) {
      prevByName.set(prev.standardName, prev)
      if (prev.isManual && prev.sources.every(s => s === '随手添项' || s.startsWith('缺料补买:'))) {
        pureManualItems.push(prev)
      }
    }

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

    const aggregated = aggregateShoppingList(plans, [], fridgeItems.value).map(
      (item) => {
        const customCat = resolveIngredientZone(item.standardName, item.category)
        const old = prevByName.get(item.standardName)
        if (!old) {
          return { ...item, category: customCat }
        }
        return {
          ...item,
          category: resolveIngredientZone(item.standardName, old.category || item.category),
          checked: old.checked,
          isManual: old.isManual || item.isManual,
        }
      },
    )

    const aggregatedNames = new Set(aggregated.map(i => i.standardName))
    for (const manual of pureManualItems) {
      if (!aggregatedNames.has(manual.standardName)) {
        aggregated.push(manual)
      }
    }

    shoppingItems.value = aggregated
    await repository.saveShoppingList(shoppingItems.value)
  }

  async function addManualShoppingItem(
    rawInput: string,
    categoryOverride?: AisleCategory,
    sourceLabel = '随手添项',
  ): Promise<ShoppingItem | null> {
    await ensureInitialized()
    const trimmed = rawInput.trim()
    if (!trimmed) return null

    const parsedLine = parseFreeIngredientLine(trimmed)
    const namePart = trimmed.split(/[\s：:]+/)[0] || trimmed
    const miscInfo = classifyShoppingMisc(namePart)

    const standardName = miscInfo.nonStockable
      ? namePart
      : (miscInfo.category === '酒水零食其他' ? miscInfo.standardName : (parsedLine?.standardName || miscInfo.standardName))
    if (categoryOverride && aisleCategories.value.includes(categoryOverride)) {
      ingredientZoneMap.value = {
        ...ingredientZoneMap.value,
        [standardName]: categoryOverride,
      }
      void repository.saveIngredientZoneMap(ingredientZoneMap.value)
    }
    const category = categoryOverride
      ? (aisleCategories.value.includes(categoryOverride)
          ? categoryOverride
          : (aisleCategories.value[aisleCategories.value.length - 1] || categoryOverride))
      : resolveIngredientZone(standardName, miscInfo.category)
    const nonStockable = miscInfo.nonStockable || isNonStockableMisc(standardName)

    const totalAmount = parsedLine?.amount ?? null
    const unit = parsedLine?.unit || ''
    const displayAmount =
      totalAmount !== null
        ? `${totalAmount}${unit}`
        : (parsedLine?.amountText && parsedLine.amountText !== '适量'
            ? parsedLine.amountText
            : '1份')

    const existing = shoppingItems.value.find(i => i.standardName === standardName)
    if (existing) {
      existing.isStaple = false
      existing.isManual = true
      existing.checked = false
      existing.nonStockable = nonStockable
      if (categoryOverride) existing.category = categoryOverride
      if (!existing.sources.includes(sourceLabel)) {
        existing.sources.push(sourceLabel)
      }
      if (totalAmount !== null && existing.totalAmount !== null && existing.unit === unit) {
        existing.totalAmount += totalAmount
        existing.displayAmount = `${existing.totalAmount}${unit}`
      } else if (trimmed.includes(' ')) {
        existing.displayAmount = displayAmount
      }
      await repository.saveShoppingList(shoppingItems.value)
      return existing
    }

    const fridgeHit = fridgeItems.value.find(f => f.standardName === standardName)
    const created: ShoppingItem = {
      id: `shop-manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      standardName,
      category,
      totalAmount,
      unit,
      displayAmount,
      sources: [sourceLabel],
      isStaple: false,
      isManual: true,
      nonStockable,
      inFridgeHint: fridgeHit ? `冰箱${fridgeHit.zone || ''}已有` : undefined,
      checked: false,
    }
    shoppingItems.value.unshift(created)
    await repository.saveShoppingList(shoppingItems.value)
    return created
  }

  async function addMissingIngredientsToShopping(
    recipeTitle: string,
    missingNames: string[],
  ): Promise<number> {
    let count = 0
    for (const name of missingNames) {
      const added = await addManualShoppingItem(name, undefined, `缺料补买:${recipeTitle}`)
      if (added) count += 1
    }
    return count
  }

  async function promoteStapleToBuy(id: string): Promise<void> {
    const target = shoppingItems.value.find(i => i.id === id)
    if (!target) return
    target.isStaple = false
    target.isManual = true
    target.checked = false
    await repository.saveShoppingList(shoppingItems.value)
  }

  async function demoteToStaple(id: string): Promise<void> {
    const target = shoppingItems.value.find(i => i.id === id)
    if (!target) return
    target.isStaple = true
    target.isManual = false
    target.checked = false
    await repository.saveShoppingList(shoppingItems.value)
  }

  async function updateShoppingItem(
    id: string,
    patch: {
      standardName?: string
      displayAmount?: string
      category?: AisleCategory
    },
  ): Promise<void> {
    const target = shoppingItems.value.find(i => i.id === id)
    if (!target) return
    if (patch.standardName?.trim()) {
      target.standardName = patch.standardName.trim()
      target.nonStockable = isNonStockableMisc(target.standardName)
    }
    if (patch.displayAmount !== undefined) {
      target.displayAmount = patch.displayAmount.trim() || '适量'
    }
    if (patch.category) {
      target.category = patch.category
      // 修改某项食材所属区域时，自动记住该食材与区域的归属映射，后续汇总与添项自动生效
      ingredientZoneMap.value = {
        ...ingredientZoneMap.value,
        [target.standardName]: patch.category,
      }
      await Promise.all([
        repository.saveShoppingList(shoppingItems.value),
        repository.saveIngredientZoneMap(ingredientZoneMap.value),
      ])
      target.isManual = true
      return
    }
    target.isManual = true
    await repository.saveShoppingList(shoppingItems.value)
  }

  async function adjustShoppingItemAmount(id: string, direction: 1 | -1): Promise<void> {
    const target = shoppingItems.value.find(i => i.id === id)
    if (!target) return

    const raw = (target.displayAmount || '').trim()
    const numMatch = raw.match(/^(\d+(?:\.\d+)?)\s*(.*)$/)

    if (numMatch) {
      const current = Number.parseFloat(numMatch[1])
      const unit = numMatch[2] || target.unit || '份'
      const isGramOrMl = /^(?:g|G|克|ml|ML|毫升)$/.test(unit)
      const isHalfStep = !Number.isInteger(current)

      let step = 1
      let minVal = 1
      if (isGramOrMl && current >= 50) {
        step = 50
        minVal = 50
      } else if (isGramOrMl && current >= 10) {
        step = 5
        minVal = 5
      } else if (isHalfStep) {
        step = 0.5
        minVal = 0.5
      }

      const rawNext = Math.max(minVal, Number((current + direction * step).toFixed(2)))
      target.totalAmount = rawNext
      target.unit = unit
      target.displayAmount = `${rawNext}${unit}`
    } else {
      const next = direction > 0 ? 2 : 1
      target.totalAmount = next
      target.unit = '份'
      target.displayAmount = `${next}份`
    }

    target.isManual = true
    await repository.saveShoppingList(shoppingItems.value)
  }

  async function removeShoppingItem(id: string): Promise<void> {
    shoppingItems.value = shoppingItems.value.filter(i => i.id !== id)
    await repository.saveShoppingList(shoppingItems.value)
  }

  async function clearCheckedShoppingItems(): Promise<number> {
    const before = shoppingItems.value.length
    shoppingItems.value = shoppingItems.value.filter(i => !i.checked)
    const removed = before - shoppingItems.value.length
    if (removed > 0) {
      await repository.saveShoppingList(shoppingItems.value)
    }
    return removed
  }

  async function clearAllShoppingItems(): Promise<number> {
    const count = shoppingItems.value.length
    if (count === 0) return 0
    shoppingItems.value = []
    await repository.saveShoppingList([])
    return count
  }

  async function toggleShoppingCheck(id: string): Promise<void> {
    const target = shoppingItems.value.find(i => i.id === id)
    if (target) {
      target.checked = !target.checked
      await repository.saveShoppingList(shoppingItems.value)
    }
  }

  function buildShoppingShareText(): string {
    if (groupedShopping.value.length === 0) return ''
    const blocks: string[] = ['🛒【买菜采购清单】']
    for (const [aisle, items] of groupedShopping.value) {
      const unbought = items.filter(i => !i.checked)
      if (unbought.length === 0) continue
      const lines = unbought.map((i) => {
        const src = i.sources.length > 0 ? `（${i.sources.join('/')}）` : ''
        return `□ ${i.standardName} · ${i.displayAmount}${src}`
      })
      blocks.push(`【${aisle}】\n${lines.join('\n')}`)
    }
    return blocks.length > 1 ? blocks.join('\n\n') : '🛒 清单内待买项已全部购齐！'
  }

  // ==================== Tab 3: 轻量虚拟冰箱 ====================

  async function restockCheckedToFridge(): Promise<{
    stockedCount: number
    skippedMiscCount: number
  }> {
    const checkedActive = shoppingItems.value.filter(i => i.checked)
    if (checkedActive.length === 0) {
      return { stockedCount: 0, skippedMiscCount: 0 }
    }

    let stockedCount = 0
    let skippedMiscCount = 0

    for (const good of checkedActive) {
      if (good.nonStockable || isNonStockableMisc(good.standardName)) {
        skippedMiscCount += 1
        continue
      }

      const norm = normalizeIngredient(good.standardName)
      const zone = inferDefaultStorageZone(norm.standardName, good.category)
      const exist = fridgeItems.value.find(f => f.standardName === norm.standardName)

      if (exist) {
        exist.urgent = false
        exist.zone = exist.zone || zone
        if (good.displayAmount && good.displayAmount !== '适量' && good.displayAmount !== '1份') {
          exist.note = good.displayAmount
        }
      } else {
        fridgeItems.value.unshift({
          id: `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          standardName: norm.standardName,
          category: good.category || norm.category,
          zone,
          urgent: false,
          note:
            good.displayAmount && good.displayAmount !== '适量' && good.displayAmount !== '1份'
              ? good.displayAmount
              : undefined,
        })
      }
      stockedCount += 1
    }

    shoppingItems.value = shoppingItems.value.filter(i => !i.checked)
    await Promise.all([
      repository.saveFridgeItems(fridgeItems.value),
      repository.saveShoppingList(shoppingItems.value),
    ])
    return { stockedCount, skippedMiscCount }
  }

  async function addQuickFridgeItem(
    rawInput: string,
    zoneOverride?: StorageZone,
  ): Promise<FridgeItem | null> {
    await ensureInitialized()
    const trimmed = rawInput.trim()
    if (!trimmed) return null

    const splitMatch = trimmed.match(/^([^\s：:，,]+)(?:[\s：:，,]+(.+))?$/)
    const rawName = splitMatch ? splitMatch[1].trim() : trimmed
    const extraNote = splitMatch?.[2]?.trim() || undefined

    const norm = normalizeIngredient(rawName)
    const zone = zoneOverride || inferDefaultStorageZone(norm.standardName, norm.category)

    const existing = fridgeItems.value.find(f => f.standardName === norm.standardName)
    if (existing) {
      if (zoneOverride) existing.zone = zoneOverride
      if (extraNote) existing.note = extraNote
      await repository.saveFridgeItems(fridgeItems.value)
      return existing
    }

    const created: FridgeItem = {
      id: `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      standardName: norm.standardName,
      category: norm.category,
      zone,
      urgent: false,
      note: extraNote,
    }
    fridgeItems.value.unshift(created)
    await repository.saveFridgeItems(fridgeItems.value)
    return created
  }

  async function toggleQuickFridgeChip(
    rawName: string,
    zone: StorageZone,
  ): Promise<'added' | 'removed'> {
    await ensureInitialized()
    const norm = normalizeIngredient(rawName)
    const exist = fridgeItems.value.find(f => f.standardName === norm.standardName)
    if (exist) {
      fridgeItems.value = fridgeItems.value.filter(f => f.id !== exist.id)
      await repository.saveFridgeItems(fridgeItems.value)
      return 'removed'
    }
    await addQuickFridgeItem(norm.standardName, zone)
    return 'added'
  }

  async function toggleFridgeUrgent(id: string): Promise<void> {
    const item = fridgeItems.value.find(f => f.id === id)
    if (!item) return
    item.urgent = !item.urgent
    await repository.saveFridgeItems(fridgeItems.value)
  }

  async function updateFridgeItemMeta(
    id: string,
    patch: { zone?: StorageZone; note?: string; urgent?: boolean },
  ): Promise<void> {
    const item = fridgeItems.value.find(f => f.id === id)
    if (!item) return
    if (patch.zone) item.zone = patch.zone
    if (patch.note !== undefined) {
      item.note = patch.note.trim() || undefined
      // 用户改用轻量备注后，清除旧版数值字段避免展示混淆
      if (item.note) {
        item.quantity = undefined
        item.unit = undefined
      }
    }
    if (patch.urgent !== undefined) item.urgent = patch.urgent
    await repository.saveFridgeItems(fridgeItems.value)
  }

  async function removeFridgeItem(id: string): Promise<void> {
    fridgeItems.value = fridgeItems.value.filter(i => i.id !== id)
    await repository.saveFridgeItems(fridgeItems.value)
  }

  // ==================== Tab 4: 厨房常备底料库管理 ====================

  async function syncShoppingStapleFlags(): Promise<void> {
    if (shoppingItems.value.length === 0) return
    const stapleSet = new Set(pantryStaples.value)
    for (const item of shoppingItems.value) {
      if (item.isManual) continue
      item.isStaple = stapleSet.has(item.standardName)
    }
    await repository.saveShoppingList(shoppingItems.value)
  }

  async function addPantryStaple(rawName: string): Promise<{ ok: boolean; standardName: string }> {
    await ensureInitialized()
    const clean = rawName.trim()
    if (!clean) return { ok: false, standardName: '' }
    const std = normalizeIngredient(clean).standardName
    if (pantryStaples.value.includes(std)) {
      return { ok: false, standardName: std }
    }
    pantryStaples.value.push(std)
    await repository.savePantryStaples(pantryStaples.value)
    await syncShoppingStapleFlags()
    return { ok: true, standardName: std }
  }

  async function removePantryStaple(targetName: string): Promise<void> {
    await ensureInitialized()
    pantryStaples.value = pantryStaples.value.filter(s => s !== targetName)
    await repository.savePantryStaples(pantryStaples.value)
    await syncShoppingStapleFlags()
  }

  async function resetDefaultPantryStaples(): Promise<void> {
    await ensureInitialized()
    pantryStaples.value = [...DEFAULT_PANTRY_STAPLES]
    await repository.savePantryStaples(pantryStaples.value)
    await syncShoppingStapleFlags()
  }

  // ==================== 随手添项快捷词 & 购物分区自定义管理 ====================

  async function addQuickMiscOption(rawLabel: string): Promise<boolean> {
    await ensureInitialized()
    const clean = rawLabel.trim()
    if (!clean || quickMiscItems.value.includes(clean)) return false
    quickMiscItems.value.push(clean)
    await repository.saveQuickMiscItems(quickMiscItems.value)
    return true
  }

  async function removeQuickMiscOption(targetLabel: string): Promise<void> {
    await ensureInitialized()
    quickMiscItems.value = quickMiscItems.value.filter(i => i !== targetLabel)
    await repository.saveQuickMiscItems(quickMiscItems.value)
  }

  async function renameQuickMiscOption(oldLabel: string, rawNewLabel: string): Promise<boolean> {
    await ensureInitialized()
    const next = rawNewLabel.trim()
    if (!next || next === oldLabel) return false
    const idx = quickMiscItems.value.indexOf(oldLabel)
    if (idx < 0) return false
    if (quickMiscItems.value.includes(next)) {
      quickMiscItems.value.splice(idx, 1)
    } else {
      quickMiscItems.value[idx] = next
    }
    await repository.saveQuickMiscItems(quickMiscItems.value)
    return true
  }

  async function resetDefaultQuickMisc(): Promise<void> {
    await ensureInitialized()
    quickMiscItems.value = [...QUICK_SHOPPING_MISC]
    await repository.saveQuickMiscItems(quickMiscItems.value)
  }

  async function addQuickFridgePick(zone: StorageZone, rawLabel: string): Promise<boolean> {
    await ensureInitialized()
    const clean = rawLabel.trim()
    const list = quickFridgePicks.value[zone] || []
    if (!clean || list.includes(clean)) return false
    quickFridgePicks.value = {
      ...quickFridgePicks.value,
      [zone]: [...list, clean],
    }
    await repository.saveQuickFridgePicks(quickFridgePicks.value)
    return true
  }

  async function removeQuickFridgePick(zone: StorageZone, targetLabel: string): Promise<void> {
    await ensureInitialized()
    const list = quickFridgePicks.value[zone] || []
    quickFridgePicks.value = {
      ...quickFridgePicks.value,
      [zone]: list.filter(i => i !== targetLabel),
    }
    await repository.saveQuickFridgePicks(quickFridgePicks.value)
  }

  async function renameQuickFridgePick(
    zone: StorageZone,
    oldLabel: string,
    rawNewLabel: string,
  ): Promise<boolean> {
    await ensureInitialized()
    const next = rawNewLabel.trim()
    if (!next || next === oldLabel) return false
    const list = [...(quickFridgePicks.value[zone] || [])]
    const idx = list.indexOf(oldLabel)
    if (idx < 0) return false
    if (list.includes(next)) {
      list.splice(idx, 1)
    } else {
      list[idx] = next
    }
    quickFridgePicks.value = {
      ...quickFridgePicks.value,
      [zone]: list,
    }
    await repository.saveQuickFridgePicks(quickFridgePicks.value)
    return true
  }

  async function resetDefaultQuickFridgePicks(): Promise<void> {
    await ensureInitialized()
    quickFridgePicks.value = {
      冷藏: [...QUICK_FRIDGE_PICKS.冷藏],
      冷冻: [...QUICK_FRIDGE_PICKS.冷冻],
      常温: [...QUICK_FRIDGE_PICKS.常温],
    }
    await repository.saveQuickFridgePicks(quickFridgePicks.value)
  }

  async function addAisleCategory(rawName: string): Promise<boolean> {
    await ensureInitialized()
    const clean = rawName.trim()
    if (!clean || aisleCategories.value.includes(clean)) return false
    aisleCategories.value.push(clean)
    await repository.saveAisleCategories(aisleCategories.value)
    return true
  }

  async function renameAisleCategory(oldName: string, rawNewName: string): Promise<boolean> {
    await ensureInitialized()
    const next = rawNewName.trim()
    if (!next || next === oldName) return false
    const idx = aisleCategories.value.indexOf(oldName)
    if (idx < 0) return false

    if (aisleCategories.value.includes(next)) {
      aisleCategories.value.splice(idx, 1)
    } else {
      aisleCategories.value[idx] = next
    }

    let shopChanged = false
    for (const item of shoppingItems.value) {
      if (item.category === oldName) {
        item.category = next
        shopChanged = true
      }
    }

    let zoneMapChanged = false
    const nextZoneMap = { ...ingredientZoneMap.value }
    for (const [ing, cat] of Object.entries(nextZoneMap)) {
      if (cat === oldName) {
        nextZoneMap[ing] = next
        zoneMapChanged = true
      }
    }
    if (zoneMapChanged) {
      ingredientZoneMap.value = nextZoneMap
    }

    await Promise.all([
      repository.saveAisleCategories(aisleCategories.value),
      ...(shopChanged ? [repository.saveShoppingList(shoppingItems.value)] : []),
      ...(zoneMapChanged ? [repository.saveIngredientZoneMap(ingredientZoneMap.value)] : []),
    ])
    return true
  }

  async function removeAisleCategory(targetName: string): Promise<boolean> {
    await ensureInitialized()
    if (aisleCategories.value.length <= 1) return false
    aisleCategories.value = aisleCategories.value.filter(c => c !== targetName)
    const fallback = aisleCategories.value[aisleCategories.value.length - 1]
    let shopChanged = false
    for (const item of shoppingItems.value) {
      if (item.category === targetName) {
        item.category = fallback
        shopChanged = true
      }
    }

    let zoneMapChanged = false
    const nextZoneMap = { ...ingredientZoneMap.value }
    for (const [ing, cat] of Object.entries(nextZoneMap)) {
      if (cat === targetName) {
        delete nextZoneMap[ing]
        zoneMapChanged = true
      }
    }
    if (zoneMapChanged) {
      ingredientZoneMap.value = nextZoneMap
    }

    await Promise.all([
      repository.saveAisleCategories(aisleCategories.value),
      ...(shopChanged ? [repository.saveShoppingList(shoppingItems.value)] : []),
      ...(zoneMapChanged ? [repository.saveIngredientZoneMap(ingredientZoneMap.value)] : []),
    ])
    return true
  }

  async function setIngredientZone(rawName: string, category: AisleCategory): Promise<boolean> {
    await ensureInitialized()
    const clean = rawName.trim()
    if (!clean || !aisleCategories.value.includes(category)) return false

    ingredientZoneMap.value = {
      ...ingredientZoneMap.value,
      [clean]: category,
    }

    let shopChanged = false
    for (const item of shoppingItems.value) {
      if (item.standardName === clean || item.standardName.includes(clean)) {
        item.category = category
        shopChanged = true
      }
    }

    await Promise.all([
      repository.saveIngredientZoneMap(ingredientZoneMap.value),
      ...(shopChanged ? [repository.saveShoppingList(shoppingItems.value)] : []),
    ])
    return true
  }

  async function removeIngredientZone(rawName: string): Promise<void> {
    await ensureInitialized()
    const clean = rawName.trim()
    if (!clean || !(clean in ingredientZoneMap.value)) return
    const nextMap = { ...ingredientZoneMap.value }
    delete nextMap[clean]
    ingredientZoneMap.value = nextMap
    await repository.saveIngredientZoneMap(ingredientZoneMap.value)
  }

  function getBoundIngredientsByZone(category: AisleCategory): string[] {
    return Object.entries(ingredientZoneMap.value)
      .filter(([, cat]) => cat === category)
      .map(([ing]) => ing)
  }

  function swapAisleCategory(fromIdx: number, toIdx: number): void {
    if (
      fromIdx < 0
      || toIdx < 0
      || fromIdx >= aisleCategories.value.length
      || toIdx >= aisleCategories.value.length
    ) {
      return
    }
    const tmp = aisleCategories.value[fromIdx]
    aisleCategories.value[fromIdx] = aisleCategories.value[toIdx]
    aisleCategories.value[toIdx] = tmp
  }

  async function persistAisleCategories(): Promise<void> {
    await repository.saveAisleCategories(aisleCategories.value)
  }

  async function resetDefaultAisleCategories(): Promise<void> {
    await ensureInitialized()
    aisleCategories.value = [...AISLE_ORDER]
    await repository.saveAisleCategories(aisleCategories.value)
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
    fridgeNameSet,
    fridgeByZone,
    shoppingItems,
    activeShoppingItems,
    stapleShoppingItems,
    pantryStaples,
    quickMiscItems,
    quickFridgePicks,
    aisleCategories,
    ingredientZoneMap,
    fridgeMatches,
    groupedShopping,
    ensureInitialized,
    refreshEventsAndTaboos,
    saveDinerName,
    buildInvitePagePath,
    buildH5InviteUrl,
    enterSharedInvite,
    mutateSharedEventOrder,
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
    swapOrderedDish,
    persistOrderedDishes,
    moveOrderedDish,
    removeDishFromEvent,
    buildEventShareText,
    rebuildShoppingFromEvent,
    addManualShoppingItem,
    addMissingIngredientsToShopping,
    promoteStapleToBuy,
    demoteToStaple,
    updateShoppingItem,
    adjustShoppingItemAmount,
    removeShoppingItem,
    clearCheckedShoppingItems,
    clearAllShoppingItems,
    toggleShoppingCheck,
    buildShoppingShareText,
    restockCheckedToFridge,
    addQuickFridgeItem,
    toggleQuickFridgeChip,
    toggleFridgeUrgent,
    updateFridgeItemMeta,
    removeFridgeItem,
    addPantryStaple,
    removePantryStaple,
    resetDefaultPantryStaples,
    addQuickMiscOption,
    removeQuickMiscOption,
    renameQuickMiscOption,
    resetDefaultQuickMisc,
    addQuickFridgePick,
    removeQuickFridgePick,
    renameQuickFridgePick,
    resetDefaultQuickFridgePicks,
    addAisleCategory,
    renameAisleCategory,
    removeAisleCategory,
    setIngredientZone,
    removeIngredientZone,
    getBoundIngredientsByZone,
    swapAisleCategory,
    persistAisleCategories,
    resetDefaultAisleCategories,
  }
})
