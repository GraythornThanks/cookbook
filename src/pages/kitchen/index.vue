<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { deviceAdapter } from '@/adapters/device'
import GlobalTimerBar from '@/components/GlobalTimerBar.vue'
import {
  AISLE_ORDER,
  normalizeIngredient,
  QUICK_FRIDGE_PICKS,
  QUICK_SHOPPING_MISC,
} from '@/core/dict/ingredients'
import { useAuthStore } from '@/stores/auth'
import { useKitchenStore } from '@/stores/kitchen'
import { useTimerStore } from '@/stores/timer'
import type { AisleCategory, FridgeItem, ShoppingItem, StorageZone } from '@/types/domain'

const authStore = useAuthStore()
const kitchenStore = useKitchenStore()
const timerStore = useTimerStore()

const ZONES: StorageZone[] = ['冷藏', '冷冻', '常温']

const activeTab = ref<'shopping' | 'fridge'>('shopping')

// 买菜清单状态
const manualShopInput = ref('')
const showStaples = ref(false)
const editingShopId = ref('')
const shopEditDraft = reactive({
  standardName: '',
  displayAmount: '',
  category: '蔬果区' as AisleCategory,
})

// 虚拟冰箱状态
const selectedZone = ref<StorageZone>('冷藏')
const newFridgeInput = ref('')
const showQuickPalette = ref(true)
const editingFridgeId = ref('')
const fridgeEditDraft = reactive({
  zone: '冷藏' as StorageZone,
  note: '',
})

onShow(async () => {
  await authStore.initAuth()
  if (authStore.enforceFriendOrderingOnly()) return
  if (!authStore.canUseWorkspace) return
  await Promise.all([kitchenStore.ensureInitialized(), timerStore.initTimers()])
  kitchenStore.syncOrderTabBadge()
})

function goManageLogin() {
  uni.switchTab({ url: '/pages/manage/index' })
}

const unboughtCount = computed(
  () => kitchenStore.activeShoppingItems.filter(i => !i.checked).length,
)

const checkedCount = computed(
  () => kitchenStore.activeShoppingItems.filter(i => i.checked).length,
)

const urgentCount = computed(
  () => kitchenStore.fridgeItems.filter(f => f.urgent).length,
)

function formatFridgeNote(item: FridgeItem): string {
  if (item.note?.trim()) return item.note.trim()
  if (item.quantity !== undefined && item.quantity > 0) {
    return `${item.quantity}${item.unit || ''}`
  }
  return ''
}

function isQuickChipInFridge(rawName: string): boolean {
  const std = normalizeIngredient(rawName).standardName
  return kitchenStore.fridgeNameSet.has(std)
}

async function submitManualShopItem() {
  if (!manualShopInput.value.trim()) return
  const added = await kitchenStore.addManualShoppingItem(manualShopInput.value)
  manualShopInput.value = ''
  if (added) {
    uni.showToast({ title: `已加入「${added.category}」`, icon: 'none' })
  }
}

async function quickAddMiscChip(label: string) {
  const added = await kitchenStore.addManualShoppingItem(label)
  if (added) {
    uni.showToast({ title: `已添加「${added.standardName}」`, icon: 'none' })
  }
}

function toggleEditShopItem(item: ShoppingItem) {
  if (editingShopId.value === item.id) {
    editingShopId.value = ''
    return
  }
  editingShopId.value = item.id
  shopEditDraft.standardName = item.standardName
  shopEditDraft.displayAmount = item.displayAmount
  shopEditDraft.category = item.category
}

async function saveShopItemEdit(id: string) {
  await kitchenStore.updateShoppingItem(id, {
    standardName: shopEditDraft.standardName,
    displayAmount: shopEditDraft.displayAmount,
    category: shopEditDraft.category,
  })
  editingShopId.value = ''
}

async function handlePromoteStaple(item: ShoppingItem) {
  await kitchenStore.promoteStapleToBuy(item.id)
  uni.showToast({ title: `已将「${item.standardName}」移入待买清单`, icon: 'none' })
}

async function handleClearChecked() {
  const removed = await kitchenStore.clearCheckedShoppingItems()
  if (removed > 0) {
    uni.showToast({ title: `已清理 ${removed} 项已购条目`, icon: 'none' })
  }
}

