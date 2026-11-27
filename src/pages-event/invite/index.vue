<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { onLoad, onShareAppMessage, onShow } from '@dcloudio/uni-app'
import { deviceAdapter } from '@/adapters/device'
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
  await authStore.initAuth()
  inviteEventId.value = typeof query?.eventId === 'string' ? query.eventId : ''
  inviteToken.value =
    typeof query?.token === 'string' && query.token
      ? query.token
      : authStore.inviteToken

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

function getOrderButtonState(ordered?: OrderedDish): {
  label: string
  styleClass: string
} {
  if (!ordered) {
    return { label: '+ 想吃', styleClass: 'bg-brand text-white' }
  }
  const myName = nickname.value.trim()
  const orderers = ordered.orderedBy
    .split('、')
    .map(s => s.trim())
    .filter(Boolean)

  if (!myName) {
    return {
      label: '+ 附议',
      styleClass: 'bg-brandLight text-brand border border-brand',
    }
  }
  if (orderers.length === 1 && orderers[0] === myName) {
    return {
      label: '✓ 已点',
      styleClass: 'bg-emerald-600 text-white',
    }
  }
  if (orderers.includes(myName)) {
    return {
      label: '✓ 已附议',
      styleClass: 'bg-emerald-600 text-white',
    }
  }
  return {
    label: '+ 我也想吃',
    styleClass: 'bg-brandLight text-brand border border-brand',
  }
}

async function handleTapOrder(recipeId: string) {
  if (!targetEvent.value) return
  if (!isEventOpen.value) {
    uni.showToast({ title: '主理人已截单锁定菜单啦', icon: 'none' })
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
    uni.showToast({ title: '请先输入你的称呼，方便主理人备菜', icon: 'none' })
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
    uni.showToast({ title: '口味备注已保存', icon: 'success' })
  } else {
    uni.showToast({ title: res.message || '保存失败', icon: 'none' })
  }
}

async function submitMyTaboo(text: string) {
  const cleanReason = text.trim()
  if (!cleanReason || !targetEvent.value) return
  const who = nickname.value.trim() || '群友'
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
    uni.showToast({ title: `已登记忌口「${fullRule}」`, icon: 'success' })
  }
}

async function copyInviteUrlForFriends() {
  if (!targetEvent.value) return
  const url = kitchenStore.buildH5InviteUrl(targetEvent.value.id)
  const ok = await deviceAdapter.copyText(
    `🍽️ 快来点菜：【${targetEvent.value.title}】（${targetEvent.value.mealDate} ${targetEvent.value.mealSlot}）\n点击进入选菜并填写忌口：\n${url}`,
  )
  if (ok) {
    uni.showToast({ title: '点菜链接已复制，可继续发群里', icon: 'success' })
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
    uni.showToast({ title: '已登录为主理人', icon: 'success' })
    setTimeout(() => {
      uni.switchTab({ url: '/pages/events/index' })
    }, 300)
  } else {
    uni.showToast({ title: res.message || '口令错误', icon: 'none' })
  }
}
</script>

