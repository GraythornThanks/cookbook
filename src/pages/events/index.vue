<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { onLoad, onShareAppMessage, onShow } from '@dcloudio/uni-app'
import { deviceAdapter } from '@/adapters/device'
import AppIcon from '@/components/AppIcon.vue'
import GlobalTimerBar from '@/components/GlobalTimerBar.vue'
import { useDragSort } from '@/composables/useDragSort'
import { normalizeIngredient } from '@/core/dict/ingredients'
import { detectRecipeTabooConflicts, parseTabooRule } from '@/core/taboo'
import { useAuthStore } from '@/stores/auth'
import { useKitchenStore } from '@/stores/kitchen'
import { matchesSelectedTags, useRecipeStore } from '@/stores/recipe'
import { useTimerStore } from '@/stores/timer'
import type { MealSlot, OrderedDish } from '@/types/domain'

const authStore = useAuthStore()
const kitchenStore = useKitchenStore()
const recipeStore = useRecipeStore()
const timerStore = useTimerStore()

const MEAL_SLOTS: MealSlot[] = ['早餐', '午餐', '晚餐', '宵夜']
const QUICK_NOTE_PRESETS = ['少辣', '微辣', '免香菜', '免葱蒜', '多汤汁', '双倍肉'] as const

const eventFilterTab = ref<'ongoing' | 'archived'>('ongoing')
const showCreatePanel = ref(false)
const showEditMetaPanel = ref(false)
const showTabooPanel = ref(false)
const showMenuDrawer = ref(false)
const showShareModal = ref(false)

const newTabooPerson = ref('')
const newTabooReason = ref('')

const createDraft = reactive({
  title: '',
  mealDate: new Date().toISOString().slice(0, 10),
  mealSlot: '晚餐' as MealSlot,
  headcount: '' as number | '',
})

const editMetaDraft = reactive({
  title: '',
  mealDate: '',
  mealSlot: '晚餐' as MealSlot,
  headcount: '' as number | '',
})

const editingDishId = ref('')
const dishEditDraft = reactive({
  orderedBy: '',
  note: '',
})

const drawerKeyword = ref('')
const drawerTag = ref('全部')
const drawerOrderer = ref('')

onLoad(async (query) => {
  await Promise.all([
    kitchenStore.ensureInitialized(),
    recipeStore.ensureLoaded(),
    timerStore.initTimers(),
  ])

  if (query?.invite === '1' && authStore.role === 'guest') {
    await authStore.switchRole('friend')
  }
  if (query?.eventId && typeof query.eventId === 'string') {
    await kitchenStore.selectEvent(query.eventId)
    if (kitchenStore.activeEvent?.status === 'done') {
      eventFilterTab.value = 'archived'
    }
  }
  drawerOrderer.value = kitchenStore.dinerNickname || (authStore.isOwner ? '主理人' : '我')
})

onShow(async () => {
  await authStore.initAuth()
  if (authStore.enforceFriendOrderingOnly()) return
  if (!authStore.canUseWorkspace) return
  await Promise.all([
    kitchenStore.ensureInitialized(),
    recipeStore.ensureLoaded(),
    timerStore.initTimers(),
  ])
  kitchenStore.syncOrderTabBadge()
  if (!drawerOrderer.value) {
    drawerOrderer.value = kitchenStore.dinerNickname || (authStore.isOwner ? '主理人' : '我')
  }
})

onShareAppMessage(() => {
  const cur = kitchenStore.activeEvent
  return {
    title: cur
      ? `🍽️ 快来点菜：${cur.title}（${cur.mealDate} ${cur.mealSlot}）`
      : '来看看我的私房菜单点菜吧',
    path: kitchenStore.buildInvitePagePath(cur?.id),
  }
})

const displayedEvents = computed(() =>
  eventFilterTab.value === 'archived'
    ? kitchenStore.archivedEvents
    : kitchenStore.ongoingEvents,
)

const evt = computed(() => kitchenStore.activeEvent)

const canEditDishes = computed(
  () => Boolean(evt.value && evt.value.status === 'open' && authStore.canOrder),
)

const quickOrdererNames = computed(() => {
  const names = new Set<string>([authStore.isOwner ? '主理人' : '我'])
  for (const raw of authStore.friendTaboos) {
    const parsed = parseTabooRule(raw)
    if (parsed && parsed.person !== '好友') names.add(parsed.person)
  }
  for (const d of evt.value?.orderedDishes || []) {
    if (d.orderedBy) names.add(d.orderedBy)
  }
  return Array.from(names).slice(0, 6)
})

const orderedCards = computed(() => {
  if (!evt.value) return []
  return evt.value.orderedDishes.map((dish) => {
    const recipe = recipeStore.getById(dish.recipeId)
    const conflicts = recipe
      ? detectRecipeTabooConflicts(recipe, authStore.friendTaboos)
      : []
    return {
      ...dish,
      portions: dish.portions && dish.portions > 0 ? dish.portions : 1,
      recipe,
      conflicts,
    }
  })
})

const dishSort = useDragSort({
  selector: '.dish-drag-item',
  gap: 10,
  defaultHeight: 84,
  getList: () => orderedCards.value,
  onSwap: (fromIdx, toIdx) => {
    kitchenStore.swapOrderedDish(fromIdx, toIdx)
  },
  onDrop: async () => {
    await kitchenStore.persistOrderedDishes()
  },
})

const drawerRecipes = computed(() => {
  const base = recipeStore.browseableRecipes

  const kw = drawerKeyword.value.trim().toLowerCase()
  const normKw = kw ? normalizeIngredient(kw).standardName.toLowerCase() : ''

  return base
    .filter((r) => {
      if (drawerTag.value === '招牌' && !r.isSignature) return false
      if (
        drawerTag.value !== '全部'
        && drawerTag.value !== '招牌'
        && !matchesSelectedTags(r.tags, [drawerTag.value])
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
      ordered: evt.value?.orderedDishes.find(d => d.recipeId === recipe.id),
      conflicts: detectRecipeTabooConflicts(recipe, authStore.friendTaboos),
    }))
})

