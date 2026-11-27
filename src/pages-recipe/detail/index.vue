<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import GlobalTimerBar from '@/components/GlobalTimerBar.vue'
import StepFlowArrow from '@/components/StepFlowArrow.vue'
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

const batchLabelWidth = computed(() => {
  const maxLen = batches.value.reduce((max, b, idx) => {
    const text = b.name || `材料 ${idx + 1}`
    return Math.max(max, text.length)
  }, 3)
  const clamped = Math.min(Math.max(maxLen, 3), 6)
  return `${clamped * 13 + 10}px`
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
    authStore.isOwner ? '主理人' : '好友',
  )
  if (status === 'locked') {
    uni.showToast({ title: '当前饭局已截单，请先在饭局页重开', icon: 'none' })
    return
  }
  uni.showToast({
    title: `已加入「${kitchenStore.activeEvent?.title || '本局菜单'}」`,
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
    title: '删除菜谱',
    content: `确定要从私房菜本移除「${recipe.value.title}」吗？`,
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
</script>

<template>
  <view v-if="recipe" class="px-3 py-2.5 pb-20">
    <!-- 全局共享的置顶悬浮定时栏（返回首页或切换其他菜谱均保留继续运行） -->
    <GlobalTimerBar :current-recipe-id="recipe.id" />

    <image
      v-if="recipe.coverImage"
      :src="recipe.coverImage"
      mode="aspectFill"
      class="w-full h-36 rounded-xl mb-2.5 shadow-sm"
      @click="previewCover"
    />

    <!-- 紧凑顶栏：食材标签 + 编辑/删除 -->
    <view
      v-if="recipe.isSignature || recipe.tags.length > 0 || authStore.isOwner"
      class="flex items-center justify-between gap-2 mb-2"
    >
      <view class="flex items-center flex-wrap gap-1 min-w-0">
        <text
          v-if="recipe.isSignature"
          class="text-xs bg-brandLight text-brand px-2 py-0.5 rounded-full font-semibold"
        >
          招牌
        </text>
        <text
          v-for="t in recipe.tags"
          :key="t"
          class="text-xs bg-white text-muted px-2 py-0.5 rounded-full border border-gray-200"
        >
          {{ t }}
        </text>
      </view>

      <view v-if="authStore.isOwner" class="flex items-center gap-1.5 shrink-0">
        <text
          class="text-xs bg-brandLight text-brand font-semibold px-2.5 py-1 rounded-lg"
          @click="goEditRecipe"
        >
          编辑
        </text>
        <text
          class="text-xs bg-white text-muted px-2 py-1 rounded-lg border border-gray-200"
          @click="handleDeleteRecipe"
        >
          删除
        </text>
      </view>
    </view>

    <!-- 紧凑备注条 -->
    <view
      v-if="recipeNote"
      class="mb-2.5 px-3 py-2 bg-brandLight rounded-xl text-xs text-brand font-medium leading-snug"
    >
      备注：{{ recipeNote }}
    </view>

    <!-- 食材用料：左列统一宽度且名称严格左对齐 -->
    <view v-if="batches.length > 0" class="mb-3">
      <view class="flex items-center justify-between px-0.5 mb-1.5">
        <text class="text-xs font-bold text-muted">食材用料（{{ batches.length }} 批）</text>
      </view>

      <view class="flex flex-col gap-1.5">
        <view
          v-for="(batch, bIdx) in batches"
          :key="batch.id"
          class="bg-white rounded-xl px-3 py-2 shadow-sm border border-gray-100 flex items-start gap-2.5"
        >
          <view
            class="shrink-0 pt-0.5 text-left"
            :style="{ width: batchLabelWidth }"
          >
            <text class="inline-block w-full text-left bg-brandLight text-brand text-xs font-bold px-2 py-0.5 rounded-md box-border">
              {{ batch.name || `材料 ${bIdx + 1}` }}
            </text>
          </view>

          <view class="flex flex-wrap gap-1.5 flex-1">
            <text
              v-for="(line, iIdx) in batch.items"
              :key="`${batch.id}-${iIdx}`"
              class="text-xs bg-gray-50 text-ink px-2 py-0.5 rounded border border-gray-100 leading-snug"
            >
              {{ line }}
            </text>
          </view>
        </view>
      </view>
    </view>

    <!-- 烹饪步骤：点击任意内联时间标签即可直接进入全局倒计时模式 -->
    <view class="mb-3">
      <view class="flex items-center justify-between px-0.5 mb-1.5">
        <text class="text-xs font-bold text-muted">烹饪步骤（{{ recipe.steps.length }} 步）</text>
        <text class="text-xs text-muted">点击橙色时间标签直接计时</text>
      </view>

      <view class="flex flex-col gap-2">
        <view
          v-for="(s, idx) in recipe.steps"
          :key="s.stepNo"
          class="step-card relative bg-white rounded-xl shadow-sm border border-gray-100"
        >
          <StepFlowArrow v-if="idx > 0" :offset-x="39" />

          <view class="step-row flex items-start">
            <text class="step-num bg-brand text-white text-xs font-bold rounded-full flex items-center justify-center shrink-0">
              {{ s.stepNo }}
            </text>
            <view class="flex-1 text-sm text-ink leading-relaxed">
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

    <!-- 紧凑底部悬浮操作栏 -->
    <view class="fixed bottom-0 left-0 right-0 bg-white px-3 py-2 flex gap-2.5 border-t border-gray-100 z-10">
      <view
        v-if="authStore.canOrder"
        class="flex-1 text-center py-2.5 rounded-xl font-bold text-xs"
        :class="
          isOrderedInActiveEvent
            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            : 'bg-brandLight text-brand'
        "
        @click="orderThisDish"
      >
        {{ isOrderedInActiveEvent ? '✓ 已在本局菜单（去查看）' : '+ 加入点菜池' }}
      </view>
      <view
        class="flex-1 bg-brand text-white text-center py-2.5 rounded-xl font-bold text-xs"
        @click="startCookingMode"
      >
        大字跟做视图
      </view>
    </view>
  </view>
</template>

<style scoped>
.step-card {
  padding: 11px 12px 10px 12px;
}

.step-row {
  gap: 10px;
}

.step-num {
  width: 22px;
  height: 22px;
  margin-top: 2px;
}

.time-chip {
  display: inline-block;
  margin: 0 3px;
  padding: 1px 7px;
  border-radius: 9999px;
  font-size: 12px;
  line-height: 1.4;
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
  border-color: #fcd34d;
}
</style>
