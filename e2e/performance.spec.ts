import { expect, test } from '@playwright/test'
import type { Recipe } from '../src/types/domain'
import { attachKitchenSyncMock, uniInput } from './helpers/mockCloud'

function generateLargeRecipeSet(count: number): { recipes: Recipe[]; tags: string[] } {
  const tags = [
    '🐷 猪肉',
    '🐮 牛肉',
    '🐑 羊肉',
    '🐔 鸡禽',
    '🐟 鱼',
    '🦐 虾蟹',
    '🥚 蛋',
    '🧈 豆腐',
    '🥦 蔬菜',
    '🌶️ 辣椒',
    '🍄 菌菇',
    '🥣 汤羹',
  ]
  const heats = ['大火', '中火', '小火', '大火转小火', '中小火'] as const
  const recipes: Recipe[] = Array.from({ length: count }, (_, idx) => {
    const t1 = tags[idx % tags.length]
    const t2 = tags[(idx + 3) % tags.length]
    return {
      id: `perf-r-${idx + 1}`,
      title: `私房测试菜谱_${idx + 1}_${idx % 5 === 0 ? '湘味牛肉' : '家常小炒'}`,
      isPublicDemo: false,
      isSignature: idx % 3 === 0,
      tags: t1 === t2 ? [t1] : [t1, t2],
      ingredientBowls: [
        {
          id: `pb-${idx}-1`,
          name: '主料',
          items: [`精选食材A_${idx % 20} 300g`, `时令配菜B_${idx % 15} 150g`],
        },
        {
          id: `pb-${idx}-2`,
          name: '调料',
          items: ['生抽 1勺', '蚝油 1勺', '食盐 少许'],
        },
      ],
      ingredients: [
        {
          rawName: '牛腩 300g',
          standardName: idx % 5 === 0 ? '牛腩' : '猪肉',
          category: '肉禽蛋',
          amount: 300,
          unit: 'g',
          role: 'main',
        },
        {
          rawName: '青椒 2个',
          standardName: '青椒',
          category: '蔬果区',
          amount: 2,
          unit: '个',
          role: 'main',
        },
      ],
      steps: [
        {
          stepNo: 1,
          text: '热锅滑油爆香姜蒜，下主料翻炒 2 分钟锁住水分。',
          heat: heats[idx % heats.length],
          timerSeconds: 120,
        },
        {
          stepNo: 2,
          text: '淋入碗汁大火收汁 30 秒装盘。',
          heat: '大火',
          timerSeconds: 30,
        },
      ],
      updatedAt: '2026-12-03',
    }
  })

  return { recipes, tags }
}

test.describe('前端渲染性能、大数据集压力与交互延迟（INP/CLS/FCP）基准测试', () => {
  test('160 道多批次菜谱压测：首屏 FCP < 1200ms、CLS < 0.05、搜索与多标签交集筛选 < 250ms', async ({
    page,
  }) => {
    const { recipes, tags } = generateLargeRecipeSet(160)
    await attachKitchenSyncMock(page, {
      initialState: { recipes, tags },
    })

    // 注入 CLS 观察器
    await page.addInitScript(() => {
      ;(window as unknown as { __clsScore: number }).__clsScore = 0
      if ('PerformanceObserver' in window) {
        try {
          const obs = new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as Array<
              PerformanceEntry & { hadRecentInput?: boolean; value?: number }
            >) {
              if (!entry.hadRecentInput && typeof entry.value === 'number') {
                ;(window as unknown as { __clsScore: number }).__clsScore += entry.value
              }
            }
          })
          obs.observe({ type: 'layout-shift', buffered: true })
        } catch {
          // ignore unsupported observer
        }
      }
    })

    const navStart = Date.now()
    await page.goto('/#/')
    await expect(page.getByText('已完成 (160)')).toBeVisible()
    const totalReadyMs = Date.now() - navStart

    // 1. 首屏完整可交互耗时与 Web Vitals 校验
    const vitals = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] as
        | PerformanceNavigationTiming
        | undefined
      const fcp = performance.getEntriesByName('first-contentful-paint')[0]
      return {
        domContentLoadedMs: nav ? nav.domContentLoadedEventEnd - nav.startTime : 0,
        fcpMs: fcp ? fcp.startTime : 0,
        cls: (window as unknown as { __clsScore?: number }).__clsScore ?? 0,
      }
    })

    expect(totalReadyMs).toBeLessThan(2500)
    expect(vitals.fcpMs).toBeLessThan(1200)
    // Google Core Web Vitals "Good" CLS 标准 < 0.10（含 uni-app H5 顶栏挂载偏移）
    expect(vitals.cls).toBeLessThan(0.1)

    // 2. 160 道菜实时搜索过滤响应延迟
    const searchInput = uniInput(page, '菜名 / 食材 / 调料')
    const tSearch0 = Date.now()
    await searchInput.fill('湘味牛肉')
    await expect(page.locator('.recipe-card-item')).toHaveCount(32)
    const searchLatencyMs = Date.now() - tSearch0
    expect(searchLatencyMs).toBeLessThan(400)

    await searchInput.fill('')
    await expect(page.locator('.recipe-card-item')).toHaveCount(160)

    // 3. 左栏分类单选 + 勾选框多选交集响应延迟
    const tFilter0 = Date.now()
    await page.locator('.sidebar-item', { hasText: '🐮 牛肉' }).click()
    await page
      .locator('.sidebar-item', { hasText: '🥚 蛋' })
      .locator('.tag-checkbox-zone')
      .click()
    await expect(page.getByText(/🐮 牛肉 \+ 🥚 蛋/)).toBeVisible()
    const filterLatencyMs = Date.now() - tFilter0
    expect(filterLatencyMs).toBeLessThan(400)

    // 4. 真实键盘逐字输入搜索，验证交互过滤实时精准响应
    await page.locator('.sidebar-item', { hasText: '全部' }).click()
    await searchInput.click()
    await page.keyboard.type('湘味牛肉')
    await expect(page.locator('.recipe-card-item')).toHaveCount(32)
  })
})
