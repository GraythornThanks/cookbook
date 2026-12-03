<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import AppIcon from '@/components/AppIcon.vue'
import GlobalTimerBar from '@/components/GlobalTimerBar.vue'
import StepFlowArrow from '@/components/StepFlowArrow.vue'
import StepHeatBadge from '@/components/StepHeatBadge.vue'
import { countPrepBowls } from '@/core/parser'
import { buildStepSegments } from '@/core/timerTokens'
import { useAuthStore } from '@/stores/auth'
import { useKitchenStore } from '@/stores/kitchen'
import { useRecipeStore } from '@/stores/recipe'
import { useTimerStore } from '@/stores/timer'
import type { RecipeStep } from '@/types/domain'

const recipeStore = useRecipeStore()
const kitchenStore = useKitchenStore()
const authStore = useAuthStore()
const timerStore = useTimerStore()

const recipeId = ref('')

const recipe = computed(() => recipeStore.getById(recipeId.value))
const recipeNote = computed(() => recipe.value?.note || recipe.value?.pinnedTip || '')
const batches = computed(() => recipe.value?.ingredientBowls || [])
const prepBowlCount = computed(() => countPrepBowls(batches.value))

const batchLabelWidth = computed(() => {
  const maxLen = batches.value.reduce((max, b, idx) => {
    const text = b.name || `碗 ${idx + 1}`
    return Math.max(max, text.replace(/\s+/g, '').length + (text.includes(' ') ? 0.5 : 0))
  }, 2)
  const clamped = Math.min(Math.max(maxLen, 2), 6)
  return `${(clamped + 1.4).toFixed(2)}em`
})

function syncNavTitle() {
  if (recipe.value?.title) {
    uni.setNavigationBarTitle({ title: recipe.value.title })
  }
}

watchEffect(() => {
  syncNavTitle()
})

onLoad(async (query) => {
  recipeId.value = (query?.id as string) || ''
  await Promise.all([
    recipeStore.ensureLoaded(),
    kitchenStore.ensureInitialized(),
    timerStore.initTimers(),
  ])
  syncNavTitle()
})

onShow(async () => {
  await recipeStore.ensureLoaded()
  syncNavTitle()
})

function previewCover() {
  if (!recipe.value?.coverImage) return
  uni.previewImage({ urls: [recipe.value.coverImage] })
}

function getSegments(step: RecipeStep) {
  return buildStepSegments(step)
}

function onTapStepTime(stepNo: number, segKey: string, label: string, seconds: number) {
  if (!recipe.value) return
  timerStore.tapRecipeTimeTag({
    recipeId: recipe.value.id,
    recipeTitle: recipe.value.title,
    stepNo,
    segKey,
    label,
    seconds,
  })
}

const isOrderedInActiveEvent = computed(() =>
  Boolean(recipe.value && kitchenStore.activeOrderedIds.has(recipe.value.id)),
)

async function orderThisDish() {
  if (!recipe.value) return
  if (isOrderedInActiveEvent.value) {
    uni.switchTab({ url: '/pages/events/index' })
    return
  }
  const status = await kitchenStore.addDishToEvent(
    recipe.value.id,
    authStore.isOwner ? '主理人' : '我',
  )
  if (status === 'locked') {
    uni.showToast({ title: '当前饭局已截单', icon: 'none' })
    return
  }
  uni.showToast({
    title: `已加入「${kitchenStore.activeEvent?.title || '菜单'}」`,
    icon: 'success',
  })
}

function goEditRecipe() {
  if (!recipe.value) return
  uni.navigateTo({ url: `/pages-recipe/edit/index?id=${recipe.value.id}` })
}

function handleDeleteRecipe() {
  if (!recipe.value) return
  uni.showModal({
    title: '移除菜谱',
    content: `确定移除「${recipe.value.title}」吗？`,
    confirmColor: '#ef4444',
    success: async (res) => {
      if (res.confirm && recipe.value) {
        await recipeStore.removeRecipe(recipe.value.id)
        uni.navigateBack()
      }
    },
  })
}

function startCookingMode() {
  if (!recipe.value) return
  uni.navigateTo({
    url: `/pages-recipe/cook/index?id=${recipe.value.id}`,
  })
}

async function handleMarkCompleted() {
  if (!recipe.value) return
  const ok = await recipeStore.markRecipeCompleted(recipe.value.id)
  if (ok) {
    recipeStore.statusFilter = 'completed'
    uni.showToast({ title: '已移入已完成菜谱', icon: 'success' })
  } else {
    uni.showToast({ title: '请先补充至少 1 步做法', icon: 'none' })
  }
}
</script>

