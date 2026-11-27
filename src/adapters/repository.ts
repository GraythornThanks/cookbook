import { legacyIngredientsToBowls } from '@/core/parser'
import { DEMO_FRIDGE_ITEMS, DEMO_RECIPES, INITIAL_RECIPE_TAGS } from '@/core/seed/demoRecipes'
import type { FridgeItem, MealEvent, Recipe, ShoppingItem, UserRole } from '@/types/domain'

const KEYS = {
  RECIPES: 'cookbook_recipes_v1',
  TAGS: 'cookbook_ingredient_tags_v2',
  DEMO_MIGRATED: 'cookbook_batches_unified_v4',
  FRIDGE: 'cookbook_fridge_v1',
  SHOPPING: 'cookbook_shopping_v1',
  LEGACY_EVENT: 'cookbook_active_event_v1',
  EVENTS: 'cookbook_events_v2',
  ACTIVE_EVENT_ID: 'cookbook_active_event_id_v2',
  TABOOS: 'cookbook_friend_taboos_v1',
  ROLE: 'cookbook_user_role_v1',
} as const

export const DEFAULT_FRIEND_TABOOS: string[] = [
  '阿杰：不吃香菜',
  '小林：海鲜过敏',
]

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = uni.getStorageSync(key)
    if (!raw) return fallback
    return typeof raw === 'string' ? (JSON.parse(raw) as T) : (raw as T)
  } catch {
    return fallback
  }
}

function writeLocal<T>(key: string, value: T): void {
  uni.setStorageSync(key, JSON.stringify(value))
}

const demoById = new Map(DEMO_RECIPES.map(r => [r.id, r]))

function ensureRecipeCompat(
  raw: Recipe & { coverEmoji?: string },
  forceRefreshDemos: boolean,
): Recipe {
  const { coverEmoji: _deprecatedEmoji, condiments, ...rest } = raw
  const latestDemo = demoById.get(rest.id)

  if (latestDemo && forceRefreshDemos) {
    return {
      ...latestDemo,
      coverImage: rest.coverImage,
      note: rest.note ?? rest.pinnedTip ?? latestDemo.note,
    }
  }

  let batches = Array.isArray(rest.ingredientBowls) && rest.ingredientBowls.length > 0
    ? [...rest.ingredientBowls]
    : latestDemo
      ? [...latestDemo.ingredientBowls]
      : legacyIngredientsToBowls(rest.ingredients || [])

  // 若旧缓存中有独立的 condiments 数组，自动合并为一批材料，统一数据结构
  if (Array.isArray(condiments) && condiments.length > 0) {
    batches = [
      ...batches,
      {
        id: `batch-cond-${rest.id}`,
        name: '调料',
        items: [...condiments],
      },
    ]
  }

  return {
    ...rest,
    ingredientBowls: batches,
  }
}

export interface KitchenRepository {
  resolveUserRole(): Promise<UserRole>
  saveUserRole(role: UserRole): Promise<void>
  listFriendTaboos(): Promise<string[]>
  saveFriendTaboos(taboos: string[]): Promise<void>
  listTags(): Promise<string[]>
  saveTags(tags: string[]): Promise<void>
  listRecipes(): Promise<Recipe[]>
  saveRecipe(recipe: Recipe): Promise<void>
  saveAllRecipes(recipes: Recipe[]): Promise<void>
  deleteRecipe(id: string): Promise<void>
  listFridgeItems(): Promise<FridgeItem[]>
  saveFridgeItems(items: FridgeItem[]): Promise<void>
  listEvents(): Promise<MealEvent[]>
  saveEvents(events: MealEvent[]): Promise<void>
  getActiveEventId(): Promise<string>
  saveActiveEventId(eventId: string): Promise<void>
  getShoppingList(): Promise<ShoppingItem[]>
  saveShoppingList(items: ShoppingItem[]): Promise<void>
}

const todayStr = () => new Date().toISOString().slice(0, 10)

function buildInitialEvents(): MealEvent[] {
  const legacy = readLocal<MealEvent | null>(KEYS.LEGACY_EVENT, null)
  const mainEvent: MealEvent = legacy
    ? {
        ...legacy,
        orderedDishes: (legacy.orderedDishes || []).map(d => ({
          ...d,
          portions: d.portions && d.portions > 0 ? d.portions : 1,
        })),
      }
    : {
        id: 'evt-weekend-dinner',
        eventType: 'gathering',
        title: '周末好友家宴点菜局',
        mealDate: todayStr(),
        mealSlot: '家宴聚餐',
        headcount: 4,
        orderedDishes: [
          {
            recipeId: 'demo-zhuhou-brisket',
            portions: 1,
            orderedBy: '阿杰',
            note: '想吃柱侯牛腩！',
          },
          {
            recipeId: 'demo-crucian-tofu-soup',
            portions: 1,
            orderedBy: '主理人',
            note: '鲜美暖胃',
          },
        ],
        status: 'open',
      }

  const dailyPlan: MealEvent = {
    id: 'evt-weekday-supper',
    eventType: 'daily',
    title: '工作日快手晚餐',
    mealDate: todayStr(),
    mealSlot: '晚餐',
    orderedDishes: [
      {
        recipeId: 'demo-tomato-egg',
        portions: 1,
        orderedBy: '主理人',
        note: '配米饭绝了',
      },
      {
        recipeId: 'demo-garlic-broccoli',
        portions: 1,
        orderedBy: '主理人',
      },
    ],
    status: 'open',
  }

  return mainEvent.id === dailyPlan.id ? [mainEvent] : [mainEvent, dailyPlan]
}

class HybridKitchenRepository implements KitchenRepository {
  private cloudEnvId = import.meta.env.VITE_CLOUDBASE_ENV_ID as string | undefined
  private cloudReady = false