async function switchFilterTab(tab: 'ongoing' | 'archived') {
  eventFilterTab.value = tab
  const list = tab === 'archived' ? kitchenStore.archivedEvents : kitchenStore.ongoingEvents
  if (list.length > 0 && !list.some(e => e.id === kitchenStore.activeEventId)) {
    await kitchenStore.selectEvent(list[0].id)
  }
}

function inferDefaultMealSlot(): MealSlot {
  const hour = new Date().getHours()
  if (hour < 10) return '早餐'
  if (hour < 14) return '午餐'
  if (hour < 21) return '晚餐'
  return '宵夜'
}

function openCreatePanel() {
  showEditMetaPanel.value = false
  createDraft.title = ''
  createDraft.mealDate = new Date().toISOString().slice(0, 10)
  createDraft.mealSlot = inferDefaultMealSlot()
  createDraft.headcount = ''
  showCreatePanel.value = !showCreatePanel.value
}

function onCreateDateChange(e: { detail: { value: string } }) {
  createDraft.mealDate = e.detail.value
}

async function submitCreateEvent() {
  const head = Number(createDraft.headcount) > 0 ? Number(createDraft.headcount) : undefined
  const created = await kitchenStore.createEvent({
    eventType: head && head > 2 ? 'gathering' : 'daily',
    title: createDraft.title || `${createDraft.mealDate.slice(5)} ${createDraft.mealSlot}`,
    mealDate: createDraft.mealDate,
    mealSlot: createDraft.mealSlot,
    headcount: head,
  })
  eventFilterTab.value = 'ongoing'
  showCreatePanel.value = false
  uni.showToast({ title: `已创建「${created.title}」`, icon: 'success' })
}

function toggleEditMeta() {
  if (!evt.value) return
  showCreatePanel.value = false
  if (!showEditMetaPanel.value) {
    editMetaDraft.title = evt.value.title
    editMetaDraft.mealDate = evt.value.mealDate
    editMetaDraft.mealSlot =
      evt.value.mealSlot === '家宴聚餐' ? '晚餐' : evt.value.mealSlot
    editMetaDraft.headcount = evt.value.headcount ?? ''
  }
  showEditMetaPanel.value = !showEditMetaPanel.value
}

function onEditDateChange(e: { detail: { value: string } }) {
  editMetaDraft.mealDate = e.detail.value
}

async function saveEventMeta() {
  if (!evt.value) return
  await kitchenStore.updateEventMeta(evt.value.id, {
    title: editMetaDraft.title,
    mealDate: editMetaDraft.mealDate,
    mealSlot: editMetaDraft.mealSlot,
    headcount:
      Number(editMetaDraft.headcount) > 0 ? Number(editMetaDraft.headcount) : undefined,
  })
  showEditMetaPanel.value = false
  uni.showToast({ title: '已更新', icon: 'success' })
}

async function toggleLockStatus() {
  if (!evt.value) return
  const next = evt.value.status === 'locked' ? 'open' : 'locked'
  await kitchenStore.setEventStatus(evt.value.id, next)
  editingDishId.value = ''
  uni.showToast({
    title: next === 'locked' ? '已截单锁定' : '已重新开放',
    icon: 'none',
  })
}

async function archiveCurrentEvent() {
  if (!evt.value) return
  await kitchenStore.setEventStatus(evt.value.id, 'done')
  editingDishId.value = ''
  if (kitchenStore.ongoingEvents.length > 0) {
    await kitchenStore.selectEvent(kitchenStore.ongoingEvents[0].id)
    eventFilterTab.value = 'ongoing'
  } else {
    eventFilterTab.value = 'archived'
  }
  uni.showToast({ title: '已归档', icon: 'success' })
}

async function reopenArchivedEvent() {
  if (!evt.value) return
  await kitchenStore.setEventStatus(evt.value.id, 'open')
  eventFilterTab.value = 'ongoing'
  uni.showToast({ title: '已恢复', icon: 'none' })
}

async function cloneCurrentEvent() {
  if (!evt.value) return
  const cloned = await kitchenStore.cloneEventAsNew(evt.value.id)
  if (cloned) {
    eventFilterTab.value = 'ongoing'
    uni.showToast({ title: '已复刻新局', icon: 'success' })
  }
}

function confirmDeleteCurrentEvent() {
  if (!evt.value) return
  const target = evt.value
  uni.showModal({
    title: '删除饭局',
    content: `确定删除「${target.title}」吗？`,
    confirmColor: '#ef4444',
    success: async (res) => {
      if (res.confirm) {
        showEditMetaPanel.value = false
        await kitchenStore.deleteEvent(target.id)
        if (eventFilterTab.value === 'archived' && kitchenStore.archivedEvents.length === 0) {
          eventFilterTab.value = 'ongoing'
        }
        uni.showToast({ title: '已删除', icon: 'none' })
      }
    },
  })
}

async function handleAddTaboo() {
  if (!newTabooReason.value.trim()) {
    uni.showToast({ title: '请填写具体忌口', icon: 'none' })
    return
  }
  const person = newTabooPerson.value.trim() || '好友'
  const added = await authStore.addPersonTaboos(person, newTabooReason.value)
  if (added > 0) {
    newTabooReason.value = ''
  } else {
    uni.showToast({ title: '该忌口已存在', icon: 'none' })
  }
}

function toggleDishInlineEdit(item: OrderedDish) {
  if (!canEditDishes.value) return
  if (editingDishId.value === item.recipeId) {
    editingDishId.value = ''
    return
  }
  editingDishId.value = item.recipeId
  dishEditDraft.orderedBy = item.orderedBy
  dishEditDraft.note = item.note || ''
}

