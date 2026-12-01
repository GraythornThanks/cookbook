<script setup lang="ts">
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { deviceAdapter } from '@/adapters/device'
import { repository } from '@/adapters/repository'
import AppIcon from '@/components/AppIcon.vue'
import GlobalTimerBar from '@/components/GlobalTimerBar.vue'
import { QUICK_BOTTLE_CONDIMENTS } from '@/core/dict/ingredients'
import {
  buildFullBackupJson,
  formatRecipesToMarkdown,
  parseBackupPayload,
} from '@/core/exporter'
import { useAuthStore } from '@/stores/auth'
import { useKitchenStore } from '@/stores/kitchen'
import { useRecipeStore } from '@/stores/recipe'
import { useTimerStore } from '@/stores/timer'

const authStore = useAuthStore()
const recipeStore = useRecipeStore()
const kitchenStore = useKitchenStore()
const timerStore = useTimerStore()

const isCloudOnline = repository.isCloudConnected

const loginCodeInput = ref('')
const showGuestBindBox = ref(false)
const showPasscodeEdit = ref(false)
const newPasscodeInput = ref('')

const stapleInput = ref('')
const tabooPersonInput = ref('')
const tabooReasonInput = ref('')

const showImportPanel = ref(false)
const importJsonText = ref('')
const onlyExportPrivate = ref(false)

onShow(async () => {
  await authStore.initAuth()
  if (authStore.enforceFriendOrderingOnly()) return
  if (!authStore.canUseWorkspace) return
  await Promise.all([
    recipeStore.ensureLoaded(),
    kitchenStore.ensureInitialized(),
    timerStore.initTimers(),
  ])
})

const privateRecipesCount = computed(
  () => recipeStore.recipes.filter(r => !r.isPublicDemo).length,
)

const demoRecipesCount = computed(
  () => recipeStore.recipes.filter(r => r.isPublicDemo).length,
)

const suggestedStaplePicks = computed(() =>
  QUICK_BOTTLE_CONDIMENTS.filter(c => !kitchenStore.pantryStaples.includes(c)).slice(0, 8),
)

const exportTargetList = computed(() => {
  if (onlyExportPrivate.value) {
    return recipeStore.recipes.filter(r => !r.isPublicDemo)
  }
  return recipeStore.recipes
})

async function handleOwnerLogin() {
  if (!loginCodeInput.value.trim()) {
    uni.showToast({ title: '请输入口令', icon: 'none' })
    return
  }
  const res = await authStore.claimOwnerDevice(loginCodeInput.value)
  if (res.ok) {
    loginCodeInput.value = ''
    showGuestBindBox.value = false
    await Promise.all([
      recipeStore.ensureLoaded(),
      kitchenStore.ensureInitialized(),
      kitchenStore.refreshEventsAndTaboos(),
    ])
    uni.showToast({ title: '已连接主理人厨房', icon: 'success' })
  } else {
    uni.showToast({ title: res.message || '口令错误', icon: 'none' })
  }
}

async function copyPasscode() {
  if (!authStore.ownerClaimCode) return
  const ok = await deviceAdapter.copyText(authStore.ownerClaimCode)
  if (ok) {
    uni.showToast({ title: '已复制口令', icon: 'success' })
  }
}

async function handleSaveNewPasscode() {
  const res = await authStore.updateOwnerPasscode(newPasscodeInput.value)
  if (res.ok) {
    newPasscodeInput.value = ''
    showPasscodeEdit.value = false
    uni.showToast({ title: '口令已更新', icon: 'success' })
  } else {
    uni.showToast({ title: res.message || '修改失败', icon: 'none' })
  }
}

async function handleLogoutToGuest() {
  await authStore.switchRole('guest')
  uni.showToast({ title: '已切换至离线模式', icon: 'none' })
}

async function handleSyncFromCloud() {
  await kitchenStore.refreshEventsAndTaboos()
  uni.showToast({ title: '已同步云端', icon: 'success' })
}

function goTagManage() {
  uni.navigateTo({ url: '/pages-recipe/tags/index' })
}

async function handleToggleHideDemos() {
  const next = !recipeStore.hideDemoRecipes
  await recipeStore.setHideDemoRecipes(next)
}