<template>
  <!-- 加载态 -->
  <view v-if="loading" class="p-8 text-center text-xs text-muted">
    正在加载聚餐菜单...
  </view>

  <!-- 口令失效或未收到有效邀约兜底态 -->
  <view v-else-if="inviteError || !targetEvent" class="p-5 flex flex-col gap-3">
    <view class="bg-white rounded-2xl p-6 text-center shadow-sm border border-gray-100">
      <view class="text-base font-bold text-ink mb-2">聚餐点菜邀约暂不可用</view>
      <view class="text-xs text-muted leading-relaxed">
        {{ inviteError || '当前暂无开放中的点菜饭局，请通过主理人在微信群分享的最新卡片进入。' }}
      </view>
      <view
        v-if="authStore.isOwner"
        class="mt-4 bg-brand text-white text-center py-2.5 rounded-xl text-xs font-bold"
        @click="backToOwnerWorkspace"
      >
        返回主理人厨房
      </view>
    </view>
  </view>

  <!-- 纯粹的受邀群点菜页（无底部导航栏、不暴露冰箱库存与厨房管理） -->
  <view v-else class="invite-layout">
    <!-- 顶部紧凑饭局横幅 + 点菜署名 + 填写忌口 -->
    <view class="top-banner bg-white px-3 py-2 shrink-0 flex flex-col gap-1.5">
      <view class="flex items-center justify-between gap-2">
        <view class="flex items-center gap-1.5 min-w-0">
          <text
            v-if="authStore.isOwner"
            class="text-xs bg-gray-100 text-ink px-2 py-0.5 rounded font-semibold shrink-0"
            @click="backToOwnerWorkspace"
          >
            ← 返回管理
          </text>
          <text class="text-xs bg-brandLight text-brand px-1.5 py-0.2 rounded font-bold shrink-0">
            聚餐点菜
          </text>
          <text class="text-sm font-bold text-ink truncate">{{ targetEvent.title }}</text>
        </view>
        <text
          class="text-xs px-2 py-0.2 rounded-full font-semibold shrink-0"
          :class="
            isEventOpen
              ? 'bg-emerald-100 text-emerald-700'
              : 'bg-amber-100 text-amber-700'
          "
        >
          {{ isEventOpen ? '开放点菜' : '已截单' }}
        </text>
      </view>

      <view class="flex items-center justify-between gap-2 text-xs">
        <text class="text-muted truncate">
          📅 {{ targetEvent.mealDate }} · {{ targetEvent.mealSlot }}{{ targetEvent.headcount ? ` · 约${targetEvent.headcount}人` : '' }}
        </text>

        <view class="flex items-center gap-1.5 shrink-0">
          <view class="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-lg px-2 py-0.5">
            <text class="text-muted">我是</text>
            <input
              v-model="nickname"
              placeholder="填昵称(如阿杰)"
              class="w-20 text-xs font-bold text-brand"
              maxlength="12"
              @blur="onBlurNickname"
            />
          </view>
          <text
            class="px-2 py-0.5 rounded-lg font-semibold"
            :class="showTabooBar ? 'bg-amber-100 text-amber-800' : 'bg-brandLight text-brand'"
            @click="showTabooBar = !showTabooBar"
          >
            {{ showTabooBar ? '收起忌口' : '+ 填忌口' }}
          </text>
        </view>
      </view>

      <!-- 可展开的忌口登记面板 -->
      <view
        v-if="showTabooBar"
        class="p-2 bg-amber-50 border border-amber-200 rounded-xl flex flex-col gap-1.5"
      >
        <view class="flex items-center gap-1 flex-wrap">
          <text class="text-xs text-amber-800 font-semibold">快捷选忌口：</text>
          <text
            v-for="chip in QUICK_TABOO_CHIPS"
            :key="chip"
            class="px-2 py-0.5 rounded-full text-xs bg-white text-ink border border-amber-200"
            @click="submitMyTaboo(chip)"
          >
            + {{ chip }}
          </text>
        </view>
        <view class="flex items-center gap-1.5">
          <input
            v-model="customTabooText"
            placeholder="或其他忌口（如：花生过敏、不吃折耳根）"
            class="flex-1 min-w-0 bg-white rounded-lg px-2 py-1 text-xs border border-amber-200"
            @confirm="submitMyTaboo(customTabooText)"
          />
          <text
            class="bg-brand text-white px-2.5 py-1 rounded-lg text-xs font-semibold shrink-0"
            @click="submitMyTaboo(customTabooText)"
          >
            提交忌口
          </text>
        </view>
        <view v-if="authStore.friendTaboos.length > 0" class="text-xs text-amber-800">
          本局忌口备忘：{{ authStore.friendTaboos.join('；') }}
        </view>
      </view>

      <!-- 搜索栏 -->
      <input
        v-model="keyword"
        placeholder="搜菜名、想吃的食材（点菜名可看具体用料）"
        class="bg-gray-50 rounded-lg px-2.5 py-1 text-xs border border-gray-200"
      />
    </view>

    <!-- 主体双栏点菜墙：左侧食材分类 + 右侧菜单列表 -->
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
        <view class="p-2 pb-20 flex flex-col gap-1.5">
          <view
            v-if="filteredMenu.length === 0"
            class="bg-white rounded-xl p-6 text-center text-xs text-muted"
          >
            该分类下暂无菜品
          </view>

          <view
            v-for="entry in filteredMenu"
            :key="entry.recipe.id"
            class="bg-white rounded-xl px-2.5 py-2 shadow-sm border"
            :class="entry.ordered ? 'border-brand' : 'border-gray-100'"
          >
            <view class="flex items-center gap-2">
              <image
                v-if="entry.recipe.coverImage"
                :src="entry.recipe.coverImage"
                mode="aspectFill"
                class="w-12 h-12 rounded-lg shrink-0"
                @click="openDishPreview(entry.recipe)"
              />

              <view class="flex-1 min-w-0" @click="openDishPreview(entry.recipe)">
                <view class="flex items-center gap-1.5 min-w-0">
                  <text class="text-sm font-bold text-ink truncate">
                    {{ entry.recipe.title }}
                  </text>
                  <text
                    v-if="entry.recipe.isSignature"
                    class="text-xs bg-brandLight text-brand px-1.5 py-0.2 rounded shrink-0"
                  >
                    招牌
                  </text>
                </view>

                <view class="flex flex-wrap items-center gap-1 mt-1">
                  <text
                    v-for="t in entry.recipe.tags"
                    :key="t"
                    class="text-xs bg-gray-100 text-muted px-1.5 py-0.2 rounded"
                  >
                    {{ t }}
                  </text>
                  <text
                    v-if="entry.conflicts.length > 0"
                    class="text-xs bg-amber-50 text-amber-700 px-1.5 py-0.2 rounded"
                  >
                    ⚠️ {{ entry.conflicts.map(c => c.person).join('/') }}忌口
                  </text>
                </view>
              </view>

              <!-- 右侧点菜 / 附议按钮 -->
              <text
                v-if="isEventOpen"
                class="px-2.5 py-1 rounded-lg text-xs font-bold shrink-0"
                :class="getOrderButtonState(entry.ordered).styleClass"
                @click.stop="handleTapOrder(entry.recipe.id)"
              >
                {{ getOrderButtonState(entry.ordered).label }}
              </text>
            </view>

            <!-- 已点菜品：展示点单人署名与填写口味备注入口 -->
            <view
              v-if="entry.ordered"
              class="mt-1.5 pt-1.5 border-t border-gray-100 flex items-center justify-between gap-2 text-xs"
            >
              <view class="text-ink truncate">
                <text class="text-brand font-semibold">{{ entry.ordered.orderedBy }}</text>
                <text class="text-muted"> 想吃</text>
                <text v-if="entry.ordered.note" class="text-muted">
                  （{{ entry.ordered.note }}）
                </text>
              </view>
              <text
                v-if="isEventOpen"
                class="text-brand font-semibold shrink-0"
                @click.stop="toggleNoteEditor(entry.recipe.id, entry.ordered)"
              >
                {{ editingNoteRecipeId === entry.recipe.id ? '收起' : '写备注 ✎' }}
              </text>
            </view>

            <!-- 单菜口味备注输入框 -->
            <view
              v-if="entry.ordered && editingNoteRecipeId === entry.recipe.id && isEventOpen"
              class="mt-2 pt-2 border-t border-gray-100 flex flex-col gap-1.5"
              @click.stop
            >
              <view class="flex items-center gap-1 flex-wrap">
                <text
                  v-for="chip in QUICK_NOTE_CHIPS"
                  :key="chip"
                  class="px-2 py-0.5 rounded-full text-xs bg-gray-100 text-ink"
                  @click="appendNoteChip(chip)"
                >
                  {{ chip }}
                </text>
              </view>
              <view class="flex items-center gap-1.5">
                <input
                  v-model="noteDraft"
                  placeholder="填写口味备注（如：少辣、多留点汤汁）"
                  class="flex-1 min-w-0 bg-gray-50 rounded-lg px-2.5 py-1 text-xs border border-gray-200"
                  @confirm="saveDishNote(entry.recipe.id)"
                />
                <text
                  class="bg-brand text-white px-3 py-1 rounded-lg text-xs font-semibold shrink-0"
                  @click="saveDishNote(entry.recipe.id)"
                >
                  保存备注
                </text>
              </view>
            </view>
          </view>
        </view>
      </scroll-view>
    </view>

    <!-- 底部桌单汇总悬浮栏（无任何后台入口按钮） -->
    <view class="bottom-tray fixed bottom-0 left-0 right-0 bg-white px-3 py-2 border-t border-gray-200 flex items-center gap-2 z-20">
      <view
        class="flex-1 bg-brandLight text-brand px-3 py-2 rounded-xl flex items-center justify-between text-xs font-bold"
        @click="showTrayDrawer = !showTrayDrawer"
      >
        <text>🍽️ 本局已点 {{ orderedDetailList.length }} 道菜</text>
        <text>{{ showTrayDrawer ? '收起桌单 ▼' : '查看桌单 / 写备注 ▲' }}</text>
      </view>

      <!-- #ifdef MP-WEIXIN -->
      <button open-type="share" class="share-btn bg-brand text-white">
        转发群友
      </button>
      <!-- #endif -->
      <!-- #ifndef MP-WEIXIN -->
      <text
        class="bg-brand text-white px-3 py-2 rounded-xl text-xs font-bold shrink-0"
        @click="copyInviteUrlForFriends"
      >
        复制链接
      </text>
      <!-- #endif -->
    </view>

    <!-- 页内菜品用料预览弹窗（群友点菜名仅看这道菜的配料与成品图，不跳出点菜页） -->
    <view
      v-if="previewRecipe"
      class="modal-mask fixed inset-0 flex flex-col justify-end"
      @click="previewRecipe = null"
    >
      <view
        class="preview-sheet bg-bg rounded-t-2xl flex flex-col overflow-hidden"
        @click.stop
      >
        <view class="bg-white px-3.5 py-2.5 border-b border-gray-100 flex items-center justify-between">
          <view class="flex items-center gap-1.5 min-w-0">
            <text class="text-sm font-bold text-ink truncate">{{ previewRecipe.title }}</text>
            <text
              v-if="previewRecipe.isSignature"
              class="text-xs bg-brandLight text-brand px-1.5 py-0.2 rounded shrink-0"
            >
              招牌
            </text>
          </view>
          <text class="text-xs text-muted px-1" @click="previewRecipe = null">关闭 ✕</text>
        </view>

        <scroll-view scroll-y class="flex-1 min-h-0">
          <view class="p-3.5 flex flex-col gap-2.5">
            <image
              v-if="previewRecipe.coverImage"
              :src="previewRecipe.coverImage"
              mode="aspectFill"
              class="w-full h-36 rounded-xl"
            />
            <view
              v-if="previewRecipe.note"
              class="bg-brandLight text-brand px-3 py-2 rounded-xl text-xs leading-snug"
            >
              风味特色：{{ previewRecipe.note }}
            </view>
            <view class="bg-white rounded-xl p-3 border border-gray-100 flex flex-col gap-2">
              <text class="text-xs font-bold text-muted">主要食材配料</text>
              <view
                v-for="(batch, bIdx) in previewRecipe.ingredientBowls"
                :key="batch.id"
                class="flex items-start gap-2 text-xs"
              >
                <text class="bg-gray-100 text-ink px-2 py-0.5 rounded font-semibold shrink-0">
                  {{ batch.name || `配料 ${bIdx + 1}` }}
                </text>
                <text class="text-muted leading-relaxed">
                  {{ batch.items.join('、') }}
                </text>
              </view>
            </view>
          </view>
        </scroll-view>

        <view v-if="isEventOpen" class="bg-white p-3 border-t border-gray-100">
          <view
            class="py-2.5 rounded-xl text-center text-xs font-bold"
            :class="getOrderButtonState(orderedMap.get(previewRecipe.id)).styleClass"
            @click="handleTapOrder(previewRecipe.id); previewRecipe = null"
          >
            {{ getOrderButtonState(orderedMap.get(previewRecipe.id)).label }}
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
        class="tray-sheet bg-bg rounded-t-2xl flex flex-col overflow-hidden"
        @click.stop
      >
        <view class="bg-white px-3.5 py-2.5 border-b border-gray-100 flex items-center justify-between">
          <text class="text-sm font-bold text-ink">
            {{ targetEvent.title }} · 已点桌单（{{ orderedDetailList.length }}道）
          </text>
          <text class="text-xs text-brand font-bold" @click="showTrayDrawer = false">
            继续选菜 ✕
          </text>
        </view>
        <scroll-view scroll-y class="flex-1 min-h-0">
          <view class="p-3 pb-16 flex flex-col gap-2">
            <view
              v-if="orderedDetailList.length === 0"
              class="bg-white rounded-xl p-6 text-center text-xs text-muted"
            >
              大家还没开始点菜，快抢第一个翻牌吧！
            </view>
            <view
              v-for="(item, idx) in orderedDetailList"
              :key="item.recipeId"
              class="bg-white rounded-xl p-3 shadow-sm border border-gray-100"
            >
              <view class="flex items-center justify-between gap-2">
                <text class="text-sm font-bold text-ink truncate">
                  {{ idx + 1 }}. {{ item.recipe?.title || item.recipeId }}
                </text>
                <text
                  v-if="isEventOpen"
                  class="text-xs text-brand font-semibold shrink-0"
                  @click="showTrayDrawer = false; toggleNoteEditor(item.recipeId, item)"
                >
                  备注 ✎
                </text>
              </view>
              <view class="text-xs text-muted mt-0.5">
                想吃：{{ item.orderedBy }}{{ item.note ? `（${item.note}）` : '' }}
              </view>
              <view
                v-for="c in item.conflicts"
                :key="c.ruleText"
                class="text-xs text-amber-700 mt-0.5"
              >
                ⚠️ {{ c.person }}({{ c.reason }})：含 {{ c.matchedItems.join('、') }}
              </view>
            </view>

            <!-- 底部极低调的主理人本人切换入口（仅供主理人自己手机点了群链接后切回后台用） -->
            <view
              v-if="!authStore.isOwner"
              class="pt-4 text-center text-xs text-muted opacity-60"
              @click="showOwnerLoginModal = true"
            >
              厨房主理人登录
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
      <view class="bg-white rounded-2xl p-4 w-full max-w-xs shadow-lg" @click.stop>
        <view class="text-sm font-bold text-ink mb-1">怎么称呼你？</view>
        <view class="text-xs text-muted mb-3">
          填个昵称，主理人就能看到是谁点的菜和忌口啦（仅需填一次）
        </view>
        <input
          v-model="nickname"
          focus
          placeholder="如：阿杰、小林"
          class="bg-gray-50 rounded-xl px-3 py-2 text-sm border border-gray-200 mb-3"
          maxlength="12"
          @confirm="confirmNameAndOrder"
        />
        <view class="flex gap-2">
          <text
            class="flex-1 bg-gray-100 text-muted text-center py-2 rounded-xl text-xs font-semibold"
            @click="showNameModal = false"
          >
            取消
          </text>
          <text
            class="flex-1 bg-brand text-white text-center py-2 rounded-xl text-xs font-bold"
            @click="confirmNameAndOrder"
          >
            确定并点菜
          </text>
        </view>
      </view>
    </view>

    <!-- 主理人登录弹窗 -->
    <view
      v-if="showOwnerLoginModal"
      class="modal-mask fixed inset-0 flex items-center justify-center px-6"
      @click="showOwnerLoginModal = false"
    >
      <view class="bg-white rounded-2xl p-4 w-full max-w-xs shadow-lg" @click.stop>
        <view class="text-sm font-bold text-ink mb-1">厨房主理人登录</view>
        <view class="text-xs text-muted mb-3">请输入你的专属主理人登录口令：</view>
        <input
          v-model="ownerCodeInput"
          password
          placeholder="输入主理人登录口令"
          class="bg-gray-50 rounded-xl px-3 py-2 text-sm border border-gray-200 mb-3"
          @confirm="submitOwnerLogin"
        />
        <view class="flex gap-2">
          <text
            class="flex-1 bg-gray-100 text-muted text-center py-2 rounded-xl text-xs font-semibold"
            @click="showOwnerLoginModal = false"
          >
            取消
          </text>
          <text
            class="flex-1 bg-brand text-white text-center py-2 rounded-xl text-xs font-bold"
            @click="submitOwnerLogin"
          >
            登录
          </text>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.invite-layout {
  height: calc(100vh - var(--window-top, 0px));
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background-color: #faf8f5;
}

.top-banner {
  border-bottom: 1px solid #ede9e4;
}

.sidebar-col {
  width: 88px;
  height: 100%;
  background-color: #f3efe9;
  border-right: 1px solid #e9e4dc;
}

.sidebar-tag {
  padding: 10px 8px;
  font-size: 12px;
  color: #59534e;
  border-bottom: 1px solid rgba(0, 0, 0, 0.03);
}

.sidebar-tag.is-active {
  background-color: #ffffff;
  color: #e06d3b;
  font-weight: 700;
}

.bottom-tray {
  padding-bottom: calc(8px + env(safe-area-inset-bottom, 0px));
}

.share-btn {
  margin: 0;
  padding: 8px 12px;
  font-size: 12px;
  line-height: 1.2;
  font-weight: 700;
  border-radius: 12px;
  border: none;
}

.share-btn::after {
  border: none;
}

.modal-mask {
  z-index: 1010;
  background-color: rgba(0, 0, 0, 0.45);
}

.tray-sheet {
  height: 62vh;
}

.preview-sheet {
  max-height: 74vh;
}
</style>
