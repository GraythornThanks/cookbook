<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { deviceAdapter } from '@/adapters/device'
import AppIcon from '@/components/AppIcon.vue'
import GlobalTimerBar from '@/components/GlobalTimerBar.vue'
import { useDragSort } from '@/composables/useDragSort'
import { normalizeIngredient } from '@/core/dict/ingredients'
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
const manualShopZone = ref<string>('')
const editingShopId = ref('')
const shopEditDraft = reactive({
  standardName: '',
  displayAmount: '',
  category: '蔬果区' as AisleCategory,
})

// 随手添项预备词编辑状态
const editingQuickMisc = ref(false)
const newQuickMiscInput = ref('')
const renamingQuickMisc = ref('')
const renameQuickMiscDraft = ref('')

// 购物区域（蔬果区等）自定义管理状态与食材归区绑定
const showAisleManager = ref(false)
const newAisleInput = ref('')
const renamingAisle = ref('')
const renameAisleDraft = ref('')
const bindIngInput = ref('')
const bindZoneSelect = ref('')

const aisleSort = useDragSort({
  selector: '.aisle-drag-item',
  gap: 10,
  defaultHeight: 54,
  getList: () => kitchenStore.aisleCategories,
  onSwap: (fromIdx, toIdx) => {
    kitchenStore.swapAisleCategory(fromIdx, toIdx)
  },
  onDrop: async () => {
    await kitchenStore.persistAisleCategories()
  },
})

const selectedZone = ref<StorageZone>('冷藏')
const newFridgeInput = ref('')
const showQuickPalette = ref(true)
const editingFridgePicks = ref(false)
const newFridgePickInput = ref('')
const renamingFridgePick = ref('')
const renameFridgePickDraft = ref('')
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
  const chosenZone = manualShopZone.value || undefined
  const added = await kitchenStore.addManualShoppingItem(manualShopInput.value, chosenZone)
  manualShopInput.value = ''
  manualShopZone.value = ''
  if (added) {
    uni.showToast({ title: `已加入「${added.category}」`, icon: 'none' })
  }
}

async function quickAddMiscChip(label: string) {
  if (editingQuickMisc.value) {
    renamingQuickMisc.value = label
    renameQuickMiscDraft.value = label
    return
  }
  const added = await kitchenStore.addManualShoppingItem(label)
  if (added) {
    uni.showToast({ title: `已添加「${added.standardName}」`, icon: 'none' })
  }
}

async function handleAddQuickMiscOption() {
  const clean = newQuickMiscInput.value.trim()
  if (!clean) return
  const ok = await kitchenStore.addQuickMiscOption(clean)
  if (ok) {
    newQuickMiscInput.value = ''
  } else {
    uni.showToast({ title: '该预备项已存在', icon: 'none' })
  }
}

async function confirmRenameQuickMisc(oldLabel: string) {
  await kitchenStore.renameQuickMiscOption(oldLabel, renameQuickMiscDraft.value)
  renamingQuickMisc.value = ''
  renameQuickMiscDraft.value = ''
}

function confirmResetQuickMisc() {
  uni.showModal({
    title: '恢复默认预备项',
    content: '恢复为初始默认的随手添项列表吗？',
    success: async (res) => {
      if (res.confirm) {
        await kitchenStore.resetDefaultQuickMisc()
      }
    },
  })
}

async function handleAddAisle() {
  const clean = newAisleInput.value.trim()
  if (!clean) return
  const ok = await kitchenStore.addAisleCategory(clean)
  if (ok) {
    newAisleInput.value = ''
  } else {
    uni.showToast({ title: '该区域已存在', icon: 'none' })
  }
}

function startRenameAisle(cat: string) {
  renamingAisle.value = cat
  renameAisleDraft.value = cat
}

async function confirmRenameAisle(oldName: string) {
  const next = renameAisleDraft.value.trim()
  if (next && next !== oldName) {
    await kitchenStore.renameAisleCategory(oldName, next)
    if (shopEditDraft.category === oldName) {
      shopEditDraft.category = next
    }
  }
  renamingAisle.value = ''
  renameAisleDraft.value = ''
}

async function handleDeleteAisle(cat: string) {
  if (kitchenStore.aisleCategories.length <= 1) {
    uni.showToast({ title: '至少需保留 1 个区域', icon: 'none' })
    return
  }
  await kitchenStore.removeAisleCategory(cat)
}

