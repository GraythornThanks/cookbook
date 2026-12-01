<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { deviceAdapter } from '@/adapters/device'
import AppIcon from '@/components/AppIcon.vue'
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

const manualShopInput = ref('')
const showStaples = ref(false)
const editingShopId = ref('')
const shopEditDraft = reactive({
  standardName: '',
  displayAmount: '',
  category: '蔬果区' as AisleCategory,
})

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
  uni.showToast({ title: `已移入待买：${item.standardName}`, icon: 'none' })
}

async function handleClearChecked() {
  const removed = await kitchenStore.clearCheckedShoppingItems()
  if (removed > 0) {
    uni.showToast({ title: `已清理 ${removed} 项`, icon: 'none' })
  }
}

async function handleRestock() {
  const { stockedCount, skippedMiscCount } = await kitchenStore.restockCheckedToFridge()
  if (stockedCount === 0 && skippedMiscCount === 0) {
    uni.showToast({ title: '请先勾选已买食材', icon: 'none' })
    return
  }
  if (stockedCount > 0 && skippedMiscCount > 0) {
    uni.showToast({
      title: `已入库 ${stockedCount} 项（略过 ${skippedMiscCount} 项杂物）`,
      icon: 'none',
    })
  } else if (stockedCount > 0) {
    uni.showToast({ title: `已入库 ${stockedCount} 项`, icon: 'success' })
  } else {
    uni.showToast({ title: `已清理 ${skippedMiscCount} 项杂物`, icon: 'none' })
    return
  }
  activeTab.value = 'fridge'
}

async function copyShoppingText() {
  const text = kitchenStore.buildShoppingShareText()
  if (!text) return
  const ok = await deviceAdapter.copyText(text)
  if (ok) uni.showToast({ title: '已复制清单', icon: 'success' })
}

async function submitFridgeFreeform() {
  if (!newFridgeInput.value.trim()) return
  const item = await kitchenStore.addQuickFridgeItem(newFridgeInput.value, selectedZone.value)
  newFridgeInput.value = ''
  if (item) {
    uni.showToast({ title: `已入库「${item.standardName}」`, icon: 'none' })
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
      title: `已加入清单：${missingMain.join('、')}`,
      icon: 'none',
    })
  }
}

