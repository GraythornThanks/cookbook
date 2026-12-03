<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { onLoad, onShareAppMessage, onShow } from '@dcloudio/uni-app'
import { deviceAdapter } from '@/adapters/device'
import AppIcon from '@/components/AppIcon.vue'
import { normalizeIngredient } from '@/core/dict/ingredients'
import { detectRecipeTabooConflicts } from '@/core/taboo'
import { useAuthStore } from '@/stores/auth'
import { useKitchenStore } from '@/stores/kitchen'
import { matchesSelectedTags, useRecipeStore } from '@/stores/recipe'
import type { OrderedDish, Recipe } from '@/types/domain'

const authStore = useAuthStore()
const kitchenStore = useKitchenStore()
const recipeStore = useRecipeStore()

const QUICK_TABOO_CHIPS = ['不吃香菜', '不吃辣', '海鲜过敏', '免葱蒜'] as const
const QUICK_NOTE_CHIPS = ['少辣', '微辣', '免香菜', '免葱蒜', '多汤汁', '清淡点'] as const

const inviteEventId = ref('')
const inviteToken = ref('')
const loading = ref(true)
const inviteError = ref('')

const nickname = ref('')
const showNameModal = ref(false)
const pendingOrderRecipeId = ref('')

const showTabooBar = ref(false)
const customTabooText = ref('')

const keyword = ref('')
const selectedTag = ref('全部')

const editingNoteRecipeId = ref('')
const noteDraft = ref('')

const showTrayDrawer = ref(false)
const previewRecipe = ref<Recipe | null>(null)

const showOwnerLoginModal = ref(false)
const ownerCodeInput = ref('')

let pollTimer: ReturnType<typeof setInterval> | null = null

function syncNavBar() {
  const title = targetEvent.value?.title
  if (title) {
    uni.setNavigationBarTitle({ title: `点菜 · ${title}` })
  }
}

onLoad(async (query) => {
  const incomingToken = typeof query?.token === 'string' ? query.token : undefined
  await authStore.initAuth(incomingToken)
  inviteEventId.value = typeof query?.eventId === 'string' ? query.eventId : ''
  inviteToken.value = incomingToken || authStore.inviteToken

  loading.value = true
  const savedName = kitchenStore.dinerNickname
  const res = await kitchenStore.enterSharedInvite(
    inviteEventId.value,
    inviteToken.value,
    savedName || undefined,
  )
  loading.value = false

  if (!res.ok) {
    inviteError.value = res.message || '该聚餐邀约链接已失效，请让主理人重新分享'
    return
  }

  if (res.event) {
    inviteEventId.value = res.event.id
  }
  nickname.value = kitchenStore.dinerNickname || ''
  syncNavBar()

  pollTimer = setInterval(() => {
    kitchenStore.refreshEventsAndTaboos()
  }, 8000)
})

onShow(async () => {
  if (!loading.value && !inviteError.value) {
    await kitchenStore.refreshEventsAndTaboos()
    syncNavBar()
  }
})

onUnmounted(() => {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
})

onShareAppMessage(() => {
  const evt = targetEvent.value
  const path = `/pages-event/invite/index?eventId=${encodeURIComponent(
    evt?.id || inviteEventId.value,
  )}&token=${encodeURIComponent(inviteToken.value || authStore.inviteToken)}`
  return {
    title: evt ? `🍽️ 快来点菜：${evt.title}（${evt.mealDate} ${evt.mealSlot}）` : '快来聚餐点菜吧',
    path,
  }
})

const targetEvent = computed(() =>
  kitchenStore.events.find(e => e.id === inviteEventId.value)
  || kitchenStore.ongoingEvents[0]
  || kitchenStore.activeEvent,
)

const isEventOpen = computed(() => targetEvent.value?.status === 'open')

const orderedMap = computed(() => {
  const map = new Map<string, OrderedDish>()
  for (const d of targetEvent.value?.orderedDishes || []) {
    map.set(d.recipeId, d)
  }
  return map
})

