import {
  AISLE_ORDER,
  DEFAULT_PANTRY_STAPLES,
  inferDefaultStorageZone,
  QUICK_FRIDGE_PICKS,
  QUICK_SHOPPING_MISC,
} from '@/core/dict/ingredients'
import { legacyIngredientsToBowls } from '@/core/parser'
import { INITIAL_RECIPE_TAGS } from '@/core/seed/demoRecipes'
import type { FridgeItem, MealEvent, Recipe, ShoppingItem, StorageZone, UserRole } from '@/types/domain'

export const STORAGE_KEYS = {
  RECIPES: 'cookbook_recipes_v5',
  TAGS: 'cookbook_ingredient_tags_v2',
  FRIDGE: 'cookbook_fridge_v5',
  SHOPPING: 'cookbook_shopping_v5',
  EVENTS: 'cookbook_events_v5',
  ACTIVE_EVENT_ID: 'cookbook_active_event_id_v5',
  TABOOS: 'cookbook_friend_taboos_v5',
  PANTRY_STAPLES: 'cookbook_pantry_staples_v1',
  QUICK_MISC: 'cookbook_quick_misc_v2',
  QUICK_FRIDGE: 'cookbook_quick_fridge_v1',
  AISLES: 'cookbook_aisles_v1',
  INGREDIENT_ZONES: 'cookbook_ingredient_zones_v1',
  HIDE_DEMOS: 'cookbook_hide_demos_v1',
  INVITE_TOKEN: 'cookbook_invite_token_v1',
  OWNER_CLAIM_CODE: 'cookbook_owner_claim_code_v1',
  CLIENT_UID: 'cookbook_client_uid_v1',
  WX_SESSION_TOKEN: 'cookbook_wx_session_token_v1',
  DINER_NICKNAME: 'cookbook_diner_nickname_v1',
  ROLE: 'cookbook_user_role_v1',
} as const

export const GUEST_STORAGE_KEYS = {
  RECIPES: 'cookbook_guest_recipes_v2',
  TAGS: 'cookbook_guest_tags_v2',
  FRIDGE: 'cookbook_guest_fridge_v2',
  SHOPPING: 'cookbook_guest_shopping_v2',
  EVENTS: 'cookbook_guest_events_v2',
  ACTIVE_EVENT_ID: 'cookbook_guest_active_event_id_v2',
  TABOOS: 'cookbook_guest_taboos_v2',
  PANTRY_STAPLES: 'cookbook_guest_staples_v2',
  QUICK_MISC: 'cookbook_guest_quick_misc_v2',
  QUICK_FRIDGE: 'cookbook_guest_quick_fridge_v1',
  AISLES: 'cookbook_guest_aisles_v1',
  INGREDIENT_ZONES: 'cookbook_guest_ingredient_zones_v1',
} as const

export const DEFAULT_FRIEND_TABOOS: string[] = []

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

function generateLocalToken(): string {
  return `inv-${Math.random().toString(36).slice(2, 10)}`
}

