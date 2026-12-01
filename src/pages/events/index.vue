<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { onLoad, onShareAppMessage, onShow } from '@dcloudio/uni-app'
import { deviceAdapter } from '@/adapters/device'
import GlobalTimerBar from '@/components/GlobalTimerBar.vue'
import { normalizeIngredient } from '@/core/dict/ingredients'
import { detectRecipeTabooConflicts, parseTabooRule } from '@/core/taboo'
import { useAuthStore } from '@/stores/auth'
import { matchesSelectedTags, useRecipeStore } from '@/stores/recipe'
import { useKitchenStore } from '@/stores/kitchen'
import { useTimerStore } from '@/stores/timer'
import type { MealSlot, OrderedDish } from '@/types/domain'

const authStore = useAuthStore()
const kitchenStore = useKitchenStore()
const recipeStore = useRecipeStore()
const timerStore = useTimerStore()

const MEAL_SLOTS: MealSlot[] = ['家宴聚餐', '午餐', '晚餐', '早餐']
const QUICK_NOTE_PRESETS = ['少辣', '微辣', '免香菜', '免葱蒜', '多汤汁', '双倍肉'] as const

const eventFilterTab = ref<'ongoing' | 'archived'>('ongoing')
const showCreatePanel = ref(false)
const showEditMetaPanel = ref(false)
const showTabooPanel = ref(false)
const showMenuDrawer = ref(false)
const showShareModal = ref(false)

const newTabooInput = ref('')

// 新建饭局表单
const createDraft = reactive({
  eventType: 'gathering' as 'gathering' | 'daily',
  title: '',
  mealDate: new Date().toISOString().slice(0, 10),
  mealSlot: '家宴聚餐' as MealSlot,
  headcount: '' as number | '',
})

// 编辑当前饭局信息表单
const editMetaDraft = reactive({
  eventType: 'gathering' as 'gathering' | 'daily',
  title: '',
  mealDate: '',
  mealSlot: '家宴聚餐' as MealSlot,
  headcount: '' as number | '',
})

// 单菜点单人与备注内联编辑
const editingDishId = ref('')
const dishEditDraft = reactive({
  orderedBy: '',
  note: '',
})

// 页内快捷点菜墙筛选状态
const drawerKeyword = ref('')
const drawerTag = ref('全部')
const drawerOrderer = ref('')