const orderedDetailList = computed(() => {
  if (!targetEvent.value) return []
  return targetEvent.value.orderedDishes.map((d) => {
    const recipe = recipeStore.getById(d.recipeId)
    const conflicts = recipe
      ? detectRecipeTabooConflicts(recipe, authStore.friendTaboos)
      : []
    return {
      ...d,
      portions: d.portions && d.portions > 0 ? d.portions : 1,
      recipe,
      conflicts,
    }
  })
})

const filteredMenu = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  const normKw = kw ? normalizeIngredient(kw).standardName.toLowerCase() : ''

  return recipeStore.browseableRecipes
    .filter((r) => {
      if (selectedTag.value === '招牌' && !r.isSignature) return false
      if (
        selectedTag.value !== '全部'
        && selectedTag.value !== '招牌'
        && !matchesSelectedTags(r.tags, [selectedTag.value])
      ) {
        return false
      }
      if (!kw) return true
      return (
        r.title.toLowerCase().includes(kw)
        || r.tags.some(t => t.toLowerCase().includes(kw))
        || r.ingredientBowls?.some(b =>
          b.items.some(line => line.toLowerCase().includes(kw)),
        )
        || r.ingredients.some(
          i =>
            i.rawName.toLowerCase().includes(kw)
            || i.standardName.toLowerCase().includes(normKw),
        )
      )
    })
    .map(recipe => ({
      recipe,
      ordered: orderedMap.value.get(recipe.id),
      conflicts: detectRecipeTabooConflicts(recipe, authStore.friendTaboos),
    }))
})

function onBlurNickname() {
  if (nickname.value.trim()) {
    kitchenStore.saveDinerName(nickname.value.trim())
  }
}

function isOrderedByMe(ordered?: OrderedDish): boolean {
  if (!ordered) return false
  const myName = nickname.value.trim()
  if (!myName) return false
  return ordered.orderedBy
    .split('、')
    .map(s => s.trim())
    .includes(myName)
}

async function handleTapOrder(recipeId: string) {
  if (!targetEvent.value) return
  if (!isEventOpen.value) {
    uni.showToast({ title: '已截单锁定菜单', icon: 'none' })
    return
  }

  if (!nickname.value.trim()) {
    pendingOrderRecipeId.value = recipeId
    showNameModal.value = true
    return
  }

  await executeOrderMutation(recipeId, nickname.value.trim())
}

async function confirmNameAndOrder() {
  const clean = nickname.value.trim()
  if (!clean) {
    uni.showToast({ title: '请填写你的昵称', icon: 'none' })
    return
  }
  kitchenStore.saveDinerName(clean)
  showNameModal.value = false
  if (pendingOrderRecipeId.value) {
    const rid = pendingOrderRecipeId.value
    pendingOrderRecipeId.value = ''
    await executeOrderMutation(rid, clean)
  }
}

async function executeOrderMutation(recipeId: string, dinerName: string) {
  if (!targetEvent.value) return
  const res = await kitchenStore.mutateSharedEventOrder({
    eventId: targetEvent.value.id,
    inviteToken: inviteToken.value || authStore.inviteToken,
    op: 'orderOrSecond',
    recipeId,
    orderedBy: dinerName,
  })
  if (!res.ok) {
    uni.showToast({ title: res.message || '操作失败', icon: 'none' })
  }
}

function toggleNoteEditor(recipeId: string, ordered: OrderedDish) {
  if (!isEventOpen.value) return
  if (editingNoteRecipeId.value === recipeId) {
    editingNoteRecipeId.value = ''
    return
  }
  editingNoteRecipeId.value = recipeId
  noteDraft.value = ordered.note || ''
}

function appendNoteChip(chip: string) {
  const cur = noteDraft.value.trim()
  if (!cur) {
    noteDraft.value = chip
    return
  }
  const parts = cur.split(/[，,、\s]+/).filter(Boolean)
  if (parts.includes(chip)) {
    noteDraft.value = parts.filter(p => p !== chip).join('，')
  } else {
    noteDraft.value = `${cur}，${chip}`
  }
}

