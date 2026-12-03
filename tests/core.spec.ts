import { describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { aggregateShoppingList } from '@/core/aggregator'
import { DEFAULT_PANTRY_STAPLES, normalizeIngredient } from '@/core/dict/ingredients'
import { buildFullBackupJson, formatRecipesToMarkdown, parseBackupPayload } from '@/core/exporter'
import { matchRecipesByFridge } from '@/core/matcher'
import { countPrepBowls, deriveIngredientsFromBowls, extractStepHeat, parseFreeIngredientLine, parseRecipeText } from '@/core/parser'
import { DEMO_FRIDGE_ITEMS, DEMO_RECIPES } from '@/core/seed/demoRecipes'
import { detectRecipeTabooConflicts } from '@/core/taboo'
import { buildStepSegments } from '@/core/timerTokens'
import { useAuthStore } from '@/stores/auth'
import { useKitchenStore } from '@/stores/kitchen'
import { matchesSelectedTags, useRecipeStore } from '@/stores/recipe'
import { STEP_HEAT_OPTIONS } from '@/types/domain'

describe('core domain engine (unified material batches + inline timers + sidebar select modes)', () => {
  it('preserves user-typed ingredient names verbatim while inferring aisle categories', () => {
    expect(normalizeIngredient('豆腐')).toMatchObject({
      standardName: '豆腐',
      category: '豆制品冷藏',
    })
    expect(normalizeIngredient('西红柿')).toMatchObject({
      standardName: '西红柿',
      category: '蔬果区',
    })
    expect(normalizeIngredient('洋芋')).toMatchObject({
      standardName: '洋芋',
      category: '蔬果区',
    })
    expect(normalizeIngredient('耗油')).toMatchObject({
      standardName: '耗油',
      category: '粮油调味',
    })
  })

  it('tokenizes inline time phrases in step text into clickable timer tags', () => {
    const segs = buildStepSegments({
      stepNo: 2,
      text: '茄子一分为八，大火滚煮 8 分钟至汤白，下豆腐再炖 5 分钟十分入味，最后 15s 出锅。',
      timerSeconds: 480,
    })
    const timerSegs = segs.filter(s => s.type === 'timer')
    expect(timerSegs).toHaveLength(3)
    expect(timerSegs[0]).toMatchObject({ label: '8分钟', seconds: 480 })
    expect(timerSegs[1]).toMatchObject({ label: '5分钟', seconds: 300 })
    expect(timerSegs[2]).toMatchObject({ label: '15s', seconds: 15 })
  })

  it('supports single-select on tag row click and multi-select intersection via checkbox toggle', () => {
    setActivePinia(createPinia())
    const store = useRecipeStore()

    store.handleTagClick('🐟 鱼')
    expect(store.selectedFilterTags).toEqual(['🐟 鱼'])

    // 点击标签文字默认单选：直接替换为新标签
    store.handleTagClick('🧈 豆腐')
    expect(store.selectedFilterTags).toEqual(['🧈 豆腐'])

    // 点击左侧勾选框：叠加多选交集
    store.toggleTagCheck('🐟 鱼')
    expect(store.selectedFilterTags).toEqual(['🧈 豆腐', '🐟 鱼'])

    // 多选态下直接点另一个标签文字：快速切回单选该标签
    store.handleTagClick('🐷 猪肉')
    expect(store.selectedFilterTags).toEqual(['🐷 猪肉'])
  })

  it('filters recipes by multi-selected ingredient emoji tags intersection (e.g. 🐟 鱼 + 🧈 豆腐)', () => {
    const tofuHits = DEMO_RECIPES.filter(r => matchesSelectedTags(r.tags, ['🧈 豆腐']))
    expect(tofuHits.length).toBeGreaterThanOrEqual(2)

    const fishAndTofuHits = DEMO_RECIPES.filter(r =>
      matchesSelectedTags(r.tags, ['🐟 鱼', '🧈 豆腐']),
    )
    expect(fishAndTofuHits).toHaveLength(1)
    expect(fishAndTofuHits[0].title).toBe('奶白鲫鱼豆腐汤')
  })

  it('derives normalized index entries from unified material batches', () => {
    const line1 = parseFreeIngredientLine('西红柿 2个去皮切块')
    expect(line1?.rawName).toBe('西红柿 2个去皮切块')
    expect(line1?.standardName).toBe('西红柿')
    expect(line1?.amount).toBe(2)

    const derived = deriveIngredientsFromBowls([
      { id: 'b1', name: '主料', items: ['牛腩 600g切块'] },
      { id: 'b2', name: '调料', items: ['柱侯酱 2大勺', '耗油 1勺'] },
    ])
    expect(derived).toHaveLength(3)
    expect(derived[1].standardName).toBe('柱侯酱')
    expect(derived[2].standardName).toBe('耗油')
  })

  it('parses pasted memo text into unified material batches and timed step cards', () => {
    const raw = `
# 柱侯酱焖牛腩
主料：
牛腩 600g切块
配料：
白萝卜 1根切滚刀块、生姜 5片
香料：
八角 1颗、香叶 2片
调料：
柱侯酱 2大勺、蚝油 1勺、冰糖 4颗
可选：
香菜 少许
做法：
1. 牛腩冷水下锅焯水 5 分钟
2. 加入柱侯酱与蚝油炒香慢炖 45 分钟
    `
    const draft = parseRecipeText(raw)
    expect(draft.title).toBe('柱侯酱焖牛腩')
    expect(draft.ingredientBowls.map(b => b.name)).toEqual([
      '主料',
      '配料',
      '香料',
      '调料',
      '可选',
    ])
    expect(draft.ingredientBowls[3].items).toEqual(['柱侯酱 2大勺', '蚝油 1勺', '冰糖 4颗'])
    expect(draft.steps).toHaveLength(2)
    expect(draft.steps[0].timerSeconds).toBe(300)
    expect(draft.steps[1].timerSeconds).toBe(2700)
  })

  it('aggregates duplicate ingredients across multi-batch recipes and marks fridge stock', () => {
    const tomatoEgg = DEMO_RECIPES.find(r => r.id === 'demo-tomato-egg')!
    const seaweedSoup = DEMO_RECIPES.find(r => r.id === 'demo-seaweed-soup')!
    const list = aggregateShoppingList(
      [
        { recipe: tomatoEgg, servings: 2 },
        { recipe: seaweedSoup, servings: 2 },
      ],
      DEFAULT_PANTRY_STAPLES,
      DEMO_FRIDGE_ITEMS,
    )
    const eggItem = list.find(i => i.standardName === '鸡蛋')
    expect(eggItem?.totalAmount).toBe(5)
    expect(eggItem?.displayAmount).toBe('5个')
    expect(eggItem?.inFridgeHint).toContain('冰箱已有 6个')
  })

  it('matches ready-to-cook and missing-one recipes from virtual fridge', () => {
    const matches = matchRecipesByFridge(
      DEMO_RECIPES,
      DEMO_FRIDGE_ITEMS,
      DEFAULT_PANTRY_STAPLES,
      '2026-11-25',
    )
    const tomatoHit = matches.find(m => m.recipe.id === 'demo-tomato-egg')
    expect(tomatoHit?.status).toBe('ready')
    expect(tomatoHit?.usesExpiringSoon).toBe(true)

    const potatoMatch = matches.find(m => m.recipe.id === 'demo-sour-potato')
    expect(potatoMatch?.status).toBe('almost')
    expect(potatoMatch?.missingMain).toEqual(['青椒'])
  })

  it('scales dish ingredients by Chinese family-style portions (1x default, 2x double) without multiplying by headcount', () => {
    const wings = DEMO_RECIPES.find(r => r.id === 'demo-cola-wings')!
    const singleList = aggregateShoppingList([{ recipe: wings, portions: 1 }], DEFAULT_PANTRY_STAPLES)
    const doubleList = aggregateShoppingList([{ recipe: wings, portions: 2 }], DEFAULT_PANTRY_STAPLES)

    const singleWing = singleList.find(i => i.standardName === '鸡中翅')
    const doubleWing = doubleList.find(i => i.standardName === '鸡中翅')

    expect(singleWing?.displayAmount).toBe('8个')
    expect(doubleWing?.displayAmount).toBe('16个')
    expect(doubleWing?.sources).toContain('聚餐必点可乐鸡翅×2')
  })

  it('detects friend dietary taboo collisions across aquatic category, chili, and herbs without false oyster-sauce seafood alarms', () => {
    const fishSoup = DEMO_RECIPES.find(r => r.id === 'demo-crucian-tofu-soup')!
    const broccoli = DEMO_RECIPES.find(r => r.id === 'demo-garlic-broccoli')!
    const sourPotato = DEMO_RECIPES.find(r => r.id === 'demo-sour-potato')!

    const taboos = ['小林：海鲜过敏', '小美：不吃辣', '阿杰：不吃香菜']

    const fishHits = detectRecipeTabooConflicts(fishSoup, taboos)
    expect(fishHits).toHaveLength(1)
    expect(fishHits[0].person).toBe('小林')
    expect(fishHits[0].matchedItems).toContain('鲫鱼')

    // 蒜蓉蚝油西兰花虽含蚝油，但在常规「海鲜过敏」下不误报
    expect(detectRecipeTabooConflicts(broccoli, taboos)).toHaveLength(0)

    const spicyHits = detectRecipeTabooConflicts(sourPotato, taboos)
    expect(spicyHits).toHaveLength(1)
    expect(spicyHits[0].person).toBe('小美')
    expect(spicyHits[0].matchedItems).toContain('青椒')
  })

  it('manages multiple meal events, lock/archive lifecycle, and portion adjustments', async () => {
    // 模拟 uni 本地存储钩子以便在纯 Node 测试环境验证多饭局 Store
    const mem = new Map<string, string>()
    ;(globalThis as unknown as { uni: unknown }).uni = {
      getStorageSync: (k: string) => mem.get(k) || '',
      setStorageSync: (k: string, v: string) => mem.set(k, v),
    }

    setActivePinia(createPinia())
    const recipeStore = useRecipeStore()
    const kitchen = useKitchenStore()
    await kitchen.ensureInitialized()

    // 初始工作台默认零预置业务数据（无示例菜、无预留饭局、无预留冰箱食材）
    expect(recipeStore.recipes).toHaveLength(0)
    expect(kitchen.events).toHaveLength(0)
    expect(kitchen.fridgeItems).toHaveLength(0)

    await recipeStore.importRecipes([DEMO_RECIPES.find(r => r.id === 'demo-zhuhou-brisket')!], 'merge')
    await kitchen.createEvent({
      eventType: 'gathering',
      title: '周末牛腩局',
      mealDate: '2026-11-28',
      mealSlot: '家宴聚餐',
    })
    await kitchen.addDishToEvent('demo-zhuhou-brisket', '主理人')

    const created = await kitchen.createEvent({
      eventType: 'gathering',
      title: '中秋家宴',
      mealDate: '2026-11-28',
      mealSlot: '家宴聚餐',
      headcount: 6,
    })
    expect(kitchen.activeEvent?.id).toBe(created.id)

    await kitchen.addDishToEvent('demo-cola-wings', '阿杰', '多收汁')
    await kitchen.adjustDishPortions('demo-cola-wings', 1)
    expect(kitchen.activeEvent?.orderedDishes[0].portions).toBe(2)

    // 截单后禁止继续加菜
    await kitchen.setEventStatus(created.id, 'locked')
    const lockedRes = await kitchen.addDishToEvent('demo-tomato-egg', '小林')
    expect(lockedRes).toBe('locked')
    expect(kitchen.activeEvent?.orderedDishes).toHaveLength(1)

    // 归档后进入历史列表，并支持一键复刻为新饭局
    await kitchen.setEventStatus(created.id, 'done')
    expect(kitchen.archivedEvents.some(e => e.id === created.id)).toBe(true)

    const cloned = await kitchen.cloneEventAsNew(created.id)
    expect(cloned?.status).toBe('open')
    expect(cloned?.orderedDishes[0].portions).toBe(2)

    // 即使切换到已归档历史饭局浏览，首页「+」快捷加菜依然自动路由到进行中的点菜饭局
    await kitchen.selectEvent(created.id)
    expect(kitchen.activeEvent?.status).toBe('done')
    const quickRes = await kitchen.quickToggleDishForOngoingEvent('demo-tomato-egg')
    expect(quickRes.action).toBe('added')
    expect(kitchen.orderingDishIds.has('demo-tomato-egg')).toBe(true)
  })

  it('preserves manual shopping items on rebuild, promotes folded staples, and skips non-stockable misc when restocking fridge', async () => {
    const mem = new Map<string, string>()
    ;(globalThis as unknown as { uni: unknown }).uni = {
      getStorageSync: (k: string) => mem.get(k) || '',
      setStorageSync: (k: string, v: string) => mem.set(k, v),
    }

    setActivePinia(createPinia())
    const recipeStore = useRecipeStore()
    const kitchen = useKitchenStore()
    await kitchen.ensureInitialized()

    // 初始工作台默认零预置业务数据（无示例菜、无预留饭局、无预留冰箱食材）
    expect(recipeStore.recipes).toHaveLength(0)
    expect(kitchen.events).toHaveLength(0)
    expect(kitchen.fridgeItems).toHaveLength(0)

    await recipeStore.importRecipes([DEMO_RECIPES.find(r => r.id === 'demo-zhuhou-brisket')!], 'merge')
    await kitchen.createEvent({
      eventType: 'gathering',
      title: '周末牛腩局',
      mealDate: '2026-11-28',
      mealSlot: '家宴聚餐',
    })
    await kitchen.addDishToEvent('demo-zhuhou-brisket', '主理人')

    // 随手添加非菜谱杂项（餐巾纸为日用非入库项，快乐水与豆腐等均原样保留名称不自动改名）
    await kitchen.addManualShoppingItem('餐巾纸 2包')
    await kitchen.addManualShoppingItem('快乐水 2瓶')

    // 重新从饭局汇总清单时，随手添项不会丢失，菜谱内所有用料也直接按分区展示不再被折叠隐藏
    await kitchen.rebuildShoppingFromEvent()
    expect(kitchen.activeShoppingItems.some(i => i.standardName === '餐巾纸')).toBe(true)
    expect(kitchen.activeShoppingItems.some(i => i.standardName === '快乐水')).toBe(true)
    expect(kitchen.activeShoppingItems.some(i => i.standardName === '蚝油')).toBe(true)

    // 勾选「餐巾纸」与「牛腩」执行一键入库：牛腩进入冷冻室，餐巾纸自动略过不污染冰箱
    const tissue = kitchen.activeShoppingItems.find(i => i.standardName === '餐巾纸')!
    const brisket = kitchen.activeShoppingItems.find(i => i.standardName === '牛腩')!
    await kitchen.toggleShoppingCheck(tissue.id)
    await kitchen.toggleShoppingCheck(brisket.id)

    const restockRes = await kitchen.restockCheckedToFridge()
    expect(restockRes).toEqual({ stockedCount: 1, skippedMiscCount: 1 })
    expect(kitchen.fridgeItems.some(f => f.standardName === '牛腩' && f.zone === '冷冻')).toBe(true)
    expect(kitchen.fridgeItems.some(f => f.standardName === '餐巾纸')).toBe(false)
  })

  it('supports sharing event invite link, friend token validation, co-ordering/seconding dishes, and token rotation', async () => {
    const mem = new Map<string, string>()
    ;(globalThis as unknown as { uni: unknown }).uni = {
      getStorageSync: (k: string) => mem.get(k) || '',
      setStorageSync: (k: string, v: string) => mem.set(k, v),
    }

    setActivePinia(createPinia())
    const recipeStore = useRecipeStore()
    const kitchen = useKitchenStore()
    await kitchen.ensureInitialized()

    // 初始工作台默认零预置业务数据（无示例菜、无预留饭局、无预留冰箱食材）
    expect(recipeStore.recipes).toHaveLength(0)
    expect(kitchen.events).toHaveLength(0)
    expect(kitchen.fridgeItems).toHaveLength(0)

    await recipeStore.importRecipes([DEMO_RECIPES.find(r => r.id === 'demo-zhuhou-brisket')!], 'merge')
    await kitchen.createEvent({
      eventType: 'gathering',
      title: '周末牛腩局',
      mealDate: '2026-11-28',
      mealSlot: '家宴聚餐',
    })
    await kitchen.addDishToEvent('demo-zhuhou-brisket', '主理人')

    const party = await kitchen.createEvent({
      eventType: 'gathering',
      title: '周六火锅家宴',
      mealDate: '2026-11-28',
      mealSlot: '家宴聚餐',
      headcount: 5,
    })
    const invitePath = kitchen.buildInvitePagePath(party.id)
    expect(invitePath).toContain('/pages-event/invite/index?eventId=')
    const tokenMatch = invitePath.match(/token=([^&]+)/)
    const validToken = decodeURIComponent(tokenMatch![1])

    // 群友「阿杰」点击分享链接进入点菜页并点选可乐鸡翅
    const enterOk = await kitchen.enterSharedInvite(party.id, validToken, '阿杰')
    expect(enterOk.ok).toBe(true)

    await kitchen.mutateSharedEventOrder({
      eventId: party.id,
      inviteToken: validToken,
      op: 'orderOrSecond',
      recipeId: 'demo-cola-wings',
      orderedBy: '阿杰',
    })
    expect(kitchen.activeEvent?.orderedDishes[0].orderedBy).toBe('阿杰')

    // 第二位群友「小林」点击同一道菜：自动追加附议署名，不会误删阿杰的点单
    await kitchen.mutateSharedEventOrder({
      eventId: party.id,
      inviteToken: validToken,
      op: 'orderOrSecond',
      recipeId: 'demo-cola-wings',
      orderedBy: '小林',
    })
    expect(kitchen.activeEvent?.orderedDishes[0].orderedBy).toBe('阿杰、小林')

    // 小林再次点击：仅撤回自己的附议，保留阿杰的点单
    await kitchen.mutateSharedEventOrder({
      eventId: party.id,
      inviteToken: validToken,
      op: 'orderOrSecond',
      recipeId: 'demo-cola-wings',
      orderedBy: '小林',
    })
    expect(kitchen.activeEvent?.orderedDishes[0].orderedBy).toBe('阿杰')

    // 错误或已重置的口令将被拦截拒绝
    const enterBad = await kitchen.enterSharedInvite(party.id, 'inv-expired-wrong')
    expect(enterBad.ok).toBe(false)
  })

  it('supports editable pantry staples, demo-recipe visibility toggle (guest-safe), and JSON/Markdown export-import', async () => {
    const mem = new Map<string, string>()
    ;(globalThis as unknown as { uni: unknown }).uni = {
      getStorageSync: (k: string) => mem.get(k) || '',
      setStorageSync: (k: string, v: string) => mem.set(k, v),
    }

    setActivePinia(createPinia())
    const auth = useAuthStore()
    const recipeStore = useRecipeStore()
    const kitchen = useKitchenStore()
    await kitchen.ensureInitialized()

    // 1. 常备底料编辑联动：将「小葱」移出常备库后，番茄炒蛋中的小葱不再默认折叠，进入待买清单
    await kitchen.removePantryStaple('小葱')
    const tomatoEgg = DEMO_RECIPES.find(r => r.id === 'demo-tomato-egg')!
    const customList = aggregateShoppingList(
      [{ recipe: tomatoEgg, portions: 1 }],
      kitchen.pantryStaples,
    )
    const scallion = customList.find(i => i.standardName === '小葱')
    expect(scallion?.isStaple).toBe(false)

    // 2. 隐藏内置示例菜开关：若存在示例菜，主理人开启隐藏后仅看自录菜，切换为访客态时仍可见示例菜
    await recipeStore.upsertRecipe(DEMO_RECIPES[0])
    await recipeStore.upsertRecipe({
      id: 'private-braised-pork',
      title: '外婆红烧肉',
      isPublicDemo: false,
      isSignature: true,
      tags: ['🐷 猪肉'],
      ingredientBowls: [{ id: 'b1', name: '主料', items: ['五花肉 500g'] }],
      ingredients: deriveIngredientsFromBowls([{ id: 'b1', name: '主料', items: ['五花肉 500g'] }]),
      steps: [{ stepNo: 1, text: '小火慢炖 45 分钟收汁', timerSeconds: 2700 }],
      note: '冰糖炒糖色更亮',
      updatedAt: '2026-11-27',
    })
    await recipeStore.setHideDemoRecipes(true)
    expect(recipeStore.visibleRecipes.map(r => r.title)).toEqual(['外婆红烧肉'])

    await auth.switchRole('guest')
    expect(recipeStore.visibleRecipes).toHaveLength(0)
    await auth.switchRole('owner')

    // 3. Markdown 导出与 JSON 备份导入无损回环
    const md = formatRecipesToMarkdown(recipeStore.visibleRecipes)
    expect(md).toContain('## 外婆红烧肉 `招牌`')
    expect(md).toContain('- **主料**：五花肉 500g')

    const backupJson = buildFullBackupJson({
      recipes: recipeStore.visibleRecipes,
      tags: ['🐷 猪肉', '🦆 鸭肉'],
      pantryStaples: kitchen.pantryStaples,
      friendTaboos: ['小王：免葱'],
    })
    const parsed = parseBackupPayload(backupJson)
    expect(parsed.ok).toBe(true)
    expect(parsed.recipes[0].title).toBe('外婆红烧肉')
    expect(parsed.tags).toContain('🦆 鸭肉')

    // 4. 权限边界校验：受邀群友访问主包 Tab 时自动重定向回专属点菜页，不暴露冰箱库存与厨房管理
    let redirectedUrl = ''
    ;(globalThis as unknown as { uni: Record<string, unknown> }).uni = {
      getStorageSync: (k: string) => mem.get(k) || '',
      setStorageSync: (k: string, v: string) => mem.set(k, v),
      reLaunch: (opts: { url: string }) => {
        redirectedUrl = opts.url
      },
    }
    await auth.switchRole('friend')
    expect(auth.enforceFriendOrderingOnly()).toBe(true)
    expect(redirectedUrl).toContain('/pages-event/invite/index')

    // 主理人自定义登录口令后可重新认证恢复 owner 权限
    await auth.switchRole('owner')
    const passRes = await auth.updateOwnerPasscode('chef2026')
    expect(passRes.ok).toBe(true)
    await auth.switchRole('friend')
    const claimRes = await auth.claimOwnerDevice('chef2026')
    expect(claimRes.ok).toBe(true)
    expect(auth.isOwner).toBe(true)
  })

  it('supports editing quick-misc presets, renaming/reordering shopping zones, and person-grouped taboos', async () => {
    const mem = new Map<string, string>()
    ;(globalThis as unknown as { uni: unknown }).uni = {
      getStorageSync: (k: string) => mem.get(k) || '',
      setStorageSync: (k: string, v: string) => mem.set(k, v),
    }

    setActivePinia(createPinia())
    const auth = useAuthStore()
    const kitchen = useKitchenStore()
    await kitchen.ensureInitialized()

    // 1. 随手添项默认词精简为「水、纸、牛奶、时蔬」且支持增删改，冰箱常用胶囊也支持分温区增删改
    expect(kitchen.quickMiscItems).toEqual(['水', '纸', '牛奶', '时蔬'])
    await kitchen.addQuickMiscOption('纯牛奶')
    expect(kitchen.quickMiscItems).toContain('纯牛奶')
    await kitchen.renameQuickMiscOption('纯牛奶', '鲜牛奶')
    expect(kitchen.quickMiscItems).toContain('鲜牛奶')
    await kitchen.removeQuickMiscOption('鲜牛奶')
    expect(kitchen.quickMiscItems).not.toContain('鲜牛奶')

    await kitchen.addQuickFridgePick('冷藏', '酸奶')
    expect(kitchen.quickFridgePicks.冷藏).toContain('酸奶')
    await kitchen.renameQuickFridgePick('冷藏', '酸奶', '希腊酸奶')
    expect(kitchen.quickFridgePicks.冷藏).toContain('希腊酸奶')
    await kitchen.removeQuickFridgePick('冷藏', '希腊酸奶')
    expect(kitchen.quickFridgePicks.冷藏).not.toContain('希腊酸奶')

    // 2. 购物分区自定义、行内上下箭头调量与原样保留「豆腐」名称
    const tomatoItem = await kitchen.addManualShoppingItem('番茄 3个')
    expect(tomatoItem?.displayAmount).toBe('3个')
    await kitchen.adjustShoppingItemAmount(tomatoItem!.id, 1)
    expect(kitchen.activeShoppingItems[0].displayAmount).toBe('4个')
    await kitchen.adjustShoppingItemAmount(tomatoItem!.id, -1)
    await kitchen.adjustShoppingItemAmount(tomatoItem!.id, -1)
    expect(kitchen.activeShoppingItems[0].displayAmount).toBe('2个')

    expect(kitchen.groupedShopping[0][0]).toBe('蔬果区')
    await kitchen.renameAisleCategory('蔬果区', '生鲜果蔬')
    expect(kitchen.groupedShopping[0][0]).toBe('生鲜果蔬')
    expect(kitchen.activeShoppingItems[0].category).toBe('生鲜果蔬')

    const tofuItem = await kitchen.addManualShoppingItem('豆腐')
    expect(tofuItem?.standardName).toBe('豆腐')
    expect(tofuItem?.category).toBe('豆制品冷藏')

    // 一键清空全部待买清单
    expect(await kitchen.clearAllShoppingItems()).toBe(2)
    expect(kitchen.activeShoppingItems).toHaveLength(0)

    // 自定义食材放入指定区域（永久记忆并在后续添项与饭局汇总中自动生效）
    await kitchen.addAisleCategory('烘焙主食区')
    await kitchen.setIngredientZone('年糕', '烘焙主食区')
    const riceCake = await kitchen.addManualShoppingItem('年糕 2包')
    expect(riceCake?.category).toBe('烘焙主食区')
    expect(kitchen.getBoundIngredientsByZone('烘焙主食区')).toContain('年糕')

    // 3. 人名与具体忌口分离录入与按人归组
    await auth.addPersonTaboos('小帅', '香菜 葱')
    await auth.addPersonTaboos('小美', '葱、姜')
    expect(auth.tabooGroups).toHaveLength(2)
    expect(auth.tabooGroups[0].person).toBe('小帅')
    expect(auth.tabooGroups[0].items.map(i => i.label)).toEqual(['香菜', '葱'])
    expect(auth.tabooGroups[1].person).toBe('小美')
    expect(auth.tabooGroups[1].items.map(i => i.label)).toEqual(['葱', '姜'])
  })

  it('distinguishes completed recipes from unfinished saved drafts across browse, backup, and completion', async () => {
    const mem = new Map<string, string>()
    ;(globalThis as unknown as { uni: unknown }).uni = {
      getStorageSync: (k: string) => mem.get(k) || '',
      setStorageSync: (k: string, v: string) => mem.set(k, v),
    }

    setActivePinia(createPinia())
    const recipeStore = useRecipeStore()
    await recipeStore.ensureLoaded()

    // 1. 仅录入菜名、0 步骤暂存草稿
    await recipeStore.upsertRecipe({
      id: 'draft-1',
      title: '待试做砂锅焗鱼头',
      isPublicDemo: false,
      isSignature: false,
      isDraft: true,
      tags: ['鱼'],
      ingredientBowls: [],
      condiments: [],
      ingredients: [],
      steps: [],
      note: '先记个菜名周末再补步骤',
      updatedAt: '2026-12-01',
    })

    expect(recipeStore.draftRecipes.map(r => r.id)).toContain('draft-1')
    expect(recipeStore.completedRecipes.map(r => r.id)).not.toContain('draft-1')
    expect(recipeStore.browseableRecipes.map(r => r.id)).not.toContain('draft-1')

    // 默认「已完成」视图不混入暂存草稿；切到「暂存」视图可见
    expect(recipeStore.statusFilter).toBe('completed')
    expect(recipeStore.visibleRecipes.map(r => r.id)).not.toContain('draft-1')
    recipeStore.statusFilter = 'draft'
    expect(recipeStore.visibleRecipes.map(r => r.id)).toContain('draft-1')

    // 2. JSON 备份与恢复保留 0 步骤暂存草稿，Markdown 导出带 `暂存` 标记
    const jsonText = buildFullBackupJson({
      recipes: recipeStore.recipes,
      tags: recipeStore.managedTags,
      pantryStaples: [],
      friendTaboos: [],
    })
    const parsed = parseBackupPayload(jsonText)
    expect(parsed.ok).toBe(true)
    const importedDraft = parsed.recipes.find(r => r.id === 'draft-1')
    expect(importedDraft?.isDraft).toBe(true)
    expect(importedDraft?.steps).toHaveLength(0)

    const md = formatRecipesToMarkdown(recipeStore.draftRecipes)
    expect(md).toContain('`暂存`')

    // 3. 0 步骤时不可直接设为完成；补充步骤后设为完成自动归入已完成菜谱
    expect(await recipeStore.markRecipeCompleted('draft-1')).toBe(false)
    await recipeStore.upsertRecipe({
      ...recipeStore.getById('draft-1')!,
      steps: [{ stepNo: 1, text: '砂锅爆香姜蒜葱头，铺鱼头焗 10 分钟。', timerSeconds: 600 }],
    })
    expect(await recipeStore.markRecipeCompleted('draft-1')).toBe(true)
    expect(recipeStore.draftRecipes.map(r => r.id)).not.toContain('draft-1')
    expect(recipeStore.completedRecipes.map(r => r.id)).toContain('draft-1')

    // 4. 实时自动保存同步链路：调用 upsertRecipe 无需等待网络请求即可立即在内存与本地缓存生效
    const savePromise = recipeStore.upsertRecipe({
      ...recipeStore.getById('draft-1')!,
      note: '自动保存最新修改备注',
    })
    expect(recipeStore.getById('draft-1')?.note).toBe('自动保存最新修改备注')
    await savePromise
  })

  it('supports step heat annotations across options, memo parsing, Markdown export, and JSON backup', async () => {
    expect(STEP_HEAT_OPTIONS).toEqual(
      expect.arrayContaining(['大火', '中火', '小火', '大火转小火']),
    )
    expect(extractStepHeat('大火烧开后转小火慢炖 40 分钟')).toBe('大火转小火')
    expect(extractStepHeat('中火两面煎透')).toBe('中火')
    expect(extractStepHeat('关火焖 5 分钟')).toBe('关火')

    const parsedMemo = parseRecipeText(`
# 红烧排骨
主料：
排骨 500g
做法：
1. 【大火】冷水下锅煮沸 5 分钟撇沫
2. 大火翻炒上色后转小火焖煮 35 分钟
3. 大火收汁出锅
    `)
    expect(parsedMemo.steps).toHaveLength(3)
    expect(parsedMemo.steps[0]).toMatchObject({
      text: '冷水下锅煮沸 5 分钟撇沫',
      heat: '大火',
      timerSeconds: 300,
    })
    expect(parsedMemo.steps[1]).toMatchObject({
      heat: '大火转小火',
      timerSeconds: 2100,
    })
    expect(parsedMemo.steps[2].heat).toBe('大火')

    const sampleRecipe = {
      id: 'heat-test-1',
      title: '红烧排骨',
      isPublicDemo: false,
      isSignature: true,
      tags: ['🐷 猪肉'],
      ingredientBowls: parsedMemo.ingredientBowls,
      ingredients: parsedMemo.ingredients,
      steps: parsedMemo.steps,
      updatedAt: '2026-12-03',
    }
    const md = formatRecipesToMarkdown([sampleRecipe])
    expect(md).toContain('1. 【大火】冷水下锅煮沸 5 分钟撇沫')
    expect(md).toContain('2. 【大火转小火】大火翻炒上色后转小火焖煮 35 分钟')

    const backupJson = buildFullBackupJson({
      recipes: [sampleRecipe],
      tags: ['🐷 猪肉'],
      pantryStaples: [],
      friendTaboos: [],
    })
    const restored = parseBackupPayload(backupJson)
    expect(restored.ok).toBe(true)
    expect(restored.recipes[0].steps.map(s => s.heat)).toEqual(['大火', '大火转小火', '大火'])

    // 验证新建标签并保存食谱后，标签池与菜谱分类同步生效
    setActivePinia(createPinia())
    const store = useRecipeStore()
    await store.addManagedTag('🐔')
    await store.upsertRecipe({
      ...sampleRecipe,
      id: 'xiang-chicken-1',
      title: '湘味小炒鸡',
      tags: ['🐔'],
    })
    expect(store.managedTags).toContain('🐔')
    expect(store.getById('xiang-chicken-1')?.tags).toEqual(['🐔'])
    store.handleTagClick('🐔')
    expect(store.visibleRecipes.map(r => r.title)).toContain('湘味小炒鸡')
  })

  it('counts physical prep bowls excluding seasoning shelf and deduplicates bare seasoning names', () => {
    const bowls = [
      { id: 'b1', name: '碗 1', items: ['五花肉 1小块 剁末'] },
      { id: 'b2', name: '碗 2', items: ['螺丝椒 拍松滚刀切'] },
      { id: 'b3', name: '料汁', items: ['生抽 10g', '蚝油 20g'] },
      { id: 'b4', name: '调料', items: ['食盐', '生抽', '蚝油', '老抽'] },
    ]
    expect(countPrepBowls(bowls)).toBe(3)

    const porkLine = parseFreeIngredientLine('五花肉 1小块 剁末')
    expect(porkLine).toMatchObject({ standardName: '五花肉', amount: 1, unit: '小块' })

    const pepperLine = parseFreeIngredientLine('螺丝椒 拍松滚刀切')
    expect(pepperLine).toMatchObject({ standardName: '螺丝椒', amount: null, amountText: '适量' })

    const derived = deriveIngredientsFromBowls(bowls)
    const soyEntries = derived.filter(i => i.standardName === '生抽')
    expect(soyEntries).toHaveLength(1)
    expect(soyEntries[0]).toMatchObject({ amount: 10, unit: 'g' })
    expect(derived.map(i => i.standardName)).toEqual(['五花肉', '螺丝椒', '生抽', '蚝油', '食盐', '老抽'])
  })
})