function toggleQuickNotePreset(preset: string) {
  const current = dishEditDraft.note.trim()
  if (!current) {
    dishEditDraft.note = preset
    return
  }
  const parts = current.split(/[，,、\s]+/).filter(Boolean)
  if (parts.includes(preset)) {
    dishEditDraft.note = parts.filter(p => p !== preset).join('，')
  } else {
    dishEditDraft.note = `${current}，${preset}`
  }
}

async function saveDishInlineEdit(recipeId: string) {
  kitchenStore.dinerNickname = dishEditDraft.orderedBy.trim() || kitchenStore.dinerNickname
  await kitchenStore.updateDishOrderInfo(recipeId, {
    orderedBy: dishEditDraft.orderedBy,
    note: dishEditDraft.note,
  })
  editingDishId.value = ''
}

function openMenuDrawer() {
  if (!evt.value) return
  if (evt.value.status !== 'open') {
    uni.showToast({ title: '请先解锁菜单', icon: 'none' })
    return
  }
  drawerOrderer.value = kitchenStore.dinerNickname || (authStore.isOwner ? '主理人' : '我')
  showMenuDrawer.value = true
}

async function toggleDishFromDrawer(recipeId: string) {
  const cleanOrderer = drawerOrderer.value.trim() || (authStore.isOwner ? '主理人' : '我')
  kitchenStore.dinerNickname = cleanOrderer
  await kitchenStore.toggleDishInActiveEvent(recipeId, cleanOrderer)
}

async function copyShareMenu() {
  const text = kitchenStore.buildEventShareText()
  if (!text) return
  const ok = await deviceAdapter.copyText(text)
  if (ok) {
    uni.showToast({ title: '已复制菜单', icon: 'success' })
  }
}

async function copyInviteMessage() {
  if (!evt.value) return
  const headPart = evt.value.headcount ? `（约 ${evt.value.headcount} 人）` : ''
  const existingNames = orderedCards.value
    .map(c => c.recipe?.title)
    .filter(Boolean)
    .join('、')
  const inviteUrl = kitchenStore.buildH5InviteUrl(evt.value.id)
  const msg = [
    `🍽️ 邀你点菜：【${evt.value.title}】`,
    `📅 ${evt.value.mealDate} · ${evt.value.mealSlot}${headPart}`,
    existingNames ? `目前已点：${existingNames}` : '私房菜单已备好，等你翻牌！',
    `👇 点击链接进入点菜与登记忌口：`,
    inviteUrl,
  ].join('\n')
  const ok = await deviceAdapter.copyText(msg)
  if (ok) {
    showShareModal.value = false
    uni.showToast({ title: '已复制邀约链接', icon: 'success' })
  }
}

function previewFriendInvitePage() {
  if (!evt.value) return
  showShareModal.value = false
  uni.navigateTo({ url: kitchenStore.buildInvitePagePath(evt.value.id) })
}

async function handleRefreshOrders() {
  await kitchenStore.refreshEventsAndTaboos()
  uni.showToast({ title: '已同步最新点单', icon: 'none' })
}

async function handleResetToken() {
  await authStore.rotateInviteToken()
  uni.showToast({ title: '已重置邀约口令', icon: 'none' })
}

async function generateShopping() {
  if (!evt.value || orderedCards.value.length === 0) return
  await kitchenStore.rebuildShoppingFromEvent(evt.value.id)
  uni.showToast({ title: '已汇总至清单', icon: 'success' })
  setTimeout(() => {
    uni.switchTab({ url: '/pages/kitchen/index' })
  }, 350)
}

function goBrowseToOrder() {
  uni.switchTab({ url: '/pages/recipes/index' })
}

function goRecipeDetail(recipeId: string) {
  uni.navigateTo({ url: `/pages-recipe/detail/index?id=${recipeId}` })
}
</script>

