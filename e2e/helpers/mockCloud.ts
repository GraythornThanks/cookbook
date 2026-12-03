import { expect, type Locator, type Page, type Route } from '@playwright/test'
import type { MealEvent, Recipe, StorageZone } from '../../src/types/domain'

export interface MockCloudState {
  role: 'owner' | 'friend' | 'guest'
  inviteToken: string
  ownerClaimCode: string
  friendTaboos: string[]
  pantryStaples: string[] | null
  quickMiscItems: string[] | null
  quickFridgePicks: Partial<Record<StorageZone, string[]>> | null
  aisleCategories: string[] | null
  ingredientZoneMap: Record<string, string> | null
  hideDemoRecipes: boolean
  tags: string[]
  recipes: Recipe[]
  events: MealEvent[]
  activeEventId: string
}

export interface RecordedSyncCall {
  seq: number
  action: string
  startedAt: number
  finishedAt: number
  payload: Record<string, unknown>
}

export interface MockCloudOptions {
  initialState?: Partial<MockCloudState>
  actionDelaysMs?: Partial<Record<string, number>>
  failActions?: Record<string, { status?: number; rawBody?: string; json?: Record<string, unknown> }>
  offline?: boolean
}

export function createDefaultCloudState(
  overrides: Partial<MockCloudState> = {},
): MockCloudState {
  return {
    role: 'owner',
    inviteToken: 'inv-e2e-token',
    ownerClaimCode: 'own-e2e888',
    friendTaboos: [],
    pantryStaples: null,
    quickMiscItems: null,
    quickFridgePicks: null,
    aisleCategories: null,
    ingredientZoneMap: null,
    hideDemoRecipes: false,
    tags: [
      '🐷 猪肉',
      '🐮 牛肉',
      '🐔 鸡禽',
      '🐟 鱼',
      '🥚 蛋',
      '🧈 豆腐',
      '🥦 蔬菜',
      '🌶️ 辣椒',
      '🥣 汤羹',
    ],
    recipes: [
      {
        id: 'r-brisket',
        title: '广式柱侯酱焖牛腩',
        isPublicDemo: false,
        isSignature: true,
        tags: ['🐮 牛肉', '🥣 汤羹'],
        ingredientBowls: [
          { id: 'b1', name: '主料', items: ['牛腩 600g切块', '白萝卜 1根'] },
          { id: 'b2', name: '调料', items: ['柱侯酱 2勺', '生抽 1勺'] },
        ],
        ingredients: [
          {
            rawName: '牛腩 600g切块',
            standardName: '牛腩',
            category: '肉禽蛋',
            amount: 600,
            unit: 'g',
            role: 'main',
          },
          {
            rawName: '白萝卜 1根',
            standardName: '白萝卜',
            category: '蔬果区',
            amount: 1,
            unit: '根',
            role: 'main',
          },
          {
            rawName: '柱侯酱 2勺',
            standardName: '柱侯酱',
            category: '粮油调味',
            amount: 2,
            unit: '勺',
            role: 'seasoning',
          },
          {
            rawName: '生抽 1勺',
            standardName: '生抽',
            category: '粮油调味',
            amount: 1,
            unit: '勺',
            role: 'seasoning',
          },
        ],
        steps: [
          {
            stepNo: 1,
            text: '牛腩冷水下锅焯水 5 分钟撇净浮沫。',
            heat: '大火',
            timerSeconds: 300,
          },
          {
            stepNo: 2,
            text: '下柱侯酱翻炒均匀，冲开水慢炖 45 分钟，再下萝卜焖 15 分钟。',
            heat: '大火转小火',
            timerSeconds: 2700,
          },
        ],
        note: '冲入滚烫开水肉质才不柴',
        updatedAt: '2026-12-03',
      },
      {
        id: 'r-spicy-fish',
        title: '沸腾水煮鱼',
        isPublicDemo: false,
        isSignature: true,
        tags: ['🐟 鱼', '🌶️ 辣椒'],
        ingredientBowls: [
          { id: 'bf1', name: '主料', items: ['鲈鱼 1条', '黄豆芽 300g'] },
          { id: 'bf2', name: '香料', items: ['干辣椒 20g', '花椒 10g', '香菜 1把'] },
        ],
        ingredients: [
          {
            rawName: '鲈鱼 1条',
            standardName: '鲈鱼',
            category: '水产区',
            amount: 1,
            unit: '条',
            role: 'main',
          },
          {
            rawName: '黄豆芽 300g',
            standardName: '黄豆芽',
            category: '蔬果区',
            amount: 300,
            unit: 'g',
            role: 'main',
          },
          {
            rawName: '干辣椒 20g',
            standardName: '干辣椒',
            category: '粮油调味',
            amount: 20,
            unit: 'g',
            role: 'seasoning',
          },
          {
            rawName: '香菜 1把',
            standardName: '香菜',
            category: '蔬果区',
            amount: 1,
            unit: '把',
            role: 'main',
          },
        ],
        steps: [
          {
            stepNo: 1,
            text: '豆芽焯水铺底，鱼片滑煮 30 秒捞出，泼滚油激香干辣椒与花椒。',
            heat: '大火',
            timerSeconds: 30,
          },
        ],
        updatedAt: '2026-12-03',
      },
      {
        id: 'r-tomato-egg',
        title: '家常番茄炒蛋',
        isPublicDemo: false,
        isSignature: false,
        tags: ['🥚 蛋', '🍅 番茄'],
        ingredientBowls: [
          { id: 'bt1', name: '主料', items: ['鸡蛋 4个', '番茄 2个'] },
        ],
        ingredients: [
          {
            rawName: '鸡蛋 4个',
            standardName: '鸡蛋',
            category: '肉禽蛋',
            amount: 4,
            unit: '个',
            role: 'main',
          },
          {
            rawName: '番茄 2个',
            standardName: '番茄',
            category: '蔬果区',
            amount: 2,
            unit: '个',
            role: 'main',
          },
        ],
        steps: [
          {
            stepNo: 1,
            text: '鸡蛋炒嫩盛出，番茄炒出沙汁后合炒 1 分钟出锅。',
            heat: '中火',
            timerSeconds: 60,
          },
        ],
        updatedAt: '2026-12-03',
      },
    ],
    events: [
      {
        id: 'evt-weekend-1',
        eventType: 'gathering',
        title: '周六好友小聚',
        mealDate: '2026-12-05',
        mealSlot: '晚餐',
        headcount: 4,
        orderedDishes: [
          { recipeId: 'r-brisket', portions: 1, orderedBy: '主理人' },
        ],
        status: 'open',
      },
    ],
    activeEventId: 'evt-weekend-1',
    ...overrides,
  }
}