<template>
  <view v-if="recipe" class="responsive-shell px-4 py-4 pb-28">
    <GlobalTimerBar :current-recipe-id="recipe.id" />

    <image
      v-if="recipe.coverImage"
      :src="recipe.coverImage"
      mode="aspectFill"
      class="w-full h-48 rounded-2xl mb-4 shadow-sm"
      @click="previewCover"
    />

    <!-- 顶栏：大号标题 + 标签 + 右侧纯图标编辑/删除 -->
    <view class="flex items-start justify-between gap-3 mb-4">
      <view class="flex-1 min-w-0">
        <view class="flex items-center flex-wrap gap-2">
          <text class="text-xl font-bold text-ink leading-snug">{{ recipe.title }}</text>
          <text
            v-if="recipe.isDraft"
            class="text-xs bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full font-semibold"
          >
            暂存草稿
          </text>
          <AppIcon v-if="recipe.isSignature" name="star-fill" :size="18" color="#e06d3b" />
        </view>
        <view v-if="recipe.tags.length > 0" class="flex items-center flex-wrap gap-2 mt-2.5">
          <text
            v-for="t in recipe.tags"
            :key="t"
            class="text-sm bg-white text-muted px-3 py-1 rounded-full border border-gray-200"
          >
            {{ t }}
          </text>
        </view>
      </view>

      <view v-if="authStore.canUseWorkspace" class="flex items-center gap-2 shrink-0">
        <view class="icon-btn icon-btn--soft" @click="goEditRecipe">
          <AppIcon name="edit" :size="19" color="#e06d3b" />
        </view>
        <view class="icon-btn icon-btn--danger" @click="handleDeleteRecipe">
          <AppIcon name="trash" :size="19" color="#ef4444" />
        </view>
      </view>
    </view>

    <!-- 备注条 -->
    <view
      v-if="recipeNote"
      class="mb-4 px-4 py-3 bg-brandLight rounded-2xl text-sm text-brand font-medium leading-relaxed"
    >
      {{ recipeNote }}
    </view>

    <!-- 食材用料：宽松大字卡片 -->
    <view v-if="batches.length > 0" class="mb-5">
      <view class="flex items-center justify-between px-1 mb-2.5">
        <text class="text-base font-bold text-ink">
          {{ prepBowlCount > 0 ? `用料（${prepBowlCount} 碗）` : '用料' }}
        </text>
      </view>

      <view class="flex flex-col gap-2.5">
        <view
          v-for="(batch, bIdx) in batches"
          :key="batch.id"
          class="bg-white rounded-2xl px-4 py-3.5 shadow-sm border border-gray-100 flex items-start gap-3"
        >
          <view
            class="shrink-0 pt-0.5 text-sm"
            :style="{ minWidth: batchLabelWidth }"
          >
            <text
              class="inline-block w-full text-center whitespace-nowrap text-sm font-bold px-2.5 py-1 rounded-lg box-border"
              :class="
                batch.name.trim() === '调料'
                  ? 'bg-amber-50 text-amber-800 border border-amber-200/70'
                  : 'bg-brandLight text-brand'
              "
            >
              {{ batch.name || `碗 ${bIdx + 1}` }}
            </text>
          </view>

          <view class="flex flex-wrap gap-2 flex-1">
            <text
              v-for="(line, iIdx) in batch.items"
              :key="`${batch.id}-${iIdx}`"
              class="text-sm bg-gray-50 text-ink px-3 py-1 rounded-lg border border-gray-100 leading-relaxed"
            >
              {{ line }}
            </text>
          </view>
        </view>
      </view>
    </view>

    <!-- 烹饪步骤：16px 大字阅读 + 点击时间标签直接倒计时 -->
    <view v-if="recipe.steps.length > 0" class="mb-4">
      <view class="flex items-center justify-between px-1 mb-2.5">
        <text class="text-base font-bold text-ink">步骤（{{ recipe.steps.length }}）</text>
        <view class="flex items-center gap-1 text-sm text-muted">
          <AppIcon name="timer" :size="15" color="#e06d3b" />
          <text>点时间直接计时</text>
        </view>
      </view>

      <view class="flex flex-col gap-3">
        <view
          v-for="(s, idx) in recipe.steps"
          :key="s.stepNo"
          class="step-card relative bg-white rounded-2xl shadow-sm border border-gray-100"
        >
          <StepFlowArrow v-if="idx > 0" :offset-x="46" />

          <view class="step-row flex items-start">
            <text class="step-num bg-brand text-white text-sm font-bold rounded-full flex items-center justify-center shrink-0">
              {{ s.stepNo }}
            </text>
            <view class="flex-1 text-base text-ink leading-relaxed">
              <StepHeatBadge v-if="s.heat" :heat="s.heat" inline />
              <template v-for="seg in getSegments(s)" :key="seg.key">
                <text v-if="seg.type === 'text'">{{ seg.content }}</text>
                <text
                  v-else
                  class="time-chip"
                  :class="{
                    'is-running':
                      Boolean(timerStore.getTimer(recipe.id, seg.key))
                      && !timerStore.getTimer(recipe.id, seg.key)?.paused,
                    'is-paused': Boolean(timerStore.getTimer(recipe.id, seg.key)?.paused),
                  }"
                  @click.stop="onTapStepTime(s.stepNo, seg.key, seg.label, seg.seconds)"
                >
                  ⏱ {{
                    timerStore.getTimer(recipe.id, seg.key)
                      ? timerStore.formatClock(
                          timerStore.getTimer(recipe.id, seg.key)!.remainingSec,
                        )
                      : seg.label
                  }}
                </text>
              </template>
            </view>
          </view>
        </view>
      </view>
    </view>
    <view
      v-else
      class="bg-white rounded-2xl p-8 text-center text-sm text-muted border border-amber-200 mb-4"
    >
      该草稿暂未填写烹饪步骤，点下方继续编辑完善吧
    </view>

    <!-- 底部宽敞悬浮操作栏：暂存草稿态 vs 已完成菜谱态 -->
    <view class="bottom-bar responsive-fixed-bar fixed bottom-0 left-0 right-0 bg-white px-4 py-3 flex gap-3 border-t border-gray-100 z-10">
      <template v-if="recipe.isDraft">
        <view
          class="flex-1 bg-brandLight text-brand py-3 rounded-2xl font-bold text-base flex items-center justify-center gap-2"
          @click="goEditRecipe"
        >
          <AppIcon name="edit" :size="20" color="#e06d3b" />
          <text>继续完善</text>
        </view>
        <view
          v-if="recipe.steps.length > 0"
          class="flex-1 bg-brand text-white py-3 rounded-2xl font-bold text-base flex items-center justify-center gap-2 shadow-sm"
          @click="handleMarkCompleted"
        >
          <AppIcon name="check" :size="20" color="#ffffff" :stroke-width="2.4" />
          <text>设为完成</text>
        </view>
      </template>

      <template v-else>
        <view
          v-if="authStore.canUseWorkspace"
          class="flex-1 py-3 rounded-2xl font-bold text-base flex items-center justify-center gap-2"
          :class="
            isOrderedInActiveEvent
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              : 'bg-brandLight text-brand'
          "
          @click="orderThisDish"
        >
          <AppIcon
            :name="isOrderedInActiveEvent ? 'check' : 'plus'"
            :size="20"
            :color="isOrderedInActiveEvent ? '#047857' : '#e06d3b'"
            :stroke-width="2.4"
          />
          <text>{{ isOrderedInActiveEvent ? '已在菜单' : '加入菜单' }}</text>
        </view>
        <view
          class="flex-1 bg-brand text-white py-3 rounded-2xl font-bold text-base flex items-center justify-center gap-2 shadow-sm"
          @click="startCookingMode"
        >
          <AppIcon name="pot" :size="20" color="#ffffff" />
          <text>跟做</text>
        </view>
      </template>
    </view>
  </view>
</template>

<style scoped>
.step-card {
  padding: 15px 16px;
}

.step-row {
  gap: 12px;
}

.step-num {
  width: 28px;
  height: 28px;
  margin-top: 1px;
}

.time-chip {
  display: inline-block;
  margin: 0 4px;
  padding: 2px 10px;
  border-radius: 9999px;
  font-size: 14px;
  line-height: 1.5;
  font-weight: 700;
  color: #e06d3b;
  background-color: #fff3ec;
  border: 1px solid #f2c5ae;
}

.time-chip.is-running {
  color: #ffffff;
  background-color: #e06d3b;
  border-color: #e06d3b;
}

.time-chip.is-paused {
  color: #92400e;
  background-color: #fef3c7;
  border: 1px solid #fcd34d;
}

.bottom-bar {
  padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px));
}
</style>
