import { describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { aggregateShoppingList } from '@/core/aggregator'
import { DEFAULT_PANTRY_STAPLES, normalizeIngredient } from '@/core/dict/ingredients'
import { matchRecipesByFridge } from '@/core/matcher'
import { deriveIngredientsFromBowls, parseFreeIngredientLine, parseRecipeText } from '@/core/parser'
import { DEMO_FRIDGE_ITEMS, DEMO_RECIPES } from '@/core/seed/demoRecipes'
import { detectRecipeTabooConflicts } from '@/core/taboo'
import { buildStepSegments } from '@/core/timerTokens'
import { useKitchenStore } from '@/stores/kitchen'
import { matchesSelectedTags, useRecipeStore } from '@/stores/recipe'

describe('core domain engine (unified material batches + inline timers + sidebar select modes)', () => {
  it('normalizes synonymous and homophone Chinese ingredients & condiments', () => {
    expect(normalizeIngredient('西红柿').standardName).toBe('番茄')
    expect(normalizeIngredient('洋芋').standardName).toBe('马铃薯')
    expect(normalizeIngredient('耗油').standardName).toBe('蚝油')
    expect(normalizeIngredient('柱候酱').standardName).toBe('柱侯酱')
  })

  it('tokenizes inline time phrases in step text into clickable timer tags', () => {
    const segs = buildStepSegments({
      stepNo: 2,
      text: '大火滚煮 8 分钟至汤白，下豆腐再炖 5 分钟即可。',
      timerSeconds: 480,
    })
    const timerSegs = segs.filter(s => s.type === 'timer')
    expect(timerSegs).toHaveLength(2)
    expect(timerSegs[0]).toMatchObject({ label: '8分钟', seconds: 480 })
    expect(timerSegs[1]).toMatchObject({ label: '5分钟', seconds: 300 })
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
    expect(line1?.standardName).toBe('番茄')
    expect(line1?.amount).toBe(2)

    const derived = deriveIngredientsFromBowls([
      { id: 'b1', name: '主料', items: ['牛腩 600g切块'] },
      { id: 'b2', name: '调料', items: ['柱侯酱 2大勺', '耗油 1勺'] },
    ])
    expect(derived).toHaveLength(3)
    expect(derived[1].standardName).toBe('柱侯酱')
    expect(derived[2].standardName).toBe('蚝油')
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
    const kitchen = useKitchenStore()
    await kitchen.ensureInitialized()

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
})