async function saveDishNote(recipeId: string) {
  if (!targetEvent.value) return
  const res = await kitchenStore.mutateSharedEventOrder({
    eventId: targetEvent.value.id,
    inviteToken: inviteToken.value || authStore.inviteToken,
    op: 'updateNote',
    recipeId,
    note: noteDraft.value,
  })
  if (res.ok) {
    editingNoteRecipeId.value = ''
    uni.showToast({ title: '已保存备注', icon: 'success' })
  } else {
    uni.showToast({ title: res.message || '保存失败', icon: 'none' })
  }
}

async function submitMyTaboo(text: string) {
  const cleanReason = text.trim()
  if (!cleanReason || !targetEvent.value) return
  const who = nickname.value.trim() || '好友'
  if (nickname.value.trim()) {
    kitchenStore.saveDinerName(who)
  }
  const fullRule = cleanReason.includes('：') || cleanReason.includes(':')
    ? cleanReason
    : `${who}：${cleanReason}`

  const res = await kitchenStore.mutateSharedEventOrder({
    eventId: targetEvent.value.id,
    inviteToken: inviteToken.value || authStore.inviteToken,
    op: 'addTaboo',
    orderedBy: who,
    tabooRule: fullRule,
  })
  if (res.ok) {
    customTabooText.value = ''
    uni.showToast({ title: `已登记「${fullRule}」`, icon: 'success' })
  }
}

async function copyInviteUrlForFriends() {
  if (!targetEvent.value) return
  const url = kitchenStore.buildH5InviteUrl(targetEvent.value.id)
  const ok = await deviceAdapter.copyText(
    `🍽️ 快来点菜：【${targetEvent.value.title}】（${targetEvent.value.mealDate} ${targetEvent.value.mealSlot}）\n${url}`,
  )
  if (ok) {
    uni.showToast({ title: '链接已复制', icon: 'success' })
  }
}

function openDishPreview(recipe: Recipe) {
  previewRecipe.value = recipe
}

function backToOwnerWorkspace() {
  uni.switchTab({ url: '/pages/events/index' })
}

async function submitOwnerLogin() {
  if (!ownerCodeInput.value.trim()) return
  const res = await authStore.claimOwnerDevice(ownerCodeInput.value)
  if (res.ok) {
    ownerCodeInput.value = ''
    showOwnerLoginModal.value = false
    showTrayDrawer.value = false
    await kitchenStore.refreshEventsAndTaboos()
    uni.showToast({ title: '已切回主理人', icon: 'success' })
    setTimeout(() => {
      uni.switchTab({ url: '/pages/events/index' })
    }, 300)
  } else {
    uni.showToast({ title: res.message || '口令错误', icon: 'none' })
  }
}
</script>