onLoad(async (query) => {
  await Promise.all([
    kitchenStore.ensureInitialized(),
    recipeStore.ensureLoaded(),
    timerStore.initTimers(),
  ])

  // 若通过好友分享卡片进入（?eventId=xxx&invite=1），自动定位饭局并在访客态下切换为好友点菜视角
  if (query?.invite === '1' && authStore.role === 'guest') {
    await authStore.switchRole('friend')
  }
  if (query?.eventId && typeof query.eventId === 'string') {
    await kitchenStore.selectEvent(query.eventId)
    if (kitchenStore.activeEvent?.status === 'done') {
      eventFilterTab.value = 'archived'
    }
  }
  drawerOrderer.value = kitchenStore.dinerNickname || (authStore.isOwner ? '主理人' : '好友')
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
  const names = new Set<string>(['主理人'])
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

function openCreatePanel() {
  showEditMetaPanel.value = false
  createDraft.eventType = 'gathering'
  createDraft.title = ''
  createDraft.mealDate = new Date().toISOString().slice(0, 10)
  createDraft.mealSlot = '家宴聚餐'
  createDraft.headcount = ''
  showCreatePanel.value = !showCreatePanel.value
}

function selectCreateType(type: 'gathering' | 'daily') {
  createDraft.eventType = type
  createDraft.mealSlot = type === 'gathering' ? '家宴聚餐' : '晚餐'
}

function onCreateDateChange(e: { detail: { value: string } }) {
  createDraft.mealDate = e.detail.value
}

async function submitCreateEvent() {
  const created = await kitchenStore.createEvent({
    eventType: createDraft.eventType,
    title: createDraft.title,
    mealDate: createDraft.mealDate,
    mealSlot: createDraft.mealSlot,
    headcount: Number(createDraft.headcount) > 0 ? Number(createDraft.headcount) : undefined,
  })
  eventFilterTab.value = 'ongoing'
  showCreatePanel.value = false
  uni.showToast({ title: `已创建「${created.title}」`, icon: 'success' })
}

function toggleEditMeta() {
  if (!evt.value) return
  showCreatePanel.value = false
  if (!showEditMetaPanel.value) {
    editMetaDraft.eventType = evt.value.eventType
    editMetaDraft.title = evt.value.title
    editMetaDraft.mealDate = evt.value.mealDate
    editMetaDraft.mealSlot = evt.value.mealSlot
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
    eventType: editMetaDraft.eventType,
    title: editMetaDraft.title,
    mealDate: editMetaDraft.mealDate,
    mealSlot: editMetaDraft.mealSlot,
    headcount:
      Number(editMetaDraft.headcount) > 0 ? Number(editMetaDraft.headcount) : undefined,
  })
  showEditMetaPanel.value = false
  uni.showToast({ title: '饭局信息已更新', icon: 'success' })
}

async function toggleLockStatus() {
  if (!evt.value) return
  const next = evt.value.status === 'locked' ? 'open' : 'locked'
  await kitchenStore.setEventStatus(evt.value.id, next)
  editingDishId.value = ''
  uni.showToast({
    title: next === 'locked' ? '已截单锁定菜单' : '已重新开放点菜',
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
  uni.showToast({ title: '已归档至历史饭局', icon: 'success' })
}

async function reopenArchivedEvent() {
  if (!evt.value) return
  await kitchenStore.setEventStatus(evt.value.id, 'open')
  eventFilterTab.value = 'ongoing'
  uni.showToast({ title: '已恢复至进行中', icon: 'none' })
}

async function cloneCurrentEvent() {
  if (!evt.value) return
  const cloned = await kitchenStore.cloneEventAsNew(evt.value.id)
  if (cloned) {
    eventFilterTab.value = 'ongoing'
    uni.showToast({ title: '已复刻为新饭局', icon: 'success' })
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
  const ok = await authStore.addFriendTaboo(newTabooInput.value)
  if (ok) {
    newTabooInput.value = ''
  } else if (newTabooInput.value.trim()) {
    uni.showToast({ title: '该条忌口已存在', icon: 'none' })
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
    uni.showToast({ title: '请先点「重开」解锁菜单后再加菜', icon: 'none' })
    return
  }
  drawerOrderer.value = kitchenStore.dinerNickname || (authStore.isOwner ? '主理人' : '好友')
  showMenuDrawer.value = true
}

async function toggleDishFromDrawer(recipeId: string) {
  const cleanOrderer = drawerOrderer.value.trim() || (authStore.isOwner ? '主理人' : '好友')
  kitchenStore.dinerNickname = cleanOrderer
  await kitchenStore.toggleDishInActiveEvent(recipeId, cleanOrderer)
}

async function copyShareMenu() {
  const text = kitchenStore.buildEventShareText()
  if (!text) return
  const ok = await deviceAdapter.copyText(text)
  if (ok) {
    uni.showToast({ title: '菜单文案已复制，可粘贴至微信群', icon: 'success' })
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
    `👇 点击下方链接直接进入点菜与登记忌口：`,
    inviteUrl,
  ].join('\n')
  const ok = await deviceAdapter.copyText(msg)
  if (ok) {
    showShareModal.value = false
    uni.showToast({ title: '邀约文案与点菜链接已复制，快发群里吧', icon: 'success' })
  }
}

function previewFriendInvitePage() {
  if (!evt.value) return
  showShareModal.value = false
  uni.navigateTo({ url: kitchenStore.buildInvitePagePath(evt.value.id) })
}

async function handleRefreshOrders() {
  await kitchenStore.refreshEventsAndTaboos()
  uni.showToast({ title: '已同步最新点单动态', icon: 'none' })
}

async function handleResetToken() {
  await authStore.rotateInviteToken()
  uni.showToast({ title: '已重置邀约口令，旧分享链接自动作废', icon: 'none' })
}

async function generateShopping() {
  if (!evt.value || orderedCards.value.length === 0) return
  await kitchenStore.rebuildShoppingFromEvent(evt.value.id)
  uni.showToast({ title: '已汇总至买菜清单', icon: 'success' })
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
function goManageLogin() {
  uni.switchTab({ url: '/pages/manage/index' })
}
</script>

<template>
  <!-- 受邀好友固定在独立点菜页，不展示此工作台 -->
  <view v-if="!authStore.canUseWorkspace" class="p-5">
    <view class="bg-white rounded-2xl p-6 text-center shadow-sm border border-gray-100">
      <view class="text-base font-bold text-ink mb-2">聚餐发起与饭局管理</view>
      <view class="text-xs text-muted mb-4 leading-relaxed">
        本模块仅供厨房主理人发起聚餐与分享群邀约使用；若你是受邀好友，请直接点击微信群内的聚餐点菜卡片进入。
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

    <!-- 顶部紧凑多饭局切换栏：进行中 / 历史归档 + 新建饭局 -->
    <view class="bg-white rounded-xl p-2 shadow-sm border border-gray-100 flex flex-col gap-2">
      <view class="flex items-center justify-between gap-1.5">
        <view class="flex items-center gap-1 bg-gray-100 rounded-lg p-0.5 shrink-0">
          <text
            class="px-2 py-0.5 rounded-md text-xs font-semibold"
            :class="eventFilterTab === 'ongoing' ? 'bg-white text-brand shadow-sm' : 'text-muted'"
            @click="switchFilterTab('ongoing')"
          >
            进行中({{ kitchenStore.ongoingEvents.length }})
          </text>
          <text
            class="px-2 py-0.5 rounded-md text-xs font-semibold"
            :class="eventFilterTab === 'archived' ? 'bg-white text-brand shadow-sm' : 'text-muted'"
            @click="switchFilterTab('archived')"
          >
            历史({{ kitchenStore.archivedEvents.length }})
          </text>
        </view>

        <text
          v-if="authStore.canOrder"
          class="bg-brand text-white px-2.5 py-1 rounded-lg text-xs font-semibold shrink-0"
          @click="openCreatePanel"
        >
          {{ showCreatePanel ? '收起 ▲' : '+ 新建饭局' }}
        </text>
      </view>

      <!-- 横向饭局切换胶囊 -->
      <scroll-view v-if="displayedEvents.length > 0" scroll-x class="whitespace-nowrap">
        <view class="inline-flex items-center gap-1.5 py-0.5">
          <view
            v-for="item in displayedEvents"
            :key="item.id"
            class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border"
            :class="
              evt?.id === item.id
                ? 'bg-brandLight text-brand border-brand font-bold'
                : 'bg-gray-50 text-ink border-gray-200'
            "
            @click="kitchenStore.selectEvent(item.id)"
          >
            <text class="opacity-80">{{ item.eventType === 'gathering' ? '聚餐' : item.mealSlot }}</text>
            <text>· {{ item.title }} ({{ item.orderedDishes.length }})</text>
          </view>
        </view>
      </scroll-view>
      <view v-else class="text-xs text-muted text-center py-1">
        {{ eventFilterTab === 'archived' ? '暂无已归档的历史饭局' : '暂无进行中的饭局，点右上角新建一场吧' }}
      </view>

      <!-- 内联新建饭局面板 -->
      <view v-if="showCreatePanel" class="pt-2 border-t border-gray-100 flex flex-col gap-2">
        <view class="flex items-center gap-1.5">
          <text
            class="flex-1 text-center py-1 rounded-lg text-xs font-semibold border"
            :class="
              createDraft.eventType === 'gathering'
                ? 'bg-brandLight text-brand border-brand'
                : 'bg-gray-50 text-muted border-gray-200'
            "
            @click="selectCreateType('gathering')"
          >
            好友聚餐点菜局
          </text>
          <text
            class="flex-1 text-center py-1 rounded-lg text-xs font-semibold border"
            :class="
              createDraft.eventType === 'daily'
                ? 'bg-brandLight text-brand border-brand'
                : 'bg-gray-50 text-muted border-gray-200'
            "
            @click="selectCreateType('daily')"
          >
            日常备餐计划
          </text>
        </view>

        <view class="flex items-center gap-1.5">
          <input
            v-model="createDraft.title"
            :placeholder="
              createDraft.eventType === 'gathering'
                ? '饭局标题（如：周六晚小聚）'
                : '备餐标题（如：周三快手晚餐）'
            "
            class="flex-1 min-w-0 bg-gray-50 rounded-lg px-2.5 py-1.5 text-xs border border-gray-200"
          />
          <input
            v-model.number="createDraft.headcount"
            type="number"
            placeholder="人数(选填)"
            class="w-20 bg-gray-50 rounded-lg px-2 py-1.5 text-xs text-center border border-gray-200 shrink-0"
          />
        </view>

        <view class="flex items-center justify-between gap-1.5 flex-wrap">
          <picker mode="date" :value="createDraft.mealDate" @change="onCreateDateChange">
            <view class="bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1 text-xs text-ink font-medium">
              📅 {{ createDraft.mealDate }} ▾
            </view>
          </picker>

          <view class="flex items-center gap-1">
            <text
              v-for="slot in MEAL_SLOTS"
              :key="slot"
              class="px-2 py-0.5 rounded-full text-xs font-medium"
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

        <view class="flex gap-2">
          <text
            class="flex-1 bg-gray-100 text-muted text-center py-1.5 rounded-lg text-xs font-medium"
            @click="showCreatePanel = false"
          >
            取消
          </text>
          <text
            class="flex-2 bg-brand text-white text-center py-1.5 rounded-lg text-xs font-bold px-4"
            @click="submitCreateEvent"
          >
            创建并开始点菜
          </text>
        </view>
      </view>
    </view>

    <!-- 当前饭局主信息与操作卡 -->
    <view v-if="evt" class="bg-white rounded-xl p-3 shadow-sm border border-gray-100 flex flex-col gap-2">
      <!-- 第 1 行：类型 + 标题 + 状态胶囊 + 管理按钮 -->
      <view class="flex items-start justify-between gap-2">
        <view class="flex items-center flex-wrap gap-1.5 min-w-0">
          <text
            class="text-xs px-1.5 py-0.2 rounded font-semibold shrink-0"
            :class="
              evt.eventType === 'gathering'
                ? 'bg-brandLight text-brand'
                : 'bg-gray-100 text-ink'
            "
          >
            {{ evt.eventType === 'gathering' ? '聚餐' : '日常' }}
          </text>
          <text class="text-base font-bold text-ink">{{ evt.title }}</text>
          <text
            class="text-xs px-2 py-0.2 rounded-full font-semibold shrink-0"
            :class="
              evt.status === 'open'
                ? 'bg-emerald-100 text-emerald-700'
                : evt.status === 'locked'
                  ? 'bg-amber-100 text-amber-700'
                  : 'bg-gray-200 text-muted'
            "
          >
            {{ evt.status === 'open' ? '点菜中' : evt.status === 'locked' ? '已截单' : '已归档' }}
          </text>
        </view>

        <view v-if="authStore.canOrder" class="flex items-center gap-1 shrink-0">
          <text
            v-if="evt.status !== 'done'"
            class="text-xs bg-gray-100 text-ink px-2 py-0.5 rounded-lg font-medium"
            @click="toggleEditMeta"
          >
            {{ showEditMetaPanel ? '收起' : '编辑' }}
          </text>
          <text
            v-if="evt.status !== 'done' && authStore.canUseWorkspace"
            class="text-xs px-2 py-0.5 rounded-lg font-medium"
            :class="
              evt.status === 'locked'
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-amber-50 text-amber-700'
            "
            @click="toggleLockStatus"
          >
            {{ evt.status === 'locked' ? '重开' : '截单' }}
          </text>
          <text
            v-if="evt.status !== 'done' && authStore.canUseWorkspace"
            class="text-xs bg-gray-100 text-muted px-2 py-0.5 rounded-lg"
            @click="archiveCurrentEvent"
          >
            归档
          </text>
          <template v-if="evt.status === 'done' && authStore.canUseWorkspace">
            <text
              class="text-xs bg-brandLight text-brand px-2 py-0.5 rounded-lg font-semibold"
              @click="cloneCurrentEvent"
            >
              复刻新局
            </text>
            <text
              class="text-xs bg-gray-100 text-ink px-2 py-0.5 rounded-lg"
              @click="reopenArchivedEvent"
            >
              恢复
            </text>
          </template>
        </view>
      </view>

      <!-- 内联编辑当前饭局面板 -->
      <view v-if="showEditMetaPanel" class="p-2.5 bg-gray-50 rounded-xl border border-gray-200 flex flex-col gap-2">
        <view class="flex items-center gap-1.5">
          <input
            v-model="editMetaDraft.title"
            placeholder="饭局名称"
            class="flex-1 min-w-0 bg-white rounded-lg px-2.5 py-1 text-xs border border-gray-200"
          />
          <input
            v-model.number="editMetaDraft.headcount"
            type="number"
            placeholder="人数备忘"
            class="w-20 bg-white rounded-lg px-2 py-1 text-xs text-center border border-gray-200 shrink-0"
          />
        </view>
        <view class="flex items-center justify-between gap-1.5 flex-wrap">
          <picker mode="date" :value="editMetaDraft.mealDate" @change="onEditDateChange">
            <view class="bg-white border border-gray-200 rounded-lg px-2 py-0.5 text-xs text-ink">
              📅 {{ editMetaDraft.mealDate }} ▾
            </view>
          </picker>
          <view class="flex items-center gap-1">
            <text
              v-for="slot in MEAL_SLOTS"
              :key="slot"
              class="px-2 py-0.5 rounded-full text-xs"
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
          <text
            v-if="authStore.canUseWorkspace"
            class="text-xs text-red-500 px-2 py-1 rounded bg-red-50"
            @click="confirmDeleteCurrentEvent"
          >
            删除本场饭局
          </text>
          <view class="flex items-center gap-1.5 ml-auto">
            <text
              class="text-xs bg-white text-muted px-2.5 py-1 rounded-lg border border-gray-200"
              @click="showEditMetaPanel = false"
            >
              取消
            </text>
            <text
              class="text-xs bg-brand text-white px-3 py-1 rounded-lg font-semibold"
              @click="saveEventMeta"
            >
              保存修改
            </text>
          </view>
        </view>
      </view>

      <!-- 第 2 行：日期餐次人数备忘 + 复制菜单 / 微信转发邀请 -->
      <view class="flex items-center justify-between gap-2 text-xs">
        <text class="text-muted">
          {{ evt.mealDate }} · {{ evt.mealSlot }}{{ evt.headcount ? ` · ${evt.headcount}人备忘` : '' }}
        </text>

        <view class="flex items-center gap-1.5 shrink-0">
          <text
            class="bg-gray-100 text-ink px-2 py-0.5 rounded-lg font-medium"
            @click="copyShareMenu"
          >
            📋 复制菜单
          </text>
          <text
            v-if="authStore.isOwner"
            class="bg-brand text-white px-2.5 py-0.5 rounded-lg font-semibold"
            @click="showShareModal = true"
          >
            📤 分享群点菜
          </text>
        </view>
      </view>

      <!-- 第 3 行：好友忌口自动碰撞预警 / 忌口档案管理条 -->
      <view
        v-if="kitchenStore.activeEventTabooSummary.length > 0"
        class="bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-2 text-xs text-amber-800"
      >
        <view class="flex items-center justify-between gap-2 mb-1">
          <text class="font-bold">
            ⚠️ 命中 {{ kitchenStore.activeEventTabooSummary.length }} 道菜忌口提醒
          </text>
          <text
            class="text-brand font-semibold shrink-0"
            @click="showTabooPanel = !showTabooPanel"
          >
            {{ showTabooPanel ? '收起忌口' : '忌口设置' }}
          </text>
        </view>
        <view
          v-for="row in kitchenStore.activeEventTabooSummary"
          :key="row.recipeId"
          class="leading-snug mt-0.5"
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
        class="bg-gray-50 rounded-lg px-2.5 py-1.5 text-xs flex items-center justify-between gap-2"
      >
        <text class="text-muted truncate">
          忌口备忘：{{
            authStore.friendTaboos.length > 0
              ? authStore.friendTaboos.join('；')
              : '暂未设置好友忌口'
          }}
        </text>
        <text
          v-if="authStore.canOrder"
          class="text-brand font-semibold shrink-0"
          @click="showTabooPanel = !showTabooPanel"
        >
          {{ showTabooPanel ? '收起' : '管理' }}
        </text>
      </view>

      <!-- 展开式好友忌口快编区 -->
      <view
        v-if="showTabooPanel"
        class="p-2.5 bg-gray-50 rounded-xl border border-gray-200 flex flex-col gap-2"
      >
        <view class="flex flex-wrap gap-1.5">
          <view
            v-for="rule in authStore.friendTaboos"
            :key="rule"
            class="inline-flex items-center gap-1 bg-white border border-gray-200 rounded-full px-2.5 py-0.5 text-xs text-ink"
          >
            <text>{{ rule }}</text>
            <text
              v-if="authStore.canOrder"
              class="text-muted font-bold pl-0.5"
              @click="authStore.removeFriendTaboo(rule)"
            >
              ✕
            </text>
          </view>
        </view>
        <view v-if="authStore.canOrder" class="flex items-center gap-1.5">
          <input
            v-model="newTabooInput"
            placeholder="新增忌口，如：小美：不吃辣 / 老王：免葱蒜"
            class="flex-1 min-w-0 bg-white rounded-lg px-2.5 py-1 text-xs border border-gray-200"
            @confirm="handleAddTaboo"
          />
          <text
            class="bg-brand text-white px-2.5 py-1 rounded-lg text-xs font-semibold shrink-0"
            @click="handleAddTaboo"
          >
            + 添加
          </text>
        </view>
      </view>
    </view>

    <!-- 已点菜品列表区 -->
    <view v-if="evt" class="flex flex-col gap-2">
      <view class="flex items-center justify-between px-0.5">
        <view class="flex items-center gap-1.5">
          <text class="text-sm font-bold text-ink">
            本局菜单（{{ orderedCards.length }} 道）
          </text>
          <text
            class="text-xs text-muted bg-white border border-gray-200 px-1.5 py-0.2 rounded"
            @click="handleRefreshOrders"
          >
            ↻ 同步
          </text>
        </view>
        <text class="text-xs text-brand font-medium" @click="goBrowseToOrder">
          去菜本挑 ➔
        </text>
      </view>

      <view
        v-if="orderedCards.length === 0"
        class="bg-white rounded-xl p-6 text-center text-muted text-xs shadow-sm border border-gray-100"
      >
        当前饭局还没有点菜，点下方「+ 页内点菜」或去菜本挑选吧
      </view>

      <!-- 紧凑两行菜品卡片（中式合餐份数 +/-、点单人昵称与备注内联编辑、忌口碰撞徽章） -->
      <view v-else class="flex flex-col gap-1.5">
        <view
          v-for="(item, idx) in orderedCards"
          :key="item.recipeId"
          class="bg-white rounded-xl px-3 py-2.5 shadow-sm border border-gray-100"
        >
          <view class="flex items-start gap-2.5">
            <image
              v-if="item.recipe?.coverImage"
              :src="item.recipe.coverImage"
              mode="aspectFill"
              class="w-11 h-11 rounded-lg shrink-0 mt-0.5"
              @click="goRecipeDetail(item.recipeId)"
            />

            <view class="flex-1 min-w-0">
              <!-- 第 1 行：菜名 + 招牌 + 份数调整 + 移除 -->
              <view class="flex items-center justify-between gap-2">
                <view
                  class="flex items-center gap-1.5 min-w-0"
                  @click="goRecipeDetail(item.recipeId)"
                >
                  <text class="text-sm font-bold text-ink truncate">
                    {{ idx + 1 }}. {{ item.recipe?.title || item.recipeId }}
                  </text>
                  <text
                    v-if="item.recipe?.isSignature"
                    class="text-xs bg-brandLight text-brand px-1.5 py-0.2 rounded shrink-0"
                  >
                    招牌
                  </text>
                </view>

                <!-- 中式合餐单菜份数控制（默认 1 份，可调 ×2 双倍等） -->
                <view class="flex items-center gap-1 shrink-0">
                  <template v-if="canEditDishes">
                    <view class="inline-flex items-center bg-gray-100 rounded-lg overflow-hidden">
                      <text
                        class="px-2 py-0.5 text-xs font-bold text-ink"
                        @click="kitchenStore.adjustDishPortions(item.recipeId, -1)"
                      >
                        −
                      </text>
                      <text
                        class="px-1.5 py-0.5 text-xs font-bold"
                        :class="item.portions > 1 ? 'text-brand' : 'text-ink'"
                      >
                        {{ item.portions }}份
                      </text>
                      <text
                        class="px-2 py-0.5 text-xs font-bold text-ink"
                        @click="kitchenStore.adjustDishPortions(item.recipeId, 1)"
                      >
                        +
                      </text>
                    </view>
                    <text
                      class="w-5 h-5 rounded-full bg-gray-100 text-muted flex items-center justify-center text-xs ml-0.5"
                      @click="kitchenStore.removeDishFromEvent(item.recipeId)"
                    >
                      ✕
                    </text>
                  </template>
                  <text
                    v-else
                    class="text-xs px-2 py-0.5 rounded bg-gray-100 text-muted font-medium"
                  >
                    {{ item.portions }}份
                  </text>
                </view>
              </view>

              <!-- 第 2 行：点单人署名与口水话/口味备注（点击可内联修改） + 忌口警告胶囊 -->
              <view class="flex flex-wrap items-center gap-1.5 mt-1.5">
                <view
                  class="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-md border"
                  :class="
                    editingDishId === item.recipeId
                      ? 'bg-brandLight text-brand border-brand font-semibold'
                      : 'bg-gray-50 text-muted border-gray-100'
                  "
                  @click="toggleDishInlineEdit(item)"
                >
                  <text class="font-medium text-ink">{{ item.orderedBy }}</text>
                  <text v-if="item.note">：{{ item.note }}</text>
                  <text v-else-if="canEditDishes" class="text-muted">· 写备注</text>
                  <text v-if="canEditDishes" class="text-brand ml-0.5">✎</text>
                </view>

                <text
                  v-for="conf in item.conflicts"
                  :key="conf.ruleText"
                  class="text-xs bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-md font-medium"
                >
                  ⚠️ {{ conf.person }}：含{{ conf.matchedItems.join('/') }}
                </text>
              </view>
            </view>
          </view>

          <!-- 点击点单信息展开的单菜署名/备注与上菜顺序微调面板 -->
          <view
            v-if="editingDishId === item.recipeId && canEditDishes"
            class="mt-2.5 pt-2 border-t border-gray-100 flex flex-col gap-2"
          >
            <view class="flex items-center gap-1.5 flex-wrap">
              <text class="text-xs text-muted shrink-0">点单人：</text>
              <text
                v-for="name in quickOrdererNames"
                :key="name"
                class="px-2 py-0.5 rounded-full text-xs"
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
                placeholder="自定义署名"
                class="w-24 bg-gray-50 rounded-lg px-2 py-0.5 text-xs border border-gray-200"
              />
            </view>

            <view class="flex items-center gap-1 flex-wrap">
              <text class="text-xs text-muted shrink-0">快捷备注：</text>
              <text
                v-for="preset in QUICK_NOTE_PRESETS"
                :key="preset"
                class="px-2 py-0.5 rounded-full text-xs bg-gray-100 text-ink"
                @click="toggleQuickNotePreset(preset)"
              >
                {{ preset }}
              </text>
            </view>

            <view class="flex items-center gap-1.5">
              <input
                v-model="dishEditDraft.note"
                placeholder="填写单菜备注（如：少辣多汤、最后撒香菜）"
                class="flex-1 min-w-0 bg-gray-50 rounded-lg px-2.5 py-1 text-xs border border-gray-200"
                @confirm="saveDishInlineEdit(item.recipeId)"
              />
              <text
                v-if="idx > 0"
                class="text-xs bg-gray-100 text-ink px-2 py-1 rounded-lg shrink-0"
                @click="kitchenStore.moveOrderedDish(idx, -1)"
              >
                ↑
              </text>
              <text
                v-if="idx < orderedCards.length - 1"
                class="text-xs bg-gray-100 text-ink px-2 py-1 rounded-lg shrink-0"
                @click="kitchenStore.moveOrderedDish(idx, 1)"
              >
                ↓
              </text>
              <text
                class="text-xs bg-brand text-white px-2.5 py-1 rounded-lg font-semibold shrink-0"
                @click="saveDishInlineEdit(item.recipeId)"
              >
                保存
              </text>
            </view>
          </view>
        </view>
      </view>
    </view>

    <!-- 底部悬浮主操作栏（使用 --window-bottom 避让 H5 底部 TabBar） -->
    <view
      v-if="evt && (canEditDishes || orderedCards.length > 0 || (evt.status === 'done' && authStore.isOwner))"
      class="bottom-action-bar fixed left-0 right-0 bg-white px-3 py-2 flex gap-2 border-t border-gray-100 z-20"
    >
      <view
        v-if="canEditDishes"
        class="flex-1 bg-brandLight text-brand text-center py-2.5 rounded-xl font-bold text-xs"
        @click="openMenuDrawer"
      >
        + 页内点菜
      </view>
      <view
        v-else-if="evt.status === 'done' && authStore.isOwner"
        class="flex-1 bg-brandLight text-brand text-center py-2.5 rounded-xl font-bold text-xs"
        @click="cloneCurrentEvent"
      >
        复刻本局菜单
      </view>
      <view
        v-if="orderedCards.length > 0"
        class="flex-2 bg-brand text-white text-center py-2.5 rounded-xl font-bold text-xs shadow px-3"
        @click="generateShopping"
      >
        汇总生成买菜清单（{{ orderedCards.length }}道）
      </view>
    </view>

    <!-- 分享饭局邀约到群弹窗 -->
    <view
      v-if="showShareModal && evt"
      class="drawer-mask fixed inset-0 flex items-center justify-center px-5"
      @click="showShareModal = false"
    >
      <view class="bg-white rounded-2xl p-4 w-full max-w-sm shadow-lg flex flex-col gap-3" @click.stop>
        <view class="flex items-center justify-between">
          <text class="text-base font-bold text-ink">分享饭局邀约到微信群</text>
          <text class="text-xs text-muted px-1" @click="showShareModal = false">✕</text>
        </view>

        <view class="bg-bg rounded-xl p-3 border border-gray-100 text-xs">
          <view class="font-bold text-ink text-sm mb-1">🍽️ {{ evt.title }}</view>
          <view class="text-muted">
            {{ evt.mealDate }} · {{ evt.mealSlot }}{{ evt.headcount ? ` · 约${evt.headcount}人` : '' }}
            · 当前已点 {{ orderedCards.length }} 道
          </view>
          <view class="text-brand mt-1.5 leading-snug">
            群友点击分享卡片/链接即可免注册进入「好友受邀点菜页」，翻牌想吃的拿手菜、附议加菜并登记忌口。
          </view>
        </view>

        <view class="flex flex-col gap-2">
          <!-- #ifdef MP-WEIXIN -->
          <button
            open-type="share"
            class="share-card-btn bg-brand text-white"
            @click="showShareModal = false"
          >
            💬 一键转发小程序点菜卡到群里
          </button>
          <view
            class="bg-brandLight text-brand text-center py-2.5 rounded-xl text-xs font-bold"
            @click="copyInviteMessage"
          >
            📋 复制群邀约文字
          </view>
          <!-- #endif -->

          <!-- #ifndef MP-WEIXIN -->
          <view
            class="bg-brand text-white text-center py-2.5 rounded-xl text-xs font-bold shadow-sm"
            @click="copyInviteMessage"
          >
            📋 复制群邀约文字 + 专属点菜链接
          </view>
          <!-- #endif -->

          <view
            class="bg-gray-100 text-ink text-center py-2 rounded-xl text-xs font-semibold"
            @click="previewFriendInvitePage"
          >
            👀 预览「群友点击进入点菜」页面效果
          </view>
        </view>

        <view
          v-if="authStore.isOwner"
          class="flex items-center justify-between pt-2 border-t border-gray-100 text-xs text-muted"
        >
          <text class="truncate mr-2">邀约口令：{{ authStore.inviteToken }}</text>
          <text class="text-red-500 shrink-0 underline" @click="handleResetToken">
            重置口令(使旧链接作废)
          </text>
        </view>
      </view>
    </view>

    <!-- 页内快捷点菜抽屉 / 点菜墙 -->
    <view
      v-if="showMenuDrawer"
      class="drawer-mask fixed inset-0 flex flex-col justify-end"
      @click="showMenuDrawer = false"
    >
      <view
        class="drawer-sheet bg-bg rounded-t-2xl flex flex-col overflow-hidden"
        @click.stop
      >
        <!-- 抽屉顶栏：点菜署名 + 完成关闭 -->
        <view class="bg-white px-3.5 py-2.5 border-b border-gray-100 flex items-center justify-between gap-2 shrink-0">
          <view class="flex items-center gap-1.5 min-w-0">
            <text class="text-sm font-bold text-ink shrink-0">
              点菜墙（已选 {{ orderedCards.length }}）
            </text>
            <view class="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-lg px-2 py-0.5">
              <text class="text-xs text-muted shrink-0">署名</text>
              <input
                v-model="drawerOrderer"
                placeholder="昵称"
                class="w-16 text-xs text-ink font-semibold"
              />
            </view>
          </view>
          <text
            class="bg-brand text-white px-3 py-1 rounded-lg text-xs font-bold shrink-0"
            @click="showMenuDrawer = false"
          >
            选好了
          </text>
        </view>

        <!-- 抽屉搜索与标签横滑筛选 -->
        <view class="bg-white px-3 py-2 border-b border-gray-100 flex flex-col gap-1.5 shrink-0">
          <input
            v-model="drawerKeyword"
            placeholder="搜想吃的菜名、食材（如牛肉、豆腐）"
            class="bg-gray-50 rounded-lg px-2.5 py-1 text-xs border border-gray-200"
          />
          <scroll-view scroll-x class="whitespace-nowrap">
            <view class="inline-flex items-center gap-1 py-0.5">
              <text
                v-for="tag in ['全部', '招牌', ...recipeStore.allIngredientTags]"
                :key="tag"
                class="px-2.5 py-0.5 rounded-full text-xs font-medium"
                :class="drawerTag === tag ? 'bg-brand text-white' : 'bg-gray-100 text-ink'"
                @click="drawerTag = tag"
              >
                {{ tag }}
              </text>
            </view>
          </scroll-view>
        </view>

        <!-- 抽屉私房菜单滚动列表 -->
        <scroll-view scroll-y class="flex-1 min-h-0">
          <view class="p-2.5 pb-8 flex flex-col gap-1.5">
            <view
              v-if="drawerRecipes.length === 0"
              class="bg-white rounded-xl p-6 text-center text-xs text-muted"
            >
              未找到匹配的私房菜
            </view>

            <view
              v-for="entry in drawerRecipes"
              :key="entry.recipe.id"
              class="bg-white rounded-xl px-3 py-2 shadow-sm border flex items-center justify-between gap-2"
              :class="entry.ordered ? 'border-brand' : 'border-gray-100'"
            >
              <view
                class="flex items-center gap-2 flex-1 min-w-0"
                @click="goRecipeDetail(entry.recipe.id)"
              >
                <image
                  v-if="entry.recipe.coverImage"
                  :src="entry.recipe.coverImage"
                  mode="aspectFill"
                  class="w-10 h-10 rounded-lg shrink-0"
                />
                <view class="flex-1 min-w-0">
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
                      ⚠️ {{ entry.conflicts[0].person }}忌口
                    </text>
                  </view>
                </view>
              </view>

              <text
                class="px-2.5 py-1 rounded-lg text-xs font-bold shrink-0"
                :class="
                  entry.ordered
                    ? 'bg-brandLight text-brand border border-brand'
                    : 'bg-brand text-white'
                "
                @click="toggleDishFromDrawer(entry.recipe.id)"
              >
                {{ entry.ordered ? '✓ 已点' : '+ 点菜' }}
              </text>
            </view>
          </view>
        </scroll-view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.page-wrap {
  padding-bottom: calc(76px + var(--window-bottom, 0px));
}

.bottom-action-bar {
  bottom: var(--window-bottom, 0px);
}

.share-pill {
  margin: 0;
  padding: 2px 8px;
  font-size: 12px;
  line-height: 1.5;
  font-weight: 600;
  border-radius: 8px;
  border: none;
}

.share-pill::after {
  border: none;
}

.share-card-btn {
  margin: 0;
  padding: 10px 14px;
  font-size: 13px;
  line-height: 1.4;
  font-weight: 700;
  border-radius: 12px;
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
  height: 76vh;
  padding-bottom: env(safe-area-inset-bottom, 0px);
}
</style>