async function handleRestock() {
  const { stockedCount, skippedMiscCount } = await kitchenStore.restockCheckedToFridge()
  if (stockedCount === 0 && skippedMiscCount === 0) {
    uni.showToast({ title: '请先勾选已买好的食材', icon: 'none' })
    return
  }
  if (stockedCount > 0 && skippedMiscCount > 0) {
    uni.showToast({
      title: `已入库 ${stockedCount} 项食材（略过 ${skippedMiscCount} 项日用杂项）`,
      icon: 'none',
    })
  } else if (stockedCount > 0) {
    uni.showToast({ title: `已将 ${stockedCount} 项食材入库冰箱`, icon: 'success' })
  } else {
    uni.showToast({ title: `已清理 ${skippedMiscCount} 项已购日用杂项`, icon: 'none' })
    return
  }
  activeTab.value = 'fridge'
}

async function copyShoppingText() {
  const text = kitchenStore.buildShoppingShareText()
  if (!text) return
  const ok = await deviceAdapter.copyText(text)
  if (ok) uni.showToast({ title: '已按超市分区复制，可发微信', icon: 'success' })
}

async function submitFridgeFreeform() {
  if (!newFridgeInput.value.trim()) return
  const item = await kitchenStore.addQuickFridgeItem(newFridgeInput.value, selectedZone.value)
  newFridgeInput.value = ''
  if (item) {
    uni.showToast({ title: `已入库「${item.zone} · ${item.standardName}」`, icon: 'none' })
  }
}

async function onTapQuickFridgeChip(name: string) {
  const action = await kitchenStore.toggleQuickFridgeChip(name, selectedZone.value)
  uni.showToast({
    title: action === 'added' ? `已入库「${name}」` : `已移出「${name}」`,
    icon: 'none',
  })
}

function toggleEditFridgeItem(item: FridgeItem) {
  if (editingFridgeId.value === item.id) {
    editingFridgeId.value = ''
    return
  }
  editingFridgeId.value = item.id
  fridgeEditDraft.zone = item.zone || '冷藏'
  fridgeEditDraft.note = formatFridgeNote(item)
}

async function saveFridgeItemEdit(id: string) {
  await kitchenStore.updateFridgeItemMeta(id, {
    zone: fridgeEditDraft.zone,
    note: fridgeEditDraft.note,
  })
  editingFridgeId.value = ''
}

async function handleBuyMissing(recipeTitle: string, missingMain: string[]) {
  const count = await kitchenStore.addMissingIngredientsToShopping(recipeTitle, missingMain)
  if (count > 0) {
    uni.showToast({
      title: `已将缺料（${missingMain.join('、')}）加入买菜清单`,
      icon: 'none',
    })
  }
}

async function handleQuickOrderFromMatch(recipeId: string) {
  const res = await kitchenStore.quickToggleDishForOngoingEvent(recipeId)
  if (res.action === 'locked') {
    uni.showToast({ title: `「${res.eventTitle}」已截单，请先去饭局页重开`, icon: 'none' })
    return
  }
  uni.showToast({
    title:
      res.action === 'added'
        ? `已加入「${res.eventTitle}」`
        : `已从「${res.eventTitle}」移出`,
    icon: 'none',
  })
}

function goRecipeDetail(id: string) {
  uni.navigateTo({ url: `/pages-recipe/detail/index?id=${id}` })
}

function goStandaloneMatchPage() {
  uni.navigateTo({ url: '/pages-event/match/index' })
}

function goEventsTab() {
  uni.switchTab({ url: '/pages/events/index' })
}
</script>