async function handleAddStaple(name?: string) {
  const raw = name ?? stapleInput.value
  if (!raw.trim()) return
  const res = await kitchenStore.addPantryStaple(raw)
  if (!name) stapleInput.value = ''
  if (res.ok) {
    uni.showToast({ title: `已加入「${res.standardName}」`, icon: 'none' })
  }
}

async function handleRemoveStaple(name: string) {
  await kitchenStore.removePantryStaple(name)
  uni.showToast({ title: `已移出「${name}」`, icon: 'none' })
}

function confirmResetStaples() {
  uni.showModal({
    title: '恢复默认常备底料',
    content: '恢复为初始家常油盐葱姜蒜列表吗？',
    success: async (res) => {
      if (res.confirm) {
        await kitchenStore.resetDefaultPantryStaples()
        uni.showToast({ title: '已恢复默认', icon: 'success' })
      }
    },
  })
}

function selectTabooPerson(person: string) {
  tabooPersonInput.value = person
}

async function handleAddTaboo() {
  if (!tabooReasonInput.value.trim()) {
    uni.showToast({ title: '请填写具体忌口', icon: 'none' })
    return
  }
  const person = tabooPersonInput.value.trim() || '好友'
  const added = await authStore.addPersonTaboos(person, tabooReasonInput.value)
  if (added > 0) {
    tabooReasonInput.value = ''
  } else {
    uni.showToast({ title: '该忌口已记录', icon: 'none' })
  }
}

async function handleExportJson() {
  await recipeStore.ensureLoaded()
  if (exportTargetList.value.length === 0) {
    uni.showToast({ title: '暂无可导出的菜谱', icon: 'none' })
    return
  }
  const json = buildFullBackupJson({
    recipes: exportTargetList.value,
    tags: recipeStore.managedTags,
    pantryStaples: kitchenStore.pantryStaples,
    friendTaboos: authStore.friendTaboos,
  })
  const ok = await deviceAdapter.copyText(json)
  if (ok) {
    uni.showToast({
      title: `已复制 ${exportTargetList.value.length} 道菜 JSON`,
      icon: 'success',
    })
  }
}

async function handleExportMarkdown() {
  await recipeStore.ensureLoaded()
  if (exportTargetList.value.length === 0) {
    uni.showToast({ title: '暂无可导出的菜谱', icon: 'none' })
    return
  }
  const md = formatRecipesToMarkdown(exportTargetList.value)
  const ok = await deviceAdapter.copyText(md)
  if (ok) {
    uni.showToast({
      title: `已复制 ${exportTargetList.value.length} 道菜 Markdown`,
      icon: 'success',
    })
  }
}

async function executeImport(mode: 'merge' | 'replace') {
  const parsed = parseBackupPayload(importJsonText.value)
  if (!parsed.ok) {
    uni.showToast({ title: parsed.message || '解析失败', icon: 'none' })
    return
  }

  const count = await recipeStore.importRecipes(parsed.recipes, mode, parsed.tags)
  if (parsed.pantryStaples && parsed.pantryStaples.length > 0) {
    kitchenStore.pantryStaples = parsed.pantryStaples
    await repository.savePantryStaples(parsed.pantryStaples)
  }
  if (parsed.friendTaboos && parsed.friendTaboos.length > 0) {
    authStore.friendTaboos = parsed.friendTaboos
    await repository.saveFriendTaboos(parsed.friendTaboos)
  }

  importJsonText.value = ''
  showImportPanel.value = false
  uni.showToast({
    title: `已导入 ${count} 道菜谱`,
    icon: 'success',
  })
}

function confirmReplaceImport() {
  const parsed = parseBackupPayload(importJsonText.value)
  if (!parsed.ok) {
    uni.showToast({ title: parsed.message || '解析失败', icon: 'none' })
    return
  }
  uni.showModal({
    title: '覆盖恢复',
    content: `使用备份中的 ${parsed.recipes.length} 道菜覆盖当前菜谱吗？`,
    confirmColor: '#ef4444',
    success: async (res) => {
      if (res.confirm) {
        await executeImport('replace')
      }
    },
  })
}
</script>

