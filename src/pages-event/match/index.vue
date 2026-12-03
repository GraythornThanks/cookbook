<script setup lang="ts">
import { onShow } from '@dcloudio/uni-app'
import AppIcon from '@/components/AppIcon.vue'
import GlobalTimerBar from '@/components/GlobalTimerBar.vue'
import { useAuthStore } from '@/stores/auth'
import { useKitchenStore } from '@/stores/kitchen'
import { useTimerStore } from '@/stores/timer'
import type { FridgeItem } from '@/types/domain'

const authStore = useAuthStore()
const kitchenStore = useKitchenStore()
const timerStore = useTimerStore()

onShow(async () => {
  await authStore.initAuth()
  if (authStore.enforceFriendOrderingOnly()) return
  if (!authStore.canUseWorkspace) {
    uni.switchTab({ url: '/pages/recipes/index' })
    return
  }
  await Promise.all([kitchenStore.ensureInitialized(), timerStore.initTimers()])
})

function formatChipSuffix(f: FridgeItem): string {
  if (f.note?.trim()) return `(${f.note.trim()})`
  if (f.quantity !== undefined && f.quantity > 0) return ` ${f.quantity}${f.unit || ''}`
  return ''
}

function openDetail(id: string) {
  uni.navigateTo({ url: `/pages-recipe/detail/index?id=${id}` })
}

function goFridgeTab() {
  uni.switchTab({ url: '/pages/kitchen/index' })
}

async function handleBuyMissing(recipeTitle: string, missingMain: string[]) {
  const count = await kitchenStore.addMissingIngredientsToShopping(recipeTitle, missingMain)
  if (count > 0) {
    uni.showToast({
      title: `已加入清单：${missingMain.join('、')}`,
      icon: 'none',
    })
  }
}

async function handleQuickOrder(recipeId: string) {
  const res = await kitchenStore.quickToggleDishForOngoingEvent(recipeId)
  if (res.action === 'locked') {
    uni.showToast({ title: `「${res.eventTitle}」已截单`, icon: 'none' })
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
</script>

<template>
  <view class="responsive-shell px-4 py-4 pb-20 flex flex-col gap-3.5">
    <GlobalTimerBar />

    <!-- 顶部当前在库食材概览 -->
    <view class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
      <view class="flex items-center justify-between mb-3">
        <view class="flex items-center gap-2">
          <AppIcon name="fridge" :size="20" color="#e06d3b" />
          <text class="text-base font-bold text-ink">
            在库食材（{{ kitchenStore.fridgeItems.length }}）
          </text>
        </view>
        <view class="icon-btn icon-btn--sm icon-btn--soft" @click="goFridgeTab">
          <AppIcon name="sliders" :size="17" color="#e06d3b" />
        </view>
      </view>

      <view v-if="kitchenStore.fridgeItems.length > 0" class="flex flex-wrap gap-2">
        <view
          v-for="f in kitchenStore.fridgeItems"
          :key="f.id"
          class="inline-flex items-center gap-1 text-sm px-3 py-1 rounded-full font-medium"
          :class="
            f.urgent
              ? 'bg-amber-100 text-amber-800 border border-amber-200'
              : 'bg-brandLight text-brand'
          "
        >
          <AppIcon v-if="f.urgent" name="flame" :size="14" color="#b45309" />
          <text>{{ f.standardName }}{{ formatChipSuffix(f) }}</text>
        </view>
      </view>
      <view v-else class="text-sm text-muted">
        暂无在库食材
      </view>
    </view>

    <!-- 配菜结果列表 -->
    <view
      v-if="kitchenStore.fridgeMatches.length === 0"
      class="bg-white rounded-2xl p-10 text-center text-sm text-muted shadow-sm border border-gray-100"
    >
      暂未匹配到可做菜谱，先向冰箱添加几样食材吧
    </view>

    <view v-else class="flex flex-col gap-3">
      <view
        v-for="m in kitchenStore.fridgeMatches"
        :key="m.recipe.id"
        class="bg-white rounded-2xl px-4 py-3.5 shadow-sm border border-gray-100 flex items-center gap-3"
        @click="openDetail(m.recipe.id)"
      >
        <image
          v-if="m.recipe.coverImage"
          :src="m.recipe.coverImage"
          mode="aspectFill"
          class="w-14 h-14 rounded-xl shrink-0"
        />

        <view class="flex-1 min-w-0">
          <view class="flex items-center gap-2 min-w-0">
            <text class="text-base font-bold text-ink truncate">{{ m.recipe.title }}</text>
            <text
              class="text-xs px-2.5 py-0.5 rounded-full font-semibold shrink-0"
              :class="
                m.status === 'ready'
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-amber-100 text-amber-700'
              "
            >
              {{ m.status === 'ready' ? '齐备' : `-${m.missingMain.length}` }}
            </text>
            <AppIcon
              v-if="m.usesExpiringSoon"
              name="flame"
              :size="16"
              color="#e06d3b"
            />
          </view>

          <view class="text-sm text-muted mt-1.5 truncate">
            ✓ {{ m.matchedMain.join('、') }}
          </view>
          <view v-if="m.missingMain.length > 0" class="text-sm text-amber-700 mt-0.5 truncate">
            缺：{{ m.missingMain.join('、') }}
          </view>
        </view>

        <view class="flex items-center gap-2 shrink-0" @click.stop>
          <view
            v-if="m.missingMain.length > 0"
            class="icon-btn icon-btn--sm icon-btn--warn"
            @click="handleBuyMissing(m.recipe.title, m.missingMain)"
          >
            <AppIcon name="cart" :size="17" color="#b45309" />
          </view>
          <view
            v-if="authStore.canOrder"
            class="quick-add-btn"
            :class="{ 'is-ordered': kitchenStore.orderingDishIds.has(m.recipe.id) }"
            @click="handleQuickOrder(m.recipe.id)"
          >
            <AppIcon
              :name="kitchenStore.orderingDishIds.has(m.recipe.id) ? 'check' : 'plus'"
              :size="18"
              :color="kitchenStore.orderingDishIds.has(m.recipe.id) ? '#ffffff' : '#e06d3b'"
              :stroke-width="2.4"
            />
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.quick-add-btn {
  width: 34px;
  height: 34px;
  border-radius: 9999px;
  border: 1.6px solid #e06d3b;
  background-color: #fff3ec;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}

.quick-add-btn.is-ordered {
  background-color: #e06d3b;
  border-color: #e06d3b;
}
</style>