<template>
  <view v-if="loading" class="p-10 text-center text-sm text-muted">
    正在加载菜单...
  </view>

  <view v-else-if="inviteError || !targetEvent" class="p-6 flex flex-col gap-4">
    <view class="bg-white rounded-2xl p-8 text-center shadow-sm border border-gray-100">
      <view class="text-lg font-bold text-ink mb-3">暂无开放点菜饭局</view>
      <view class="text-sm text-muted leading-relaxed">
        {{ inviteError || '请通过主理人在微信群分享的最新点菜卡片进入。' }}
      </view>
      <view
        v-if="authStore.isOwner"
        class="mt-5 bg-brand text-white py-3 rounded-2xl text-base font-bold flex items-center justify-center gap-2"
        @click="backToOwnerWorkspace"
      >
        <AppIcon name="arrow-left" :size="18" color="#ffffff" />
        <text>返回厨房</text>
      </view>
    </view>
  </view>

  <!-- 纯粹受邀群点菜页（宽松大字 + 图标按钮，无底部 TabBar） -->
  <view v-else class="invite-layout">
    <view class="top-banner bg-white px-4 py-3 shrink-0 flex flex-col gap-2.5">
      <view class="flex items-center justify-between gap-2">
        <view class="flex items-center gap-2 min-w-0">
          <view
            v-if="authStore.isOwner"
            class="icon-btn icon-btn--sm icon-btn--muted"
            @click="backToOwnerWorkspace"
          >
            <AppIcon name="arrow-left" :size="17" color="#262322" />
          </view>
          <text class="text-lg font-bold text-ink truncate">{{ targetEvent.title }}</text>
        </view>
        <AppIcon
          :name="isEventOpen ? 'unlock' : 'lock'"
          :size="18"
          :color="isEventOpen ? '#059669' : '#d97706'"
        />
      </view>

      <view class="flex items-center justify-between gap-2 text-sm">
        <text class="text-muted truncate">
          {{ targetEvent.mealDate }} · {{ targetEvent.mealSlot }}{{ targetEvent.headcount ? ` · ${targetEvent.headcount}人` : '' }}
        </text>

        <view class="flex items-center gap-2 shrink-0">
          <view class="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-2.5 h-9">
            <AppIcon name="user" :size="15" color="#e06d3b" />
            <input
              v-model="nickname"
              placeholder="填昵称"
              class="w-20 text-sm font-bold text-brand"
              maxlength="12"
              @blur="onBlurNickname"
            />
          </view>
          <view
            class="px-3 h-9 rounded-xl font-semibold flex items-center gap-1"
            :class="showTabooBar ? 'bg-amber-100 text-amber-800' : 'bg-brandLight text-brand'"
            @click="showTabooBar = !showTabooBar"
          >
            <AppIcon
              name="alert"
              :size="15"
              :color="showTabooBar ? '#92400e' : '#e06d3b'"
            />
            <text>忌口</text>
          </view>
        </view>
      </view>

      <!-- 忌口登记面板 -->
      <view
        v-if="showTabooBar"
        class="p-3 bg-amber-50 border border-amber-200 rounded-2xl flex flex-col gap-2.5"
      >
        <view class="flex items-center gap-1.5 flex-wrap">
          <text
            v-for="chip in QUICK_TABOO_CHIPS"
            :key="chip"
            class="px-3 py-1 rounded-full text-sm bg-white text-ink border border-amber-200"
            @click="submitMyTaboo(chip)"
          >
            + {{ chip }}
          </text>
        </view>
        <view class="flex items-center gap-2">
          <input
            v-model="customTabooText"
            placeholder="其他忌口"
            class="flex-1 min-w-0 bg-white rounded-xl px-3 text-sm border border-amber-200 h-10"
            @confirm="submitMyTaboo(customTabooText)"
          />
          <view
            class="icon-btn icon-btn--brand"
            @click="submitMyTaboo(customTabooText)"
          >
            <AppIcon name="check" :size="18" color="#ffffff" :stroke-width="2.4" />
          </view>
        </view>
        <view v-if="authStore.tabooGroups.length > 0" class="text-sm text-amber-800 leading-relaxed">
          {{
            authStore.tabooGroups
              .map(g => `${g.person}：${g.items.map(i => i.label).join('、')}`)
              .join('；')
          }}
        </view>
      </view>

      <!-- 搜索栏 -->
      <view class="flex items-center gap-2 bg-gray-50 rounded-2xl px-3.5 border border-gray-200 h-10">
        <AppIcon name="search" :size="17" color="#7a736e" />
        <input
          v-model="keyword"
          placeholder="搜菜名、食材（点菜名看配料）"
          class="flex-1 text-sm text-ink"
        />
        <view v-if="keyword" class="p-1" @click="keyword = ''">
          <AppIcon name="close" :size="15" color="#7a736e" />
        </view>
      </view>
    </view>

    <!-- 主体双栏点菜墙 -->
    <view class="flex-1 flex min-h-0 overflow-hidden">
      <scroll-view scroll-y class="sidebar-col shrink-0">
        <view
          v-for="tag in ['全部', '招牌', ...recipeStore.allIngredientTags]"
          :key="tag"
          class="sidebar-tag truncate"
          :class="{ 'is-active': selectedTag === tag }"
          @click="selectedTag = tag"
        >
          {{ tag }}
        </view>
      </scroll-view>

      <scroll-view scroll-y class="flex-1 min-w-0 h-full">
        <view class="invite-dish-body p-3.5 pb-24">
          <view
            v-if="filteredMenu.length === 0"
            class="bg-white rounded-2xl p-8 text-center text-sm text-muted"
          >
            暂无菜品
          </view>

          <view v-else class="invite-dish-grid">
            <view
              v-for="entry in filteredMenu"
              :key="entry.recipe.id"
              class="bg-white rounded-2xl px-3.5 py-3.5 shadow-sm border"
              :class="entry.ordered ? 'border-brand' : 'border-gray-100'"
            >
            <view class="flex items-center gap-3">
              <image
                v-if="entry.recipe.coverImage"
                :src="entry.recipe.coverImage"
                mode="aspectFill"
                class="w-14 h-14 rounded-xl shrink-0"
                @click="openDishPreview(entry.recipe)"
              />

              <view class="flex-1 min-w-0" @click="openDishPreview(entry.recipe)">
                <view class="flex items-center gap-1.5 min-w-0">
                  <text class="text-base font-bold text-ink truncate">
                    {{ entry.recipe.title }}
                  </text>
                  <AppIcon
                    v-if="entry.recipe.isSignature"
                    name="star-fill"
                    :size="15"
                    color="#e06d3b"
                  />
                </view>

                <view class="flex flex-wrap items-center gap-1.5 mt-1.5">
                  <text
                    v-for="t in entry.recipe.tags"
                    :key="t"
                    class="text-sm bg-gray-100 text-muted px-2 py-0.5 rounded-lg"
                  >
                    {{ t }}
                  </text>
                  <text
                    v-if="entry.conflicts.length > 0"
                    class="text-xs bg-amber-50 text-amber-700 px-2 py-0.5 rounded-lg"
                  >
                    ⚠️ {{ entry.conflicts.map(c => c.person).join('/') }}
                  </text>
                </view>
              </view>

              <!-- 右侧纯图标点菜/附议圆钮 -->
              <view
                v-if="isEventOpen"
                class="order-btn"
                :class="{
                  'is-mine': isOrderedByMe(entry.ordered),
                  'is-others': entry.ordered && !isOrderedByMe(entry.ordered),
                }"
                @click.stop="handleTapOrder(entry.recipe.id)"
              >
                <AppIcon
                  :name="isOrderedByMe(entry.ordered) ? 'check' : 'plus'"
                  :size="20"
                  :color="isOrderedByMe(entry.ordered) ? '#ffffff' : '#e06d3b'"
                  :stroke-width="2.4"
                />
              </view>
            </view>

            <!-- 已点菜品署名与写备注图标 -->
            <view
              v-if="entry.ordered"
              class="mt-2.5 pt-2.5 border-t border-gray-100 flex items-center justify-between gap-2 text-sm"
            >
              <view class="text-ink truncate">
                <text class="text-brand font-semibold">{{ entry.ordered.orderedBy }}</text>
                <text v-if="entry.ordered.note" class="text-muted">
                  · {{ entry.ordered.note }}
                </text>
              </view>
              <view
                v-if="isEventOpen"
                class="icon-btn icon-btn--sm icon-btn--soft"
                @click.stop="toggleNoteEditor(entry.recipe.id, entry.ordered)"
              >
                <AppIcon
                  :name="editingNoteRecipeId === entry.recipe.id ? 'close' : 'edit'"
                  :size="16"
                  color="#e06d3b"
                />
              </view>
            </view>

            <!-- 单菜口味备注输入框 -->
            <view
              v-if="entry.ordered && editingNoteRecipeId === entry.recipe.id && isEventOpen"
              class="mt-2.5 pt-2.5 border-t border-gray-100 flex flex-col gap-2"
              @click.stop
            >
              <view class="flex items-center gap-1.5 flex-wrap">
                <text
                  v-for="chip in QUICK_NOTE_CHIPS"
                  :key="chip"
                  class="px-3 py-1 rounded-full text-sm bg-gray-100 text-ink"
                  @click="appendNoteChip(chip)"
                >
                  {{ chip }}
                </text>
              </view>
              <view class="flex items-center gap-2">
                <input
                  v-model="noteDraft"
                  placeholder="口味备注"
                  class="flex-1 min-w-0 bg-gray-50 rounded-xl px-3 text-sm border border-gray-200 h-10"
                  @confirm="saveDishNote(entry.recipe.id)"
                />
                <view
                  class="icon-btn icon-btn--brand"
                  @click="saveDishNote(entry.recipe.id)"
                >
                  <AppIcon name="check" :size="18" color="#ffffff" :stroke-width="2.4" />
                </view>
              </view>
            </view>
            </view>
          </view>
        </view>
      </scroll-view>
    </view>

    <!-- 底部桌单悬浮栏 -->
    <view class="bottom-tray responsive-fixed-bar fixed bottom-0 left-0 right-0 bg-white px-4 py-3 border-t border-gray-200 flex items-center gap-3 z-20">
      <view
        class="flex-1 bg-brandLight text-brand px-4 h-11 rounded-2xl flex items-center justify-between text-base font-bold"
        @click="showTrayDrawer = !showTrayDrawer"
      >
        <view class="flex items-center gap-2">
          <AppIcon name="pot" :size="20" color="#e06d3b" />
          <text>已点 {{ orderedDetailList.length }}</text>
        </view>
        <AppIcon
          :name="showTrayDrawer ? 'chevron-down' : 'chevron-up'"
          :size="20"
          color="#e06d3b"
        />
      </view>

      <!-- #ifdef MP-WEIXIN -->
      <button open-type="share" class="share-icon-btn bg-brand">
        <AppIcon name="share" :size="20" color="#ffffff" />
      </button>
      <!-- #endif -->
      <!-- #ifndef MP-WEIXIN -->
      <view
        class="icon-btn icon-btn--lg icon-btn--brand"
        @click="copyInviteUrlForFriends"
      >
        <AppIcon name="copy" :size="20" color="#ffffff" />
      </view>
      <!-- #endif -->
    </view>

    <!-- 页内菜品配料预览弹窗 -->
    <view
      v-if="previewRecipe"
      class="modal-mask fixed inset-0 flex flex-col justify-end"
      @click="previewRecipe = null"
    >
      <view
        class="preview-sheet bg-surface rounded-t-2xl flex flex-col overflow-hidden"
        @click.stop
      >
        <view class="bg-white px-4 py-3.5 border-b border-gray-100 flex items-center justify-between">
          <view class="flex items-center gap-2 min-w-0">
            <text class="text-lg font-bold text-ink truncate">{{ previewRecipe.title }}</text>
            <AppIcon
              v-if="previewRecipe.isSignature"
              name="star-fill"
              :size="16"
              color="#e06d3b"
            />
          </view>
          <view class="icon-btn icon-btn--sm icon-btn--muted" @click="previewRecipe = null">
            <AppIcon name="close" :size="18" color="#7a736e" />
          </view>
        </view>

        <scroll-view scroll-y class="flex-1 min-h-0">
          <view class="p-4 flex flex-col gap-3.5">
            <image
              v-if="previewRecipe.coverImage"
              :src="previewRecipe.coverImage"
              mode="aspectFill"
              class="w-full h-44 rounded-2xl"
            />
            <view
              v-if="previewRecipe.note"
              class="bg-brandLight text-brand px-4 py-3 rounded-2xl text-sm leading-relaxed"
            >
              {{ previewRecipe.note }}
            </view>
            <view class="bg-white rounded-2xl p-4 border border-gray-100 flex flex-col gap-2.5">
              <view
                v-for="(batch, bIdx) in previewRecipe.ingredientBowls"
                :key="batch.id"
                class="flex items-start gap-2.5 text-sm"
              >
                <text class="bg-gray-100 text-ink px-2.5 py-1 rounded-lg font-semibold shrink-0">
                  {{ batch.name || `配料 ${bIdx + 1}` }}
                </text>
                <text class="text-muted leading-relaxed pt-0.5">
                  {{ batch.items.join('、') }}
                </text>
              </view>
            </view>
          </view>
        </scroll-view>

        <view v-if="isEventOpen" class="bg-white p-4 border-t border-gray-100">
          <view
            class="py-3 rounded-2xl text-base font-bold flex items-center justify-center gap-2"
            :class="
              isOrderedByMe(orderedMap.get(previewRecipe.id))
                ? 'bg-emerald-600 text-white'
                : 'bg-brand text-white'
            "
            @click="handleTapOrder(previewRecipe.id); previewRecipe = null"
          >
            <AppIcon
              :name="isOrderedByMe(orderedMap.get(previewRecipe.id)) ? 'check' : 'plus'"
              :size="20"
              color="#ffffff"
              :stroke-width="2.4"
            />
            <text>{{ isOrderedByMe(orderedMap.get(previewRecipe.id)) ? '已点' : '想吃' }}</text>
          </view>
        </view>
      </view>
    </view>

    <!-- 已点桌单抽屉 -->
    <view
      v-if="showTrayDrawer"
      class="modal-mask fixed inset-0 flex flex-col justify-end"
      @click="showTrayDrawer = false"
    >
      <view
        class="tray-sheet bg-surface rounded-t-2xl flex flex-col overflow-hidden"
        @click.stop
      >
        <view class="bg-white px-4 py-3.5 border-b border-gray-100 flex items-center justify-between">
          <text class="text-base font-bold text-ink">
            {{ targetEvent.title }}（{{ orderedDetailList.length }}）
          </text>
          <view class="icon-btn icon-btn--sm icon-btn--muted" @click="showTrayDrawer = false">
            <AppIcon name="close" :size="18" color="#7a736e" />
          </view>
        </view>
        <scroll-view scroll-y class="flex-1 min-h-0">
          <view class="p-4 pb-16 flex flex-col gap-2.5">
            <view
              v-if="orderedDetailList.length === 0"
              class="bg-white rounded-2xl p-8 text-center text-sm text-muted"
            >
              还没有人点菜，快抢第一个翻牌吧
            </view>
            <view
              v-for="(item, idx) in orderedDetailList"
              :key="item.recipeId"
              class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100"
            >
              <view class="flex items-center justify-between gap-2">
                <text class="text-base font-bold text-ink truncate">
                  {{ idx + 1 }}. {{ item.recipe?.title || item.recipeId }}
                </text>
                <view
                  v-if="isEventOpen"
                  class="icon-btn icon-btn--sm icon-btn--soft"
                  @click="showTrayDrawer = false; toggleNoteEditor(item.recipeId, item)"
                >
                  <AppIcon name="edit" :size="16" color="#e06d3b" />
                </view>
              </view>
              <view class="text-sm text-muted mt-1">
                {{ item.orderedBy }}{{ item.note ? ` · ${item.note}` : '' }}
              </view>
              <view
                v-for="c in item.conflicts"
                :key="c.ruleText"
                class="text-sm text-amber-700 mt-1"
              >
                ⚠️ {{ c.person }}({{ c.reason }})：{{ c.matchedItems.join('、') }}
              </view>
            </view>

            <view
              v-if="!authStore.isOwner"
              class="pt-4 flex justify-center opacity-40"
              @click="showOwnerLoginModal = true"
            >
              <AppIcon name="key" :size="16" color="#7a736e" />
            </view>
          </view>
        </scroll-view>
      </view>
    </view>

    <!-- 首次点菜填写昵称弹窗 -->
    <view
      v-if="showNameModal"
      class="modal-mask fixed inset-0 flex items-center justify-center px-6"
      @click="showNameModal = false"
    >
      <view class="bg-white rounded-2xl p-5 w-full max-w-xs shadow-lg" @click.stop>
        <view class="text-base font-bold text-ink mb-3">填写你的称呼</view>
        <input
          v-model="nickname"
          focus
          placeholder="输入昵称"
          class="bg-gray-50 rounded-xl px-3.5 text-base border border-gray-200 mb-4 h-11"
          maxlength="12"
          @confirm="confirmNameAndOrder"
        />
        <view class="flex gap-2.5">
          <view
            class="flex-1 bg-gray-100 py-2.5 rounded-xl flex items-center justify-center"
            @click="showNameModal = false"
          >
            <AppIcon name="close" :size="20" color="#7a736e" />
          </view>
          <view
            class="flex-2 bg-brand py-2.5 rounded-xl flex items-center justify-center px-4"
            @click="confirmNameAndOrder"
          >
            <AppIcon name="check" :size="20" color="#ffffff" :stroke-width="2.4" />
          </view>
        </view>
      </view>
    </view>

    <!-- 主理人口令弹窗 -->
    <view
      v-if="showOwnerLoginModal"
      class="modal-mask fixed inset-0 flex items-center justify-center px-6"
      @click="showOwnerLoginModal = false"
    >
      <view class="bg-white rounded-2xl p-5 w-full max-w-xs shadow-lg" @click.stop>
        <view class="text-base font-bold text-ink mb-3">主理人口令</view>
        <input
          v-model="ownerCodeInput"
          password
          placeholder="输入口令"
          class="bg-gray-50 rounded-xl px-3.5 text-base border border-gray-200 mb-4 h-11"
          @confirm="submitOwnerLogin"
        />
        <view class="flex gap-2.5">
          <view
            class="flex-1 bg-gray-100 py-2.5 rounded-xl flex items-center justify-center"
            @click="showOwnerLoginModal = false"
          >
            <AppIcon name="close" :size="20" color="#7a736e" />
          </view>
          <view
            class="flex-2 bg-brand py-2.5 rounded-xl flex items-center justify-center px-4"
            @click="submitOwnerLogin"
          >
            <AppIcon name="check" :size="20" color="#ffffff" :stroke-width="2.4" />
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.invite-layout {
  height: calc(100vh - var(--window-top, 0px));
  /* #ifdef H5 */
  height: calc(100dvh - var(--window-top, 0px));
  /* #endif */
  width: 100%;
  max-width: 1120px;
  margin-left: auto;
  margin-right: auto;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background-color: #f7f4ef;
}

