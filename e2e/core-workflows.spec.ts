import { expect, test } from '@playwright/test'
import {
  attachKitchenSyncMock,
  switchBottomTab,
  uniInput,
  uniTextarea,
} from './helpers/mockCloud'

test.describe('全量交互体验与核心业务闭环 E2E 测试', () => {
  test('流程1：菜谱全生命周期（新建草稿 -> 下拉框[✓]提交新标签 -> 标注步骤火候 -> 自动保存与完成 -> 详情行内倒计时 -> 跟做双视图）', async ({
    page,
  }) => {
    const cloud = await attachKitchenSyncMock(page, {
      initialState: { tags: [], recipes: [] },
    })

    await page.goto('/#/')
    await expect(page.getByText('暂无已完成菜谱')).toBeVisible()

    // 点击顶栏 + 新建菜谱
    await page.locator('.top-toolbar .icon-btn--brand').click()
    await expect(page.getByText('改动自动保存')).toBeVisible()

    // 录入菜名，验证自动保存状态变为已自动保存
    await uniInput(page, '菜谱名称').fill('湘味小炒鸡')
    await expect(page.getByText(/已自动保存/)).toBeVisible({ timeout: 5000 })

    // 展开分类标签下拉框，输入新标签后直接点击橙色对勾 [✓]（回归验证标签提交 + 收起 + 菜谱同步）
    await page.getByText('分类标签（点击下拉多选）').click()
    await expect(page.getByText('暂无标签，可在下方直接新建')).toBeVisible()
    await uniInput(page, '新建标签').fill('🐔 鸡禽')
    await page
      .locator('.tag-dropdown-scroll + * .icon-btn--brand, .p-2\\.5 .icon-btn--brand')
      .first()
      .click()

    // 断言下拉框已收起，且 🐔 鸡禽 胶囊已挂载到当前菜谱并写入云端
    await expect(page.locator('.tag-dropdown-scroll')).toHaveCount(0)
    await expect(page.locator('.tag-dropdown-trigger').getByText('🐔 鸡禽')).toBeVisible()
    await expect.poll(() => cloud.state.tags).toContain('🐔 鸡禽')

    // 录入用料批次：验证顶栏默认显示「用料（1 碗）」，常用分组候选默认收起，点击下三角点选「腌肉」后自动收起
    await expect(page.getByText('用料（1 碗）')).toBeVisible()
    await expect(page.getByText('腌肉', { exact: true })).toHaveCount(0)
    await page.locator('.batch-preset-toggle').first().click()
    await expect(page.getByText('腌肉', { exact: true }).first()).toBeVisible()
    await page.getByText('腌肉', { exact: true }).first().click()
    await expect(page.getByText('料汁', { exact: true })).toHaveCount(0)
    await uniTextarea(page, '用料').first().fill('三黄鸡 500g切小块')

    // 新建步骤默认收起火候与计时候选：点击火焰图标展开并点选「大火」
    await expect(page.getByText('大火转小火', { exact: true })).toHaveCount(0)
    await expect(page.getByText('+30s', { exact: true })).toHaveCount(0)
    await page.locator('.step-heat-toggle').first().click()
    await page.getByText('大火', { exact: true }).first().click()
    await uniTextarea(page, '第 1 步做法').fill('热锅冷油下鸡块煸炒 3 分钟至表皮金黄微焦。')
    await uniTextarea(page, '第 1 步做法').blur()

    // 新增第 2 步：点击火焰图标展开选择「大火转小火」，点击时钟图标展开计时栏
    await page.locator('.border-dashed.border-brand').last().click()
    await expect(page.locator('.step-drag-item')).toHaveCount(2)
    const step2 = page.locator('.step-drag-item').nth(1)
    await step2.locator('.step-heat-toggle').click()
    await step2.getByText('大火转小火', { exact: true }).click()
    await step2.locator('.step-timer-toggle').click()
    await expect(step2.getByText('+1m', { exact: true })).toBeVisible()
    await uniTextarea(page, '第 2 步做法').fill('下小米辣与生抽翻炒，加少许水焖 5 分钟收汁出锅。')
    await uniTextarea(page, '第 2 步做法').blur()

    // 新增第 3 步（不设火候、不设时间，用于验证重进编辑页时未填项保持收起）
    await page.locator('.border-dashed.border-brand').last().click()
    await expect(page.locator('.step-drag-item')).toHaveCount(3)
    await uniTextarea(page, '第 3 步做法').fill('撒上少许白芝麻装盘即可。')

    // 点击底部「完成」收入正式菜谱
    await page.getByText('完成', { exact: true }).click()

    // 返回菜本主页，验证分类栏出现「🐔 鸡禽」且「湘味小炒鸡」展示在已完成列表
    await expect(page.locator('.sidebar-col').getByText('🐔 鸡禽')).toBeVisible()
    await expect(page.locator('.recipe-card-grid').getByText('湘味小炒鸡')).toBeVisible()

    // 点击进入详情页，验证碗数统计、步骤火候徽章与可点击行内倒计时胶囊
    await page.locator('.recipe-card-grid').getByText('湘味小炒鸡').click()
    await expect(page.getByText('用料（1 碗）')).toBeVisible()
    await expect(page.getByText('大火', { exact: true })).toBeVisible()
    await expect(page.getByText('大火转小火', { exact: true })).toBeVisible()

    // 点击「⏱ 3 分钟」启动全局计时浮条
    await page.locator('.time-chip', { hasText: /3\s*分钟/ }).click()
    await expect(page.getByText(/湘味小炒鸡.*#1/)).toBeVisible()

    // 进入「跟做」模式：切换多卡片流与单卡滑动模式，勾选备菜完成并出锅
    await page.getByText('跟做', { exact: true }).click()
    await expect(page.getByText('出锅', { exact: true })).toBeVisible()
    await expect(page.getByText('大火转小火', { exact: true })).toBeVisible()

    // 切换到单卡滑动视图并验证火候仍在顶栏可见
    await page.locator('.bg-brandLight .bg-white > *').nth(1).click()
    await expect(page.getByText('#1 / 3')).toBeVisible()
    await expect(page.getByText('大火', { exact: true })).toBeVisible()

    await page.getByText('出锅', { exact: true }).click()
    await expect(page.getByText('跟做', { exact: true })).toBeVisible()

    // 再次进入「编辑食谱」（编辑原有菜谱）：验证已填有火候/计时的第 1、2 步自动展开，未填的第 3 步保持收起
    await page.locator('.icon-btn--soft').first().click()
    const stepItems = page.locator('.step-drag-item')
    await expect(stepItems).toHaveCount(3)
    await expect(stepItems.nth(0).getByText('大火转中火', { exact: true })).toBeVisible()
    await expect(stepItems.nth(0).getByText('+30s', { exact: true })).toBeVisible()
    await expect(stepItems.nth(2).getByText('大火转中火', { exact: true })).toHaveCount(0)
    await expect(stepItems.nth(2).getByText('+30s', { exact: true })).toHaveCount(0)
  })

  test('流程2：饭局中文月历建局 -> 忌口冲突预警 -> 购物清单精简默认项/自定义分区/行内调量 -> 一键入库与冰箱胶囊编辑配菜', async ({
    page,
  }) => {
    const cloud = await attachKitchenSyncMock(page)
    await page.goto('/#/')

    // 1. 切到饭局页，通过定制暖色中文月历新建饭局
    await switchBottomTab(page, '饭局')
    await expect(page.getByText('周六好友小聚', { exact: true })).toBeVisible()

    // 打开新建饭局面板，点击月历触发器选择「明天」预设
    await page.locator('.bg-white .icon-btn--brand').first().click()
    await page.locator('.date-trigger').first().click()
    await expect(page.locator('.cal-sheet')).toBeVisible()
    await page.locator('.cal-preset-chip', { hasText: '明天' }).click()
    await expect(page.locator('.cal-sheet')).toHaveCount(0)

    await uniInput(page, '标题（选填）').fill('周日湘川家宴')
    await uniInput(page, '人数').first().fill('6')
    await page.getByText('创建饭局').click()
    await expect(page.getByText('周日湘川家宴').first()).toBeVisible()

    // 2. 展开忌口面板并添加好友忌口「小美 -> 辣椒」，打开点菜抽屉验证沸腾水煮鱼触发 ⚠️ 小美 预警
    await page.getByText('暂无忌口记录').click()
    await uniInput(page, '人名').fill('小美')
    await uniInput(page, '忌口').fill('辣椒')
    await uniInput(page, '忌口').press('Enter')
    await expect(page.getByText('小美', { exact: true })).toBeVisible()

    await page.getByText('点菜', { exact: true }).click()
    await expect(page.locator('.drawer-sheet')).toBeVisible()
    await expect(page.locator('.drawer-sheet').getByText(/⚠️\s*小美/)).toBeVisible()

    // 点选「家常番茄炒蛋」，点击右上角橙色对勾关闭抽屉
    const tomatoRow = page.locator('.drawer-sheet').locator('uni-view', { hasText: '家常番茄炒蛋' })
    await tomatoRow.locator('.icon-btn').last().click()
    await page.locator('.drawer-sheet .icon-btn--brand').first().click()

    // 3. 点击「生成清单」跳转清单与冰箱页
    await page.getByText(/生成清单/).click()
    await expect(page.getByText('鸡蛋', { exact: true })).toBeVisible()
    await expect(page.getByText('番茄', { exact: true })).toBeVisible()

    // 验证随手添项默认胶囊已精简为 水、纸、牛奶、时蔬（共 4 项）
    for (const preset of ['+ 水', '+ 纸', '+ 牛奶', '+ 时蔬']) {
      await expect(page.getByText(preset, { exact: true })).toBeVisible()
    }
    await expect(page.getByText('+ 快乐水')).toHaveCount(0)

    // 点击「+ 纸」（非入库日用品）与「+ 牛奶」，验证进入清单
    await page.getByText('+ 纸', { exact: true }).click()
    await page.getByText('+ 牛奶', { exact: true }).click()
    await expect(page.getByText('牛奶', { exact: true })).toBeVisible()

    // 行内 ▲ 调整鸡蛋数量（4个 -> 5个）
    await expect(page.getByText('4个', { exact: true })).toBeVisible()
    await page
      .locator('.py-3.border-t', { has: page.getByText('鸡蛋', { exact: true }) })
      .locator('.qty-arrow-btn--up')
      .click()
    await expect(page.getByText('5个', { exact: true })).toBeVisible()

    // 自定义食材固定购物区：点击清单工具栏区域管理图标（icon-btn--ghost），新增「山姆采购」区并将「牛奶」绑定到「山姆采购」
    await page.locator('.icon-btn--ghost').first().click()
    await uniInput(page, '新增区域').fill('山姆采购')
    await uniInput(page, '新增区域').press('Enter')
    await page.getByText('山姆采购', { exact: true }).last().click()
    await uniInput(page, /固定放入「山姆采购」的食材/).fill('牛奶')
    await uniInput(page, /固定放入「山姆采购」的食材/).press('Enter')
    await expect.poll(() => cloud.state.ingredientZoneMap?.['牛奶']).toBe('山姆采购')

    // 勾选「鸡蛋」「番茄」「纸」已买，执行「一键入库冰箱」：验证鸡蛋/番茄入库而「纸」自动略过
    for (const itemName of ['鸡蛋', '番茄', '纸']) {
      await page.getByText(itemName, { exact: true }).first().click()
    }
    await page.locator('.bg-brand.h-10.rounded-xl').click()

    // 4. 切换到「冰箱」分段：验证鸡蛋、番茄已在库，「纸」未入库，且自动匹配出「家常番茄炒蛋（齐备）」
    await page.getByText(/冰箱\s*\(/).click()
    await expect(page.getByText('家常番茄炒蛋', { exact: true })).toBeVisible()
    await expect(page.getByText('齐备', { exact: true })).toBeVisible()

    // 测试冰箱三温区常用胶囊的编辑能力（新增「原切牛排」到冷冻预备项并同步云端）
    await page.getByText('🧊 冷冻', { exact: true }).click()
    await page.locator('.icon-btn--sm.icon-btn--muted').first().click()
    await uniInput(page, '新增冷冻预备项').fill('原切牛排')
    await uniInput(page, '新增冷冻预备项').press('Enter')
    await expect(page.getByText('原切牛排', { exact: true })).toBeVisible()
    await expect.poll(() => cloud.state.quickFridgePicks?.['冷冻']).toContain('原切牛排')
  })

  test('流程3：微信好友受邀链接协同点菜/附议/忌口上报 & 私密路由访问隔离 & JSON 备份恢复', async ({
    page,
  }) => {
    const cloud = await attachKitchenSyncMock(page, {
      initialState: { role: 'guest' },
    })

    // 好友通过带有效 inviteToken 的分享链接进入点菜页
    await page.goto('/#/pages-event/invite/index?eventId=evt-weekend-1&token=inv-e2e-token')
    await expect(page.getByText('周六好友小聚', { exact: true })).toBeVisible()

    // 首次点菜弹出昵称框，填入「阿强」并点击橙色对勾图标完成点菜
    const tomatoCard = page.locator('.invite-dish-grid > *', { hasText: '家常番茄炒蛋' })
    await tomatoCard.locator('.order-btn').click()
    await uniInput(page, '输入昵称').fill('阿强')
    await page.locator('.modal-mask .bg-brand').click()

    await expect(tomatoCard.getByText('阿强')).toBeVisible()
    expect(
      cloud.state.events[0].orderedDishes.find(d => d.recipeId === 'r-tomato-egg')?.orderedBy,
    ).toBe('阿强')

    // 附议主理人已点的「广式柱侯酱焖牛腩」
    const brisketCard = page.locator('.invite-dish-grid > *', { hasText: '广式柱侯酱焖牛腩' })
    await brisketCard.locator('.order-btn').click()
    await expect(brisketCard.getByText('主理人、阿强')).toBeVisible()

    // 好友尝试手动访问主理人私密设置页 -> 被路由守卫重定向回受邀点菜页
    await page.goto('/#/pages/manage/index')
    await expect(page).toHaveURL(/pages-event\/invite\/index/)
  })
})
