<script setup lang="ts">
import { computed, onUnmounted, ref, watchEffect } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import AppIcon from '@/components/AppIcon.vue'
import GlobalTimerBar from '@/components/GlobalTimerBar.vue'
import StepFlowArrow from '@/components/StepFlowArrow.vue'
import StepHeatBadge from '@/components/StepHeatBadge.vue'
import { buildStepSegments } from '@/core/timerTokens'
import { useRecipeStore } from '@/stores/recipe'
import { useTimerStore } from '@/stores/timer'
import type { RecipeStep } from '@/types/domain'

const recipeStore = useRecipeStore()
const timerStore = useTimerStore()

const recipeId = ref('')
const currentIdx = ref(0)
const layoutMode = ref<'deck' | 'cards'>('cards')
const readyBatches = ref<string[]>([])
const doneSteps = ref<number[]>([])

const recipe = computed(() => recipeStore.getById(recipeId.value))
const recipeNote = computed(() => recipe.value?.note || recipe.value?.pinnedTip || '')
const batches = computed(() => recipe.value?.ingredientBowls || [])
const currentStep = computed(() => recipe.value?.steps[currentIdx.value])

const batchLabelWidth = computed(() => {
  const maxLen = batches.value.reduce((max, b, idx) => {
    const text = b.name || `碗 ${idx + 1}`
    return Math.max(max, text.replace(/\s+/g, '').length + (text.includes(' ') ? 0.5 : 0))
  }, 2)
  const clamped = Math.min(Math.max(maxLen, 2), 6)
  return `${(clamped + 2.1).toFixed(2)}em`
})

watchEffect(() => {
  if (recipe.value?.title) {
    uni.setNavigationBarTitle({ title: recipe.value.title })
  }
})

onLoad(async (query) => {
  recipeId.value = (query?.id as string) || ''
  await Promise.all([recipeStore.ensureLoaded(), timerStore.initTimers()])
  if (recipe.value?.title) {
    uni.setNavigationBarTitle({ title: recipe.value.title })
  }
  await timerStore.setPageKeepAwake(true)
})

function leaveCookPage() {
  timerStore.setPageKeepAwake(false)
}

onUnload(leaveCookPage)
onUnmounted(leaveCookPage)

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

function toggleBatchReady(batchId: string) {
  const idx = readyBatches.value.indexOf(batchId)
  if (idx >= 0) {
    readyBatches.value.splice(idx, 1)
  } else {
    readyBatches.value.push(batchId)
  }
}

function toggleStepDone(stepNo: number) {
  const idx = doneSteps.value.indexOf(stepNo)
  if (idx >= 0) {
    doneSteps.value.splice(idx, 1)
  } else {
    doneSteps.value.push(stepNo)
  }
}

function onSwiperChange(e: { detail: { current: number } }) {
  currentIdx.value = e.detail.current
}

function finishCooking() {
  uni.navigateBack()
}
</script>