<template>
  <view v-if="!authStore.canUseWorkspace" class="p-6" />

  <view v-else class="page-wrap px-4 py-4 flex flex-col gap-4">
    <GlobalTimerBar />

    <!-- 卡片 1A：主理人身份、口令与云同步（全图标按钮） -->
    <view
      v-if="authStore.isOwner"
      class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col gap-3"
    >
      <view class="flex items-center justify-between gap-2">
        <view class="flex items-center gap-2.5 min-w-0">
          <AppIcon name="cloud" :size="22" :color="isCloudOnline ? '#059669' : '#7a736e'" />
          <text class="text-base font-bold text-ink">主理人</text>
          <text class="text-xs bg-gray-100 text-muted px-2 py-0.5 rounded-full font-mono">v0.3.9</text>
        </view>

        <view class="flex items-center gap-2 shrink-0">
          <view
            v-if="isCloudOnline"
            class="icon-btn icon-btn--muted"
            @click="handleSyncFromCloud"
          >
            <AppIcon name="refresh" :size="19" color="#262322" />
          </view>
          <view
            class="icon-btn icon-btn--muted"
            @click="handleLogoutToGuest"
          >
            <AppIcon name="logout" :size="19" color="#7a736e" />
          </view>
        </view>
      </view>

      <view class="pt-3 border-t border-gray-100 flex items-center justify-between gap-2">
        <view class="flex items-center gap-2 min-w-0">
          <AppIcon name="key" :size="18" color="#e06d3b" />
          <text class="text-base font-mono font-bold text-brand truncate">
            {{ authStore.ownerClaimCode }}
          </text>
        </view>
        <view class="flex items-center gap-2 shrink-0">
          <view class="icon-btn icon-btn--sm icon-btn--soft" @click="copyPasscode">
            <AppIcon name="copy" :size="17" color="#e06d3b" />
          </view>
          <view
            class="icon-btn icon-btn--sm icon-btn--muted"
            @click="showPasscodeEdit = !showPasscodeEdit"
          >
            <AppIcon :name="showPasscodeEdit ? 'close' : 'edit'" :size="17" color="#262322" />
          </view>
        </view>
      </view>

      <view v-if="showPasscodeEdit" class="flex items-center gap-2 pt-1">
        <input
          v-model="newPasscodeInput"
          placeholder="新口令（至少 4 位）"
          class="flex-1 min-w-0 bg-gray-50 rounded-xl px-3.5 text-base border border-gray-200 h-11"
          @confirm="handleSaveNewPasscode"
        />
        <view
          class="icon-btn icon-btn--lg icon-btn--brand"
          @click="handleSaveNewPasscode"
        >
          <AppIcon name="check" :size="20" color="#ffffff" :stroke-width="2.4" />
        </view>
      </view>
    </view>

    <!-- 卡片 1B：本机离线模式（支持展开输入同步口令） -->
    <view
      v-else
      class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col gap-3"
    >
      <view
        class="flex items-center justify-between gap-2"
        @click="showGuestBindBox = !showGuestBindBox"
      >
        <view class="flex items-center gap-2.5 min-w-0">
          <AppIcon name="cloud" :size="20" color="#7a736e" />
          <text class="text-base font-bold text-ink">本机离线模式</text>
          <text class="text-xs bg-gray-100 text-muted px-2 py-0.5 rounded-full font-mono">v0.3.9</text>
        </view>
        <view class="icon-btn icon-btn--sm icon-btn--soft">
          <AppIcon name="key" :size="17" color="#e06d3b" />
        </view>
      </view>
      <view v-if="showGuestBindBox" class="flex items-center gap-2 pt-1">
        <input
          v-model="loginCodeInput"
          password
          placeholder="输入同步口令"
          class="flex-1 min-w-0 bg-gray-50 rounded-xl px-3.5 text-base border border-gray-200 h-11"
          @confirm="handleOwnerLogin"
        />
        <view
          class="icon-btn icon-btn--lg icon-btn--brand"
          @click="handleOwnerLogin"
        >
          <AppIcon name="check" :size="20" color="#ffffff" :stroke-width="2.4" />
        </view>
      </view>
    </view>

    <!-- 卡片 2：分类标签管理 -->
    <view class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col gap-3.5">
      <view
        class="flex items-center justify-between gap-3"
        :class="{ 'pb-3.5 border-b border-gray-100': demoRecipesCount > 0 }"
        @click="goTagManage"
      >
        <view class="flex items-center gap-2.5 min-w-0">
          <AppIcon name="sliders" :size="20" color="#e06d3b" />
          <text class="text-base font-bold text-ink">
            分类标签（{{ recipeStore.managedTags.length }}）
          </text>
        </view>
        <AppIcon name="chevron-right" :size="20" color="#7a736e" />
      </view>

      <view
        v-if="demoRecipesCount > 0"
        class="flex items-center justify-between gap-3"
        @click="handleToggleHideDemos"
      >
        <text class="text-base font-bold text-ink">隐藏示例菜（{{ demoRecipesCount }}）</text>
        <view
          class="toggle-track shrink-0"
          :class="{ 'is-on': recipeStore.hideDemoRecipes }"
        >
          <view class="toggle-thumb" />
        </view>
      </view>
    </view>

    <!-- 卡片 3：常备底料库 -->
    <view class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col gap-3.5">
      <view class="flex items-center justify-between gap-2">
        <text class="text-base font-bold text-ink">
          常备底料（{{ kitchenStore.pantryStaples.length }}）
        </text>
        <view class="icon-btn icon-btn--sm icon-btn--muted" @click="confirmResetStaples">
          <AppIcon name="refresh" :size="16" color="#7a736e" />
        </view>
      </view>

      <view class="flex flex-wrap gap-2">
        <view
          v-for="s in kitchenStore.pantryStaples"
          :key="s"
          class="inline-flex items-center gap-1.5 text-sm bg-gray-100 text-ink px-3 py-1 rounded-full font-medium"
          @click="handleRemoveStaple(s)"
        >
          <text>{{ s }}</text>
          <AppIcon name="close" :size="14" color="#7a736e" />
        </view>
      </view>

      <view v-if="suggestedStaplePicks.length > 0" class="flex items-center gap-2 flex-wrap">
        <text
          v-for="pick in suggestedStaplePicks"
          :key="pick"
          class="px-3 py-1 rounded-full text-sm bg-brandLight text-brand font-medium"
          @click="handleAddStaple(pick)"
        >
          + {{ pick }}
        </text>
      </view>

      <view class="flex items-center gap-2.5">
        <input
          v-model="stapleInput"
          placeholder="新增常备调料（如：花椒、豆瓣酱）"
          class="flex-1 min-w-0 bg-gray-50 rounded-2xl px-3.5 text-base border border-gray-200 h-11"
          @confirm="handleAddStaple()"
        />
        <view
          class="icon-btn icon-btn--lg icon-btn--brand"
          @click="handleAddStaple()"
        >
          <AppIcon name="plus" :size="22" color="#ffffff" :stroke-width="2.4" />
        </view>
      </view>
    </view>

    <!-- 卡片 4：饮食忌口档案（按人名分组展示 + 人名与具体忌口分离填写） -->
    <view class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col gap-3.5">
      <view class="flex items-center justify-between gap-2">
        <view class="flex items-center gap-2">
          <AppIcon name="alert" :size="19" color="#d97706" />
          <text class="text-base font-bold text-ink">
            忌口档案（{{ authStore.tabooGroups.length }}人 · {{ authStore.friendTaboos.length }}项）
          </text>
        </view>
      </view>

      <view v-if="authStore.tabooGroups.length > 0" class="flex flex-col gap-2.5">
        <view
          v-for="group in authStore.tabooGroups"
          :key="group.person"
          class="bg-gray-50 rounded-2xl px-3.5 py-2.5 border border-gray-100 flex items-start gap-2.5"
        >
          <view
            class="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-sm font-bold shrink-0"
            :class="
              tabooPersonInput.trim() === group.person
                ? 'bg-brand text-white'
                : 'bg-white text-ink border border-gray-200'
            "
            @click="selectTabooPerson(group.person)"
          >
            <AppIcon
              name="user"
              :size="14"
              :color="tabooPersonInput.trim() === group.person ? '#ffffff' : '#e06d3b'"
            />
            <text>{{ group.person }}</text>
          </view>

          <view class="flex flex-wrap gap-2 flex-1 pt-0.5">
            <view
              v-for="it in group.items"
              :key="it.raw"
              class="inline-flex items-center gap-1.5 text-sm bg-amber-50 text-amber-800 border border-amber-200 px-3 py-0.5 rounded-full"
              @click="authStore.removeFriendTaboo(it.raw)"
            >
              <text>{{ it.label }}</text>
              <AppIcon name="close" :size="13" color="#92400e" />
            </view>
          </view>
        </view>
      </view>

      <!-- 人名 + 具体忌口分离双输入栏 -->
      <view class="flex items-center gap-2">
        <input
          v-model="tabooPersonInput"
          placeholder="人名(如小帅)"
          class="w-28 bg-gray-50 rounded-2xl px-3 text-base border border-gray-200 h-11 shrink-0 font-medium"
          maxlength="10"
        />
        <input
          v-model="tabooReasonInput"
          placeholder="忌口(如：香菜 葱)"
          class="flex-1 min-w-0 bg-gray-50 rounded-2xl px-3.5 text-base border border-gray-200 h-11"
          @confirm="handleAddTaboo"
        />
        <view
          class="icon-btn icon-btn--lg icon-btn--brand"
          @click="handleAddTaboo"
        >
          <AppIcon name="plus" :size="22" color="#ffffff" :stroke-width="2.4" />
        </view>
      </view>
    </view>

    <!-- 卡片 5：备份导出与恢复 -->
    <view class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col gap-3.5">
      <view class="flex items-center justify-between gap-2">
        <text class="text-base font-bold text-ink">
          备份与导出（{{ exportTargetList.length }}）
        </text>
        <view
          v-if="demoRecipesCount > 0"
          class="inline-flex items-center gap-1.5 text-sm text-muted"
          @click="onlyExportPrivate = !onlyExportPrivate"
        >
          <view class="mini-check" :class="{ 'is-checked': onlyExportPrivate }">
            <view v-if="onlyExportPrivate" class="mini-check__tick" />
          </view>
          <text>仅自录({{ privateRecipesCount }})</text>
        </view>
      </view>

      <view class="flex gap-3">
        <view
          class="flex-1 bg-brand text-white py-3 rounded-2xl text-base font-bold shadow-sm flex items-center justify-center gap-2"
          @click="handleExportJson"
        >
          <AppIcon name="code" :size="19" color="#ffffff" />
          <text>JSON</text>
        </view>
        <view
          class="flex-1 bg-brandLight text-brand py-3 rounded-2xl text-base font-bold flex items-center justify-center gap-2"
          @click="handleExportMarkdown"
        >
          <AppIcon name="file-text" :size="19" color="#e06d3b" />
          <text>Markdown</text>
        </view>
        <view
          class="icon-btn icon-btn--lg icon-btn--muted"
          @click="showImportPanel = !showImportPanel"
        >
          <AppIcon :name="showImportPanel ? 'close' : 'upload'" :size="20" color="#262322" />
        </view>
      </view>

      <view v-if="showImportPanel" class="pt-3 border-t border-gray-100 flex flex-col gap-3">
        <textarea
          v-model="importJsonText"
          class="w-full h-36 bg-gray-50 rounded-2xl p-3 text-sm leading-relaxed border border-gray-200"
          placeholder="粘贴 JSON 备份文本..."
          maxlength="200000"
        />
        <view class="flex gap-3">
          <view
            class="flex-1 bg-brand text-white text-center py-3 rounded-2xl text-base font-bold"
            @click="executeImport('merge')"
          >
            合并导入
          </view>
          <view
            class="flex-1 bg-red-50 text-red-500 text-center py-3 rounded-2xl text-base font-semibold border border-red-100"
            @click="confirmReplaceImport"
          >
            覆盖恢复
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

.toggle-track {
  width: 46px;
  height: 26px;
  border-radius: 9999px;
  background-color: #d6d0c9;
  padding: 3px;
  box-sizing: border-box;
  transition: background-color 0.2s ease;
}

.toggle-track.is-on {
  background-color: #e06d3b;
}

.toggle-thumb {
  width: 20px;
  height: 20px;
  border-radius: 9999px;
  background-color: #ffffff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.15);
  transition: transform 0.2s ease;
}

.toggle-track.is-on .toggle-thumb {
  transform: translateX(20px);
}

.mini-check {
  width: 17px;
  height: 17px;
  border-radius: 5px;
  border: 1.6px solid #bfb6ac;
  background-color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}

.mini-check.is-checked {
  background-color: #e06d3b;
  border-color: #e06d3b;
}

.mini-check__tick {
  width: 4.5px;
  height: 8px;
  border-right: 1.8px solid #ffffff;
  border-bottom: 1.8px solid #ffffff;
  transform: rotate(45deg);
  margin-bottom: 1.5px;
}
</style>