async function handleQuickOrderFromMatch(recipeId: string) {
  const res = await kitchenStore.quickToggleDishForOngoingEvent(recipeId)
  if (res.action === 'locked') {
    uni.showToast({ title: `「${res.eventTitle}」已截单`, icon: 'none' })
    return
  }
  uni.showToast({
    title:
      res.action === 'added'
        ? `已加入「${res.eventTitle}」`
        : `已移出「${res.eventTitle}」`,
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
  <view v-if="!authStore.canUseWorkspace" class="p-6" />

  <view v-else class="page-wrap px-4 py-4 flex flex-col gap-3.5">
    <GlobalTimerBar />

    <!-- 顶部分段切换：图标 + 大字计数 -->
    <view class="flex bg-white rounded-2xl p-1.5 shadow-sm border border-gray-100 gap-1.5">
      <view
        class="flex-1 py-2.5 rounded-xl text-base font-bold flex items-center justify-center gap-2"
        :class="activeTab === 'shopping' ? 'bg-brand text-white' : 'text-muted'"
        @click="activeTab = 'shopping'"
      >
        <AppIcon
          name="cart"
          :size="20"
          :color="activeTab === 'shopping' ? '#ffffff' : '#7a736e'"
        />
        <text>清单 ({{ unboughtCount }})</text>
      </view>
      <view
        class="flex-1 py-2.5 rounded-xl text-base font-bold flex items-center justify-center gap-2"
        :class="activeTab === 'fridge' ? 'bg-brand text-white' : 'text-muted'"
        @click="activeTab = 'fridge'"
      >
        <AppIcon
          name="fridge"
          :size="20"
          :color="activeTab === 'fridge' ? '#ffffff' : '#7a736e'"
        />
        <text>
          冰箱 ({{ kitchenStore.fridgeItems.length }}{{ urgentCount > 0 ? ` · 🔥${urgentCount}` : '' }})
        </text>
      </view>
    </view>

    <!-- ==================== 视图 A：买菜清单 ==================== -->
    <view v-if="activeTab === 'shopping'" class="flex flex-col gap-3.5">
      <view class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col gap-3">
        <view class="flex items-center gap-2.5">
          <input
            v-model="manualShopInput"
            placeholder="随手添项（如：可乐 2瓶、纸巾、青椒）"
            class="flex-1 min-w-0 bg-gray-50 rounded-2xl px-3.5 text-base border border-gray-200 h-11"
            @confirm="submitManualShopItem"
          />
          <view
            class="icon-btn icon-btn--lg icon-btn--brand shadow-sm"
            @click="submitManualShopItem"
          >
            <AppIcon name="plus" :size="22" color="#ffffff" :stroke-width="2.4" />
          </view>
        </view>

        <view class="flex items-center gap-2 flex-wrap">
          <text
            v-for="misc in QUICK_SHOPPING_MISC"
            :key="misc"
            class="px-3 py-1 rounded-full text-sm bg-gray-100 text-ink font-medium"
            @click="quickAddMiscChip(misc)"
          >
            + {{ misc }}
          </text>
        </view>
      </view>

      <!-- 纯图标操作工具栏 -->
      <view
        v-if="kitchenStore.activeShoppingItems.length > 0"
        class="flex items-center justify-between gap-2 px-1"
      >
        <text class="text-sm text-muted font-medium">
          待买 {{ unboughtCount }} · 已购 {{ checkedCount }}
        </text>
        <view class="flex items-center gap-2 shrink-0">
          <view class="icon-btn icon-btn--ghost" @click="copyShoppingText">
            <AppIcon name="copy" :size="19" color="#262322" />
          </view>
          <view
            v-if="checkedCount > 0"
            class="icon-btn icon-btn--danger"
            @click="handleClearChecked"
          >
            <AppIcon name="trash" :size="19" color="#ef4444" />
          </view>
          <view
            v-if="checkedCount > 0"
            class="bg-brand text-white px-3.5 h-10 rounded-xl flex items-center gap-1.5 font-bold text-sm shadow-sm"
            @click="handleRestock"
          >
            <AppIcon name="inbox-in" :size="19" color="#ffffff" />
            <text>{{ checkedCount }}</text>
          </view>
        </view>
      </view>

      <!-- 空状态 -->
      <view
        v-if="kitchenStore.activeShoppingItems.length === 0 && kitchenStore.stapleShoppingItems.length === 0"
        class="bg-white rounded-2xl p-8 text-center text-sm text-muted shadow-sm border border-gray-100 flex flex-col items-center gap-3.5"
      >
        <text>采购清单是空的，可随手添项或从饭局汇总</text>
        <view
          class="bg-brandLight text-brand px-4 py-2 rounded-xl font-bold text-sm flex items-center gap-1.5"
          @click="goEventsTab"
        >
          <AppIcon name="pot" :size="18" color="#e06d3b" />
          <AppIcon name="arrow-right" :size="16" color="#e06d3b" />
        </view>
      </view>

      <!-- 超市摊位分区清单 -->
      <view
        v-for="[groupName, items] in kitchenStore.groupedShopping"
        :key="groupName"
        class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100"
      >
        <view class="flex items-center justify-between mb-2">
          <text class="text-base font-bold text-brand">{{ groupName }}</text>
          <text class="text-sm text-muted">
            {{ items.filter(i => !i.checked).length }}/{{ items.length }}
          </text>
        </view>

        <view class="flex flex-col">
          <view
            v-for="item in items"
            :key="item.id"
            class="py-3 border-t border-gray-100"
          >
            <view
              class="flex items-start justify-between gap-2.5"
              @click="kitchenStore.toggleShoppingCheck(item.id)"
            >
              <view class="flex items-start gap-3 flex-1 min-w-0">
                <view class="pt-0.5 shrink-0">
                  <view class="shop-checkbox" :class="{ 'is-checked': item.checked }">
                    <view v-if="item.checked" class="shop-checkbox__tick" />
                  </view>
                </view>

                <view class="flex-1 min-w-0">
                  <view class="flex items-center flex-wrap gap-2">
                    <text
                      class="text-base font-bold"
                      :class="item.checked ? 'line-through text-muted' : 'text-ink'"
                    >
                      {{ item.standardName }}
                    </text>
                    <text
                      class="text-sm px-2.5 py-0.5 rounded-lg"
                      :class="
                        item.checked
                          ? 'bg-gray-100 text-muted'
                          : 'bg-brandLight text-brand font-semibold'
                      "
                    >
                      {{ item.displayAmount }}
                    </text>
                    <text
                      v-if="item.inFridgeHint"
                      class="text-xs bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-lg"
                    >
                      {{ item.inFridgeHint }}
                    </text>
                  </view>

                  <view v-if="item.sources.length > 0" class="text-sm text-muted mt-1 truncate">
                    {{ item.sources.join('、') }}
                  </view>
                </view>
              </view>

              <view class="flex items-center gap-1.5 shrink-0" @click.stop>
                <view
                  class="icon-btn icon-btn--sm icon-btn--muted"
                  @click="toggleEditShopItem(item)"
                >
                  <AppIcon name="edit" :size="16" color="#7a736e" />
                </view>
                <view
                  class="icon-btn icon-btn--sm icon-btn--muted"
                  @click="kitchenStore.removeShoppingItem(item.id)"
                >
                  <AppIcon name="close" :size="16" color="#7a736e" />
                </view>
              </view>
            </view>

            <!-- 单品内联修改面板 -->
            <view
              v-if="editingShopId === item.id"
              class="mt-3 pt-3 border-t border-gray-100 flex flex-col gap-2.5"
              @click.stop
            >
              <view class="flex items-center gap-2">
                <input
                  v-model="shopEditDraft.standardName"
                  placeholder="名称"
                  class="flex-1 min-w-0 bg-gray-50 rounded-xl px-3 text-sm border border-gray-200 h-10"
                />
                <input
                  v-model="shopEditDraft.displayAmount"
                  placeholder="用量"
                  class="w-28 bg-gray-50 rounded-xl px-3 text-sm border border-gray-200 shrink-0 h-10"
                />
                <view
                  class="icon-btn icon-btn--brand"
                  @click="saveShopItemEdit(item.id)"
                >
                  <AppIcon name="check" :size="18" color="#ffffff" :stroke-width="2.4" />
                </view>
              </view>
              <view class="flex items-center justify-between gap-2 flex-wrap">
                <view class="flex items-center gap-1.5 flex-wrap">
                  <text
                    v-for="cat in AISLE_ORDER"
                    :key="cat"
                    class="px-2.5 py-1 rounded-full text-sm"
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
                <view
                  v-if="kitchenStore.pantryStaples.includes(item.standardName)"
                  class="icon-btn icon-btn--sm icon-btn--muted"
                  @click="kitchenStore.demoteToStaple(item.id)"
                >
                  <AppIcon name="archive" :size="16" color="#7a736e" />
                </view>
              </view>
            </view>
          </view>
        </view>
      </view>

      <!-- 底部默认折叠的常备底料核对区 -->
      <view
        v-if="kitchenStore.stapleShoppingItems.length > 0"
        class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100"
      >
        <view
          class="flex items-center justify-between"
          @click="showStaples = !showStaples"
        >
          <text class="text-sm font-semibold text-muted">
            🧂 常备底料（{{ kitchenStore.stapleShoppingItems.length }}）
          </text>
          <AppIcon
            :name="showStaples ? 'chevron-up' : 'chevron-down'"
            :size="18"
            color="#e06d3b"
          />
        </view>

        <view v-if="showStaples" class="flex flex-wrap gap-2 mt-3 pt-3 border-t border-gray-100">
          <view
            v-for="st in kitchenStore.stapleShoppingItems"
            :key="st.id"
            class="inline-flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-sm"
            @click="handlePromoteStaple(st)"
          >
            <text class="text-ink font-medium">{{ st.standardName }}</text>
            <text class="text-muted">{{ st.displayAmount }}</text>
            <AppIcon name="plus" :size="15" color="#e06d3b" :stroke-width="2.4" />
          </view>
        </view>
      </view>
    </view>

    <!-- ==================== 视图 B：虚拟冰箱 + 内嵌配菜 ==================== -->
    <view v-else class="flex flex-col gap-3.5">
      <view class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col gap-3">
        <view class="flex items-center justify-between gap-2">
          <view class="flex items-center gap-1 bg-gray-100 rounded-xl p-1">
            <text
              v-for="z in ZONES"
              :key="z"
              class="px-3 py-1 rounded-lg text-sm font-semibold"
              :class="selectedZone === z ? 'bg-white text-brand shadow-sm' : 'text-muted'"
              @click="selectedZone = z"
            >
              {{ z === '冷藏' ? '❄️ 冷藏' : z === '冷冻' ? '🧊 冷冻' : '🧺 常温' }}
            </text>
          </view>

          <view
            class="icon-btn icon-btn--sm icon-btn--soft"
            @click="showQuickPalette = !showQuickPalette"
          >
            <AppIcon
              :name="showQuickPalette ? 'chevron-up' : 'chevron-down'"
              :size="18"
              color="#e06d3b"
            />
          </view>
        </view>

        <view class="flex items-center gap-2.5">
          <input
            v-model="newFridgeInput"
            :placeholder="`入库至${selectedZone}（如：牛腩 半斤、番茄）`"
            class="flex-1 min-w-0 bg-gray-50 rounded-2xl px-3.5 text-base border border-gray-200 h-11"
            @confirm="submitFridgeFreeform"
          />
          <view
            class="icon-btn icon-btn--lg icon-btn--brand shadow-sm"
            @click="submitFridgeFreeform"
          >
            <AppIcon name="plus" :size="22" color="#ffffff" :stroke-width="2.4" />
          </view>
        </view>

        <view
          v-if="showQuickPalette"
          class="flex flex-wrap gap-2 pt-2 border-t border-gray-100"
        >
          <text
            v-for="chip in QUICK_FRIDGE_PICKS[selectedZone]"
            :key="chip"
            class="px-3 py-1 rounded-full text-sm font-medium"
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

      <!-- 在库食材温区分组卡片 -->
      <view
        v-if="kitchenStore.fridgeItems.length === 0"
        class="bg-white rounded-2xl p-8 text-center text-sm text-muted shadow-sm border border-gray-100"
      >
        冰箱还是空的，点选上方常用胶囊即可入库
      </view>

      <view
        v-for="group in kitchenStore.fridgeByZone"
        :key="group.zone"
        class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100"
      >
        <view class="flex items-center justify-between mb-2">
          <text class="text-base font-bold text-ink">
            {{ group.zone === '冷藏' ? '❄️ 冷藏' : group.zone === '冷冻' ? '🧊 冷冻' : '🧺 常温' }}
            （{{ group.items.length }}）
          </text>
        </view>

        <view class="flex flex-col">
          <view
            v-for="f in group.items"
            :key="f.id"
            class="py-3 border-t border-gray-100"
          >
            <view class="flex items-center justify-between gap-2.5">
              <view class="flex items-center flex-wrap gap-2 min-w-0">
                <text class="text-base font-bold text-ink">{{ f.standardName }}</text>
                <text
                  v-if="formatFridgeNote(f)"
                  class="text-sm bg-gray-100 text-muted px-2.5 py-0.5 rounded-lg"
                >
                  {{ formatFridgeNote(f) }}
                </text>
                <AppIcon
                  v-if="f.urgent"
                  name="flame"
                  :size="17"
                  color="#d97706"
                />
              </view>

              <view class="flex items-center gap-1.5 shrink-0">
                <view
                  class="icon-btn icon-btn--sm"
                  :class="f.urgent ? 'icon-btn--warn' : 'icon-btn--muted'"
                  @click="kitchenStore.toggleFridgeUrgent(f.id)"
                >
                  <AppIcon
                    name="flame"
                    :size="16"
                    :color="f.urgent ? '#d97706' : '#8a827c'"
                  />
                </view>
                <view
                  class="icon-btn icon-btn--sm icon-btn--muted"
                  @click="toggleEditFridgeItem(f)"
                >
                  <AppIcon name="edit" :size="16" color="#7a736e" />
                </view>
                <view
                  class="icon-btn icon-btn--sm icon-btn--danger"
                  @click="kitchenStore.removeFridgeItem(f.id)"
                >
                  <AppIcon name="trash" :size="16" color="#ef4444" />
                </view>
              </view>
            </view>

            <!-- 单项温区调整与备注内联编辑 -->
            <view
              v-if="editingFridgeId === f.id"
              class="mt-3 pt-3 border-t border-gray-100 flex items-center justify-between gap-2 flex-wrap"
            >
              <view class="flex items-center gap-1.5">
                <text
                  v-for="z in ZONES"
                  :key="z"
                  class="px-3 py-1 rounded-full text-sm"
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
              <view class="flex items-center gap-2 flex-1 min-w-0 justify-end">
                <input
                  v-model="fridgeEditDraft.note"
                  placeholder="备注（如：半颗）"
                  class="flex-1 min-w-0 bg-gray-50 rounded-xl px-3 text-sm border border-gray-200 h-10"
                  @confirm="saveFridgeItemEdit(f.id)"
                />
                <view
                  class="icon-btn icon-btn--brand"
                  @click="saveFridgeItemEdit(f.id)"
                >
                  <AppIcon name="check" :size="18" color="#ffffff" :stroke-width="2.4" />
                </view>
              </view>
            </view>
          </view>
        </view>
      </view>

      <!-- 冰箱页底部内嵌：可做私房菜匹配 -->
      <view class="flex flex-col gap-3 mt-1">
        <view class="flex items-center justify-between px-1">
          <text class="text-base font-bold text-ink">
            可做菜谱（{{ kitchenStore.fridgeMatches.length }}）
          </text>
          <view
            class="icon-btn icon-btn--sm icon-btn--soft"
            @click="goStandaloneMatchPage"
          >
            <AppIcon name="arrow-right" :size="17" color="#e06d3b" />
          </view>
        </view>

        <view
          v-if="kitchenStore.fridgeMatches.length === 0"
          class="bg-white rounded-2xl p-6 text-center text-sm text-muted shadow-sm border border-gray-100"
        >
          暂未匹配到菜谱主料
        </view>

        <view v-else class="flex flex-col gap-2.5">
          <view
            v-for="m in kitchenStore.fridgeMatches"
            :key="m.recipe.id"
            class="bg-white rounded-2xl px-4 py-3.5 shadow-sm border border-gray-100 flex items-center gap-3"
            @click="goRecipeDetail(m.recipe.id)"
          >
            <image
              v-if="m.recipe.coverImage"
              :src="m.recipe.coverImage"
              mode="aspectFill"
              class="w-13 h-13 rounded-xl shrink-0"
            />

            <view class="flex-1 min-w-0">
              <view class="flex items-center gap-2 min-w-0">
                <text class="text-base font-bold text-ink truncate">{{ m.recipe.title }}</text>
                <text
                  class="text-xs px-2 py-0.5 rounded-full font-semibold shrink-0"
                  :class="
                    m.status === 'ready'
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-amber-100 text-amber-700'
                  "
                >
                  {{ m.status === 'ready' ? '齐备' : `-${m.missingMain.length}` }}
                </text>
                <AppIcon
                  v-if="m.usesExpiringSoon"
                  name="flame"
                  :size="15"
                  color="#e06d3b"
                />
              </view>

              <view class="text-sm text-muted mt-1 truncate">
                <text>✓ {{ m.matchedMain.join('、') }}</text>
                <text v-if="m.missingMain.length > 0" class="text-amber-700 ml-2">
                  缺：{{ m.missingMain.join('、') }}
                </text>
              </view>
            </view>

            <view class="flex items-center gap-2 shrink-0" @click.stop>
              <view
                v-if="m.missingMain.length > 0"
                class="icon-btn icon-btn--sm icon-btn--warn"
                @click="handleBuyMissing(m.recipe.title, m.missingMain)"
              >
                <AppIcon name="cart" :size="17" color="#b45309" />
              </view>
              <view
                v-if="authStore.canOrder"
                class="quick-add-btn"
                :class="{ 'is-ordered': kitchenStore.orderingDishIds.has(m.recipe.id) }"
                @click="handleQuickOrderFromMatch(m.recipe.id)"
              >
                <AppIcon
                  :name="kitchenStore.orderingDishIds.has(m.recipe.id) ? 'check' : 'plus'"
                  :size="18"
                  :color="kitchenStore.orderingDishIds.has(m.recipe.id) ? '#ffffff' : '#e06d3b'"
                  :stroke-width="2.4"
                />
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
  padding-bottom: calc(36px + var(--window-bottom, 0px));
}

.shop-checkbox {
  width: 20px;
  height: 20px;
  border-radius: 6px;
  border: 1.8px solid #bfb6ac;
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
  width: 5.5px;
  height: 9.5px;
  border-right: 2px solid #ffffff;
  border-bottom: 2px solid #ffffff;
  transform: rotate(45deg);
  margin-bottom: 1.5px;
}

.quick-add-btn {
  width: 34px;
  height: 34px;
  border-radius: 9999px;
  border: 1.6px solid #e06d3b;
  background-color: #fff3ec;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}

.quick-add-btn.is-ordered {
  background-color: #e06d3b;
  border-color: #e06d3b;
}
</style>
