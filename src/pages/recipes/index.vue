<script setup lang="ts">
import { computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import AppIcon from '@/components/AppIcon.vue'
import GlobalTimerBar from '@/components/GlobalTimerBar.vue'
import { useAuthStore } from '@/stores/auth'
import { useKitchenStore } from '@/stores/kitchen'
import { useRecipeStore } from '@/stores/recipe'
import { useTimerStore } from '@/stores/timer'

const authStore = useAuthStore()
const recipeStore = useRecipeStore()
const kitchenStore = useKitchenStore()
const timerStore = useTimerStore()

onShow(async () => {
  await authStore.initAuth()
  if (authStore.enforceFriendOrderingOnly()) return
  await Promise.all([
    recipeStore.ensureLoaded(),
    kitchenStore.ensureInitialized(),
    timerStore.initTimers(),
  ])
  if (authStore.canUseWorkspace) {
    kitchenStore.syncOrderTabBadge()
  }
})

const activeFilterLabels = computed(() => [
  ...(recipeStore.onlySignature ? ['★'] : []),
  ...recipeStore.selectedFilterTags,
])

const hasActiveFilter = computed(() => activeFilterLabels.value.length > 0)
const isMultiFiltered = computed(() => activeFilterLabels.value.length > 1)

function goDetail(id: string) {
  uni.navigateTo({ url: `/pages-recipe/detail/index?id=${id}` })
}

function goCreate() {
  uni.navigateTo({ url: '/pages-recipe/edit/index' })
}

function goEdit(id: string) {
  uni.navigateTo({ url: `/pages-recipe/edit/index?id=${id}` })
}

function goTagManage() {
  uni.navigateTo({ url: '/pages-recipe/tags/index' })
}

function goFridgeMatch() {
  uni.navigateTo({ url: '/pages-event/match/index' })
}

function getOrderedPortions(recipeId: string): number {
  const hit = kitchenStore.orderingEvent?.orderedDishes.find(d => d.recipeId === recipeId)
  return hit ? (hit.portions && hit.portions > 0 ? hit.portions : 1) : 0
}

async function handleQuickOrder(recipeId: string) {
  const res = await kitchenStore.quickToggleDishForOngoingEvent(recipeId)
  if (res.action === 'locked') {
    uni.showToast({
      title: `「${res.eventTitle}」已截单`,
      icon: 'none',
    })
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

function rollRandomToday() {
  const picks = recipeStore.pickRandomCombo()
  if (picks.length === 0) {
    uni.showToast({ title: '菜本暂无菜谱', icon: 'none' })
    return
  }
  const names = picks.map((p, idx) => `${idx + 1}. ${p.title}`).join('\n')
  uni.showModal({
    title: '今日随机灵感',
    content: names,
    confirmText: '加入菜单',
    cancelText: '换一组',
    success: async (res) => {
      if (res.confirm) {
        for (const p of picks) {
          await kitchenStore.addDishToEvent(p.id, '灵感抽卡')
        }
        uni.showToast({ title: '已加入菜单', icon: 'success' })
      } else if (res.cancel) {
        rollRandomToday()
      }
    },
  })
}
</script>

<template>
  <view class="home-layout">
    <view v-if="timerStore.hasTimers" class="px-3.5 pt-3 shrink-0">
      <GlobalTimerBar />
    </view>

    <!-- 顶部宽松图标工具栏：大字搜索框 + 纯图标操作按钮 -->
    <view class="top-toolbar flex items-center gap-2.5 px-3.5 py-2.5 bg-white shrink-0">
      <view class="search-box flex-1 min-w-0 flex items-center gap-2 px-3.5 rounded-2xl">
        <AppIcon name="search" :size="18" color="#8a827c" />
        <input
          v-model="recipeStore.keyword"
          class="flex-1 min-w-0 text-sm text-ink search-input"
          placeholder="菜名 / 食材 / 调料"
        />
        <view
          v-if="recipeStore.keyword"
          class="p-1"
          @click="recipeStore.keyword = ''"
        >
          <AppIcon name="close" :size="16" color="#8a827c" />
        </view>
      </view>

      <view class="icon-btn icon-btn--soft" @click="rollRandomToday">
        <AppIcon name="dice" :size="20" color="#e06d3b" />
      </view>

      <view
        v-if="authStore.canUseWorkspace"
        class="icon-btn icon-btn--muted relative"
        @click="goFridgeMatch"
      >
        <AppIcon name="fridge" :size="20" color="#262322" />
        <text
          v-if="kitchenStore.fridgeMatches.length > 0"
          class="match-badge"
        >
          {{ kitchenStore.fridgeMatches.length }}
        </text>
      </view>

      <view
        v-if="authStore.canUseWorkspace"
        class="icon-btn icon-btn--brand shadow-sm"
        @click="goCreate"
      >
        <AppIcon name="plus" :size="22" color="#ffffff" :stroke-width="2.4" />
      </view>
    </view>

    <!-- 主体双栏区：加宽左栏（大号触控区） + 宽松大字菜谱卡片 -->
    <view class="flex-1 flex min-h-0 overflow-hidden">
      <view class="sidebar-col shrink-0 flex flex-col">
        <scroll-view scroll-y class="flex-1 min-h-0">
          <view
            class="sidebar-item"
            :class="{ 'is-active': !hasActiveFilter }"
            @click="recipeStore.clearFilters()"
          >
            <view class="tag-checkbox-zone" @click.stop="recipeStore.clearFilters()">
              <view class="tag-checkbox" :class="{ 'is-checked': !hasActiveFilter }">
                <view v-if="!hasActiveFilter" class="tag-checkbox__tick" />
              </view>
            </view>
            <text class="sidebar-label truncate">全部</text>
          </view>

          <view
            class="sidebar-item"
            :class="{ 'is-active': recipeStore.onlySignature }"
            @click="recipeStore.handleSignatureClick()"
          >
            <view class="tag-checkbox-zone" @click.stop="recipeStore.toggleSignatureCheck()">
              <view class="tag-checkbox" :class="{ 'is-checked': recipeStore.onlySignature }">
                <view v-if="recipeStore.onlySignature" class="tag-checkbox__tick" />
              </view>
            </view>
            <view class="sidebar-label flex items-center gap-1.5 min-w-0">
              <AppIcon
                name="star-fill"
                :size="15"
                :color="recipeStore.onlySignature ? '#e06d3b' : '#d97706'"
              />
              <text class="truncate">招牌</text>
            </view>
          </view>

          <view
            v-for="tag in recipeStore.allIngredientTags"
            :key="tag"
            class="sidebar-item"
            :class="{ 'is-active': recipeStore.selectedFilterTags.includes(tag) }"
            @click="recipeStore.handleTagClick(tag)"
          >
            <view
              class="tag-checkbox-zone"
              @click.stop="recipeStore.toggleTagCheck(tag)"
            >
              <view
                class="tag-checkbox"
                :class="{ 'is-checked': recipeStore.selectedFilterTags.includes(tag) }"
              >
                <view
                  v-if="recipeStore.selectedFilterTags.includes(tag)"
                  class="tag-checkbox__tick"
                />
              </view>
            </view>
            <text class="sidebar-label truncate">{{ tag }}</text>
          </view>
        </scroll-view>

        <view
          v-if="authStore.canUseWorkspace"
          class="sidebar-manage shrink-0 flex items-center justify-center"
          @click="goTagManage"
        >
          <view class="icon-btn icon-btn--ghost">
            <AppIcon name="sliders" :size="18" color="#e06d3b" />
          </view>
        </view>
      </view>

      <!-- 右栏：已完成 / 暂存草稿 分段视图 + 宽松大字菜谱列表 -->
      <scroll-view scroll-y class="recipe-pane flex-1 min-w-0">
        <view class="recipe-pane-body p-3.5 pb-10">
          <!-- 顶部已完成 vs 暂存切换条 -->
          <view class="flex items-center bg-white rounded-2xl p-1 mb-3 shadow-sm border border-gray-100 gap-1">
            <view
              class="flex-1 py-2 rounded-xl text-sm font-bold text-center flex items-center justify-center gap-1.5"
              :class="
                recipeStore.statusFilter === 'completed'
                  ? 'bg-brand text-white'
                  : 'text-muted'
              "
              @click="recipeStore.statusFilter = 'completed'"
            >
              <AppIcon
                name="check"
                :size="16"
                :color="recipeStore.statusFilter === 'completed' ? '#ffffff' : '#7a736e'"
                :stroke-width="2.4"
              />
              <text>已完成 ({{ recipeStore.completedRecipes.length }})</text>
            </view>
            <view
              class="flex-1 py-2 rounded-xl text-sm font-bold text-center flex items-center justify-center gap-1.5"
              :class="
                recipeStore.statusFilter === 'draft'
                  ? 'bg-amber-500 text-white'
                  : 'text-muted'
              "
              @click="recipeStore.statusFilter = 'draft'"
            >
              <AppIcon
                name="archive"
                :size="16"
                :color="recipeStore.statusFilter === 'draft' ? '#ffffff' : '#7a736e'"
              />
              <text>暂存 ({{ recipeStore.draftRecipes.length }})</text>
            </view>
          </view>

          <view
            v-if="isMultiFiltered"
            class="flex items-center justify-between bg-brandLight rounded-2xl px-3.5 py-2 mb-3 text-sm"
          >
            <text class="text-brand font-semibold truncate mr-2">
              {{ activeFilterLabels.join(' + ') }}（{{ recipeStore.visibleRecipes.length }}）
            </text>
            <view class="p-1 shrink-0" @click="recipeStore.clearFilters()">
              <AppIcon name="close" :size="16" color="#e06d3b" />
            </view>
          </view>

          <!-- 空结果提示（仅在数据完成加载后展示，避免首屏加载瞬间闪烁与布局偏移 CLS） -->
          <view
            v-if="recipeStore.loaded && recipeStore.visibleRecipes.length === 0"
            class="bg-white rounded-2xl p-8 text-center text-sm text-muted shadow-sm flex flex-col items-center gap-4"
          >
            <text class="leading-relaxed">
              {{
                recipeStore.statusFilter === 'draft'
                  ? recipeStore.draftRecipes.length === 0
                    ? '暂无未完成暂存的草稿菜谱'
                    : '该筛选条件下暂无暂存草稿'
                  : recipeStore.completedRecipes.length === 0
                    ? '暂无已完成菜谱，点击右上角 + 录入吧'
                    : isMultiFiltered
                      ? '没有同时包含所选全部标签的菜谱'
                      : '该分类下暂无菜谱'
              }}
            </text>
            <view
              v-if="recipeStore.completedRecipes.length === 0 && recipeStore.statusFilter === 'completed' && authStore.canUseWorkspace"
              class="icon-btn icon-btn--lg icon-btn--brand shadow"
              @click="goCreate"
            >
              <AppIcon name="plus" :size="24" color="#ffffff" :stroke-width="2.4" />
            </view>
          </view>

          <!-- 宽松大字菜谱卡片列表（手机单列，平板自动切换双列/三列网格） -->
          <view v-else-if="recipeStore.visibleRecipes.length > 0" class="recipe-card-grid">
            <view
              v-for="item in recipeStore.visibleRecipes"
              :key="item.id"
              class="recipe-card-item bg-white rounded-2xl px-3.5 py-3.5 shadow-sm flex items-center gap-3 border"
              :class="item.isDraft ? 'border-amber-200' : 'border-gray-100'"
              @click="goDetail(item.id)"
            >
              <image
                v-if="item.coverImage"
                :src="item.coverImage"
                mode="aspectFill"
                class="w-14 h-14 rounded-xl shrink-0"
              />

              <view class="flex-1 min-w-0">
                <view class="flex items-center gap-2 min-w-0">
                  <text class="text-base font-bold text-ink truncate">{{ item.title }}</text>
                  <text
                    v-if="item.isDraft"
                    class="text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-semibold shrink-0"
                  >
                    暂存
                  </text>
                  <AppIcon
                    v-if="item.isSignature"
                    name="star-fill"
                    :size="16"
                    color="#e06d3b"
                  />
                </view>

                <view class="flex flex-wrap items-center gap-1.5 mt-2">
                  <text
                    v-if="item.isDraft"
                    class="text-xs text-amber-700 bg-amber-50 px-2 py-0.5 rounded-lg"
                  >
                    {{ item.steps.length > 0 ? `${item.steps.length}步` : '待补做法' }}
                  </text>
                  <text
                    v-for="t in item.tags"
                    :key="t"
                    class="text-sm px-2.5 py-0.5 rounded-lg"
                    :class="
                      recipeStore.selectedFilterTags.includes(t)
                        ? 'bg-brandLight text-brand font-semibold'
                        : 'bg-gray-100 text-muted'
                    "
                  >
                    {{ t }}
                  </text>
                </view>
              </view>

              <!-- 右侧操作钮：已完成菜谱可直接 + 点菜；暂存草稿直接点铅笔继续编辑 -->
              <view
                v-if="authStore.canUseWorkspace"
                class="quick-add-zone"
                @click.stop="item.isDraft ? goEdit(item.id) : handleQuickOrder(item.id)"
              >
                <view
                  v-if="item.isDraft"
                  class="icon-btn icon-btn--sm icon-btn--warn"
                >
                  <AppIcon name="edit" :size="17" color="#b45309" />
                </view>
                <view
                  v-else
                  class="quick-add-btn"
                  :class="{ 'is-ordered': kitchenStore.orderingDishIds.has(item.id) }"
                >
                  <text v-if="getOrderedPortions(item.id) > 1" class="quick-add-count">
                    ×{{ getOrderedPortions(item.id) }}
                  </text>
                  <AppIcon
                    v-else-if="kitchenStore.orderingDishIds.has(item.id)"
                    name="check"
                    :size="18"
                    color="#ffffff"
                    :stroke-width="2.5"
                  />
                  <AppIcon
                    v-else
                    name="plus"
                    :size="18"
                    color="#e06d3b"
                    :stroke-width="2.4"
                  />
                </view>
              </view>
            </view>
          </view>
        </view>
      </scroll-view>
    </view>
  </view>
</template>

<style scoped>
.home-layout {
  height: calc(100vh - var(--window-top, 0px) - var(--window-bottom, 0px));
  /* #ifdef H5 */
  height: calc(100dvh - var(--window-top, 0px) - var(--window-bottom, 0px));
  /* #endif */
  width: 100%;
  max-width: 1200px;
  margin-left: auto;
  margin-right: auto;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background-color: #f7f4ef;
}

.top-toolbar {
  border-bottom: 1px solid #ece7df;
}

.search-box {
  height: 40px;
  background-color: #f4f1ec;
  border: 1px solid #e6e0d8;
}

.search-input {
  height: 40px;
}

.match-badge {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 18px;
  height: 18px;
  padding: 0 4px;
  border-radius: 9999px;
  background-color: #e06d3b;
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  line-height: 18px;
  text-align: center;
  box-sizing: border-box;
}

.sidebar-col {
  width: 114px;
  height: 100%;
  background-color: #f1ede6;
  border-right: 1px solid #e6e0d6;
}

@media (max-width: 359px) {
  .sidebar-col {
    width: 96px;
  }
}

@media (min-width: 768px) {
  .sidebar-col {
    width: 158px;
  }
}

.sidebar-item {
  font-size: 14px;
  color: #57514c;
  border-bottom: 1px solid rgba(0, 0, 0, 0.04);
  display: flex;
  align-items: center;
}

.sidebar-item.is-active {
  background-color: #ffffff;
  color: #e06d3b;
  font-weight: 700;
}

.tag-checkbox-zone {
  padding: 13px 6px 13px 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.sidebar-label {
  flex: 1;
  min-width: 0;
  padding: 13px 8px 13px 2px;
}

.tag-checkbox {
  width: 17px;
  height: 17px;
  border-radius: 5px;
  border: 1.6px solid #bfb6ac;
  background-color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-sizing: border-box;
  transition: all 0.15s ease;
}

.tag-checkbox.is-checked {
  background-color: #e06d3b;
  border-color: #e06d3b;
}

.tag-checkbox__tick {
  width: 4.5px;
  height: 8px;
  border-right: 2px solid #ffffff;
  border-bottom: 2px solid #ffffff;
  transform: rotate(45deg);
  margin-bottom: 1.5px;
}

.sidebar-manage {
  padding: 10px;
  border-top: 1px solid #e6e0d6;
  background-color: #f1ede6;
}

.recipe-pane {
  height: 100%;
}

.recipe-card-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}

@media (min-width: 768px) {
  .recipe-card-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/* #ifdef H5 */
.recipe-pane-body {
  container: recipe-list / inline-size;
}

@container recipe-list (inline-size > 34rem) {
  .recipe-card-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container recipe-list (inline-size > 56rem) {
  .recipe-card-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.recipe-card-item:nth-child(n + 12) {
  content-visibility: auto;
  contain-intrinsic-block-size: auto 5.2rem;
}
/* #endif */

.quick-add-zone {
  padding: 4px 0 4px 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.quick-add-btn {
  width: 34px;
  height: 34px;
  border-radius: 9999px;
  border: 1.6px solid #e06d3b;
  background-color: #fff3ec;
  color: #e06d3b;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  transition: all 0.15s ease;
}

.quick-add-btn.is-ordered {
  background-color: #e06d3b;
  border-color: #e06d3b;
  color: #ffffff;
}

.quick-add-count {
  font-size: 13px;
  line-height: 1;
  font-weight: 700;
}
</style>
