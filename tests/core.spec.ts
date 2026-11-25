import { describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { aggregateShoppingList } from '@/core/aggregator'
import { DEFAULT_PANTRY_STAPLES, normalizeIngredient } from '@/core/dict/ingredients'
import { matchRecipesByFridge } from '@/core/matcher'
import { deriveIngredientsFromBowls, parseFreeIngredientLine, parseRecipeText } from '@/core/parser'
import { DEMO_FRIDGE_ITEMS, DEMO_RECIPES } from '@/core/seed/demoRecipes'
import { buildStepSegments } from '@/core/timerTokens'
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

  it('defaults to single-select on tag click and supports toggling into multi-select mode', () => {
    setActivePinia(createPinia())
    const store = useRecipeStore()

    expect(store.isMultiSelect).toBe(false)
    store.handleTagClick('🐟 鱼')
    expect(store.selectedFilterTags).toEqual(['🐟 鱼'])

    // 默认单选态：点击第二个标签直接替换，不叠加
    store.handleTagClick('🧈 豆腐')
    expect(store.selectedFilterTags).toEqual(['🧈 豆腐'])

    // 切换为多选态后：点击叠加取交集
    store.toggleMultiSelectMode()
    expect(store.isMultiSelect).toBe(true)
    store.handleTagClick('🐟 鱼')
    expect(store.selectedFilterTags).toEqual(['🧈 豆腐', '🐟 鱼'])

    // 切回单选态时自动收敛为单项
    store.toggleMultiSelectMode()
    expect(store.isMultiSelect).toBe(false)
    expect(store.selectedFilterTags).toEqual(['🧈 豆腐'])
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
生姜 5片
调料：
柱侯酱 2大勺、蚝油 1勺、冰糖 4颗
做法：
1. 牛腩冷水下锅焯水 5 分钟
2. 加入柱侯酱与蚝油炒香慢炖 45 分钟
    `
    const draft = parseRecipeText(raw)
    expect(draft.title).toBe('柱侯酱焖牛腩')
    expect(draft.ingredientBowls).toHaveLength(2)
    expect(draft.ingredientBowls[0].name).toBe('主料')
    expect(draft.ingredientBowls[1].name).toBe('调料')
    expect(draft.ingredientBowls[1].items).toEqual(['柱侯酱 2大勺', '蚝油 1勺', '冰糖 4颗'])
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
})
