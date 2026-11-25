<script setup lang="ts">
import { computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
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
  await Promise.all([
    recipeStore.ensureLoaded(),
    kitchenStore.ensureInitialized(),
    timerStore.initTimers(),
  ])
})

const hasActiveFilter = computed(
  () => recipeStore.selectedFilterTags.length > 0 || recipeStore.onlySignature,
)

function goDetail(id: string) {
  uni.navigateTo({ url: `/pages-recipe/detail/index?id=${id}` })
}

function goCreate() {
  uni.navigateTo({ url: '/pages-recipe/edit/index' })
}

function goTagManage() {
  uni.navigateTo({ url: '/pages-recipe/tags/index' })
}

function goFridgeMatch() {
  uni.navigateTo({ url: '/pages-event/match/index' })
}

function rollRandomToday() {
  const picks = recipeStore.pickRandomCombo()
  if (picks.length === 0) return
  const names = picks.map((p, idx) => `${idx + 1}. ${p.title}`).join('\n')
  uni.showModal({
    title: '今天吃这组怎样？',
    content: names,
    confirmText: '加入点菜',
    cancelText: '再摇一次',
    success: async (res) => {
      if (res.confirm) {
        for (const p of picks) {
          await kitchenStore.addDishToEvent(p.id, '灵感抽卡')
        }
        uni.showToast({ title: '已加入点菜池', icon: 'success' })
      } else if (res.cancel) {
        rollRandomToday()
      }
    },
  })
}
</script>

<template>
  <view class="home-layout">
    <!-- 全局保留的烹饪定时悬浮栏 -->
    <view v-if="timerStore.hasTimers" class="px-2.5 pt-2 shrink-0">
      <GlobalTimerBar />
    </view>

    <!-- 顶部单行紧凑工具栏 -->
    <view class="top-toolbar flex items-center gap-1.5 px-2.5 py-1.5 bg-white shrink-0">
      <input
        v-model="recipeStore.keyword"
        class="flex-1 bg-gray-50 rounded-lg px-2.5 py-1 text-xs border border-gray-200 h-7"
        placeholder="搜菜名 / 食材 / 调料"
      />
      <text
        class="bg-brandLight text-brand px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap"
        @click="rollRandomToday"
      >
        抽菜
      </text>
      <text
        class="bg-gray-100 text-ink px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap"
        @click="goFridgeMatch"
      >
        配菜({{ kitchenStore.fridgeMatches.length }})
      </text>
      <text
        v-if="authStore.isOwner"
        class="bg-brand text-white px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap"
        @click="goCreate"
      >
        +录菜
      </text>
    </view>

    <!-- 主体双栏区：左侧纵向食材标签栏（默认单选，按钮切换多选） + 右侧菜谱列表 -->
    <view class="flex-1 flex min-h-0 overflow-hidden">
      <!-- 左栏：顶部固定单/多选切换按钮 + 下方独立滚动标签列表 -->
      <view class="sidebar-col shrink-0 flex flex-col">
        <view class="sidebar-mode-bar shrink-0">
          <view
            class="mode-btn"
            :class="{ 'is-multi': recipeStore.isMultiSelect }"
            @click="recipeStore.toggleMultiSelectMode()"
          >
            <text>{{ recipeStore.isMultiSelect ? '✓ 多选模式' : '切换多选' }}</text>
          </view>
        </view>

        <scroll-view scroll-y class="flex-1 min-h-0">
          <view
            class="sidebar-item"
            :class="{ 'is-active': !hasActiveFilter }"
            @click="recipeStore.clearFilters()"
          >
            <view class="tag-checkbox" :class="{ 'is-checked': !hasActiveFilter }">
              <view v-if="!hasActiveFilter" class="tag-checkbox__tick" />
            </view>
            <text class="truncate">全部</text>
          </view>

          <view
            class="sidebar-item"
            :class="{ 'is-active': recipeStore.onlySignature }"
            @click="recipeStore.handleSignatureClick()"
          >
            <view class="tag-checkbox" :class="{ 'is-checked': recipeStore.onlySignature }">
              <view v-if="recipeStore.onlySignature" class="tag-checkbox__tick" />
            </view>
            <text class="truncate">招牌</text>
          </view>

          <view
            v-for="tag in recipeStore.allIngredientTags"
            :key="tag"
            class="sidebar-item"
            :class="{ 'is-active': recipeStore.selectedFilterTags.includes(tag) }"
            @click="recipeStore.handleTagClick(tag)"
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
            <text class="truncate">{{ tag }}</text>
          </view>

          <view
            v-if="authStore.isOwner"
            class="sidebar-manage"
            @click="goTagManage"
          >
            <text>⚙ 标签管理</text>
          </view>
        </scroll-view>
      </view>

      <!-- 右栏：菜谱列表 -->
      <scroll-view scroll-y class="recipe-pane flex-1 min-w-0">
        <view class="p-2 pb-8">
          <!-- 多选模式下展示交集条件条 -->
          <view
            v-if="recipeStore.isMultiSelect && hasActiveFilter"
            class="flex items-center justify-between bg-brandLight rounded-lg px-2.5 py-1 mb-2 text-xs"
          >
            <text class="text-brand font-medium truncate mr-2">
              交集：{{
                [
                  ...(recipeStore.onlySignature ? ['招牌'] : []),
                  ...recipeStore.selectedFilterTags,
                ].join(' + ')
              }}（{{ recipeStore.visibleRecipes.length }}道）
            </text>
            <text class="text-muted underline shrink-0" @click="recipeStore.clearFilters()">
              清空
            </text>
          </view>

          <!-- 空结果提示 -->
          <view
            v-if="recipeStore.visibleRecipes.length === 0"
            class="bg-white rounded-xl p-6 text-center text-xs text-muted shadow-sm"
          >
            {{
              recipeStore.isMultiSelect
                ? '没有同时包含所选全部标签的菜谱，点左侧已选标签可取消勾选。'
                : '该分类下暂无菜谱。'
            }}
          </view>

          <!-- 紧凑菜谱列表 -->
          <view v-else class="flex flex-col gap-1.5">
            <view
              v-for="item in recipeStore.visibleRecipes"
              :key="item.id"
              class="bg-white rounded-xl px-2.5 py-2 shadow-sm flex items-center gap-2 border border-gray-100"
              @click="goDetail(item.id)"
            >
              <image
                v-if="item.coverImage"
                :src="item.coverImage"
                mode="aspectFill"
                class="w-11 h-11 rounded-lg shrink-0"
              />

              <view class="flex-1 min-w-0">
                <view class="flex items-center gap-1.5 min-w-0">
                  <text class="text-sm font-bold text-ink truncate">{{ item.title }}</text>
                  <text
                    v-if="item.isSignature"
                    class="text-xs bg-brandLight text-brand px-1.5 py-0.2 rounded whitespace-nowrap shrink-0"
                  >
                    招牌
                  </text>
                </view>

                <view v-if="item.tags.length > 0" class="flex flex-wrap gap-1 mt-1.5">
                  <text
                    v-for="t in item.tags"
                    :key="t"
                    class="text-xs px-1.5 py-0.2 rounded"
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
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background-color: #faf8f5;
}