.invite-dish-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}

@media (min-width: 768px) {
  .invite-dish-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/* #ifdef H5 */
.invite-dish-body {
  container: invite-dishes / inline-size;
}

@container invite-dishes (inline-size > 34rem) {
  .invite-dish-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
/* #endif */

.top-banner {
  border-bottom: 1px solid #ece7df;
}

.sidebar-col {
  width: 108px;
  height: 100%;
  background-color: #f1ede6;
  border-right: 1px solid #e6e0d6;
}

@media (max-width: 359px) {
  .sidebar-col {
    width: 92px;
  }
}

@media (min-width: 768px) {
  .sidebar-col {
    width: 152px;
  }
}

.sidebar-tag {
  padding: 13px 10px;
  font-size: 14px;
  color: #57514c;
  border-bottom: 1px solid rgba(0, 0, 0, 0.04);
}

.sidebar-tag.is-active {
  background-color: #ffffff;
  color: #e06d3b;
  font-weight: 700;
}

.order-btn {
  width: 38px;
  height: 38px;
  border-radius: 9999px;
  border: 1.8px solid #e06d3b;
  background-color: #fff3ec;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-sizing: border-box;
}

.order-btn.is-mine {
  background-color: #059669;
  border-color: #059669;
}

.order-btn.is-others {
  background-color: #fff3ec;
  border-color: #e06d3b;
}

.bottom-tray {
  padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px));
}

.share-icon-btn {
  width: 46px;
  height: 46px;
  margin: 0;
  padding: 0;
  border-radius: 14px;
  border: none;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.share-icon-btn::after {
  border: none;
}

.modal-mask {
  z-index: 1010;
  background-color: rgba(0, 0, 0, 0.45);
}

.tray-sheet {
  height: 66vh;
  /* #ifdef H5 */
  height: 66dvh;
  /* #endif */
  width: 100%;
  max-width: 760px;
  margin-left: auto;
  margin-right: auto;
}

.preview-sheet {
  max-height: 76vh;
  /* #ifdef H5 */
  max-height: 76dvh;
  /* #endif */
  width: 100%;
  max-width: 680px;
  margin-left: auto;
  margin-right: auto;
}
</style>