export async function attachKitchenSyncMock(page: Page, opts: MockCloudOptions = {}) {
  const state = createDefaultCloudState(opts.initialState)
  const calls: RecordedSyncCall[] = []
  let seqCounter = 0
  let offline = Boolean(opts.offline)
  const actionDelaysMs: Partial<Record<string, number>> = { ...(opts.actionDelaysMs || {}) }
  const failActions: Record<
    string,
    { status?: number; rawBody?: string; json?: Record<string, unknown> }
  > = { ...(opts.failActions || {}) }

  await page.route('**/kitchen-sync**', async (route: Route) => {
    if (offline) {
      await route.abort('internetdisconnected')
      return
    }

    const req = route.request()
    if (req.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, body: '' })
      return
    }

    let payload: Record<string, unknown> = {}
    try {
      payload = JSON.parse(req.postData() || '{}')
    } catch {
      payload = {}
    }

    const action = String(payload.action || 'bootstrap')
    const startedAt = Date.now()
    const seq = ++seqCounter

    const delay = actionDelaysMs[action]
    if (delay && delay > 0) {
      await new Promise(r => setTimeout(r, delay))
    }

    const injectedFailure = failActions[action] || failActions['*']
    if (injectedFailure) {
      calls.push({ seq, action, startedAt, finishedAt: Date.now(), payload })
      if (injectedFailure.rawBody !== undefined) {
        await route.fulfill({
          status: injectedFailure.status ?? 502,
          contentType: 'text/html',
          body: injectedFailure.rawBody,
        })
        return
      }
      await route.fulfill({
        status: injectedFailure.status ?? 200,
        contentType: 'application/json',
        body: JSON.stringify(injectedFailure.json ?? { ok: false, message: '模拟异常' }),
      })
      return
    }

    let responseBody: Record<string, unknown> = { ok: true }

    if (action === 'bootstrap') {
      const incomingToken = String(payload.inviteToken || '')
      const effectiveRole =
        state.role === 'guest' && incomingToken === state.inviteToken ? 'friend' : state.role
      responseBody = {
        ok: true,
        role: effectiveRole,
        wxBound: true,
        inviteToken: effectiveRole !== 'guest' ? state.inviteToken : '',
        ownerClaimCode: effectiveRole === 'owner' ? state.ownerClaimCode : '',
        friendTaboos: effectiveRole !== 'guest' ? state.friendTaboos : [],
      }
    } else if (action === 'pullAll') {
      responseBody = {
        ok: true,
        role: state.role,
        inviteToken: state.inviteToken,
        ownerClaimCode: state.role === 'owner' ? state.ownerClaimCode : '',
        friendTaboos: state.friendTaboos,
        pantryStaples: state.pantryStaples,
        quickMiscItems: state.quickMiscItems,
        quickFridgePicks: state.quickFridgePicks,
        aisleCategories: state.aisleCategories,
        ingredientZoneMap: state.ingredientZoneMap,
        hideDemoRecipes: state.hideDemoRecipes,
        tags: state.tags,
        recipes: state.recipes,
        events: state.events,
        activeEventId: state.activeEventId,
      }
    } else if (action === 'upsertRecipe') {
      const item = payload.recipe as Recipe | undefined
      if (item) {
        const idx = state.recipes.findIndex(r => r.id === item.id)
        if (idx >= 0) state.recipes[idx] = item
        else state.recipes.unshift(item)
        if (Array.isArray(item.tags)) {
          for (const t of item.tags) {
            if (t && t !== '全部' && t !== '招牌' && !state.tags.includes(t)) {
              state.tags.push(t)
            }
          }
        }
      }
      responseBody = { ok: true }
    } else if (action === 'deleteRecipe') {
      const id = String(payload.recipeId || '')
      state.recipes = state.recipes.filter(r => r.id !== id)
      responseBody = { ok: true }
    } else if (action === 'pushRecipes') {
      const incoming = (payload.recipes as Recipe[]) || []
      if (payload.mode === 'append') {
        for (const item of incoming) {
          const idx = state.recipes.findIndex(r => r.id === item.id)
          if (idx >= 0) state.recipes[idx] = item
          else state.recipes.push(item)
        }
      } else {
        state.recipes = incoming
      }
      responseBody = { ok: true }
    } else if (action === 'pushSpaceMeta') {
      if (Array.isArray(payload.tags)) state.tags = payload.tags as string[]
      if (Array.isArray(payload.friendTaboos)) state.friendTaboos = payload.friendTaboos as string[]
      if (Array.isArray(payload.pantryStaples)) state.pantryStaples = payload.pantryStaples as string[]
      if (Array.isArray(payload.quickMiscItems)) state.quickMiscItems = payload.quickMiscItems as string[]
      if (payload.quickFridgePicks && typeof payload.quickFridgePicks === 'object') {
        state.quickFridgePicks = payload.quickFridgePicks as Partial<Record<StorageZone, string[]>>
      }
      if (Array.isArray(payload.aisleCategories)) {
        state.aisleCategories = payload.aisleCategories as string[]
      }
      if (payload.ingredientZoneMap && typeof payload.ingredientZoneMap === 'object') {
        state.ingredientZoneMap = payload.ingredientZoneMap as Record<string, string>
      }
      if (typeof payload.hideDemoRecipes === 'boolean') {
        state.hideDemoRecipes = payload.hideDemoRecipes
      }
      responseBody = { ok: true }
    } else if (action === 'pushEvents') {
      if (Array.isArray(payload.events)) state.events = payload.events as MealEvent[]
      if (typeof payload.activeEventId === 'string') state.activeEventId = payload.activeEventId
      responseBody = { ok: true }
    } else if (action === 'enterEventInvite') {
      const token = String(payload.inviteToken || '')
      const eventId = String(payload.eventId || '')
      if (token !== state.inviteToken) {
        responseBody = { ok: false, message: '邀请链接已失效或口令已更新' }
      } else {
        if (state.role === 'guest') {
          state.role = 'friend'
        }
        const target = state.events.find(e => e.id === eventId) || state.events[0] || null
        responseBody = {
          ok: true,
          role: state.role === 'owner' ? 'owner' : 'friend',
          inviteToken: state.inviteToken,
          event: target,
          events: state.events.filter(e => e.status !== 'done'),
          recipes: state.recipes,
          tags: state.tags,
          friendTaboos: state.friendTaboos,
          hideDemoRecipes: state.hideDemoRecipes,
        }
      }
    } else if (action === 'friendMutateOrder') {
      const token = String(payload.inviteToken || '')
      const eventId = String(payload.eventId || '')
      const target = state.events.find(e => e.id === eventId)
      if (token !== state.inviteToken || !target) {
        responseBody = { ok: false, message: '邀请口令无效或饭局不存在' }
      } else {
        const op = String(payload.op || '')
        if (op === 'addTaboo') {
          const rule = String(payload.tabooRule || '').trim()
          if (rule && !state.friendTaboos.includes(rule)) {
            state.friendTaboos.push(rule)
          }
          responseBody = { ok: true, friendTaboos: state.friendTaboos, event: target }
        } else {
          const recipeId = String(payload.recipeId || '')
          const diner = String(payload.orderedBy || '好友').trim()
          const idx = target.orderedDishes.findIndex(d => d.recipeId === recipeId)
          if (op === 'orderOrSecond') {
            if (idx < 0) {
              target.orderedDishes.push({ recipeId, portions: 1, orderedBy: diner })
            } else {
              const names = target.orderedDishes[idx].orderedBy.split('、').filter(Boolean)
              if (names.length === 1 && names[0] === diner) {
                target.orderedDishes.splice(idx, 1)
              } else if (names.includes(diner)) {
                target.orderedDishes[idx].orderedBy = names.filter(n => n !== diner).join('、')
              } else {
                target.orderedDishes[idx].orderedBy = [...names, diner].join('、')
              }
            }
          } else if (op === 'updateNote' && idx >= 0) {
            target.orderedDishes[idx].note = String(payload.note || '').trim() || undefined
          }
          responseBody = { ok: true, event: target }
        }
      }
    } else if (action === 'rotateInviteToken') {
      state.inviteToken = `inv-rotated-${Date.now()}`
      responseBody = { ok: true, inviteToken: state.inviteToken }
    }

    calls.push({ seq, action, startedAt, finishedAt: Date.now(), payload })
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(responseBody),
    })
  })

  return {
    state,
    calls,
    setOffline(next: boolean) {
      offline = next
    },
    setFailure(
      action: string,
      failure: { status?: number; rawBody?: string; json?: Record<string, unknown> } | null,
    ) {
      if (!failure) delete failActions[action]
      else failActions[action] = failure
    },
    setDelay(action: string, ms: number) {
      actionDelaysMs[action] = ms
    },
  }
}

