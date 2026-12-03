import { expect, test } from '@playwright/test'
import {
  assertNoHorizontalOverflow,
  attachKitchenSyncMock,
  switchBottomTab,
  uniTextarea,
} from './helpers/mockCloud'

interface DeviceProfile {
  name: string
  width: number
  height: number
  isTablet: boolean
  expectedRecipeCols: number[]
}

const DEVICE_MATRIX: DeviceProfile[] = [
  {
    name: 'iPhone SE / 折叠外屏 (320×568)',
    width: 320,
    height: 568,
    isTablet: false,
    expectedRecipeCols: [1],
  },
  {
    name: '主流紧凑安卓 (360×780)',
    width: 360,
    height: 780,
    isTablet: false,
    expectedRecipeCols: [1],
  },
  {
    name: 'iPhone 15 / 16 标准版 (390×844)',
    width: 390,
    height: 844,
    isTablet: false,
    expectedRecipeCols: [1],
  },
  {
    name: '旗舰大屏手机 Pro Max (430×932)',
    width: 430,
    height: 932,
    isTablet: false,
    expectedRecipeCols: [1],
  },
  {
    name: 'iPad Mini 竖屏 (768×1024)',
    width: 768,
    height: 1024,
    isTablet: true,
    expectedRecipeCols: [2],
  },
  {
    name: 'iPad Air 竖屏 (820×1180)',
    width: 820,
    height: 1180,
    isTablet: true,
    expectedRecipeCols: [2],
  },
  {
    name: '平板横屏模式 (1180×820)',
    width: 1180,
    height: 820,
    isTablet: true,
    expectedRecipeCols: [2, 3],
  },
]

test.describe('跨机型与平板 UI 兼容性矩阵测试', () => {
  for (const device of DEVICE_MATRIX) {
    test(`${device.name}：四大主页面、详情、编辑与受邀点菜页无横向溢出且布局自适应`, async ({
      page,
    }) => {
      const pageErrors: string[] = []
      page.on('pageerror', err => pageErrors.push(err.message))

      await page.setViewportSize({ width: device.width, height: device.height })
      await attachKitchenSyncMock(page)

      // 1. 菜本主页：检查顶栏控件不挤压溢出、平板自动多列网格
      await page.goto('/#/')
      await expect(page.getByText('广式柱侯酱焖牛腩')).toBeVisible()
      await assertNoHorizontalOverflow(page, `${device.name} - 菜本页`)

      // 验证搜索框与新建按钮均完整处在视口之内
      const searchBox = page.locator('.search-box').first()
      const searchRect = await searchBox.boundingBox()
      expect(searchRect).not.toBeNull()
      expect(searchRect!.x).toBeGreaterThanOrEqual(0)
      expect(searchRect!.width).toBeGreaterThanOrEqual(110)

      const topPlusBtn = page.locator('.top-toolbar .icon-btn--brand').first()
      const plusRect = await topPlusBtn.boundingBox()
      expect(plusRect).not.toBeNull()
      expect(plusRect!.x + plusRect!.width).toBeLessThanOrEqual(device.width + 1)

      // 验证响应式列数（手机单列，平板自动双列/三列）
      const gridCols = await page.locator('.recipe-card-grid').evaluate((el) => {
        const tpl = window.getComputedStyle(el).gridTemplateColumns
        return tpl.split(' ').filter(Boolean).length
      })
      expect(device.expectedRecipeCols).toContain(gridCols)

      // 2. 菜谱详情页 & 跟做模式
      await page.getByText('广式柱侯酱焖牛腩').first().click()
      await expect(page.getByText('大火转小火')).toBeVisible()
      await assertNoHorizontalOverflow(page, `${device.name} - 菜谱详情页`)

      // 校验平板下居中限宽容器生效
      if (device.width >= 980) {
        const shellBox = await page.locator('.responsive-shell').first().boundingBox()
        expect(shellBox).not.toBeNull()
        expect(shellBox!.width).toBeLessThanOrEqual(922)
        expect(shellBox!.x).toBeGreaterThan(20)
      }

      await page.getByText('跟做', { exact: true }).click()
      await expect(page.getByText('出锅', { exact: true })).toBeVisible()
      await assertNoHorizontalOverflow(page, `${device.name} - 跟做模式`)

      // 3. 食谱编辑页：长文本自动折行增高 + 底部完成按钮完整可见 + 默认收起候选词
      await page.goto('/#/pages-recipe/edit/index')
      await expect(page.getByText('完成', { exact: true })).toBeVisible()
      await expect(page.getByText('暂存草稿')).toHaveCount(0)
      await assertNoHorizontalOverflow(page, `${device.name} - 编辑食谱页`)

      const saveBarBox = await page.locator('.save-bar').boundingBox()
      expect(saveBarBox).not.toBeNull()
      expect(saveBarBox!.x).toBeGreaterThanOrEqual(0)
      expect(saveBarBox!.x + saveBarBox!.width).toBeLessThanOrEqual(device.width + 1)

      const ingTextarea = uniTextarea(page, '用料').first()
      const initialHeight = await ingTextarea.evaluate(el => el.clientHeight)
      await ingTextarea.fill(
        '精选牛里脊肉丝 300g（加1勺生抽、半勺老抽、少许白胡椒粉、1小撮小苏打、1勺玉米淀粉抓拌均匀上浆后淋花生油封住水分腌制）',
      )
      await page.waitForTimeout(80)
      const expandedHeight = await ingTextarea.evaluate(el => el.clientHeight)
      expect(expandedHeight).toBeGreaterThan(initialHeight)
      await assertNoHorizontalOverflow(page, `${device.name} - 编辑页超长用料换行后`)

      // 4. 饭局页、清单与冰箱页、设置页
      await page.goto('/#/')
      await switchBottomTab(page, '饭局')
      await expect(page.getByText('周六好友小聚', { exact: true })).toBeVisible()
      await assertNoHorizontalOverflow(page, `${device.name} - 饭局页`)

      await switchBottomTab(page, '冰箱')
      await expect(page.getByText(/清单\s*\(/)).toBeVisible()
      await assertNoHorizontalOverflow(page, `${device.name} - 清单与冰箱页`)

      await switchBottomTab(page, '设置')
      await expect(page.getByText('备份与导出')).toBeVisible()
      await assertNoHorizontalOverflow(page, `${device.name} - 厨房设置页`)

      // 5. 好友群分享受邀点菜页（平板双列菜单自适应）
      await page.goto('/#/pages-event/invite/index?eventId=evt-weekend-1&token=inv-e2e-token')
      await expect(page.getByText('周六好友小聚', { exact: true })).toBeVisible()
      await assertNoHorizontalOverflow(page, `${device.name} - 受邀点菜页`)

      if (device.isTablet) {
        const inviteCols = await page.locator('.invite-dish-grid').evaluate((el) => {
          return window.getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length
        })
        expect(inviteCols).toBeGreaterThanOrEqual(2)
      }

      expect(pageErrors).toEqual([])
    })
  }
})
