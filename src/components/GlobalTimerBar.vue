<script setup lang="ts">
import AppIcon from '@/components/AppIcon.vue'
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
    class="sticky top-0 z-20 mb-3.5 bg-ink text-white rounded-2xl px-4 py-3 shadow"
  >
    <view class="flex flex-col gap-2.5">
      <view
        v-for="t in timerStore.timers"
        :key="t.key"
        class="timer-row flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5"
      >
        <view
          class="flex items-center gap-2 min-w-0 flex-1"
          @click="jumpToRecipe(t)"
        >
          <AppIcon name="timer" :size="18" color="#fbbf24" />
          <text
            v-if="currentRecipeId !== t.recipeId"
            class="text-sm font-bold text-amber-200 truncate"
          >
            {{ t.recipeTitle }}
          </text>
          <text class="text-sm text-gray-300 whitespace-nowrap">#{{ t.stepNo }}</text>
          <text class="text-lg font-mono font-bold text-amber-300 whitespace-nowrap ml-1">
            {{ timerStore.formatClock(t.remainingSec) }}
          </text>
        </view>

        <view class="flex items-center gap-1.5 shrink-0">
          <text
            class="timer-btn px-2 py-1.5 rounded-lg text-sm font-semibold"
            @click.stop="timerStore.addSeconds(t.key, -60)"
          >
            -1m
          </text>
          <text
            class="timer-btn px-2 py-1.5 rounded-lg text-sm font-semibold"
            @click.stop="timerStore.addSeconds(t.key, 60)"
          >
            +1m
          </text>
          <view
            class="w-9 h-9 rounded-xl bg-brand flex items-center justify-center"
            @click.stop="timerStore.togglePause(t.key)"
          >
            <AppIcon :name="t.paused ? 'play' : 'pause'" :size="16" color="#ffffff" />
          </view>
          <view
            class="w-9 h-9 rounded-xl timer-btn flex items-center justify-center"
            @click.stop="timerStore.removeTimer(t.key)"
          >
            <AppIcon name="close" :size="16" color="#e5e7eb" />
          </view>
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
