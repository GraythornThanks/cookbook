<script setup lang="ts">
import { useTimerStore, type GlobalCookingTimer } from '@/stores/timer'

const props = defineProps<{
  currentRecipeId?: string
}>()

const timerStore = useTimerStore()

function jumpToRecipe(t: GlobalCookingTimer) {
  if (props.currentRecipeId === t.recipeId) return
  uni.navigateTo({ url: `/pages-recipe/detail/index?id=${t.recipeId}` })
}
</script>

<template>
  <view
    v-if="timerStore.hasTimers"
    class="sticky top-0 z-20 mb-2.5 bg-ink text-white rounded-xl px-3 py-2 shadow"
  >
    <view class="flex items-center justify-between text-xs mb-1.5">
      <text class="font-bold text-brand">
        ⏱ 烹饪定时运行中{{ timerStore.keepScreenAwake ? '（屏幕常亮）' : '' }}
      </text>
      <text class="text-gray-400">
        {{ currentRecipeId ? '返回首页仍继续计时' : '点击菜名可回到详情' }}
      </text>
    </view>

    <view class="flex flex-col gap-1.5">
      <view
        v-for="t in timerStore.timers"
        :key="t.key"
        class="timer-row flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs"
      >
        <view
          class="flex items-center gap-1.5 min-w-0 flex-1"
          @click="jumpToRecipe(t)"
        >
          <text
            v-if="currentRecipeId !== t.recipeId"
            class="font-bold text-amber-200 truncate"
          >
            {{ t.recipeTitle }} ·
          </text>
          <text class="font-bold whitespace-nowrap">步骤{{ t.stepNo }}</text>
          <text class="text-sm font-mono font-bold text-amber-300 whitespace-nowrap ml-0.5">
            {{ timerStore.formatClock(t.remainingSec) }}
          </text>
          <text v-if="t.paused" class="text-gray-400 whitespace-nowrap">(暂停)</text>
        </view>

        <view class="flex items-center gap-1 shrink-0">
          <text
            class="timer-btn px-2 py-0.5 rounded"
            @click.stop="timerStore.addSeconds(t.key, 60)"
          >
            +1分
          </text>
          <text
            class="px-2 py-0.5 rounded bg-brand text-white font-semibold"
            @click.stop="timerStore.togglePause(t.key)"
          >
            {{ t.paused ? '继续' : '暂停' }}
          </text>
          <text
            class="px-1.5 py-0.5 text-gray-300"
            @click.stop="timerStore.removeTimer(t.key)"
          >
            ✕
          </text>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.timer-row {
  background-color: rgba(255, 255, 255, 0.1);
}

.timer-btn {
  background-color: rgba(255, 255, 255, 0.16);
}
</style>
