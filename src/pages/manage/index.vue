<script setup lang="ts">
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { deviceAdapter } from '@/adapters/device'
import { repository } from '@/adapters/repository'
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
const tabooInput = ref('')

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
    uni.showToast({ title: '请输入主理人登录口令', icon: 'none' })
    return
  }
  const res = await authStore.claimOwnerDevice(loginCodeInput.value)
  if (res.ok) {
    loginCodeInput.value = ''
    await Promise.all([
      recipeStore.ensureLoaded(),
      kitchenStore.ensureInitialized(),
      kitchenStore.refreshEventsAndTaboos(),
    ])
    uni.showToast({ title: '欢迎回来，主理人！', icon: 'success' })
  } else {
    uni.showToast({ title: res.message || '登录口令不正确', icon: 'none' })
  }
}

async function copyPasscode() {
  if (!authStore.ownerClaimCode) return
  const ok = await deviceAdapter.copyText(authStore.ownerClaimCode)
  if (ok) {
    uni.showToast({ title: '主理人登录口令已复制', icon: 'success' })
  }
}

async function handleSaveNewPasscode() {
  const res = await authStore.updateOwnerPasscode(newPasscodeInput.value)
  if (res.ok) {
    newPasscodeInput.value = ''
    showPasscodeEdit.value = false
    uni.showToast({ title: '登录口令已更新', icon: 'success' })
  } else {
    uni.showToast({ title: res.message || '修改失败', icon: 'none' })
  }
}

async function handleLogoutToGuest() {
  await authStore.switchRole('guest')
  uni.showToast({ title: '已退出主理人状态', icon: 'none' })
}

async function handleSyncFromCloud() {
  await kitchenStore.refreshEventsAndTaboos()
  uni.showToast({ title: '已从云端同步最新数据', icon: 'success' })
}

function goTagManage() {
  uni.navigateTo({ url: '/pages-recipe/tags/index' })
}

async function handleToggleHideDemos() {
  const next = !recipeStore.hideDemoRecipes
  await recipeStore.setHideDemoRecipes(next)
  uni.showToast({
    title: next ? '已隐藏内置示例菜（访客态仍保留展示）' : '已恢复显示内置示例菜',
    icon: 'none',
  })
}

async function handleAddStaple(name?: string) {
  const raw = name ?? stapleInput.value
  if (!raw.trim()) return
  const res = await kitchenStore.addPantryStaple(raw)
  if (!name) stapleInput.value = ''
  if (res.ok) {
    uni.showToast({ title: `已将「${res.standardName}」设为常备底料`, icon: 'none' })
  } else if (res.standardName) {
    uni.showToast({ title: `「${res.standardName}」已在常备库中`, icon: 'none' })
  }
}

async function handleRemoveStaple(name: string) {
  await kitchenStore.removePantryStaple(name)
  uni.showToast({ title: `已移出「${name}」，后续买菜将提醒采购`, icon: 'none' })
}

function confirmResetStaples() {
  uni.showModal({
    title: '恢复默认常备底料',
    content: '确定将常备底料库恢复为初始默认的家常油盐葱姜蒜吗？',
    success: async (res) => {
      if (res.confirm) {
        await kitchenStore.resetDefaultPantryStaples()
        uni.showToast({ title: '已恢复默认常备底料', icon: 'success' })
      }
    },
  })
}

async function handleAddTaboo() {
  const ok = await authStore.addFriendTaboo(tabooInput.value)
  if (ok) {
    tabooInput.value = ''
  } else if (tabooInput.value.trim()) {
    uni.showToast({ title: '该条忌口已存在', icon: 'none' })
  }
}

async function handleExportJson() {
  await recipeStore.ensureLoaded()
  if (exportTargetList.value.length === 0) {
    uni.showToast({ title: '当前无可导出的菜谱', icon: 'none' })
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
      title: `已复制 ${exportTargetList.value.length} 道菜完整 JSON 备份`,
      icon: 'success',
    })
  }
}

async function handleExportMarkdown() {
  await recipeStore.ensureLoaded()
  if (exportTargetList.value.length === 0) {
    uni.showToast({ title: '当前无可导出的菜谱', icon: 'none' })
    return
  }
  const md = formatRecipesToMarkdown(exportTargetList.value)
  const ok = await deviceAdapter.copyText(md)
  if (ok) {
    uni.showToast({
      title: `已复制 ${exportTargetList.value.length} 道菜 Markdown，可直接粘贴进 Obsidian`,
      icon: 'success',
    })
  }
}