function confirmResetAisles() {
  uni.showModal({
    title: '恢复默认购物区域',
    content: '恢复为默认的 6 个超市区域吗？',
    success: async (res) => {
      if (res.confirm) {
        await kitchenStore.resetDefaultAisleCategories()
      }
    },
  })
}

function openAisleManager() {
  showAisleManager.value = !showAisleManager.value
  if (showAisleManager.value && !bindZoneSelect.value) {
    bindZoneSelect.value = kitchenStore.aisleCategories[0] || '蔬果区'
  }
}

async function handleBindIngredientZone() {
  const ing = bindIngInput.value.trim()
  const zone = bindZoneSelect.value || kitchenStore.aisleCategories[0]
  if (!ing || !zone) {
    uni.showToast({ title: '请填写食材名称', icon: 'none' })
    return
  }
  const ok = await kitchenStore.setIngredientZone(ing, zone)
  if (ok) {
    bindIngInput.value = ''
    uni.showToast({ title: `已固定「${ing} → ${zone}」`, icon: 'none' })
  }
}

async function selectItemCategoryImmediately(item: ShoppingItem, cat: AisleCategory) {
  shopEditDraft.category = cat
  await kitchenStore.updateShoppingItem(item.id, {
    standardName: shopEditDraft.standardName,
    category: cat,
  })
  editingShopId.value = ''
  uni.showToast({ title: `已归入「${cat}」（后续自动生效）`, icon: 'none' })
}

function toggleEditShopItem(item: ShoppingItem) {
  if (editingShopId.value === item.id) {
    editingShopId.value = ''
    return
  }
  editingShopId.value = item.id
  shopEditDraft.standardName = item.standardName
  shopEditDraft.category = item.category
}

async function saveShopItemEdit(id: string) {
  await kitchenStore.updateShoppingItem(id, {
    standardName: shopEditDraft.standardName,
    category: shopEditDraft.category,
  })
  editingShopId.value = ''
}

function handleClearShoppingToolbar() {
  const total = kitchenStore.activeShoppingItems.length
  if (total === 0) return

  // 若既有已勾选项又有待买项，提供「仅清理已购」与「清空全部」两种快捷动作
  if (checkedCount.value > 0 && unboughtCount.value > 0 && typeof uni.showActionSheet === 'function') {
    uni.showActionSheet({
      itemList: [`仅清理已购 (${checkedCount.value}项)`, `清空整份清单 (${total}项)`],
      itemColor: '#ef4444',
      success: async (res) => {
        if (res.tapIndex === 0) {
          const removed = await kitchenStore.clearCheckedShoppingItems()
          if (removed > 0) uni.showToast({ title: `已清理 ${removed} 项`, icon: 'none' })
        } else if (res.tapIndex === 1) {
          editingShopId.value = ''
          const removed = await kitchenStore.clearAllShoppingItems()
          if (removed > 0) uni.showToast({ title: '清单已清空', icon: 'none' })
        }
      },
    })
    return
  }

  uni.showModal({
    title: '清空待买清单',
    content: `确定清空当前清单中的全部 ${total} 项吗？`,
    confirmText: '清空',
    confirmColor: '#ef4444',
    success: async (res) => {
      if (res.confirm) {
        editingShopId.value = ''
        const removed = await kitchenStore.clearAllShoppingItems()
        if (removed > 0) {
          uni.showToast({ title: '清单已清空', icon: 'none' })
        }
      }
    },
  })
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
  if (editingFridgePicks.value) {
    renamingFridgePick.value = name
    renameFridgePickDraft.value = name
    return
  }
  const action = await kitchenStore.toggleQuickFridgeChip(name, selectedZone.value)
  uni.showToast({
    title: action === 'added' ? `已入库「${name}」` : `已移出「${name}」`,
    icon: 'none',
  })
}

function toggleEditFridgePicks() {
  editingFridgePicks.value = !editingFridgePicks.value
  renamingFridgePick.value = ''
  if (editingFridgePicks.value) {
    showQuickPalette.value = true
  }
}

async function handleAddQuickFridgePick() {
  const clean = newFridgePickInput.value.trim()
  if (!clean) return
  const ok = await kitchenStore.addQuickFridgePick(selectedZone.value, clean)
  if (ok) {
    newFridgePickInput.value = ''
  } else {
    uni.showToast({ title: '该预备项已存在', icon: 'none' })
  }
}