<template>
  <!-- 受邀群友严格隔离私人冰箱库存与买菜清单 -->
  <view v-if="!authStore.canUseWorkspace" class="p-5">
    <view class="bg-white rounded-2xl p-6 text-center shadow-sm border border-gray-100">
      <view class="text-base font-bold text-ink mb-2">私人冰箱库存与采购清单</view>
      <view class="text-xs text-muted mb-4 leading-relaxed">
        仅限厨房主理人登录后查看与管理个人冰箱库存。
      </view>
      <view
        class="bg-brand text-white text-center py-2.5 rounded-xl text-xs font-bold"
        @click="goManageLogin"
      >
        前往主理人登录
      </view>
    </view>
  </view>

  <view v-else class="page-wrap px-3 py-2.5 flex flex-col gap-2.5">
    <GlobalTimerBar />

    <!-- 顶部分段切换：买菜清单 vs 虚拟冰箱 -->
    <view class="flex bg-white rounded-xl p-1 shadow-sm border border-gray-100">
      <view
        class="flex-1 text-center py-1.5 rounded-lg text-xs font-bold"
        :class="activeTab === 'shopping' ? 'bg-brand text-white' : 'text-muted'"
        @click="activeTab = 'shopping'"
      >
        买菜清单 ({{ unboughtCount }})
      </view>
      <view
        class="flex-1 text-center py-1.5 rounded-lg text-xs font-bold"
        :class="activeTab === 'fridge' ? 'bg-brand text-white' : 'text-muted'"
        @click="activeTab = 'fridge'"
      >
        虚拟冰箱 ({{ kitchenStore.fridgeItems.length }}{{ urgentCount > 0 ? ` · 临期${urgentCount}` : '' }})
      </view>
    </view>

    <!-- ==================== 视图 A：智能买菜清单 ==================== -->
    <view v-if="activeTab === 'shopping'" class="flex flex-col gap-2.5">
      <!-- 随手添项卡：支持非菜谱杂项（饮料/纸巾/冰块）且重新汇总菜单不丢失 -->
      <view class="bg-white rounded-xl p-2.5 shadow-sm border border-gray-100 flex flex-col gap-2">
        <view class="flex items-center gap-1.5">
          <input
            v-model="manualShopInput"
            placeholder="随手添项（如：快乐水 2瓶、餐巾纸、青椒）"
            class="flex-1 min-w-0 bg-gray-50 rounded-lg px-2.5 py-1.5 text-xs border border-gray-200"
            @confirm="submitManualShopItem"
          />
          <text
            class="bg-brand text-white px-3 py-1.5 rounded-lg text-xs font-bold shrink-0"
            @click="submitManualShopItem"
          >
            + 添加
          </text>
        </view>

        <view class="flex items-center gap-1 flex-wrap">
          <text class="text-xs text-muted mr-0.5">常添杂项：</text>
          <text
            v-for="misc in QUICK_SHOPPING_MISC"
            :key="misc"
            class="px-2 py-0.5 rounded-full text-xs bg-gray-100 text-ink"
            @click="quickAddMiscChip(misc)"
          >
            + {{ misc }}
          </text>
        </view>
      </view>

      <!-- 操作工具条（当存在待买或已购条目时显示） -->
      <view
        v-if="kitchenStore.activeShoppingItems.length > 0"
        class="flex items-center justify-between gap-1.5 px-0.5"
      >
        <text class="text-xs text-muted">
          待买 {{ unboughtCount }} · 已购 {{ checkedCount }}
        </text>
        <view class="flex items-center gap-1.5 shrink-0">
          <text
            class="bg-white text-ink px-2.5 py-1 rounded-lg text-xs font-semibold border border-gray-200"
            @click="copyShoppingText"
          >
            📋 分区复制
          </text>
          <text
            v-if="checkedCount > 0"
            class="bg-white text-muted px-2 py-1 rounded-lg text-xs border border-gray-200"
            @click="handleClearChecked"
          >
            清已购
          </text>
          <text
            v-if="checkedCount > 0"
            class="bg-brand text-white px-2.5 py-1 rounded-lg text-xs font-bold"
            @click="handleRestock"
          >
            📥 一键入库冰箱({{ checkedCount }})
          </text>
        </view>
      </view>

      <!-- 空状态 -->
      <view
        v-if="kitchenStore.activeShoppingItems.length === 0 && kitchenStore.stapleShoppingItems.length === 0"
        class="bg-white rounded-xl p-6 text-center text-xs text-muted shadow-sm border border-gray-100"
      >
        <view class="mb-2">买菜清单还是空的，可在上方随手添项，或从点菜饭局一键汇总所需食材</view>
        <text
          class="inline-block bg-brandLight text-brand px-3 py-1.5 rounded-lg font-semibold"
          @click="goEventsTab"
        >
          去「点菜饭局」汇总菜单 ➔
        </text>
      </view>

      <!-- 按超市摊位分区展示待买清单 -->
      <view
        v-for="[groupName, items] in kitchenStore.groupedShopping"
        :key="groupName"
        class="bg-white rounded-xl p-3 shadow-sm border border-gray-100"
      >
        <view class="flex items-center justify-between mb-1.5">
          <text class="text-xs font-bold text-brand">{{ groupName }}</text>
          <text class="text-xs text-muted">
            {{ items.filter(i => !i.checked).length }}/{{ items.length }} 待买
          </text>
        </view>

        <view class="flex flex-col">
          <view
            v-for="item in items"
            :key="item.id"
            class="py-2 border-t border-gray-100"
          >
            <view
              class="flex items-start justify-between gap-2"
              @click="kitchenStore.toggleShoppingCheck(item.id)"
            >
              <view class="flex items-start gap-2 flex-1 min-w-0">
                <view class="pt-0.5 shrink-0">
                  <view class="shop-checkbox" :class="{ 'is-checked': item.checked }">
                    <view v-if="item.checked" class="shop-checkbox__tick" />
                  </view>
                </view>

                <view class="flex-1 min-w-0">
                  <view class="flex items-center flex-wrap gap-1.5">
                    <text
                      class="text-sm font-bold"
                      :class="item.checked ? 'line-through text-muted' : 'text-ink'"
                    >
                      {{ item.standardName }}
                    </text>
                    <text
                      class="text-xs px-1.5 py-0.2 rounded"
                      :class="
                        item.checked
                          ? 'bg-gray-100 text-muted'
                          : 'bg-brandLight text-brand font-semibold'
                      "
                    >
                      {{ item.displayAmount }}
                    </text>
                    <text
                      v-if="item.nonStockable"
                      class="text-xs bg-gray-100 text-muted px-1.5 py-0.2 rounded"
                    >
                      日用杂项
                    </text>
                    <text
                      v-if="item.inFridgeHint"
                      class="text-xs bg-emerald-50 text-emerald-700 px-1.5 py-0.2 rounded"
                    >
                      {{ item.inFridgeHint }}
                    </text>
                  </view>

                  <view v-if="item.sources.length > 0" class="text-xs text-muted mt-0.5 truncate">
                    来自：{{ item.sources.join('、') }}
                  </view>
                </view>
              </view>

              <!-- 单品操作：编辑 / 移回常备 / 删除 -->
              <view class="flex items-center gap-1 shrink-0" @click.stop>
                <text
                  class="text-xs text-muted px-1.5 py-0.5 rounded bg-gray-50"
                  @click="toggleEditShopItem(item)"
                >
                  ✎
                </text>
                <text
                  class="text-xs text-muted px-1.5 py-0.5 rounded bg-gray-50"
                  @click="kitchenStore.removeShoppingItem(item.id)"
                >
                  ✕
                </text>
              </view>
            </view>

            <!-- 单品内联修改面板 -->
            <view
              v-if="editingShopId === item.id"
              class="mt-2 pt-2 border-t border-gray-100 flex flex-col gap-1.5"
              @click.stop
            >
              <view class="flex items-center gap-1.5">
                <input
                  v-model="shopEditDraft.standardName"
                  placeholder="名称"
                  class="flex-1 min-w-0 bg-gray-50 rounded-lg px-2 py-1 text-xs border border-gray-200"
                />
                <input
                  v-model="shopEditDraft.displayAmount"
                  placeholder="用量（如 500g / 2包）"
                  class="w-28 bg-gray-50 rounded-lg px-2 py-1 text-xs border border-gray-200 shrink-0"
                />
                <text
                  class="bg-brand text-white px-2.5 py-1 rounded-lg text-xs font-semibold shrink-0"
                  @click="saveShopItemEdit(item.id)"
                >
                  保存
                </text>
              </view>
              <view class="flex items-center justify-between gap-1 flex-wrap">
                <view class="flex items-center gap-1 flex-wrap">
                  <text
                    v-for="cat in AISLE_ORDER"
                    :key="cat"
                    class="px-2 py-0.5 rounded-full text-xs"
                    :class="
                      shopEditDraft.category === cat
                        ? 'bg-brand text-white font-semibold'
                        : 'bg-gray-100 text-muted'
                    "
                    @click="shopEditDraft.category = cat"
                  >
                    {{ cat }}
                  </text>
                </view>
                <text
                  v-if="kitchenStore.pantryStaples.includes(item.standardName)"
                  class="text-xs text-muted underline"
                  @click="kitchenStore.demoteToStaple(item.id)"
                >
                  放回常备免买
                </text>
              </view>
            </view>
          </view>
        </view>
      </view>

      <!-- 底部默认折叠的常备底料核对区（家里用完可一键点 + 移入待买区） -->
      <view
        v-if="kitchenStore.stapleShoppingItems.length > 0"
        class="bg-white rounded-xl p-3 shadow-sm border border-gray-100"
      >
        <view
          class="flex items-center justify-between"
          @click="showStaples = !showStaples"
        >
          <text class="text-xs font-semibold text-muted">
            🧂 常备底料（{{ kitchenStore.stapleShoppingItems.length }} 项默认折叠免买，用完可点选补货）
          </text>
          <text class="text-xs text-brand font-semibold shrink-0 ml-2">
            {{ showStaples ? '收起 ▲' : '核对 ▼' }}
          </text>
        </view>

        <view v-if="showStaples" class="flex flex-wrap gap-1.5 mt-2.5 pt-2 border-t border-gray-100">
          <view
            v-for="st in kitchenStore.stapleShoppingItems"
            :key="st.id"
            class="inline-flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-xs"
            @click="handlePromoteStaple(st)"
          >
            <text class="text-ink font-medium">{{ st.standardName }}</text>
            <text class="text-muted">{{ st.displayAmount }}</text>
            <text class="text-brand font-bold ml-0.5">+待买</text>
          </view>
        </view>
      </view>
    </view>

    <!-- ==================== 视图 B：轻量省心虚拟冰箱 + 内嵌配菜 ==================== -->
    <view v-else class="flex flex-col gap-2.5">
      <!-- 顶部轻量入库卡：选温区 + 自由输入 / 常用食材一键点选入库 -->
      <view class="bg-white rounded-xl p-3 shadow-sm border border-gray-100 flex flex-col gap-2">
        <view class="flex items-center justify-between gap-2">
          <view class="flex items-center gap-1 bg-gray-100 rounded-lg p-0.5">
            <text
              v-for="z in ZONES"
              :key="z"
              class="px-2.5 py-0.5 rounded-md text-xs font-semibold"
              :class="selectedZone === z ? 'bg-white text-brand shadow-sm' : 'text-muted'"
              @click="selectedZone = z"
            >
              {{ z === '冷藏' ? '❄️ 冷藏' : z === '冷冻' ? '🧊 冷冻' : '🧺 常温' }}
            </text>
          </view>

          <text
            class="text-xs text-brand font-semibold"
            @click="showQuickPalette = !showQuickPalette"
          >
            {{ showQuickPalette ? '收起快选 ▲' : '常用点选 ▼' }}
          </text>
        </view>

        <view class="flex items-center gap-1.5">
          <input
            v-model="newFridgeInput"
            :placeholder="`入库至${selectedZone}（如：牛腩 半斤、西红柿，备注选填）`"
            class="flex-1 min-w-0 bg-gray-50 rounded-lg px-2.5 py-1.5 text-xs border border-gray-200"
            @confirm="submitFridgeFreeform"
          />
          <text
            class="bg-brand text-white px-3 py-1.5 rounded-lg text-xs font-bold shrink-0"
            @click="submitFridgeFreeform"
          >
            + 入库
          </text>
        </view>

        <!-- 按当前温区切换的常用食材一键点选胶囊（已入库高亮打钩，再点移出） -->
        <view
          v-if="showQuickPalette"
          class="flex flex-wrap gap-1.5 pt-1.5 border-t border-gray-100"
        >
          <text
            v-for="chip in QUICK_FRIDGE_PICKS[selectedZone]"
            :key="chip"
            class="px-2.5 py-0.5 rounded-full text-xs font-medium"
            :class="
              isQuickChipInFridge(chip)
                ? 'bg-brandLight text-brand border border-brand font-semibold'
                : 'bg-gray-100 text-ink'
            "
            @click="onTapQuickFridgeChip(chip)"
          >
            {{ isQuickChipInFridge(chip) ? '✓ ' : '+ ' }}{{ chip }}
          </text>
        </view>
      </view>

      <!-- 在库食材温区分组卡片（冷藏 / 冷冻 / 常温） -->
      <view
        v-if="kitchenStore.fridgeItems.length === 0"
        class="bg-white rounded-xl p-6 text-center text-xs text-muted shadow-sm border border-gray-100"
      >
        冰箱还是空的，点选上方常用食材胶囊即可一秒入库
      </view>

      <view
        v-for="group in kitchenStore.fridgeByZone"
        :key="group.zone"
        class="bg-white rounded-xl p-3 shadow-sm border border-gray-100"
      >
        <view class="flex items-center justify-between mb-1.5">
          <text class="text-xs font-bold text-ink">
            {{ group.zone === '冷藏' ? '❄️ 冷藏室' : group.zone === '冷冻' ? '🧊 冷冻室' : '🧺 常温储物' }}
            （{{ group.items.length }}）
          </text>
          <text class="text-xs text-muted">点「临期」将在配菜中优先消耗</text>
        </view>

        <view class="flex flex-col">
          <view
            v-for="f in group.items"
            :key="f.id"
            class="py-2 border-t border-gray-100"
          >
            <view class="flex items-center justify-between gap-2">
              <view class="flex items-center flex-wrap gap-1.5 min-w-0">
                <text class="text-sm font-bold text-ink">{{ f.standardName }}</text>
                <text
                  v-if="formatFridgeNote(f)"
                  class="text-xs bg-gray-100 text-muted px-1.5 py-0.2 rounded"
                >
                  {{ formatFridgeNote(f) }}
                </text>
                <text
                  v-if="f.urgent"
                  class="text-xs bg-amber-100 text-amber-800 px-1.5 py-0.2 rounded font-semibold"
                >
                  🔥 临期优先吃
                </text>
              </view>

              <view class="flex items-center gap-1 shrink-0">
                <text
                  class="text-xs px-2 py-0.5 rounded-lg font-medium"
                  :class="
                    f.urgent
                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                      : 'bg-gray-50 text-muted'
                  "
                  @click="kitchenStore.toggleFridgeUrgent(f.id)"
                >
                  {{ f.urgent ? '取消临期' : '临期' }}
                </text>
                <text
                  class="text-xs bg-gray-50 text-muted px-1.5 py-0.5 rounded-lg"
                  @click="toggleEditFridgeItem(f)"
                >
                  ✎
                </text>
                <text
                  class="text-xs bg-red-50 text-red-500 px-2 py-0.5 rounded-lg"
                  @click="kitchenStore.removeFridgeItem(f.id)"
                >
                  用完
                </text>
              </view>
            </view>

            <!-- 单项温区调整与选填备注内联编辑 -->
            <view
              v-if="editingFridgeId === f.id"
              class="mt-2 pt-2 border-t border-gray-100 flex items-center justify-between gap-1.5 flex-wrap"
            >
              <view class="flex items-center gap-1">
                <text
                  v-for="z in ZONES"
                  :key="z"
                  class="px-2 py-0.5 rounded-full text-xs"
                  :class="
                    fridgeEditDraft.zone === z
                      ? 'bg-brand text-white font-semibold'
                      : 'bg-gray-100 text-muted'
                  "
                  @click="fridgeEditDraft.zone = z"
                >
                  {{ z }}
                </text>
              </view>
              <view class="flex items-center gap-1 flex-1 min-w-0 justify-end">
                <input
                  v-model="fridgeEditDraft.note"
                  placeholder="选填备注（如：半颗、已腌好）"
                  class="flex-1 min-w-0 bg-gray-50 rounded-lg px-2 py-0.5 text-xs border border-gray-200"
                  @confirm="saveFridgeItemEdit(f.id)"
                />
                <text
                  class="bg-brand text-white px-2.5 py-0.5 rounded-lg text-xs font-semibold shrink-0"
                  @click="saveFridgeItemEdit(f.id)"
                >
                  保存
                </text>
              </view>
            </view>
          </view>
        </view>
      </view>

      <!-- 冰箱页底部直接内嵌：现有食材可做私房菜匹配结果（支持缺料一键补买 + 加入当前饭局） -->
      <view class="flex flex-col gap-2 mt-0.5">
        <view class="flex items-center justify-between px-0.5">
          <text class="text-sm font-bold text-ink">
            现有食材可做私房菜（{{ kitchenStore.fridgeMatches.length }} 道）
          </text>
          <text class="text-xs text-brand font-medium" @click="goStandaloneMatchPage">
            独立页查看 ➔
          </text>
        </view>

        <view
          v-if="kitchenStore.fridgeMatches.length === 0"
          class="bg-white rounded-xl p-5 text-center text-xs text-muted shadow-sm border border-gray-100"
        >
          当前在库食材暂未命中私房菜主料，再点选几样冰箱食材试试吧
        </view>

        <view v-else class="flex flex-col gap-1.5">
          <view
            v-for="m in kitchenStore.fridgeMatches"
            :key="m.recipe.id"
            class="bg-white rounded-xl px-3 py-2.5 shadow-sm border border-gray-100 flex items-center gap-2.5"
            @click="goRecipeDetail(m.recipe.id)"
          >
            <image
              v-if="m.recipe.coverImage"
              :src="m.recipe.coverImage"
              mode="aspectFill"
              class="w-11 h-11 rounded-lg shrink-0"
            />

            <view class="flex-1 min-w-0">
              <view class="flex items-center gap-1.5 min-w-0">
                <text class="text-sm font-bold text-ink truncate">{{ m.recipe.title }}</text>
                <text
                  class="text-xs px-1.5 py-0.2 rounded font-semibold shrink-0"
                  :class="
                    m.status === 'ready'
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-amber-100 text-amber-700'
                  "
                >
                  {{ m.status === 'ready' ? '主料齐备' : `差${m.missingMain.length}样` }}
                </text>
                <text
                  v-if="m.usesExpiringSoon"
                  class="text-xs bg-brandLight text-brand px-1.5 py-0.2 rounded font-semibold shrink-0"
                >
                  🔥 消临期
                </text>
              </view>

              <view class="text-xs text-muted mt-1 truncate">
                <text>已有：{{ m.matchedMain.join('、') }}</text>
                <text v-if="m.missingMain.length > 0" class="text-amber-700 ml-1.5">
                  · 缺：{{ m.missingMain.join('、') }}
                </text>
              </view>
            </view>

            <!-- 右侧联动操作：缺料一键加入买菜清单 + 加入当前进行中饭局 -->
            <view class="flex items-center gap-1.5 shrink-0" @click.stop>
              <text
                v-if="m.missingMain.length > 0"
                class="text-xs bg-amber-50 text-amber-700 border border-amber-200 px-2 py-1 rounded-lg font-semibold"
                @click="handleBuyMissing(m.recipe.title, m.missingMain)"
              >
                补缺料
              </text>
              <view
                v-if="authStore.canOrder"
                class="quick-add-btn"
                :class="{ 'is-ordered': kitchenStore.orderingDishIds.has(m.recipe.id) }"
                @click="handleQuickOrderFromMatch(m.recipe.id)"
              >
                <text class="quick-add-icon">
                  {{ kitchenStore.orderingDishIds.has(m.recipe.id) ? '✓' : '+' }}
                </text>
              </view>
            </view>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.page-wrap {
  padding-bottom: calc(28px + var(--window-bottom, 0px));
}

.shop-checkbox {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  border: 1.5px solid #c7bfb6;
  background-color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}

.shop-checkbox.is-checked {
  background-color: #e06d3b;
  border-color: #e06d3b;
}

.shop-checkbox__tick {
  width: 4.5px;
  height: 8px;
  border-right: 1.8px solid #ffffff;
  border-bottom: 1.8px solid #ffffff;
  transform: rotate(45deg);
  margin-bottom: 1.5px;
}

.quick-add-btn {
  width: 24px;
  height: 24px;
  border-radius: 9999px;
  border: 1.5px solid #e06d3b;
  background-color: #fff3ec;
  color: #e06d3b;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}

.quick-add-btn.is-ordered {
  background-color: #e06d3b;
  border-color: #e06d3b;
  color: #ffffff;
}

.quick-add-icon {
  font-size: 14px;
  line-height: 1;
  font-weight: 700;
}
</style>