  constructor() {
    this.initCloudIfAvailable()
  }

  private initCloudIfAvailable(): void {
    // #ifdef MP-WEIXIN
    const wxGlobal = globalThis as unknown as {
      wx?: { cloud?: { init: (opts: { env: string; traceUser: boolean }) => void } }
    }
    if (this.cloudEnvId && wxGlobal.wx?.cloud) {
      wxGlobal.wx.cloud.init({ env: this.cloudEnvId, traceUser: true })
      this.cloudReady = true
    }
    // #endif
  }

  get isCloudConnected(): boolean {
    return this.cloudReady
  }

  async resolveUserRole(): Promise<UserRole> {
    const defaultRole: UserRole = import.meta.env.DEV ? 'owner' : 'guest'
    return readLocal<UserRole>(KEYS.ROLE, defaultRole)
  }

  async saveUserRole(role: UserRole): Promise<void> {
    writeLocal(KEYS.ROLE, role)
  }

  async listFriendTaboos(): Promise<string[]> {
    const stored = readLocal<string[] | null>(KEYS.TABOOS, null)
    if (!stored) {
      writeLocal(KEYS.TABOOS, DEFAULT_FRIEND_TABOOS)
      return [...DEFAULT_FRIEND_TABOOS]
    }
    return stored
  }

  async saveFriendTaboos(taboos: string[]): Promise<void> {
    writeLocal(KEYS.TABOOS, taboos)
  }

  async listTags(): Promise<string[]> {
    const stored = readLocal<string[] | null>(KEYS.TAGS, null)
    if (!stored) {
      writeLocal(KEYS.TAGS, INITIAL_RECIPE_TAGS)
      return [...INITIAL_RECIPE_TAGS]
    }
    return stored
  }

  async saveTags(tags: string[]): Promise<void> {
    writeLocal(KEYS.TAGS, tags)
  }

  async listRecipes(): Promise<Recipe[]> {
    const stored = readLocal<Array<Recipe & { coverEmoji?: string }> | null>(KEYS.RECIPES, null)
    if (!stored || stored.length === 0) {
      writeLocal(KEYS.DEMO_MIGRATED, true)
      writeLocal(KEYS.RECIPES, DEMO_RECIPES)
      return [...DEMO_RECIPES]
    }

    const alreadyMigrated = readLocal<boolean>(KEYS.DEMO_MIGRATED, false)
    const migrated = stored.map(r => ensureRecipeCompat(r, !alreadyMigrated))

    if (!alreadyMigrated) {
      const existingIds = new Set(migrated.map(r => r.id))
      for (const demo of [...DEMO_RECIPES].reverse()) {
        if (!existingIds.has(demo.id)) {
          migrated.unshift(demo)
        }
      }
      writeLocal(KEYS.DEMO_MIGRATED, true)
    }

    writeLocal(KEYS.RECIPES, migrated)
    return migrated
  }

  async saveRecipe(recipe: Recipe): Promise<void> {
    const list = await this.listRecipes()
    const idx = list.findIndex(r => r.id === recipe.id)
    if (idx >= 0) {
      list[idx] = recipe
    } else {
      list.unshift(recipe)
    }
    writeLocal(KEYS.RECIPES, list)
  }

  async saveAllRecipes(recipes: Recipe[]): Promise<void> {
    writeLocal(KEYS.RECIPES, recipes)
  }

  async deleteRecipe(id: string): Promise<void> {
    const list = await this.listRecipes()
    writeLocal(
      KEYS.RECIPES,
      list.filter(r => r.id !== id),
    )
  }

  async listFridgeItems(): Promise<FridgeItem[]> {
    const stored = readLocal<FridgeItem[] | null>(KEYS.FRIDGE, null)
    if (!stored) {
      writeLocal(KEYS.FRIDGE, DEMO_FRIDGE_ITEMS)
      return [...DEMO_FRIDGE_ITEMS]
    }
    return stored
  }

  async saveFridgeItems(items: FridgeItem[]): Promise<void> {
    writeLocal(KEYS.FRIDGE, items)
  }

  async listEvents(): Promise<MealEvent[]> {
    const stored = readLocal<MealEvent[] | null>(KEYS.EVENTS, null)
    if (!stored || stored.length === 0) {
      const seeded = buildInitialEvents()
      writeLocal(KEYS.EVENTS, seeded)
      writeLocal(KEYS.ACTIVE_EVENT_ID, seeded[0].id)
      return seeded
    }
    return stored.map(evt => ({
      ...evt,
      orderedDishes: (evt.orderedDishes || []).map(d => ({
        ...d,
        portions: d.portions && d.portions > 0 ? d.portions : 1,
      })),
    }))
  }

  async saveEvents(events: MealEvent[]): Promise<void> {
    writeLocal(KEYS.EVENTS, events)
  }

  async getActiveEventId(): Promise<string> {
    const storedId = readLocal<string>(KEYS.ACTIVE_EVENT_ID, '')
    if (storedId) return storedId
    const list = await this.listEvents()
    const firstId = list[0]?.id || ''
    if (firstId) writeLocal(KEYS.ACTIVE_EVENT_ID, firstId)
    return firstId
  }

  async saveActiveEventId(eventId: string): Promise<void> {
    writeLocal(KEYS.ACTIVE_EVENT_ID, eventId)
  }

  async getShoppingList(): Promise<ShoppingItem[]> {
    return readLocal<ShoppingItem[]>(KEYS.SHOPPING, [])
  }

  async saveShoppingList(items: ShoppingItem[]): Promise<void> {
    writeLocal(KEYS.SHOPPING, items)
  }
}

export const repository = new HybridKitchenRepository()