function ensureRecipeCompat(raw: Recipe & { coverEmoji?: string }): Recipe {
  const { coverEmoji: _deprecatedEmoji, condiments, ...rest } = raw

  let batches = Array.isArray(rest.ingredientBowls) && rest.ingredientBowls.length > 0
    ? [...rest.ingredientBowls]
    : legacyIngredientsToBowls(rest.ingredients || [])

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

export interface InviteLandingPayload {
  ok: boolean
  message?: string
  role?: UserRole
  inviteToken?: string
  event?: MealEvent | null
  events?: MealEvent[]
  recipes?: Recipe[]
  tags?: string[]
  pantryStaples?: string[]
  hideDemoRecipes?: boolean
  friendTaboos?: string[]
}

export interface FriendOrderMutateParams {
  eventId: string
  inviteToken: string
  op: 'orderOrSecond' | 'updateNote' | 'removeDish' | 'addTaboo'
  recipeId?: string
  orderedBy?: string
  note?: string
  portions?: number
  tabooRule?: string
}

export interface KitchenRepository {
  readonly isCloudConnected: boolean
  resolveUserRole(launchInviteToken?: string): Promise<UserRole>
  saveUserRole(role: UserRole): Promise<void>
  getInviteToken(): Promise<string>
  rotateInviteToken(): Promise<string>
  getOwnerClaimCode(): string
  claimOwnerByCode(code: string): Promise<{ ok: boolean; message?: string }>
  updateOwnerPasscode(newPasscode: string): Promise<{ ok: boolean; message?: string }>
  getDinerNickname(): string
  saveDinerNickname(name: string): void
  listFriendTaboos(): Promise<string[]>
  saveFriendTaboos(taboos: string[]): Promise<void>
  listPantryStaples(): Promise<string[]>
  savePantryStaples(staples: string[]): Promise<void>
  listQuickMiscItems(): Promise<string[]>
  saveQuickMiscItems(items: string[]): Promise<void>
  listQuickFridgePicks(): Promise<Record<StorageZone, string[]>>
  saveQuickFridgePicks(picks: Record<StorageZone, string[]>): Promise<void>
  listAisleCategories(): Promise<string[]>
  saveAisleCategories(categories: string[]): Promise<void>
  listIngredientZoneMap(): Promise<Record<string, string>>
  saveIngredientZoneMap(zoneMap: Record<string, string>): Promise<void>
  getHideDemoRecipes(): Promise<boolean>
  saveHideDemoRecipes(hide: boolean): Promise<void>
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
  enterEventInvite(
    eventId: string,
    inviteToken: string,
    nickname?: string,
  ): Promise<InviteLandingPayload>
  friendMutateOrder(
    params: FriendOrderMutateParams,
  ): Promise<{ ok: boolean; message?: string; event?: MealEvent; friendTaboos?: string[] }>
}

interface WxCloudApi {
  init: (opts: { env: string; traceUser: boolean }) => void
  callFunction: (opts: {
    name: string
    data?: Record<string, unknown>
  }) => Promise<{ result?: Record<string, unknown> }>
}

class HybridKitchenRepository implements KitchenRepository {
  private cloudEnvId = (import.meta.env.VITE_CLOUDBASE_ENV_ID as string | undefined) || ''
  private cloudHttpUrl = (import.meta.env.VITE_CLOUDBASE_HTTP_URL as string | undefined) || ''
  private cloudApi: WxCloudApi | null = null
  private inflightRolePromise: Promise<UserRole> | null = null

  constructor() {
    this.initCloudIfAvailable()
  }

  private initCloudIfAvailable(): void {
    if (this.cloudHttpUrl) return
    // #ifdef MP-WEIXIN
    const wxGlobal = globalThis as unknown as { wx?: { cloud?: WxCloudApi } }
    if (this.cloudEnvId && wxGlobal.wx?.cloud) {
      wxGlobal.wx.cloud.init({ env: this.cloudEnvId, traceUser: true })
      this.cloudApi = wxGlobal.wx.cloud
    }
    // #endif
  }

  get isCloudConnected(): boolean {
    return Boolean(this.cloudHttpUrl || this.cloudApi)
  }

  private isGuestSandbox(): boolean {
    const defaultRole: UserRole = import.meta.env.DEV ? 'owner' : 'guest'
    return readLocal<UserRole>(STORAGE_KEYS.ROLE, defaultRole) === 'guest'
  }

  private getOrCreateClientUid(): string {
    const existing = readLocal<string>(STORAGE_KEYS.CLIENT_UID, '')
    if (existing) return existing
    const uid = `uid-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
    writeLocal(STORAGE_KEYS.CLIENT_UID, uid)
    return uid
  }

  private async obtainWechatLoginCodeIfNeeded(): Promise<string> {
    const savedSession = readLocal<string>(STORAGE_KEYS.WX_SESSION_TOKEN, '')
    if (savedSession) return ''
    // #ifdef MP-WEIXIN
    if (typeof uni !== 'undefined' && typeof uni.login === 'function') {
      try {
        const code = await new Promise<string>((resolve) => {
          uni.login({
            provider: 'weixin',
            success: r => resolve(r.code || ''),
            fail: () => resolve(''),
          })
        })
        return code
      } catch {
        return ''
      }
    }
    // #endif
    return ''
  }

  private notifyComplianceErrorIfAny(parsed: Record<string, unknown> | null): void {
    if (
      parsed
      && parsed.ok === false
      && typeof parsed.message === 'string'
      && parsed.message.includes('违规')
      && typeof uni !== 'undefined'
      && typeof uni.showToast === 'function'
    ) {
      uni.showToast({ title: parsed.message, icon: 'none' })
    }
  }

  private cloudWriteQueue: Promise<unknown> = Promise.resolve()

  private async callKitchenSync(
    data: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    const action = typeof data.action === 'string' ? data.action : ''
    const isMutating =
      action === 'upsertRecipe'
      || action === 'deleteRecipe'
      || action === 'pushRecipes'
      || action === 'pushSpaceMeta'
      || action === 'pushEvents'
      || action === 'friendMutateOrder'
      || action === 'rotateInviteToken'
      || action === 'updatePasscode'

    if (isMutating) {
      const run = this.cloudWriteQueue.then(
        () => this.executeKitchenSyncRequest(data),
        () => this.executeKitchenSyncRequest(data),
      )
      this.cloudWriteQueue = run.then(
        () => undefined,
        () => undefined,
      )
      return run
    }

    if (action === 'pullAll') {
      await this.cloudWriteQueue
    }
    return this.executeKitchenSyncRequest(data)
  }

  private async executeKitchenSyncRequest(
    data: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    const clientUid = this.getOrCreateClientUid()
    const sessionToken = readLocal<string>(STORAGE_KEYS.WX_SESSION_TOKEN, '')
    const payload: Record<string, unknown> = { clientUid, ...data }
    if (sessionToken) {
      payload.sessionToken = sessionToken
    }

    // 通道 A：腾讯云独立 CloudBase HTTP 网关（同时支持微信小程序与桌面浏览器 H5）
    if (this.cloudHttpUrl && typeof uni !== 'undefined' && typeof uni.request === 'function') {
      try {
        const res = await new Promise<{ statusCode?: number; data?: unknown }>((resolve, reject) => {
          uni.request({
            url: this.cloudHttpUrl,
            method: 'POST',
            header: {
              'Content-Type': 'application/json',
              'X-Client-Uid': clientUid,
              ...(sessionToken ? { 'X-Session-Token': sessionToken } : {}),
            },
            data: payload,
            timeout: 10000,
            success: r => resolve(r as { statusCode?: number; data?: unknown }),
            fail: err => reject(err),
          })
        })
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300 && res.data) {
          const parsed = typeof res.data === 'string'
            ? (JSON.parse(res.data) as Record<string, unknown>)
            : (res.data as Record<string, unknown>)
          if (typeof parsed.sessionToken === 'string' && parsed.sessionToken) {
            writeLocal(STORAGE_KEYS.WX_SESSION_TOKEN, parsed.sessionToken)
          }
          this.notifyComplianceErrorIfAny(parsed)
          return parsed
        }
        return null
      } catch {
        return null
      }
    }

    // 通道 B：微信原生 wx.cloud 云函数兜底
    if (!this.cloudApi) return null
    try {
      const res = await this.cloudApi.callFunction({
        name: 'kitchen-sync',
        data: payload,
      })
      const parsed = (res?.result as Record<string, unknown>) || null
      if (parsed && typeof parsed.sessionToken === 'string' && parsed.sessionToken) {
        writeLocal(STORAGE_KEYS.WX_SESSION_TOKEN, parsed.sessionToken)
      }
      this.notifyComplianceErrorIfAny(parsed)
      return parsed
    } catch {
      return null
    }
  }

  async resolveUserRole(launchInviteToken?: string): Promise<UserRole> {
    if (this.inflightRolePromise && !launchInviteToken) {
      return this.inflightRolePromise
    }
    this.inflightRolePromise = this.doResolveUserRole(launchInviteToken).finally(() => {
      this.inflightRolePromise = null
    })
    return this.inflightRolePromise
  }

  private async doResolveUserRole(launchInviteToken?: string): Promise<UserRole> {
    const wxCode = await this.obtainWechatLoginCodeIfNeeded()
    const cloudBoot = await this.callKitchenSync({
      action: 'bootstrap',
      ...(wxCode ? { wxCode } : {}),
      ...(launchInviteToken ? { inviteToken: launchInviteToken } : {}),
    })
    if (cloudBoot?.ok && typeof cloudBoot.role === 'string') {
      const remoteRole = cloudBoot.role as UserRole
      writeLocal(STORAGE_KEYS.ROLE, remoteRole)
      if (typeof cloudBoot.inviteToken === 'string' && cloudBoot.inviteToken) {
        writeLocal(STORAGE_KEYS.INVITE_TOKEN, cloudBoot.inviteToken)
      }
      if (typeof cloudBoot.ownerClaimCode === 'string' && cloudBoot.ownerClaimCode) {
        writeLocal(STORAGE_KEYS.OWNER_CLAIM_CODE, cloudBoot.ownerClaimCode)
      }
      if (remoteRole !== 'guest' && Array.isArray(cloudBoot.friendTaboos)) {
        writeLocal(STORAGE_KEYS.TABOOS, cloudBoot.friendTaboos)
      }
      return remoteRole
    }

    const defaultRole: UserRole = import.meta.env.DEV ? 'owner' : 'guest'
    return readLocal<UserRole>(STORAGE_KEYS.ROLE, defaultRole)
  }

  getOwnerClaimCode(): string {
    const saved = readLocal<string>(STORAGE_KEYS.OWNER_CLAIM_CODE, '')
    if (saved) return saved
    const localDefault = 'own-kitchen'
    writeLocal(STORAGE_KEYS.OWNER_CLAIM_CODE, localDefault)
    return localDefault
  }

  async claimOwnerByCode(code: string): Promise<{ ok: boolean; message?: string }> {
    const trimmed = code.trim()
    const wxCode = await this.obtainWechatLoginCodeIfNeeded()
    const res = await this.callKitchenSync({
      action: 'claimOwner',
      claimCode: trimmed,
      ...(wxCode ? { wxCode } : {}),
    })
    if (!res) {
      const localCode = this.getOwnerClaimCode()
      if (trimmed && trimmed === localCode) {
        writeLocal(STORAGE_KEYS.ROLE, 'owner')
        return { ok: true }
      }
      return { ok: false, message: '主理人登录口令不正确' }
    }
    if (!res.ok) {
      return { ok: false, message: (res.message as string) || '主理人登录口令不正确' }
    }
    writeLocal(STORAGE_KEYS.ROLE, 'owner')
    if (typeof res.inviteToken === 'string') writeLocal(STORAGE_KEYS.INVITE_TOKEN, res.inviteToken)
    if (typeof res.ownerClaimCode === 'string') {
      writeLocal(STORAGE_KEYS.OWNER_CLAIM_CODE, res.ownerClaimCode)
    }
    if (Array.isArray(res.recipes)) {
      writeLocal(STORAGE_KEYS.RECIPES, res.recipes)
    }
    if (Array.isArray(res.events)) {
      writeLocal(STORAGE_KEYS.EVENTS, res.events)
    }
    if (Array.isArray(res.friendTaboos)) {
      writeLocal(STORAGE_KEYS.TABOOS, res.friendTaboos)
    }
    return { ok: true }
  }

  async updateOwnerPasscode(newPasscode: string): Promise<{ ok: boolean; message?: string }> {
    const clean = newPasscode.trim()
    if (clean.length < 4) {
      return { ok: false, message: '登录口令至少需 4 位字符' }
    }
    const cloudRes = await this.callKitchenSync({
      action: 'setOwnerPasscode',
      newPasscode: clean,
    })
    if (cloudRes && !cloudRes.ok) {
      return { ok: false, message: (cloudRes.message as string) || '修改失败' }
    }
    writeLocal(STORAGE_KEYS.OWNER_CLAIM_CODE, clean)
    return { ok: true }
  }

  async saveUserRole(role: UserRole): Promise<void> {
    writeLocal(STORAGE_KEYS.ROLE, role)
  }

  async getInviteToken(): Promise<string> {
    const existing = readLocal<string>(STORAGE_KEYS.INVITE_TOKEN, '')
    if (existing) return existing
    const generated = generateLocalToken()
    writeLocal(STORAGE_KEYS.INVITE_TOKEN, generated)
    return generated
  }

  async rotateInviteToken(): Promise<string> {
    if (!this.isGuestSandbox()) {
      const cloudRes = await this.callKitchenSync({ action: 'rotateInviteToken' })
      if (cloudRes?.ok && typeof cloudRes.inviteToken === 'string') {
        writeLocal(STORAGE_KEYS.INVITE_TOKEN, cloudRes.inviteToken)
        return cloudRes.inviteToken
      }
    }
    const next = generateLocalToken()
    writeLocal(STORAGE_KEYS.INVITE_TOKEN, next)
    return next
  }

  getDinerNickname(): string {
    return readLocal<string>(STORAGE_KEYS.DINER_NICKNAME, '')
  }

  saveDinerNickname(name: string): void {
    writeLocal(STORAGE_KEYS.DINER_NICKNAME, name.trim())
  }

  async listFriendTaboos(): Promise<string[]> {
    if (this.isGuestSandbox()) {
      return readLocal<string[]>(GUEST_STORAGE_KEYS.TABOOS, [])
    }
    const stored = readLocal<string[] | null>(STORAGE_KEYS.TABOOS, null)
    return stored || []
  }

  async saveFriendTaboos(taboos: string[]): Promise<void> {
    if (this.isGuestSandbox()) {
      writeLocal(GUEST_STORAGE_KEYS.TABOOS, taboos)
      return
    }
    writeLocal(STORAGE_KEYS.TABOOS, taboos)
    await this.callKitchenSync({ action: 'pushSpaceMeta', friendTaboos: taboos })
  }

  async listPantryStaples(): Promise<string[]> {
    const key = this.isGuestSandbox() ? GUEST_STORAGE_KEYS.PANTRY_STAPLES : STORAGE_KEYS.PANTRY_STAPLES
    const stored = readLocal<string[] | null>(key, null)
    if (!stored) {
      writeLocal(key, DEFAULT_PANTRY_STAPLES)
      return [...DEFAULT_PANTRY_STAPLES]
    }
    return stored
  }

  async savePantryStaples(staples: string[]): Promise<void> {
    if (this.isGuestSandbox()) {
      writeLocal(GUEST_STORAGE_KEYS.PANTRY_STAPLES, staples)
      return
    }
    writeLocal(STORAGE_KEYS.PANTRY_STAPLES, staples)
    await this.callKitchenSync({ action: 'pushSpaceMeta', pantryStaples: staples })
  }

  async listQuickMiscItems(): Promise<string[]> {
    const key = this.isGuestSandbox() ? GUEST_STORAGE_KEYS.QUICK_MISC : STORAGE_KEYS.QUICK_MISC
    const stored = readLocal<string[] | null>(key, null)
    if (!stored) {
      writeLocal(key, QUICK_SHOPPING_MISC)
      return [...QUICK_SHOPPING_MISC]
    }
    return stored
  }

  async saveQuickMiscItems(items: string[]): Promise<void> {
    if (this.isGuestSandbox()) {
      writeLocal(GUEST_STORAGE_KEYS.QUICK_MISC, items)
      return
    }
    writeLocal(STORAGE_KEYS.QUICK_MISC, items)
    await this.callKitchenSync({ action: 'pushSpaceMeta', quickMiscItems: items })
  }

  async listQuickFridgePicks(): Promise<Record<StorageZone, string[]>> {
    const key = this.isGuestSandbox() ? GUEST_STORAGE_KEYS.QUICK_FRIDGE : STORAGE_KEYS.QUICK_FRIDGE
    const stored = readLocal<Partial<Record<StorageZone, string[]>> | null>(key, null)
    const fallback: Record<StorageZone, string[]> = {
      冷藏: [...QUICK_FRIDGE_PICKS.冷藏],
      冷冻: [...QUICK_FRIDGE_PICKS.冷冻],
      常温: [...QUICK_FRIDGE_PICKS.常温],
    }
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      writeLocal(key, fallback)
      return fallback
    }
    return {
      冷藏: Array.isArray(stored.冷藏) ? stored.冷藏 : fallback.冷藏,
      冷冻: Array.isArray(stored.冷冻) ? stored.冷冻 : fallback.冷冻,
      常温: Array.isArray(stored.常温) ? stored.常温 : fallback.常温,
    }
  }

  async saveQuickFridgePicks(picks: Record<StorageZone, string[]>): Promise<void> {
    if (this.isGuestSandbox()) {
      writeLocal(GUEST_STORAGE_KEYS.QUICK_FRIDGE, picks)
      return
    }
    writeLocal(STORAGE_KEYS.QUICK_FRIDGE, picks)
    await this.callKitchenSync({ action: 'pushSpaceMeta', quickFridgePicks: picks })
  }

  async listAisleCategories(): Promise<string[]> {
    const key = this.isGuestSandbox() ? GUEST_STORAGE_KEYS.AISLES : STORAGE_KEYS.AISLES
    const stored = readLocal<string[] | null>(key, null)
    if (!stored || stored.length === 0) {
      writeLocal(key, AISLE_ORDER)
      return [...AISLE_ORDER]
    }
    return stored
  }

  async saveAisleCategories(categories: string[]): Promise<void> {
    if (this.isGuestSandbox()) {
      writeLocal(GUEST_STORAGE_KEYS.AISLES, categories)
      return
    }
    writeLocal(STORAGE_KEYS.AISLES, categories)
    await this.callKitchenSync({ action: 'pushSpaceMeta', aisleCategories: categories })
  }

  async listIngredientZoneMap(): Promise<Record<string, string>> {
    const key = this.isGuestSandbox()
      ? GUEST_STORAGE_KEYS.INGREDIENT_ZONES
      : STORAGE_KEYS.INGREDIENT_ZONES
    const stored = readLocal<Record<string, string> | null>(key, null)
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      return {}
    }
    return stored
  }

  async saveIngredientZoneMap(zoneMap: Record<string, string>): Promise<void> {
    if (this.isGuestSandbox()) {
      writeLocal(GUEST_STORAGE_KEYS.INGREDIENT_ZONES, zoneMap)
      return
    }
    writeLocal(STORAGE_KEYS.INGREDIENT_ZONES, zoneMap)
    await this.callKitchenSync({ action: 'pushSpaceMeta', ingredientZoneMap: zoneMap })
  }

  async getHideDemoRecipes(): Promise<boolean> {
    return Boolean(readLocal<boolean>(STORAGE_KEYS.HIDE_DEMOS, false))
  }

  async saveHideDemoRecipes(hide: boolean): Promise<void> {
    writeLocal(STORAGE_KEYS.HIDE_DEMOS, hide)
    if (!this.isGuestSandbox()) {
      await this.callKitchenSync({ action: 'pushSpaceMeta', hideDemoRecipes: hide })
    }
  }

  async listTags(): Promise<string[]> {
    const key = this.isGuestSandbox() ? GUEST_STORAGE_KEYS.TAGS : STORAGE_KEYS.TAGS
    const stored = readLocal<string[] | null>(key, null)
    if (!stored) {
      writeLocal(key, INITIAL_RECIPE_TAGS)
      return [...INITIAL_RECIPE_TAGS]
    }
    return stored
  }

  async saveTags(tags: string[]): Promise<void> {
    if (this.isGuestSandbox()) {
      writeLocal(GUEST_STORAGE_KEYS.TAGS, tags)
      return
    }
    writeLocal(STORAGE_KEYS.TAGS, tags)
    await this.callKitchenSync({ action: 'pushSpaceMeta', tags })
  }

  async listRecipes(): Promise<Recipe[]> {
    if (this.isGuestSandbox()) {
      const guestStored = readLocal<Recipe[] | null>(GUEST_STORAGE_KEYS.RECIPES, null)
      if (!guestStored || guestStored.length === 0) {
        return []
      }
      return guestStored.map(r => ensureRecipeCompat(r))
    }

    const cloudPull = await this.callKitchenSync({ action: 'pullAll' })
    if (cloudPull?.ok && cloudPull.role !== 'guest') {
      if (Array.isArray(cloudPull.pantryStaples)) {
        writeLocal(STORAGE_KEYS.PANTRY_STAPLES, cloudPull.pantryStaples)
      }
      if (Array.isArray(cloudPull.quickMiscItems)) {
        const remoteMisc = cloudPull.quickMiscItems
        const legacyDefault = ['快乐水', '冰块', '啤酒', '时令水果', '餐巾纸', '保鲜膜']
        const isLegacyUntouched =
          remoteMisc.length === legacyDefault.length
          && legacyDefault.every((v, idx) => remoteMisc[idx] === v)
        writeLocal(
          STORAGE_KEYS.QUICK_MISC,
          isLegacyUntouched ? QUICK_SHOPPING_MISC : remoteMisc,
        )
      }
      if (
        cloudPull.quickFridgePicks
        && typeof cloudPull.quickFridgePicks === 'object'
        && !Array.isArray(cloudPull.quickFridgePicks)
      ) {
        writeLocal(STORAGE_KEYS.QUICK_FRIDGE, cloudPull.quickFridgePicks)
      }
      if (Array.isArray(cloudPull.aisleCategories) && cloudPull.aisleCategories.length > 0) {
        writeLocal(STORAGE_KEYS.AISLES, cloudPull.aisleCategories)
      }
      if (
        cloudPull.ingredientZoneMap
        && typeof cloudPull.ingredientZoneMap === 'object'
        && !Array.isArray(cloudPull.ingredientZoneMap)
      ) {
        writeLocal(STORAGE_KEYS.INGREDIENT_ZONES, cloudPull.ingredientZoneMap)
      }
      if (typeof cloudPull.hideDemoRecipes === 'boolean') {
        writeLocal(STORAGE_KEYS.HIDE_DEMOS, cloudPull.hideDemoRecipes)
      }
      if (Array.isArray(cloudPull.tags)) {
        writeLocal(STORAGE_KEYS.TAGS, cloudPull.tags)
      }
      if (Array.isArray(cloudPull.friendTaboos)) {
        writeLocal(STORAGE_KEYS.TABOOS, cloudPull.friendTaboos)
      }
      if (Array.isArray(cloudPull.recipes)) {
        const remoteRecipes = (cloudPull.recipes as Recipe[]).map(r => ensureRecipeCompat(r))
        writeLocal(STORAGE_KEYS.RECIPES, remoteRecipes)
        return remoteRecipes
      }
    }

    const stored = readLocal<Array<Recipe & { coverEmoji?: string }> | null>(
      STORAGE_KEYS.RECIPES,
      null,
    )
    if (!stored || stored.length === 0) {
      return []
    }

    const normalized = stored.map(r => ensureRecipeCompat(r))
    writeLocal(STORAGE_KEYS.RECIPES, normalized)
    return normalized
  }

  async saveRecipe(recipe: Recipe): Promise<void> {
    const key = this.isGuestSandbox() ? GUEST_STORAGE_KEYS.RECIPES : STORAGE_KEYS.RECIPES
    const rawStored = readLocal<Recipe[] | null>(key, null)
    const list = Array.isArray(rawStored) ? [...rawStored] : []
    const idx = list.findIndex(r => r.id === recipe.id)
    if (idx >= 0) {
      list[idx] = recipe
    } else {
      list.unshift(recipe)
    }
    writeLocal(key, list)
    if (this.isGuestSandbox()) {
      return
    }
    await this.callKitchenSync({ action: 'upsertRecipe', recipe })
  }

  async saveAllRecipes(recipes: Recipe[]): Promise<void> {
    if (this.isGuestSandbox()) {
      writeLocal(GUEST_STORAGE_KEYS.RECIPES, recipes)
      return
    }
    writeLocal(STORAGE_KEYS.RECIPES, recipes)
    const nonDemo = recipes.filter(r => !r.isPublicDemo && !r.id.startsWith('demo-'))
    const CHUNK_SIZE = 25
    if (nonDemo.length === 0) {
      await this.callKitchenSync({ action: 'pushRecipes', mode: 'replace', recipes: [] })
      return
    }
    for (let i = 0; i < nonDemo.length; i += CHUNK_SIZE) {
      const slice = nonDemo.slice(i, i + CHUNK_SIZE)
      await this.callKitchenSync({
        action: 'pushRecipes',
        mode: i === 0 ? 'replace' : 'append',
        recipes: slice,
      })
    }
  }

  async deleteRecipe(id: string): Promise<void> {
    const key = this.isGuestSandbox() ? GUEST_STORAGE_KEYS.RECIPES : STORAGE_KEYS.RECIPES
    const rawStored = readLocal<Recipe[] | null>(key, null)
    const filtered = Array.isArray(rawStored) ? rawStored.filter(r => r.id !== id) : []
    writeLocal(key, filtered)
    if (this.isGuestSandbox()) {
      return
    }
    await this.callKitchenSync({ action: 'deleteRecipe', recipeId: id })
  }

  async listFridgeItems(): Promise<FridgeItem[]> {
    if (this.isGuestSandbox()) {
      const guestFridge = readLocal<FridgeItem[] | null>(GUEST_STORAGE_KEYS.FRIDGE, null)
      if (!guestFridge || guestFridge.length === 0) {
        return []
      }
      return guestFridge.map(item => ({
        ...item,
        zone: item.zone || inferDefaultStorageZone(item.standardName, item.category),
        urgent: Boolean(item.urgent),
      }))
    }

    const stored = readLocal<FridgeItem[] | null>(STORAGE_KEYS.FRIDGE, null)
    if (!stored) {
      return []
    }
    return stored.map(item => ({
      ...item,
      zone: item.zone || inferDefaultStorageZone(item.standardName, item.category),
      urgent: Boolean(item.urgent),
    }))
  }

  async saveFridgeItems(items: FridgeItem[]): Promise<void> {
    const key = this.isGuestSandbox() ? GUEST_STORAGE_KEYS.FRIDGE : STORAGE_KEYS.FRIDGE
    writeLocal(key, items)
  }

  async listEvents(): Promise<MealEvent[]> {
    if (this.isGuestSandbox()) {
      const guestEvents = readLocal<MealEvent[] | null>(GUEST_STORAGE_KEYS.EVENTS, null)
      return guestEvents || []
    }

    const cloudPull = await this.callKitchenSync({ action: 'pullAll' })
    if (cloudPull?.ok && cloudPull.role !== 'guest' && Array.isArray(cloudPull.events)) {
      const remoteEvents = (cloudPull.events as MealEvent[]).map(evt => ({
        ...evt,
        orderedDishes: (evt.orderedDishes || []).map(d => ({
          ...d,
          portions: d.portions && d.portions > 0 ? d.portions : 1,
        })),
      }))
      writeLocal(STORAGE_KEYS.EVENTS, remoteEvents)
      if (typeof cloudPull.activeEventId === 'string') {
        writeLocal(STORAGE_KEYS.ACTIVE_EVENT_ID, cloudPull.activeEventId)
      }
      return remoteEvents
    }

    const stored = readLocal<MealEvent[] | null>(STORAGE_KEYS.EVENTS, null)
    if (!stored || stored.length === 0) {
      return []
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
    if (this.isGuestSandbox()) {
      writeLocal(GUEST_STORAGE_KEYS.EVENTS, events)
      return
    }
    writeLocal(STORAGE_KEYS.EVENTS, events)
    await this.callKitchenSync({
      action: 'pushEvents',
      events,
      activeEventId: readLocal<string>(STORAGE_KEYS.ACTIVE_EVENT_ID, ''),
    })
  }

  async getActiveEventId(): Promise<string> {
    const key = this.isGuestSandbox()
      ? GUEST_STORAGE_KEYS.ACTIVE_EVENT_ID
      : STORAGE_KEYS.ACTIVE_EVENT_ID
    const storedId = readLocal<string>(key, '')
    if (storedId) return storedId
    const list = await this.listEvents()
    const firstId = list[0]?.id || ''
    if (firstId) writeLocal(key, firstId)
    return firstId
  }

  async saveActiveEventId(eventId: string): Promise<void> {
    const key = this.isGuestSandbox()
      ? GUEST_STORAGE_KEYS.ACTIVE_EVENT_ID
      : STORAGE_KEYS.ACTIVE_EVENT_ID
    writeLocal(key, eventId)
  }

  async getShoppingList(): Promise<ShoppingItem[]> {
    const key = this.isGuestSandbox() ? GUEST_STORAGE_KEYS.SHOPPING : STORAGE_KEYS.SHOPPING
    return readLocal<ShoppingItem[]>(key, [])
  }

  async saveShoppingList(items: ShoppingItem[]): Promise<void> {
    const key = this.isGuestSandbox() ? GUEST_STORAGE_KEYS.SHOPPING : STORAGE_KEYS.SHOPPING
    writeLocal(key, items)
  }

  async enterEventInvite(
    eventId: string,
    inviteToken: string,
    nickname?: string,
  ): Promise<InviteLandingPayload> {
    const wxCode = await this.obtainWechatLoginCodeIfNeeded()
    const cloudRes = await this.callKitchenSync({
      action: 'enterEventInvite',
      eventId,
      inviteToken,
      nickname,
      ...(wxCode ? { wxCode } : {}),
    })
    if (cloudRes) {
      if (!cloudRes.ok) {
        return {
          ok: false,
          message: (cloudRes.message as string) || '邀请链接已失效',
        }
      }
      const events = (cloudRes.events as MealEvent[]) || []
      const recipes = (cloudRes.recipes as Recipe[]) || []
      const tags = (cloudRes.tags as string[]) || []
      const taboos = (cloudRes.friendTaboos as string[]) || []
      const role = (cloudRes.role as UserRole) || 'friend'
      const token = (cloudRes.inviteToken as string) || inviteToken

      writeLocal(STORAGE_KEYS.ROLE, role)
      writeLocal(STORAGE_KEYS.INVITE_TOKEN, token)
      writeLocal(STORAGE_KEYS.EVENTS, events)
      writeLocal(STORAGE_KEYS.RECIPES, recipes)
      if (tags.length > 0) writeLocal(STORAGE_KEYS.TAGS, tags)
      writeLocal(STORAGE_KEYS.TABOOS, taboos)
      if (Array.isArray(cloudRes.pantryStaples)) {
        writeLocal(STORAGE_KEYS.PANTRY_STAPLES, cloudRes.pantryStaples)
      }
      if (typeof cloudRes.hideDemoRecipes === 'boolean') {
        writeLocal(STORAGE_KEYS.HIDE_DEMOS, cloudRes.hideDemoRecipes)
      }

      return {
        ok: true,
        role,
        inviteToken: token,
        event: (cloudRes.event as MealEvent) || events[0] || null,
        events,
        recipes,
        tags,
        pantryStaples: Array.isArray(cloudRes.pantryStaples)
          ? (cloudRes.pantryStaples as string[])
          : undefined,
        hideDemoRecipes:
          typeof cloudRes.hideDemoRecipes === 'boolean'
            ? cloudRes.hideDemoRecipes
            : undefined,
        friendTaboos: taboos,
      }
    }

    // 本地 H5 / 未配云环境离线单测回退逻辑
    const currentToken = await this.getInviteToken()
    if (!inviteToken || inviteToken !== currentToken) {
      return {
        ok: false,
        message: '该饭局邀约口令已更新或失效，请让主理人重新分享最新链接',
      }
    }

    const currentRole = readLocal<UserRole>(STORAGE_KEYS.ROLE, 'owner')
    const nextRole: UserRole = currentRole === 'owner' ? 'owner' : 'friend'
    writeLocal(STORAGE_KEYS.ROLE, nextRole)

    const [events, recipes, tags, friendTaboos] = await Promise.all([
      this.listEvents(),
      this.listRecipes(),
      this.listTags(),
      this.listFriendTaboos(),
    ])
    const targetEvent =
      events.find(e => e.id === eventId) || events.find(e => e.status === 'open') || null

    if (!targetEvent) {
      return { ok: false, message: '未找到该场饭局，可能已被删除' }
    }

    return {
      ok: true,
      role: nextRole,
      inviteToken: currentToken,
      event: targetEvent,
      events,
      recipes,
      tags,
      friendTaboos,
    }
  }

  async friendMutateOrder(
    params: FriendOrderMutateParams,
  ): Promise<{ ok: boolean; message?: string; event?: MealEvent; friendTaboos?: string[] }> {
    const cloudRes = await this.callKitchenSync({
      action: 'friendMutateOrder',
      ...params,
    })
    if (cloudRes) {
      if (!cloudRes.ok) {
        return {
          ok: false,
          message: (cloudRes.message as string) || '操作失败',
          event: cloudRes.event as MealEvent | undefined,
        }
      }
      if (cloudRes.event) {
        const updatedEvent = cloudRes.event as MealEvent
        const localEvents = readLocal<MealEvent[]>(STORAGE_KEYS.EVENTS, [])
        const idx = localEvents.findIndex(e => e.id === updatedEvent.id)
        if (idx >= 0) localEvents[idx] = updatedEvent
        else localEvents.unshift(updatedEvent)
        writeLocal(STORAGE_KEYS.EVENTS, localEvents)
      }
      if (Array.isArray(cloudRes.friendTaboos)) {
        writeLocal(STORAGE_KEYS.TABOOS, cloudRes.friendTaboos)
      }
      return {
        ok: true,
        event: cloudRes.event as MealEvent | undefined,
        friendTaboos: cloudRes.friendTaboos as string[] | undefined,
      }
    }

    if (params.op === 'addTaboo' && params.tabooRule) {
      const taboos = await this.listFriendTaboos()
      const clean = params.tabooRule.trim()
      if (clean && !taboos.includes(clean)) {
        taboos.push(clean)
        await this.saveFriendTaboos(taboos)
      }
      return { ok: true, friendTaboos: taboos }
    }

    const events = await this.listEvents()
    const target = events.find(e => e.id === params.eventId)
    if (!target) {
      return { ok: false, message: '未找到该场饭局' }
    }
    if (target.status !== 'open') {
      return { ok: false, message: '本场饭局已截单锁定，无法继续加减菜品', event: target }
    }

    const diner = (params.orderedBy || '好友').trim() || '好友'
    const recipeId = params.recipeId || ''
    const idx = target.orderedDishes.findIndex(d => d.recipeId === recipeId)

    if (params.op === 'orderOrSecond') {
      if (idx < 0) {
        target.orderedDishes.push({
          recipeId,
          portions: 1,
          orderedBy: diner,
          note: params.note?.trim() || undefined,
        })
      } else {
        const orderers = target.orderedDishes[idx].orderedBy
          .split('、')
          .map(s => s.trim())
          .filter(Boolean)
        if (orderers.length === 1 && orderers[0] === diner) {
          target.orderedDishes.splice(idx, 1)
        } else if (orderers.includes(diner)) {
          target.orderedDishes[idx].orderedBy = orderers.filter(n => n !== diner).join('、')
        } else {
          target.orderedDishes[idx].orderedBy = [...orderers, diner].join('、')
        }
      }
    } else if (params.op === 'updateNote' && idx >= 0) {
      if (params.note !== undefined) {
        target.orderedDishes[idx].note = params.note.trim() || undefined
      }
      if (params.portions && params.portions > 0) {
        target.orderedDishes[idx].portions = Math.min(params.portions, 10)
      }
    } else if (params.op === 'removeDish' && idx >= 0) {
      target.orderedDishes.splice(idx, 1)
    }

    await this.saveEvents(events)
    return { ok: true, event: target }
  }
}

export const repository: KitchenRepository = new HybridKitchenRepository()