async function executeImport(mode: 'merge' | 'replace') {
  const parsed = parseBackupPayload(importJsonText.value)
  if (!parsed.ok) {
    uni.showToast({ title: parsed.message || '导入解析失败', icon: 'none' })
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
    title: `${mode === 'replace' ? '覆盖恢复' : '合并导入'}成功（${count} 道菜谱）`,
    icon: 'success',
  })
}

function confirmReplaceImport() {
  const parsed = parseBackupPayload(importJsonText.value)
  if (!parsed.ok) {
    uni.showToast({ title: parsed.message || '导入解析失败', icon: 'none' })
    return
  }
  uni.showModal({
    title: '全量覆盖恢复',
    content: `将使用备份中的 ${parsed.recipes.length} 道菜谱覆盖当前自定义菜谱，确定继续吗？`,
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
  <!-- 受邀好友固定在独立点菜页，不暴露管理工作台 -->
  <view v-if="!authStore.canUseWorkspace" class="p-5">
    <view class="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 text-center text-xs text-muted">
      正在进入聚餐点菜页...
    </view>
  </view>

  <!-- 厨房管理与偏好设置工作台（主理人云端互通 / 访客本机离线模式） -->
  <view v-else class="page-wrap px-3 py-2.5 flex flex-col gap-2.5">
    <GlobalTimerBar />

    <!-- 卡片 1A：主理人身份、登录口令与云同步 -->
    <view
      v-if="authStore.isOwner"
      class="bg-white rounded-xl p-3.5 shadow-sm border border-gray-100 flex flex-col gap-2"
    >
      <view class="flex items-center justify-between gap-2">
        <view class="flex items-center gap-2 min-w-0">
          <text class="text-sm font-bold text-ink">厨房主理人（已登录）</text>
          <text
            class="text-xs px-2 py-0.2 rounded-full font-semibold shrink-0"
            :class="
              isCloudOnline
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-gray-100 text-muted'
            "
          >
            {{ isCloudOnline ? '云端互通' : '本地模式' }}
          </text>
        </view>

        <view class="flex items-center gap-1.5 shrink-0">
          <text
            v-if="isCloudOnline"
            class="text-xs bg-gray-100 text-ink px-2 py-0.5 rounded-lg font-medium"
            @click="handleSyncFromCloud"
          >
            ↻ 同步
          </text>
          <text
            class="text-xs text-muted px-2 py-0.5 rounded-lg bg-gray-50"
            @click="handleLogoutToGuest"
          >
            退出
          </text>
        </view>
      </view>

      <view class="pt-2 border-t border-gray-100 text-xs flex items-center justify-between gap-2">
        <text class="text-muted truncate">
          登录口令：<text class="font-bold text-brand">{{ authStore.ownerClaimCode }}</text>
        </text>
        <view class="flex items-center gap-2 shrink-0">
          <text class="text-brand font-semibold" @click="copyPasscode">复制</text>
          <text
            class="text-ink font-medium"
            @click="showPasscodeEdit = !showPasscodeEdit"
          >
            {{ showPasscodeEdit ? '收起' : '修改口令' }}
          </text>
        </view>
      </view>

      <view v-if="showPasscodeEdit" class="flex items-center gap-1.5 pt-1">
        <input
          v-model="newPasscodeInput"
          placeholder="设置好记的新登录口令（至少 4 位）"
          class="flex-1 min-w-0 bg-gray-50 rounded-lg px-2.5 py-1 text-xs border border-gray-200"
          @confirm="handleSaveNewPasscode"
        />
        <text
          class="bg-brand text-white px-3 py-1 rounded-lg text-xs font-semibold shrink-0"
          @click="handleSaveNewPasscode"
        >
          保存
        </text>
      </view>
    </view>

    <!-- 卡片 1B：本机离线菜本模式（支持按需展开口令连接已有私房厨房） -->
    <view
      v-else
      class="bg-white rounded-xl p-3.5 shadow-sm border border-gray-100 flex flex-col gap-2"
    >
      <view class="flex items-center justify-between gap-2">
        <view class="flex items-center gap-2 min-w-0">
          <text class="text-sm font-bold text-ink">存储模式</text>
          <text class="text-xs px-2 py-0.2 rounded-full font-semibold bg-gray-100 text-muted shrink-0">
            本机离线保存
          </text>
        </view>
        <text
          class="text-xs text-brand font-semibold shrink-0"
          @click="showGuestBindBox = !showGuestBindBox"
        >
          {{ showGuestBindBox ? '收起 ▲' : '同步已有云端菜本 ▾' }}
        </text>
      </view>
      <view class="text-xs text-muted leading-snug">
        当前食谱、备菜计划与采购清单自动保存在本机。若你已在其他设备创建私房厨房，可输入同步口令跨设备互通。
      </view>
      <view v-if="showGuestBindBox" class="flex items-center gap-1.5 pt-1">
        <input
          v-model="loginCodeInput"
          password
          placeholder="输入主理人同步口令"
          class="flex-1 min-w-0 bg-gray-50 rounded-lg px-2.5 py-1.5 text-xs border border-gray-200"
          @confirm="handleOwnerLogin"
        />
        <text
          class="bg-brand text-white px-3 py-1.5 rounded-lg text-xs font-bold shrink-0"
          @click="handleOwnerLogin"
        >
          连接
        </text>
      </view>
    </view>

    <!-- 卡片 2：菜本显示偏好与分类标签管理 -->
    <view class="bg-white rounded-xl p-3.5 shadow-sm border border-gray-100 flex flex-col gap-3">
      <view
        class="flex items-center justify-between gap-2"
        :class="{ 'pb-2.5 border-b border-gray-100': demoRecipesCount > 0 }"
        @click="goTagManage"
      >
        <view class="min-w-0">
          <view class="text-sm font-bold text-ink">食材分类标签管理</view>
          <view class="text-xs text-muted mt-0.5">
            共 {{ recipeStore.managedTags.length }} 个 Emoji 标签 · 支持增删、改名联动与排序
          </view>
        </view>
        <text class="text-brand font-bold shrink-0">管理 ➔</text>
      </view>

      <view
        v-if="demoRecipesCount > 0"
        class="flex items-center justify-between gap-3"
        @click="handleToggleHideDemos"
      >
        <view class="flex-1 min-w-0">
          <view class="text-sm font-bold text-ink">隐藏内置示例菜（{{ demoRecipesCount }} 道）</view>
          <view class="text-xs text-muted mt-0.5 leading-snug">
            当前自录私房菜 {{ privateRecipesCount }} 道；开启后你的菜本与群点菜页仅显示自录菜（未登录访客仍可见示例菜）
          </view>
        </view>

        <view
          class="toggle-track shrink-0"
          :class="{ 'is-on': recipeStore.hideDemoRecipes }"
        >
          <view class="toggle-thumb" />
        </view>
      </view>
    </view>

    <!-- 卡片 3：可编辑的厨房常备底料库 -->
    <view class="bg-white rounded-xl p-3.5 shadow-sm border border-gray-100 flex flex-col gap-2.5">
      <view class="flex items-center justify-between gap-2">
        <text class="text-sm font-bold text-ink">
          厨房常备底料库（{{ kitchenStore.pantryStaples.length }} 项）
        </text>
        <text
          class="text-xs text-muted underline shrink-0"
          @click="confirmResetStaples"
        >
          恢复默认
        </text>
      </view>

      <view class="text-xs text-muted leading-snug">
        在此列表内的底料汇总买菜清单时默认折叠免买；点 ✕ 移出后每次都会提醒采购。
      </view>

      <view class="flex flex-wrap gap-1.5">
        <view
          v-for="s in kitchenStore.pantryStaples"
          :key="s"
          class="inline-flex items-center gap-1 text-xs bg-gray-100 text-ink px-2.5 py-0.5 rounded-full font-medium"
        >
          <text>{{ s }}</text>
          <text
            class="text-muted font-bold pl-0.5"
            @click="handleRemoveStaple(s)"
          >
            ✕
          </text>
        </view>
      </view>

      <view v-if="suggestedStaplePicks.length > 0" class="flex items-center gap-1 flex-wrap pt-1">
        <text class="text-xs text-muted">快捷加入常备：</text>
        <text
          v-for="pick in suggestedStaplePicks"
          :key="pick"
          class="px-2 py-0.5 rounded-full text-xs bg-brandLight text-brand font-medium"
          @click="handleAddStaple(pick)"
        >
          + {{ pick }}
        </text>
      </view>

      <view class="flex items-center gap-1.5">
        <input
          v-model="stapleInput"
          placeholder="添加家里常备调料/干货（如：花椒、鸡精）"
          class="flex-1 min-w-0 bg-gray-50 rounded-lg px-2.5 py-1 text-xs border border-gray-200"
          @confirm="handleAddStaple()"
        />
        <text
          class="bg-brand text-white px-2.5 py-1 rounded-lg text-xs font-semibold shrink-0"
          @click="handleAddStaple()"
        >
          + 添加
        </text>
      </view>
    </view>

    <!-- 卡片 4：好友饮食忌口档案 -->
    <view class="bg-white rounded-xl p-3.5 shadow-sm border border-gray-100 flex flex-col gap-2">
      <view class="text-sm font-bold text-ink">
        好友饮食忌口档案（{{ authStore.friendTaboos.length }} 条）
      </view>
      <view class="flex flex-wrap gap-1.5">
        <view
          v-for="t in authStore.friendTaboos"
          :key="t"
          class="inline-flex items-center gap-1 text-xs bg-amber-50 text-amber-800 border border-amber-200 px-2.5 py-0.5 rounded-full"
        >
          <text>{{ t }}</text>
          <text
            class="text-muted font-bold pl-0.5"
            @click="authStore.removeFriendTaboo(t)"
          >
            ✕
          </text>
        </view>
        <text v-if="authStore.friendTaboos.length === 0" class="text-xs text-muted">
          暂未记录好友忌口（群友点菜时提交的忌口也会自动汇总到这里）
        </text>
      </view>
      <view class="flex items-center gap-1.5 pt-0.5">
        <input
          v-model="tabooInput"
          placeholder="如：小美：不吃辣 / 阿杰：不吃香菜"
          class="flex-1 min-w-0 bg-gray-50 rounded-lg px-2.5 py-1 text-xs border border-gray-200"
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

    <!-- 卡片 5：数据防丢备份、Obsidian Markdown 导出与 JSON 导入恢复 -->
    <view class="bg-white rounded-xl p-3.5 shadow-sm border border-gray-100 flex flex-col gap-2.5">
      <view class="flex items-center justify-between gap-2">
        <text class="text-sm font-bold text-ink">数据备份与 Obsidian 导出</text>
        <view
          class="inline-flex items-center gap-1 text-xs text-muted"
          @click="onlyExportPrivate = !onlyExportPrivate"
        >
          <view class="mini-check" :class="{ 'is-checked': onlyExportPrivate }">
            <view v-if="onlyExportPrivate" class="mini-check__tick" />
          </view>
          <text>仅导出自录菜({{ privateRecipesCount }})</text>
        </view>
      </view>

      <view class="text-xs text-muted leading-snug">
        当前待导出 {{ exportTargetList.length }} 道菜谱：JSON 含完整菜谱/标签/常备料/忌口可用于无损迁移恢复；Markdown 排版可直接粘贴进 Obsidian 笔记库。
      </view>

      <view class="flex gap-2">
        <view
          class="flex-1 bg-brand text-white text-center py-2 rounded-xl text-xs font-bold shadow-sm"
          @click="handleExportJson"
        >
          📋 复制 JSON 备份
        </view>
        <view
          class="flex-1 bg-brandLight text-brand text-center py-2 rounded-xl text-xs font-bold"
          @click="handleExportMarkdown"
        >
          📝 导出 Markdown
        </view>
      </view>

      <view
        class="bg-gray-50 text-ink text-center py-1.5 rounded-xl text-xs font-semibold border border-gray-200"
        @click="showImportPanel = !showImportPanel"
      >
        {{ showImportPanel ? '收起导入面板 ▲' : '📥 粘贴 JSON 备份导入恢复 ▼' }}
      </view>

      <view v-if="showImportPanel" class="pt-2 border-t border-gray-100 flex flex-col gap-2">
        <textarea
          v-model="importJsonText"
          class="w-full h-32 bg-gray-50 rounded-xl p-2.5 text-xs leading-relaxed border border-gray-200"
          placeholder="在此粘贴之前导出的 JSON 备份文本（支持完整备份包或纯菜谱数组）..."
          maxlength="200000"
        />
        <view class="flex gap-2">
          <view
            class="flex-1 bg-brand text-white text-center py-2 rounded-xl text-xs font-bold"
            @click="executeImport('merge')"
          >
            合并导入（推荐）
          </view>
          <view
            class="flex-1 bg-red-50 text-red-500 text-center py-2 rounded-xl text-xs font-semibold border border-red-100"
            @click="confirmReplaceImport"
          >
            全量覆盖恢复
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

.toggle-track {
  width: 40px;
  height: 22px;
  border-radius: 9999px;
  background-color: #d6d0c9;
  padding: 2px;
  box-sizing: border-box;
  transition: background-color 0.2s ease;
}

.toggle-track.is-on {
  background-color: #e06d3b;
}

.toggle-thumb {
  width: 18px;
  height: 18px;
  border-radius: 9999px;
  background-color: #ffffff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.15);
  transition: transform 0.2s ease;
}

.toggle-track.is-on .toggle-thumb {
  transform: translateX(18px);
}

.mini-check {
  width: 14px;
  height: 14px;
  border-radius: 4px;
  border: 1.5px solid #c7bfb6;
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
  width: 4px;
  height: 7px;
  border-right: 1.6px solid #ffffff;
  border-bottom: 1.6px solid #ffffff;
  transform: rotate(45deg);
  margin-bottom: 1px;
}
</style>