<template>
  <view v-if="!authStore.canUseWorkspace" class="p-6" />

  <view v-else class="page-wrap px-4 py-4 flex flex-col gap-3.5">
    <GlobalTimerBar />

    <!-- 顶部多饭局切换栏：进行中 / 历史 + 纯图标新建 -->
    <view class="bg-white rounded-2xl p-3.5 shadow-sm border border-gray-100 flex flex-col gap-3">
      <view class="flex items-center justify-between gap-2">
        <view class="flex items-center gap-1 bg-gray-100 rounded-xl p-1 shrink-0">
          <text
            class="px-3.5 py-1 rounded-lg text-sm font-semibold"
            :class="eventFilterTab === 'ongoing' ? 'bg-white text-brand shadow-sm' : 'text-muted'"
            @click="switchFilterTab('ongoing')"
          >
            进行中({{ kitchenStore.ongoingEvents.length }})
          </text>
          <text
            class="px-3.5 py-1 rounded-lg text-sm font-semibold"
            :class="eventFilterTab === 'archived' ? 'bg-white text-brand shadow-sm' : 'text-muted'"
            @click="switchFilterTab('archived')"
          >
            历史({{ kitchenStore.archivedEvents.length }})
          </text>
        </view>

        <view
          v-if="authStore.canOrder"
          class="icon-btn"
          :class="showCreatePanel ? 'icon-btn--muted' : 'icon-btn--brand shadow-sm'"
          @click="openCreatePanel"
        >
          <AppIcon
            :name="showCreatePanel ? 'close' : 'plus'"
            :size="22"
            :color="showCreatePanel ? '#262322' : '#ffffff'"
            :stroke-width="2.4"
          />
        </view>
      </view>

      <!-- 横向饭局切换胶囊 -->
      <scroll-view v-if="displayedEvents.length > 0" scroll-x class="whitespace-nowrap">
        <view class="inline-flex items-center gap-2 py-0.5">
          <view
            v-for="item in displayedEvents"
            :key="item.id"
            class="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-sm font-medium border"
            :class="
              evt?.id === item.id
                ? 'bg-brandLight text-brand border-brand font-bold'
                : 'bg-gray-50 text-ink border-gray-200'
            "
            @click="kitchenStore.selectEvent(item.id)"
          >
            <text>{{ item.title }} ({{ item.orderedDishes.length }})</text>
          </view>
        </view>
      </scroll-view>
      <view
        v-else-if="!showCreatePanel"
        class="text-sm text-muted text-center py-4 flex flex-col items-center gap-3"
      >
        <text>{{ eventFilterTab === 'archived' ? '暂无已归档饭局' : '暂无进行中的饭局，点右上角 + 创建一场吧' }}</text>
      </view>

      <!-- 内联新建饭局面板（去除聚餐/备餐重复分类，仅保留标题 + 人数 + 日期 + 早/午/晚/宵夜） -->
      <view v-if="showCreatePanel" class="pt-3 border-t border-gray-100 flex flex-col gap-3">
        <view class="flex items-center gap-2">
          <input
            v-model="createDraft.title"
            placeholder="标题（选填，如：周六小聚）"
            class="flex-1 min-w-0 bg-gray-50 rounded-xl px-3.5 text-base border border-gray-200 h-11"
          />
          <input
            v-model.number="createDraft.headcount"
            type="number"
            placeholder="人数"
            class="w-20 bg-gray-50 rounded-xl px-2 text-base text-center border border-gray-200 shrink-0 h-11"
          />
        </view>

        <view class="flex items-center justify-between gap-2 flex-wrap">
          <picker mode="date" :value="createDraft.mealDate" @change="onCreateDateChange">
            <view class="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-sm text-ink font-medium flex items-center gap-1.5">
              <AppIcon name="calendar" :size="16" color="#e06d3b" />
              <text>{{ createDraft.mealDate }}</text>
            </view>
          </picker>

          <view class="flex items-center gap-1.5">
            <text
              v-for="slot in MEAL_SLOTS"
              :key="slot"
              class="px-2.5 py-1 rounded-full text-sm font-medium"
              :class="
                createDraft.mealSlot === slot
                  ? 'bg-brand text-white'
                  : 'bg-gray-100 text-muted'
              "
              @click="createDraft.mealSlot = slot"
            >
              {{ slot }}
            </text>
          </view>
        </view>

        <view
          class="bg-brand text-white py-3 rounded-2xl text-base font-bold flex items-center justify-center gap-2"
          @click="submitCreateEvent"
        >
          <AppIcon name="check" :size="20" color="#ffffff" :stroke-width="2.4" />
          <text>创建饭局</text>
        </view>
      </view>
    </view>

    <!-- 当前饭局主信息与纯图标操作卡 -->
    <view v-if="evt" class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col gap-3">
      <view class="flex items-start justify-between gap-2">
        <view class="flex items-center flex-wrap gap-2 min-w-0">
          <text class="text-lg font-bold text-ink">{{ evt.title }}</text>
          <text
            class="text-xs px-2.5 py-0.5 rounded-full font-semibold shrink-0"
            :class="
              evt.status === 'open'
                ? 'bg-emerald-100 text-emerald-700'
                : evt.status === 'locked'
                  ? 'bg-amber-100 text-amber-700'
                  : 'bg-gray-200 text-muted'
            "
          >
            {{ evt.status === 'open' ? '开放' : evt.status === 'locked' ? '截单' : '归档' }}
          </text>
        </view>

        <!-- 纯图标状态与编辑工具组 -->
        <view v-if="authStore.canOrder" class="flex items-center gap-1.5 shrink-0">
          <template v-if="evt.status !== 'done'">
            <view
              class="icon-btn icon-btn--sm icon-btn--muted"
              @click="toggleEditMeta"
            >
              <AppIcon :name="showEditMetaPanel ? 'close' : 'edit'" :size="17" color="#262322" />
            </view>
            <view
              v-if="authStore.canUseWorkspace"
              class="icon-btn icon-btn--sm"
              :class="evt.status === 'locked' ? 'icon-btn--success' : 'icon-btn--warn'"
              @click="toggleLockStatus"
            >
              <AppIcon
                :name="evt.status === 'locked' ? 'unlock' : 'lock'"
                :size="17"
                :color="evt.status === 'locked' ? '#047857' : '#b45309'"
              />
            </view>
            <view
              v-if="authStore.canUseWorkspace"
              class="icon-btn icon-btn--sm icon-btn--muted"
              @click="archiveCurrentEvent"
            >
              <AppIcon name="archive" :size="17" color="#7a736e" />
            </view>
          </template>
          <template v-else-if="authStore.canUseWorkspace">
            <view
              class="icon-btn icon-btn--sm icon-btn--soft"
              @click="cloneCurrentEvent"
            >
              <AppIcon name="duplicate" :size="17" color="#e06d3b" />
            </view>
            <view
              class="icon-btn icon-btn--sm icon-btn--muted"
              @click="reopenArchivedEvent"
            >
              <AppIcon name="restore" :size="17" color="#262322" />
            </view>
          </template>
        </view>
      </view>

      <!-- 内联编辑当前饭局面板 -->
      <view v-if="showEditMetaPanel" class="p-3.5 bg-gray-50 rounded-2xl border border-gray-200 flex flex-col gap-2.5">
        <view class="flex items-center gap-2">
          <input
            v-model="editMetaDraft.title"
            placeholder="饭局名称"
            class="flex-1 min-w-0 bg-white rounded-xl px-3 text-base border border-gray-200 h-10"
          />
          <input
            v-model.number="editMetaDraft.headcount"
            type="number"
            placeholder="人数"
            class="w-20 bg-white rounded-xl px-2 text-base text-center border border-gray-200 shrink-0 h-10"
          />
        </view>
        <view class="flex items-center justify-between gap-2 flex-wrap">
          <picker mode="date" :value="editMetaDraft.mealDate" @change="onEditDateChange">
            <view class="bg-white border border-gray-200 rounded-xl px-3 py-1 text-sm text-ink flex items-center gap-1.5">
              <AppIcon name="calendar" :size="15" color="#e06d3b" />
              <text>{{ editMetaDraft.mealDate }}</text>
            </view>
          </picker>
          <view class="flex items-center gap-1.5">
            <text
              v-for="slot in MEAL_SLOTS"
              :key="slot"
              class="px-2.5 py-1 rounded-full text-sm"
              :class="
                editMetaDraft.mealSlot === slot
                  ? 'bg-brand text-white font-semibold'
                  : 'bg-white text-muted border border-gray-200'
              "
              @click="editMetaDraft.mealSlot = slot"
            >
              {{ slot }}
            </text>
          </view>
        </view>
        <view class="flex items-center justify-between pt-1">
          <view
            v-if="authStore.canUseWorkspace"
            class="icon-btn icon-btn--sm icon-btn--danger"
            @click="confirmDeleteCurrentEvent"
          >
            <AppIcon name="trash" :size="17" color="#ef4444" />
          </view>
          <view class="flex items-center gap-2 ml-auto">
            <view
              class="icon-btn icon-btn--sm icon-btn--ghost"
              @click="showEditMetaPanel = false"
            >
              <AppIcon name="close" :size="17" color="#7a736e" />
            </view>
            <view
              class="icon-btn icon-btn--sm icon-btn--brand"
              @click="saveEventMeta"
            >
              <AppIcon name="check" :size="18" color="#ffffff" :stroke-width="2.4" />
            </view>
          </view>
        </view>
      </view>

      <!-- 第 2 行：日期餐次 + 复制/微信分享图标 -->
      <view class="flex items-center justify-between gap-2 text-sm">
        <view class="flex items-center gap-1.5 text-muted">
          <AppIcon name="calendar" :size="16" color="#7a736e" />
          <text>
            {{ evt.mealDate }} · {{ evt.mealSlot }}{{ evt.headcount ? ` · ${evt.headcount}人` : '' }}
          </text>
        </view>

        <view class="flex items-center gap-2 shrink-0">
          <view class="icon-btn icon-btn--sm icon-btn--muted" @click="copyShareMenu">
            <AppIcon name="copy" :size="17" color="#262322" />
          </view>
          <view
            v-if="authStore.isOwner"
            class="icon-btn icon-btn--sm icon-btn--brand shadow-sm"
            @click="showShareModal = true"
          >
            <AppIcon name="share" :size="17" color="#ffffff" />
          </view>
        </view>
      </view>

      <!-- 第 3 行：忌口碰撞预警 / 忌口档案条 -->
      <view
        v-if="kitchenStore.activeEventTabooSummary.length > 0"
        class="bg-amber-50 border border-amber-200 rounded-2xl px-3.5 py-2.5 text-sm text-amber-800"
      >
        <view class="flex items-center justify-between gap-2 mb-1">
          <view class="flex items-center gap-1.5 font-bold">
            <AppIcon name="alert" :size="17" color="#b45309" />
            <text>{{ kitchenStore.activeEventTabooSummary.length }} 道菜命中忌口</text>
          </view>
          <view class="p-1 shrink-0" @click="showTabooPanel = !showTabooPanel">
            <AppIcon name="sliders" :size="16" color="#b45309" />
          </view>
        </view>
        <view
          v-for="row in kitchenStore.activeEventTabooSummary"
          :key="row.recipeId"
          class="leading-relaxed mt-1"
        >
          • <text class="font-semibold">{{ row.recipeTitle }}</text>：{{
            row.conflicts
              .map(c => `${c.person}(${c.reason}) 含「${c.matchedItems.join('、')}」`)
              .join('；')
          }}
        </view>
      </view>
      <view
        v-else
        class="bg-gray-50 rounded-xl px-3 py-2 text-sm flex items-center justify-between gap-2"
        @click="showTabooPanel = !showTabooPanel"
      >
        <view class="flex items-center gap-2 min-w-0 text-muted truncate">
          <AppIcon name="alert" :size="16" color="#7a736e" />
          <text class="truncate">
            {{
              authStore.tabooGroups.length > 0
                ? authStore.tabooGroups
                    .map(g => `${g.person}：${g.items.map(i => i.label).join('、')}`)
                    .join('；')
                : '暂无忌口记录'
            }}
          </text>
        </view>
        <AppIcon
          v-if="authStore.canOrder"
          :name="showTabooPanel ? 'chevron-up' : 'chevron-down'"
          :size="17"
          color="#e06d3b"
        />
      </view>

      <!-- 展开式忌口快编区（按人名归组 + 人名与忌口分离输入） -->
      <view
        v-if="showTabooPanel"
        class="p-3 bg-gray-50 rounded-2xl border border-gray-200 flex flex-col gap-2.5"
      >
        <view v-if="authStore.tabooGroups.length > 0" class="flex flex-col gap-2">
          <view
            v-for="group in authStore.tabooGroups"
            :key="group.person"
            class="bg-white rounded-xl px-3 py-2 border border-gray-200 flex items-start gap-2"
          >
            <view
              class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-sm font-bold shrink-0"
              :class="
                newTabooPerson.trim() === group.person
                  ? 'bg-brand text-white'
                  : 'bg-gray-100 text-ink'
              "
              @click="newTabooPerson = group.person"
            >
              <AppIcon
                name="user"
                :size="13"
                :color="newTabooPerson.trim() === group.person ? '#ffffff' : '#e06d3b'"
              />
              <text>{{ group.person }}</text>
            </view>
            <view class="flex flex-wrap gap-1.5 flex-1">
              <view
                v-for="it in group.items"
                :key="it.raw"
                class="inline-flex items-center gap-1 bg-amber-50 text-amber-800 border border-amber-200 rounded-full px-2.5 py-0.5 text-sm"
                @click="authStore.canOrder && authStore.removeFriendTaboo(it.raw)"
              >
                <text>{{ it.label }}</text>
                <AppIcon v-if="authStore.canOrder" name="close" :size="13" color="#92400e" />
              </view>
            </view>
          </view>
        </view>
        <view v-if="authStore.canOrder" class="flex items-center gap-2">
          <input
            v-model="newTabooPerson"
            placeholder="人名"
            class="w-24 bg-white rounded-xl px-2.5 text-sm border border-gray-200 h-10 shrink-0 font-medium"
            maxlength="10"
          />
          <input
            v-model="newTabooReason"
            placeholder="忌口(如：香菜 葱)"
            class="flex-1 min-w-0 bg-white rounded-xl px-3 text-sm border border-gray-200 h-10"
            @confirm="handleAddTaboo"
          />
          <view
            class="icon-btn icon-btn--brand"
            @click="handleAddTaboo"
          >
            <AppIcon name="plus" :size="20" color="#ffffff" :stroke-width="2.4" />
          </view>
        </view>
      </view>
    </view>

    <!-- 已点菜品列表区 -->
    <view v-if="evt" class="flex flex-col gap-3">
      <view class="flex items-center justify-between px-1">
        <view class="flex items-center gap-2">
          <text class="text-base font-bold text-ink">
            菜单（{{ orderedCards.length }}）
          </text>
          <view
            v-if="authStore.isOwner"
            class="icon-btn icon-btn--sm icon-btn--ghost"
            @click="handleRefreshOrders"
          >
            <AppIcon name="refresh" :size="15" color="#7a736e" />
          </view>
        </view>
        <view
          class="icon-btn icon-btn--sm icon-btn--soft"
          @click="goBrowseToOrder"
        >
          <AppIcon name="arrow-right" :size="17" color="#e06d3b" />
        </view>
      </view>

      <view
        v-if="orderedCards.length === 0"
        class="bg-white rounded-2xl p-8 text-center text-muted text-sm shadow-sm border border-gray-100"
      >
        还没有点菜，点下方 + 挑选拿手菜吧
      </view>

      <!-- 大字宽松菜品卡片 -->
      <view v-else class="flex flex-col gap-2.5">
        <view
          v-for="(item, idx) in orderedCards"
          :key="item.recipeId"
          class="dish-drag-item bg-white rounded-2xl px-4 py-3.5 shadow-sm border border-gray-100"
          :style="dishSort.getItemStyle(idx)"
        >
          <view class="flex items-start gap-2.5">
            <view
              v-if="canEditDishes && orderedCards.length > 1"
              class="drag-handle mt-0.5"
              @touchstart="dishSort.onTouchStart(idx, $event)"
              @touchmove.stop.prevent="dishSort.onTouchMove($event)"
              @touchend="dishSort.onTouchEnd"
              @touchcancel="dishSort.onTouchEnd"
              @mousedown.prevent="dishSort.onMouseDown(idx, $event)"
            >
              <AppIcon
                name="grip"
                :size="20"
                :color="dishSort.draggingIdx.value === idx ? '#e06d3b' : '#9ca3af'"
              />
            </view>
            <image
              v-if="item.recipe?.coverImage"
              :src="item.recipe.coverImage"
              mode="aspectFill"
              class="w-13 h-13 rounded-xl shrink-0 mt-0.5"
              @click="goRecipeDetail(item.recipeId)"
            />

            <view class="flex-1 min-w-0">
              <view class="flex items-center justify-between gap-2">
                <view
                  class="flex items-center gap-1.5 min-w-0"
                  @click="goRecipeDetail(item.recipeId)"
                >
                  <text class="text-base font-bold text-ink truncate">
                    {{ idx + 1 }}. {{ item.recipe?.title || item.recipeId }}
                  </text>
                  <AppIcon
                    v-if="item.recipe?.isSignature"
                    name="star-fill"
                    :size="15"
                    color="#e06d3b"
                  />
                </view>

                <!-- 份数加减 + 移除圆钮 -->
                <view class="flex items-center gap-1.5 shrink-0">
                  <template v-if="canEditDishes">
                    <view class="inline-flex items-center bg-gray-100 rounded-xl overflow-hidden h-8">
                      <view
                        class="w-8 h-8 flex items-center justify-center"
                        @click="kitchenStore.adjustDishPortions(item.recipeId, -1)"
                      >
                        <AppIcon name="minus" :size="14" color="#262322" />
                      </view>
                      <text
                        class="px-1.5 text-sm font-bold"
                        :class="item.portions > 1 ? 'text-brand' : 'text-ink'"
                      >
                        {{ item.portions }}
                      </text>
                      <view
                        class="w-8 h-8 flex items-center justify-center"
                        @click="kitchenStore.adjustDishPortions(item.recipeId, 1)"
                      >
                        <AppIcon name="plus" :size="14" color="#262322" />
                      </view>
                    </view>
                    <view
                      class="w-8 h-8 rounded-xl bg-gray-100 flex items-center justify-center"
                      @click="kitchenStore.removeDishFromEvent(item.recipeId)"
                    >
                      <AppIcon name="close" :size="15" color="#7a736e" />
                    </view>
                  </template>
                  <text
                    v-else
                    class="text-sm px-2.5 py-0.5 rounded-lg bg-gray-100 text-muted font-semibold"
                  >
                    ×{{ item.portions }}
                  </text>
                </view>
              </view>

              <!-- 点单人与备注 -->
              <view class="flex flex-wrap items-center gap-2 mt-2">
                <view
                  class="inline-flex items-center gap-1.5 text-sm px-2.5 py-1 rounded-lg border"
                  :class="
                    editingDishId === item.recipeId
                      ? 'bg-brandLight text-brand border-brand font-semibold'
                      : 'bg-gray-50 text-muted border-gray-100'
                  "
                  @click="toggleDishInlineEdit(item)"
                >
                  <text class="font-medium text-ink">{{ item.orderedBy }}</text>
                  <text v-if="item.note">· {{ item.note }}</text>
                  <AppIcon v-if="canEditDishes" name="edit" :size="14" color="#e06d3b" />
                </view>

                <view
                  v-for="conf in item.conflicts"
                  :key="conf.ruleText"
                  class="inline-flex items-center gap-1 text-sm bg-amber-50 text-amber-700 border border-amber-200 px-2.5 py-0.5 rounded-lg font-medium"
                >
                  <AppIcon name="alert" :size="14" color="#b45309" />
                  <text>{{ conf.person }}：{{ conf.matchedItems.join('/') }}</text>
                </view>
              </view>
            </view>
          </view>

          <!-- 内联修改点单人与备注 -->
          <view
            v-if="editingDishId === item.recipeId && canEditDishes"
            class="mt-3 pt-3 border-t border-gray-100 flex flex-col gap-2.5"
          >
            <view class="flex items-center gap-2 flex-wrap">
              <text
                v-for="name in quickOrdererNames"
                :key="name"
                class="px-3 py-1 rounded-full text-sm"
                :class="
                  dishEditDraft.orderedBy === name
                    ? 'bg-brand text-white font-semibold'
                    : 'bg-gray-100 text-ink'
                "
                @click="dishEditDraft.orderedBy = name"
              >
                {{ name }}
              </text>
              <input
                v-model="dishEditDraft.orderedBy"
                placeholder="署名"
                class="w-24 bg-gray-50 rounded-xl px-2.5 text-sm border border-gray-200 h-9"
              />
            </view>

            <view class="flex items-center gap-1.5 flex-wrap">
              <text
                v-for="preset in QUICK_NOTE_PRESETS"
                :key="preset"
                class="px-3 py-1 rounded-full text-sm bg-gray-100 text-ink"
                @click="toggleQuickNotePreset(preset)"
              >
                {{ preset }}
              </text>
            </view>

            <view class="flex items-center gap-2">
              <input
                v-model="dishEditDraft.note"
                placeholder="口味备注（如：少辣多汤）"
                class="flex-1 min-w-0 bg-gray-50 rounded-xl px-3 text-sm border border-gray-200 h-10"
                @confirm="saveDishInlineEdit(item.recipeId)"
              />
              <view
                class="icon-btn icon-btn--brand"
                @click="saveDishInlineEdit(item.recipeId)"
              >
                <AppIcon name="check" :size="18" color="#ffffff" :stroke-width="2.4" />
              </view>
            </view>
          </view>
        </view>
      </view>
    </view>

    <!-- 底部悬浮主操作栏 -->
    <view
      v-if="evt && (canEditDishes || orderedCards.length > 0 || (evt.status === 'done' && authStore.canUseWorkspace))"
      class="bottom-action-bar fixed left-0 right-0 bg-white px-4 py-3 flex gap-3 border-t border-gray-100 z-20"
    >
      <view
        v-if="canEditDishes"
        class="flex-1 bg-brandLight text-brand py-3 rounded-2xl font-bold text-base flex items-center justify-center gap-2"
        @click="openMenuDrawer"
      >
        <AppIcon name="plus" :size="20" color="#e06d3b" :stroke-width="2.4" />
        <text>点菜</text>
      </view>
      <view
        v-else-if="evt.status === 'done' && authStore.canUseWorkspace"
        class="flex-1 bg-brandLight text-brand py-3 rounded-2xl font-bold text-base flex items-center justify-center gap-2"
        @click="cloneCurrentEvent"
      >
        <AppIcon name="duplicate" :size="20" color="#e06d3b" />
        <text>复刻</text>
      </view>
      <view
        v-if="orderedCards.length > 0"
        class="flex-2 bg-brand text-white py-3 rounded-2xl font-bold text-base shadow px-4 flex items-center justify-center gap-2"
        @click="generateShopping"
      >
        <AppIcon name="cart" :size="20" color="#ffffff" />
        <text>生成清单（{{ orderedCards.length }}）</text>
      </view>
    </view>

    <!-- 分享饭局邀约弹窗 -->
    <view
      v-if="showShareModal && evt"
      class="drawer-mask fixed inset-0 flex items-center justify-center px-5"
      @click="showShareModal = false"
    >
      <view class="bg-white rounded-2xl p-5 w-full max-w-sm shadow-lg flex flex-col gap-4" @click.stop>
        <view class="flex items-center justify-between">
          <text class="text-lg font-bold text-ink">{{ evt.title }}</text>
          <view class="icon-btn icon-btn--sm icon-btn--muted" @click="showShareModal = false">
            <AppIcon name="close" :size="18" color="#7a736e" />
          </view>
        </view>

        <view class="bg-gray-50 rounded-2xl p-3.5 border border-gray-100 text-sm text-muted leading-relaxed">
          {{ evt.mealDate }} · {{ evt.mealSlot }}{{ evt.headcount ? ` · 约${evt.headcount}人` : '' }} · 已点 {{ orderedCards.length }} 道
        </view>

        <view class="flex flex-col gap-2.5">
          <!-- #ifdef MP-WEIXIN -->
          <button
            open-type="share"
            class="share-card-btn bg-brand text-white"
            @click="showShareModal = false"
          >
            转发微信群点菜卡片
          </button>
          <view
            class="bg-brandLight text-brand py-3 rounded-2xl text-base font-bold flex items-center justify-center gap-2"
            @click="copyInviteMessage"
          >
            <AppIcon name="copy" :size="19" color="#e06d3b" />
            <text>复制群邀约</text>
          </view>
          <!-- #endif -->

          <!-- #ifndef MP-WEIXIN -->
          <view
            class="bg-brand text-white py-3 rounded-2xl text-base font-bold shadow-sm flex items-center justify-center gap-2"
            @click="copyInviteMessage"
          >
            <AppIcon name="copy" :size="19" color="#ffffff" />
            <text>复制点菜链接</text>
          </view>
          <!-- #endif -->

          <view
            class="bg-gray-100 text-ink py-2.5 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2"
            @click="previewFriendInvitePage"
          >
            <AppIcon name="eye" :size="18" color="#262322" />
            <text>预览受邀点菜页</text>
          </view>
        </view>

        <view
          v-if="authStore.isOwner"
          class="flex items-center justify-between pt-3 border-t border-gray-100 text-sm text-muted"
        >
          <text class="truncate mr-2 font-mono">{{ authStore.inviteToken }}</text>
          <view class="icon-btn icon-btn--sm icon-btn--danger" @click="handleResetToken">
            <AppIcon name="refresh" :size="16" color="#ef4444" />
          </view>
        </view>
      </view>
    </view>

    <!-- 页内快捷点菜抽屉 -->
    <view
      v-if="showMenuDrawer"
      class="drawer-mask fixed inset-0 flex flex-col justify-end"
      @click="showMenuDrawer = false"
    >
      <view
        class="drawer-sheet bg-surface rounded-t-2xl flex flex-col overflow-hidden"
        @click.stop
      >
        <view class="bg-white px-4 py-3 border-b border-gray-100 flex items-center justify-between gap-2 shrink-0">
          <view class="flex items-center gap-2.5 min-w-0">
            <text class="text-base font-bold text-ink shrink-0">
              点菜（{{ orderedCards.length }}）
            </text>
            <view class="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1">
              <AppIcon name="user" :size="15" color="#7a736e" />
              <input
                v-model="drawerOrderer"
                placeholder="署名"
                class="w-16 text-sm text-ink font-semibold"
              />
            </view>
          </view>
          <view
            class="icon-btn icon-btn--brand"
            @click="showMenuDrawer = false"
          >
            <AppIcon name="check" :size="20" color="#ffffff" :stroke-width="2.4" />
          </view>
        </view>

        <view class="bg-white px-4 py-2.5 border-b border-gray-100 flex flex-col gap-2 shrink-0">
          <view class="flex items-center gap-2 bg-gray-50 rounded-xl px-3 border border-gray-200 h-10">
            <AppIcon name="search" :size="17" color="#7a736e" />
            <input
              v-model="drawerKeyword"
              placeholder="搜菜名、食材"
              class="flex-1 text-sm text-ink"
            />
          </view>
          <scroll-view scroll-x class="whitespace-nowrap">
            <view class="inline-flex items-center gap-1.5 py-0.5">
              <text
                v-for="tag in ['全部', '招牌', ...recipeStore.allIngredientTags]"
                :key="tag"
                class="px-3 py-1 rounded-full text-sm font-medium"
                :class="drawerTag === tag ? 'bg-brand text-white' : 'bg-gray-100 text-ink'"
                @click="drawerTag = tag"
              >
                {{ tag }}
              </text>
            </view>
          </scroll-view>
        </view>

        <scroll-view scroll-y class="flex-1 min-h-0">
          <view class="p-3.5 pb-10 flex flex-col gap-2.5">
            <view
              v-if="drawerRecipes.length === 0"
              class="bg-white rounded-2xl p-8 text-center text-sm text-muted"
            >
              暂无匹配菜谱
            </view>

            <view
              v-for="entry in drawerRecipes"
              :key="entry.recipe.id"
              class="bg-white rounded-2xl px-4 py-3 shadow-sm border flex items-center justify-between gap-3"
              :class="entry.ordered ? 'border-brand' : 'border-gray-100'"
            >
              <view
                class="flex items-center gap-3 flex-1 min-w-0"
                @click="goRecipeDetail(entry.recipe.id)"
              >
                <image
                  v-if="entry.recipe.coverImage"
                  :src="entry.recipe.coverImage"
                  mode="aspectFill"
                  class="w-12 h-12 rounded-xl shrink-0"
                />
                <view class="flex-1 min-w-0">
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
                      class="text-xs bg-gray-100 text-muted px-2 py-0.5 rounded-lg"
                    >
                      {{ t }}
                    </text>
                    <text
                      v-if="entry.conflicts.length > 0"
                      class="text-xs bg-amber-50 text-amber-700 px-2 py-0.5 rounded-lg"
                    >
                      ⚠️ {{ entry.conflicts[0].person }}
                    </text>
                  </view>
                </view>
              </view>

              <view
                class="icon-btn"
                :class="entry.ordered ? 'icon-btn--brand' : 'icon-btn--soft'"
                @click="toggleDishFromDrawer(entry.recipe.id)"
              >
                <AppIcon
                  :name="entry.ordered ? 'check' : 'plus'"
                  :size="20"
                  :color="entry.ordered ? '#ffffff' : '#e06d3b'"
                  :stroke-width="2.4"
                />
              </view>
            </view>
          </view>
        </scroll-view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.page-wrap {
  padding-bottom: calc(92px + var(--window-bottom, 0px));
}

.bottom-action-bar {
  bottom: var(--window-bottom, 0px);
}

.share-card-btn {
  margin: 0;
  padding: 12px 16px;
  font-size: 16px;
  line-height: 1.4;
  font-weight: 700;
  border-radius: 16px;
  border: none;
  width: 100%;
}

.share-card-btn::after {
  border: none;
}

.drawer-mask {
  z-index: 1005;
  background-color: rgba(0, 0, 0, 0.45);
}

.drawer-sheet {
  height: 78vh;
  padding-bottom: env(safe-area-inset-bottom, 0px);
}

.drag-handle {
  width: 32px;
  height: 36px;
  margin-left: -6px;
  border-radius: 10px;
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
</style>
