import { expect, test } from '@playwright/test'
import {
  attachKitchenSyncMock,
  switchBottomTab,
  uniInput,
  uniTextarea,
} from './helpers/mockCloud'

test.describe('弱网并发竞态、断网离线降级、网关异常与安全边界测试', () => {
  test('场景1：高延迟乱序网络下，新建标签与保存菜谱通过 FIFO 写队列严格串行落库不丢数据', async ({
    page,
  }) => {
    const cloud = await attachKitchenSyncMock(page, {
      initialState: { tags: [], recipes: [] },
      // 故意让 pushSpaceMeta 比 upsertRecipe 慢 260ms，验证客户端 FIFO 写队列确保严格先后顺序
      actionDelaysMs: {
        pushSpaceMeta: 260,
        upsertRecipe: 30,
      },
    })

    await page.goto('/#/pages-recipe/edit/index')
    await uniInput(page, '菜谱名称').fill('紫苏啤酒鸭')
    await page.getByText('分类标签（点击下拉多选）').click()
    await uniInput(page, '新建标签').fill('🦆 鸭肉')
    await page
      .locator('.tag-dropdown-scroll + * .icon-btn--brand, .p-2\\.5 .icon-btn--brand')
      .first()
      .click()

    await uniTextarea(page, '第 1 步做法').fill('鸭块煸出鸭油，倒入啤酒焖煮 30 分钟。')
    await page.getByText('完成', { exact: true }).click()

    await expect.poll(() => cloud.state.tags, { timeout: 6000 }).toContain('🦆 鸭肉')
    await expect
      .poll(() => cloud.state.recipes.map(r => r.title), { timeout: 6000 })
      .toContain('紫苏啤酒鸭')

    // 校验写入调用严格串行（后一次写入的 startedAt >= 前一次写入的 finishedAt）
    const writeCalls = cloud.calls.filter(
      c => c.action === 'pushSpaceMeta' || c.action === 'upsertRecipe',
    )
    expect(writeCalls.length).toBeGreaterThanOrEqual(2)
    for (let i = 1; i < writeCalls.length; i += 1) {
      expect(writeCalls[i].startedAt).toBeGreaterThanOrEqual(writeCalls[i - 1].finishedAt - 5)
    }
  })

  test('场景2：完全断网（internetdisconnected）与网关 502 错误下，本机缓存兜底可用且刷新不丢失', async ({
    page,
  }) => {
    const pageErrors: string[] = []
    page.on('pageerror', err => pageErrors.push(err.message))

    const cloud = await attachKitchenSyncMock(page)
    await page.goto('/#/')
    await expect(page.getByText('广式柱侯酱焖牛腩')).toBeVisible()

    // 模拟突然断网，用户在断网期间新建草稿菜谱（实时自动暂存，无需手动暂存按钮）
    cloud.setOffline(true)
    await page.locator('.top-toolbar .icon-btn--brand').click()
    await uniInput(page, '菜谱名称').fill('断网离线葱油拌面')
    await expect(page.getByText(/已自动保存/)).toBeVisible({ timeout: 5000 })
    await page.goto('/#/')

    // 断言返回菜本后「暂存 (1)」立即可见
    await expect(page.getByText('暂存 (1)')).toBeVisible()
    await page.getByText('暂存 (1)').click()
    await expect(page.getByText('断网离线葱油拌面')).toBeVisible()

    // 模拟云网关返回 502 HTML 错误页并刷新浏览器：断言应用不白屏崩溃，离线暂存数据完整保留在本地
    cloud.setOffline(false)
    cloud.setFailure('*', { status: 502, rawBody: '<html><body>502 Bad Gateway</body></html>' })
    await page.reload()
    await page.getByText('暂存 (1)').click()
    await expect(page.getByText('断网离线葱油拌面')).toBeVisible()
    expect(pageErrors).toEqual([])
  })

  test('场景3：内容安全拦截提示、过期分享口令阻断与损坏 JSON 备份防污染保护', async ({
    page,
  }) => {
    const cloud = await attachKitchenSyncMock(page)
    await page.goto('/#/')

    // 1. 模拟微信内容安全检测拦截违规词并弹出合规 Toast
    cloud.setFailure('upsertRecipe', {
      status: 200,
      json: { ok: false, message: '内容包含违规敏感信息，请修改后重试' },
    })
    await page.locator('.top-toolbar .icon-btn--brand').click()
    await uniInput(page, '菜谱名称').fill('测试敏感词拦截')
    await expect(page.getByText('内容包含违规敏感信息，请修改后重试')).toBeVisible({
      timeout: 5000,
    })
    cloud.setFailure('upsertRecipe', null)

    // 2. 损坏 JSON 备份导入拦截：先展开导入面板，粘贴坏 JSON 点「合并导入」，确认不破坏已有 3 道私房菜谱
    await page.goto('/#/')
    await switchBottomTab(page, '设置')
    await page
      .locator('.bg-white', { hasText: '备份与导出' })
      .locator('.icon-btn--muted')
      .click()
    await uniTextarea(page, '粘贴 JSON 备份文本...').fill('{ broken_json: [123 ')
    await page.getByText('合并导入', { exact: true }).click()
    await expect(page.getByText(/JSON 格式解析失败/)).toBeVisible()

    await switchBottomTab(page, '菜本')
    await expect(page.getByText('广式柱侯酱焖牛腩')).toBeVisible()

    // 3. 过期/伪造的群邀请链接访问：展示失效提示且绝不泄露主理人菜谱
    await page.goto('/#/pages-event/invite/index?eventId=evt-weekend-1&token=inv-forged-999')
    await expect(page.getByText(/失效|更新/)).toBeVisible()
    await expect(page.getByText('广式柱侯酱焖牛腩')).toHaveCount(0)
  })
})