export function uniInput(page: Page, placeholder: string | RegExp): Locator {
  const matcher =
    typeof placeholder === 'string'
      ? new RegExp(`^\\s*${placeholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`)
      : placeholder
  return page
    .locator('uni-input')
    .filter({ has: page.locator('.uni-input-placeholder', { hasText: matcher }) })
    .locator('input')
}

export function uniTextarea(page: Page, placeholder: string | RegExp): Locator {
  const matcher =
    typeof placeholder === 'string'
      ? new RegExp(`^\\s*${placeholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`)
      : placeholder
  return page
    .locator('uni-textarea')
    .filter({ has: page.locator('.uni-textarea-placeholder', { hasText: matcher }) })
    .locator('textarea')
}

export async function switchBottomTab(page: Page, label: '菜本' | '饭局' | '冰箱' | '设置') {
  await page.locator('.uni-tabbar__item', { hasText: label }).click()
}

export async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const metrics = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    docScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }))
  expect(
    metrics.docScrollWidth,
    `${contextLabel}: documentElement.scrollWidth (${metrics.docScrollWidth}) > innerWidth (${metrics.innerWidth})`,
  ).toBeLessThanOrEqual(metrics.innerWidth + 1)
  expect(
    metrics.bodyScrollWidth,
    `${contextLabel}: body.scrollWidth (${metrics.bodyScrollWidth}) > innerWidth (${metrics.innerWidth})`,
  ).toBeLessThanOrEqual(metrics.innerWidth + 1)
}