<template>
  <view v-if="recipe && currentStep" class="responsive-shell px-4 py-4 min-h-screen flex flex-col justify-between pb-10">
    <view>
      <!-- 顶栏：常亮提示 + 纯图标布局切换（多卡片流 / 滑动单卡） -->
      <view class="flex items-center justify-between bg-brandLight text-brand px-4 py-2.5 rounded-2xl text-sm font-semibold mb-3.5">
        <view class="flex items-center gap-2">
          <AppIcon name="timer" :size="18" color="#e06d3b" />
          <text>{{ timerStore.keepScreenAwake ? '屏幕常亮 · 点时间计时' : '跟做视图' }}</text>
        </view>
        <view class="flex items-center gap-1 bg-white rounded-xl p-1 shrink-0">
          <view
            class="w-9 h-8 rounded-lg flex items-center justify-center"
            :class="layoutMode === 'cards' ? 'bg-brand' : ''"
            @click="layoutMode = 'cards'"
          >
            <AppIcon
              name="cards"
              :size="18"
              :color="layoutMode === 'cards' ? '#ffffff' : '#7a736e'"
            />
          </view>
          <view
            class="w-9 h-8 rounded-lg flex items-center justify-center"
            :class="layoutMode === 'deck' ? 'bg-brand' : ''"
            @click="layoutMode = 'deck'"
          >
            <AppIcon
              name="swipe"
              :size="18"
              :color="layoutMode === 'deck' ? '#ffffff' : '#7a736e'"
            />
          </view>
        </view>
      </view>

      <GlobalTimerBar :current-recipe-id="recipe.id" />

      <view
        v-if="recipeNote"
        class="bg-amber-50 text-amber-800 px-4 py-3 rounded-2xl text-sm mb-3.5 border border-amber-200 leading-relaxed"
      >
        {{ recipeNote }}
      </view>

      <!-- 分批材料核对区 -->
      <view v-if="batches.length > 0" class="flex flex-col gap-2.5 mb-4">
        <view
          v-for="(batch, bIdx) in batches"
          :key="batch.id"
          class="bg-white rounded-2xl px-4 py-3 shadow-sm border flex items-start gap-3"
          :class="
            readyBatches.includes(batch.id)
              ? 'border-emerald-200 opacity-60'
              : 'border-gray-100'
          "
          @click="toggleBatchReady(batch.id)"
        >
          <view
            class="shrink-0 pt-0.5 text-sm"
            :style="{ minWidth: batchLabelWidth }"
          >
            <text
              class="inline-block w-full text-center whitespace-nowrap text-sm font-bold px-2.5 py-1 rounded-lg box-border"
              :class="
                readyBatches.includes(batch.id)
                  ? 'bg-emerald-100 text-emerald-700'
                  : batch.name.trim() === '调料'
                    ? 'bg-amber-50 text-amber-800 border border-amber-200/70'
                    : 'bg-brandLight text-brand'
              "
            >
              {{ readyBatches.includes(batch.id) ? '✓ ' : '' }}{{ batch.name || `碗 ${bIdx + 1}` }}
            </text>
          </view>

          <view class="flex flex-wrap gap-2 flex-1">
            <text
              v-for="(line, iIdx) in batch.items"
              :key="`${batch.id}-${iIdx}`"
              class="text-sm bg-gray-50 text-ink px-3 py-1 rounded-lg border border-gray-100"
            >
              {{ line }}
            </text>
          </view>
        </view>
      </view>

      <!-- 模式 A：大字多卡片流 -->
      <view v-if="layoutMode === 'cards'" class="flex flex-col gap-3">
        <view
          v-for="(step, idx) in recipe.steps"
          :key="step.stepNo"
          class="step-card relative bg-white rounded-2xl shadow-sm border"
          :class="
            doneSteps.includes(step.stepNo)
              ? 'border-emerald-200 opacity-60'
              : 'border-gray-100'
          "
        >
          <StepFlowArrow
            v-if="idx > 0"
            :offset-x="46"
            :done="doneSteps.includes(recipe.steps[idx - 1].stepNo)"
          />

          <view class="flex items-start justify-between gap-3">
            <view class="step-row flex items-start flex-1">
              <text class="step-num bg-brand text-white text-sm font-bold rounded-full flex items-center justify-center shrink-0">
                {{ step.stepNo }}
              </text>
              <view class="text-lg font-bold text-ink leading-relaxed flex-1">
                <StepHeatBadge v-if="step.heat" :heat="step.heat" inline />
                <template v-for="seg in getSegments(step)" :key="seg.key">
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
                    @click.stop="onTapStepTime(step.stepNo, seg.key, seg.label, seg.seconds)"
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

            <view
              class="icon-btn icon-btn--sm"
              :class="doneSteps.includes(step.stepNo) ? 'icon-btn--success' : 'icon-btn--muted'"
              @click="toggleStepDone(step.stepNo)"
            >
              <AppIcon
                name="check"
                :size="18"
                :color="doneSteps.includes(step.stepNo) ? '#047857' : '#8a827c'"
                :stroke-width="2.4"
              />
            </view>
          </view>
        </view>
      </view>

      <!-- 模式 B：大字滑动单卡 -->
      <view v-else>
        <scroll-view scroll-x class="whitespace-nowrap mb-3">
          <view class="inline-flex items-center px-1 py-1 gap-1.5">
            <template v-for="(step, idx) in recipe.steps" :key="step.stepNo">
              <view
                class="w-8 h-8 rounded-full text-sm font-bold flex items-center justify-center"
                :class="
                  currentIdx === idx
                    ? 'bg-brand text-white'
                    : 'bg-white text-muted border border-gray-200'
                "
                @click="currentIdx = idx"
              >
                {{ step.stepNo }}
              </view>
              <AppIcon
                v-if="idx < recipe.steps.length - 1"
                name="arrow-right"
                :size="14"
                color="#e06d3b"
              />
            </template>
          </view>
        </scroll-view>

        <swiper
          class="h-64"
          :current="currentIdx"
          previous-margin="10px"
          next-margin="10px"
          @change="onSwiperChange"
        >
          <swiper-item v-for="step in recipe.steps" :key="step.stepNo" class="px-1">
            <view class="bg-white rounded-2xl p-5 shadow-sm h-full flex flex-col justify-between border border-gray-100">
              <view>
                <view class="flex items-center gap-2 mb-2.5">
                  <text class="text-sm font-bold text-brand">
                    #{{ step.stepNo }} / {{ recipe.steps.length }}
                  </text>
                  <StepHeatBadge v-if="step.heat" :heat="step.heat" />
                </view>
                <view class="text-xl font-bold text-ink leading-relaxed">
                  <template v-for="seg in getSegments(step)" :key="seg.key">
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
                      @click.stop="onTapStepTime(step.stepNo, seg.key, seg.label, seg.seconds)"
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
          </swiper-item>
        </swiper>
      </view>
    </view>

    <!-- 底部完成大按钮 -->
    <view class="mt-6">
      <view
        class="w-full py-3.5 rounded-2xl font-bold text-base bg-emerald-600 text-white shadow flex items-center justify-center gap-2"
        @click="finishCooking"
      >
        <AppIcon name="check" :size="20" color="#ffffff" :stroke-width="2.5" />
        <text>出锅</text>
      </view>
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
  margin-top: 2px;
}

.time-chip {
  display: inline-block;
  margin: 0 4px;
  padding: 2px 10px;
  border-radius: 9999px;
  font-size: 15px;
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
</style>