async function confirmRenameFridgePick(oldLabel: string) {
  await kitchenStore.renameQuickFridgePick(
    selectedZone.value,
    oldLabel,
    renameFridgePickDraft.value,
  )
  renamingFridgePick.value = ''
  renameFridgePickDraft.value = ''
}

function confirmResetFridgePicks() {
  uni.showModal({
    title: '恢复默认常用胶囊',
    content: '恢复冷藏/冷冻/常温的初始常用胶囊列表吗？',
    success: async (res) => {
      if (res.confirm) {
        await kitchenStore.resetDefaultQuickFridgePicks()
      }
    },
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

  <view v-else class="page-wrap responsive-shell px-4 py-4 flex flex-col gap-3.5">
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
            placeholder="随手添项"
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

        <!-- 输入随手添项时自动浮现目标区域快选胶囊（默认自动识别，也可直接指定并记住所属区域） -->
        <view v-if="manualShopInput.trim()" class="flex items-center gap-1.5 flex-wrap">
          <text
            class="px-2.5 py-1 rounded-full text-xs font-semibold"
            :class="!manualShopZone ? 'bg-brand text-white' : 'bg-gray-100 text-muted'"
            @click="manualShopZone = ''"
          >
            自动分区
          </text>
          <text
            v-for="cat in kitchenStore.aisleCategories"
            :key="cat"
            class="px-2.5 py-1 rounded-full text-xs font-medium"
            :class="manualShopZone === cat ? 'bg-brand text-white font-semibold' : 'bg-gray-100 text-muted'"
            @click="manualShopZone = cat"
          >
            {{ cat }}
          </text>
        </view>

        <view class="flex items-center justify-between gap-2">
          <view class="flex items-center gap-2 flex-wrap flex-1">
            <template v-for="misc in kitchenStore.quickMiscItems" :key="misc">
              <view
                v-if="editingQuickMisc && renamingQuickMisc === misc"
                class="inline-flex items-center gap-1.5 bg-brandLight border border-brand rounded-full px-2.5 py-0.5"
              >
                <input
                  v-model="renameQuickMiscDraft"
                  class="w-20 text-sm text-ink font-medium"
                  maxlength="14"
                  @confirm="confirmRenameQuickMisc(misc)"
                />
                <view @click.stop="confirmRenameQuickMisc(misc)">
                  <AppIcon name="check" :size="15" color="#e06d3b" :stroke-width="2.4" />
                </view>
              </view>
              <view
                v-else
                class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-medium"
                :class="editingQuickMisc ? 'bg-amber-50 text-ink border border-amber-200' : 'bg-gray-100 text-ink'"
                @click="quickAddMiscChip(misc)"
              >
                <text>{{ editingQuickMisc ? misc : `+ ${misc}` }}</text>
                <view
                  v-if="editingQuickMisc"
                  class="pl-0.5"
                  @click.stop="kitchenStore.removeQuickMiscOption(misc)"
                >
                  <AppIcon name="close" :size="14" color="#ef4444" />
                </view>
              </view>
            </template>
          </view>

          <view class="flex items-center gap-1.5 shrink-0 self-start">
            <view
              v-if="editingQuickMisc"
              class="icon-btn icon-btn--sm icon-btn--muted"
              @click="confirmResetQuickMisc"
            >
              <AppIcon name="refresh" :size="15" color="#7a736e" />
            </view>
            <view
              class="icon-btn icon-btn--sm"
              :class="editingQuickMisc ? 'icon-btn--brand' : 'icon-btn--muted'"
              @click="editingQuickMisc = !editingQuickMisc; renamingQuickMisc = ''"
            >
              <AppIcon
                :name="editingQuickMisc ? 'check' : 'edit'"
                :size="15"
                :color="editingQuickMisc ? '#ffffff' : '#7a736e'"
              />
            </view>
            <view
              class="icon-btn icon-btn--sm"
              :class="showAisleManager ? 'icon-btn--soft' : 'icon-btn--muted'"
              @click="openAisleManager"
            >
              <AppIcon
                name="sliders"
                :size="15"
                :color="showAisleManager ? '#e06d3b' : '#7a736e'"
              />
            </view>
          </view>
        </view>

        <!-- 随手添项预备词编辑栏 -->
        <view
          v-if="editingQuickMisc"
          class="flex items-center gap-2 pt-2.5 border-t border-gray-100"
        >
          <input
            v-model="newQuickMiscInput"
            placeholder="新增预备项"
            class="flex-1 min-w-0 bg-gray-50 rounded-xl px-3 text-sm border border-gray-200 h-10"
            maxlength="14"
            @confirm="handleAddQuickMiscOption"
          />
          <view
            class="icon-btn icon-btn--brand"
            @click="handleAddQuickMiscOption"
          >
            <AppIcon name="plus" :size="18" color="#ffffff" :stroke-width="2.4" />
          </view>
        </view>
      </view>

      <!-- 购物区域（蔬果区等）自定义管理面板：支持拖拽排序、重命名联动、新增与删除 -->
      <view
        v-if="showAisleManager"
        class="bg-white rounded-2xl p-4 shadow-sm border border-brand flex flex-col gap-3"
      >
        <view class="flex items-center justify-between gap-2">
          <view class="flex items-center gap-2">
            <AppIcon name="sliders" :size="18" color="#e06d3b" />
            <text class="text-base font-bold text-ink">
              购物区域（{{ kitchenStore.aisleCategories.length }}）
            </text>
          </view>
          <view class="flex items-center gap-1.5">
            <view class="icon-btn icon-btn--sm icon-btn--muted" @click="confirmResetAisles">
              <AppIcon name="refresh" :size="16" color="#7a736e" />
            </view>
            <view class="icon-btn icon-btn--sm icon-btn--muted" @click="showAisleManager = false">
              <AppIcon name="close" :size="16" color="#7a736e" />
            </view>
          </view>
        </view>

        <view class="flex items-center gap-2">
          <input
            v-model="newAisleInput"
            placeholder="新增区域"
            class="flex-1 min-w-0 bg-gray-50 rounded-xl px-3 text-sm border border-gray-200 h-10"
            maxlength="14"
            @confirm="handleAddAisle"
          />
          <view class="icon-btn icon-btn--brand" @click="handleAddAisle">
            <AppIcon name="plus" :size="18" color="#ffffff" :stroke-width="2.4" />
          </view>
        </view>

        <view class="flex flex-col gap-2.5">
          <view
            v-for="(cat, idx) in kitchenStore.aisleCategories"
            :key="cat"
            class="aisle-drag-item bg-gray-50 rounded-xl px-3 py-2.5 border border-gray-100"
            :style="aisleSort.getItemStyle(idx)"
          >
            <view v-if="renamingAisle === cat" class="flex items-center gap-2">
              <input
                v-model="renameAisleDraft"
                class="flex-1 bg-white rounded-xl px-3 text-sm border border-brand h-9"
                maxlength="14"
                @confirm="confirmRenameAisle(cat)"
              />
              <view
                class="icon-btn icon-btn--sm icon-btn--brand"
                @click="confirmRenameAisle(cat)"
              >
                <AppIcon name="check" :size="16" color="#ffffff" :stroke-width="2.4" />
              </view>
              <view
                class="icon-btn icon-btn--sm icon-btn--ghost"
                @click="renamingAisle = ''"
              >
                <AppIcon name="close" :size="16" color="#7a736e" />
              </view>
            </view>

            <view v-else class="flex items-center justify-between gap-2">
              <view class="flex items-center gap-2 min-w-0 flex-1">
                <view
                  v-if="kitchenStore.aisleCategories.length > 1"
                  class="drag-handle"
                  @touchstart="aisleSort.onTouchStart(idx, $event)"
                  @touchmove.stop.prevent="aisleSort.onTouchMove($event)"
                  @touchend="aisleSort.onTouchEnd"
                  @touchcancel="aisleSort.onTouchEnd"
                  @mousedown.prevent="aisleSort.onMouseDown(idx, $event)"
                >
                  <AppIcon
                    name="grip"
                    :size="18"
                    :color="aisleSort.draggingIdx.value === idx ? '#e06d3b' : '#9ca3af'"
                  />
                </view>
                <text class="text-base font-bold text-ink truncate">{{ cat }}</text>
              </view>
              <view class="flex items-center gap-1.5 shrink-0">
                <view
                  class="icon-btn icon-btn--sm icon-btn--soft"
                  @click="startRenameAisle(cat)"
                >
                  <AppIcon name="edit" :size="15" color="#e06d3b" />
                </view>
                <view
                  v-if="kitchenStore.aisleCategories.length > 1"
                  class="icon-btn icon-btn--sm icon-btn--danger"
                  @click="handleDeleteAisle(cat)"
                >
                  <AppIcon name="trash" :size="15" color="#ef4444" />
                </view>
              </view>
            </view>

            <!-- 该区域已自定义绑定的专属食材胶囊（点 × 解除自定义回到默认识别） -->
            <view
              v-if="kitchenStore.getBoundIngredientsByZone(cat).length > 0"
              class="flex flex-wrap gap-1.5 mt-2 pt-2 border-t border-gray-200/70"
            >
              <view
                v-for="ing in kitchenStore.getBoundIngredientsByZone(cat)"
                :key="ing"
                class="inline-flex items-center gap-1 bg-white border border-gray-200 rounded-full px-2.5 py-0.5 text-xs text-ink"
                @click="kitchenStore.removeIngredientZone(ing)"
              >
                <text>{{ ing }}</text>
                <AppIcon name="close" :size="12" color="#7a736e" />
              </view>
            </view>
          </view>
        </view>

        <!-- 自定义食材固定归属哪个区 -->
        <view class="pt-3 border-t border-gray-100 flex flex-col gap-2.5">
          <text class="text-sm font-bold text-ink">自定义食材归属区</text>
          <view class="flex items-center gap-1.5 flex-wrap">
            <text
              v-for="cat in kitchenStore.aisleCategories"
              :key="cat"
              class="px-2.5 py-1 rounded-full text-xs font-medium"
              :class="
                (bindZoneSelect || kitchenStore.aisleCategories[0]) === cat
                  ? 'bg-brand text-white font-semibold'
                  : 'bg-gray-100 text-muted'
              "
              @click="bindZoneSelect = cat"
            >
              {{ cat }}
            </text>
          </view>
          <view class="flex items-center gap-2">
            <input
              v-model="bindIngInput"
              :placeholder="`固定放入「${bindZoneSelect || kitchenStore.aisleCategories[0] || ''}」的食材`"
              class="flex-1 min-w-0 bg-gray-50 rounded-xl px-3 text-sm border border-gray-200 h-10"
              maxlength="18"
              @confirm="handleBindIngredientZone"
            />
            <view class="icon-btn icon-btn--brand shrink-0" @click="handleBindIngredientZone">
              <AppIcon name="plus" :size="18" color="#ffffff" :stroke-width="2.4" />
            </view>
          </view>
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
          <view
            class="icon-btn"
            :class="showAisleManager ? 'icon-btn--soft' : 'icon-btn--ghost'"
            @click="openAisleManager"
          >
            <AppIcon name="sliders" :size="19" :color="showAisleManager ? '#e06d3b' : '#262322'" />
          </view>
          <view class="icon-btn icon-btn--ghost" @click="copyShoppingText">
            <AppIcon name="copy" :size="19" color="#262322" />
          </view>
          <view
            class="icon-btn icon-btn--danger"
            @click="handleClearShoppingToolbar"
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
        v-if="kitchenStore.activeShoppingItems.length === 0"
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

                    <view class="inline-flex items-center gap-1" @click.stop>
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
                      <template v-if="!item.checked">
                        <view
                          class="qty-arrow-btn qty-arrow-btn--up"
                          @click="kitchenStore.adjustShoppingItemAmount(item.id, 1)"
                        >
                          <AppIcon name="chevron-up" :size="15" color="#e06d3b" :stroke-width="2.5" />
                        </view>
                        <view
                          class="qty-arrow-btn qty-arrow-btn--down"
                          @click="kitchenStore.adjustShoppingItemAmount(item.id, -1)"
                        >
                          <AppIcon name="chevron-down" :size="15" color="#7a736e" :stroke-width="2.5" />
                        </view>
                      </template>
                    </view>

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
                  @confirm="saveShopItemEdit(item.id)"
                />
                <view
                  class="icon-btn icon-btn--brand"
                  @click="saveShopItemEdit(item.id)"
                >
                  <AppIcon name="check" :size="18" color="#ffffff" :stroke-width="2.4" />
                </view>
              </view>
              <view class="flex items-center justify-between gap-2 flex-wrap">
                <view class="flex items-center gap-1.5 flex-wrap flex-1">
                  <text
                    v-for="cat in kitchenStore.aisleCategories"
                    :key="cat"
                    class="px-2.5 py-1 rounded-full text-sm"
                    :class="
                      shopEditDraft.category === cat
                        ? 'bg-brand text-white font-semibold'
                        : 'bg-gray-100 text-muted'
                    "
                    @click="selectItemCategoryImmediately(item, cat)"
                  >
                    {{ cat }}
                  </text>
                  <view
                    class="icon-btn icon-btn--sm icon-btn--soft"
                    @click="openAisleManager"
                  >
                    <AppIcon name="sliders" :size="15" color="#e06d3b" />
                  </view>
                </view>
              </view>
            </view>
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
              @click="selectedZone = z; renamingFridgePick = ''"
            >
              {{ z === '冷藏' ? '❄️ 冷藏' : z === '冷冻' ? '🧊 冷冻' : '🧺 常温' }}
            </text>
          </view>

          <view class="flex items-center gap-1.5 shrink-0">
            <view
              v-if="editingFridgePicks"
              class="icon-btn icon-btn--sm icon-btn--muted"
              @click="confirmResetFridgePicks"
            >
              <AppIcon name="refresh" :size="15" color="#7a736e" />
            </view>
            <view
              class="icon-btn icon-btn--sm"
              :class="editingFridgePicks ? 'icon-btn--brand' : 'icon-btn--muted'"
              @click="toggleEditFridgePicks"
            >
              <AppIcon
                :name="editingFridgePicks ? 'check' : 'edit'"
                :size="15"
                :color="editingFridgePicks ? '#ffffff' : '#7a736e'"
              />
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
        </view>

        <view class="flex items-center gap-2.5">
          <input
            v-model="newFridgeInput"
            :placeholder="`入库至${selectedZone}`"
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
          class="flex flex-col gap-2.5 pt-2 border-t border-gray-100"
        >
          <view class="flex flex-wrap gap-2">
            <template
              v-for="chip in kitchenStore.quickFridgePicks[selectedZone]"
              :key="chip"
            >
              <view
                v-if="editingFridgePicks && renamingFridgePick === chip"
                class="inline-flex items-center gap-1.5 bg-brandLight border border-brand rounded-full px-2.5 py-0.5"
              >
                <input
                  v-model="renameFridgePickDraft"
                  class="w-20 text-sm text-ink font-medium"
                  maxlength="14"
                  @confirm="confirmRenameFridgePick(chip)"
                />
                <view @click.stop="confirmRenameFridgePick(chip)">
                  <AppIcon name="check" :size="15" color="#e06d3b" :stroke-width="2.4" />
                </view>
              </view>
              <view
                v-else
                class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-medium"
                :class="
                  editingFridgePicks
                    ? 'bg-amber-50 text-ink border border-amber-200'
                    : isQuickChipInFridge(chip)
                      ? 'bg-brandLight text-brand border border-brand font-semibold'
                      : 'bg-gray-100 text-ink'
                "
                @click="onTapQuickFridgeChip(chip)"
              >
                <text>
                  {{ editingFridgePicks ? chip : `${isQuickChipInFridge(chip) ? '✓ ' : '+ '}${chip}` }}
                </text>
                <view
                  v-if="editingFridgePicks"
                  class="pl-0.5"
                  @click.stop="kitchenStore.removeQuickFridgePick(selectedZone, chip)"
                >
                  <AppIcon name="close" :size="14" color="#ef4444" />
                </view>
              </view>
            </template>
          </view>

          <!-- 冰箱温区常用胶囊新增栏 -->
          <view
            v-if="editingFridgePicks"
            class="flex items-center gap-2 pt-1"
          >
            <input
              v-model="newFridgePickInput"
              :placeholder="`新增${selectedZone}预备项`"
              class="flex-1 min-w-0 bg-gray-50 rounded-xl px-3 text-sm border border-gray-200 h-10"
              maxlength="14"
              @confirm="handleAddQuickFridgePick"
            />
            <view
              class="icon-btn icon-btn--brand"
              @click="handleAddQuickFridgePick"
            >
              <AppIcon name="plus" :size="18" color="#ffffff" :stroke-width="2.4" />
            </view>
          </view>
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
                  placeholder="备注"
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

.drag-handle {
  width: 32px;
  height: 32px;
  margin-left: -4px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  cursor: grab;
  touch-action: none;
}

.drag-handle:active {
  background-color: #fff3ec;
  cursor: grabbing;
}

.qty-arrow-btn {
  width: 26px;
  height: 26px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}

.qty-arrow-btn--up {
  background-color: #fff3ec;
}

.qty-arrow-btn--down {
  background-color: #f3f1ee;
}

.qty-arrow-btn:active {
  transform: scale(0.92);
}
</style>