.top-toolbar {
  border-bottom: 1px solid #ede9e4;
}

.sidebar-col {
  width: 96px;
  height: 100%;
  background-color: #f3efe9;
  border-right: 1px solid #e9e4dc;
}

.sidebar-mode-bar {
  padding: 6px 6px;
  border-bottom: 1px solid #e6e0d8;
}

.mode-btn {
  padding: 4px 0;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 600;
  text-align: center;
  color: #59534e;
  background-color: #ffffff;
  border: 1px solid #dfd9d0;
}

.mode-btn.is-multi {
  color: #ffffff;
  background-color: #e06d3b;
  border-color: #e06d3b;
}

.sidebar-item {
  padding: 9px 6px 9px 8px;
  font-size: 12px;
  color: #59534e;
  border-bottom: 1px solid rgba(0, 0, 0, 0.03);
  display: flex;
  align-items: center;
  gap: 6px;
}

.sidebar-item.is-active {
  background-color: #ffffff;
  color: #e06d3b;
  font-weight: 700;
}

.tag-checkbox {
  width: 14px;
  height: 14px;
  border-radius: 4px;
  border: 1.5px solid #c7bfb6;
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
  width: 4px;
  height: 7px;
  border-right: 1.8px solid #ffffff;
  border-bottom: 1.8px solid #ffffff;
  transform: rotate(45deg);
  margin-bottom: 1.5px;
}

.sidebar-manage {
  padding: 12px 8px 20px 8px;
  font-size: 11px;
  font-weight: 600;
  color: #e06d3b;
  text-align: center;
}

.recipe-pane {
  height: 100%;
}
</style>
