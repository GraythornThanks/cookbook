<script setup lang="ts">
import { onShow } from '@dcloudio/uni-app'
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
  if (!authStore.isOwner) {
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
      title: `已将缺料（${missingMain.join('、')}）加入买菜清单`,
      icon: 'none',
    })
  }
}

async function handleQuickOrder(recipeId: string) {
  const res = await kitchenStore.quickToggleDishForOngoingEvent(recipeId)
  if (res.action === 'locked') {
    uni.showToast({ title: `「${res.eventTitle}」已截单，请先去饭局页重开`, icon: 'none' })
    return
  }
  uni.showToast({
    title:
      res.action === 'added'
        ? `已加入「${res.eventTitle}」`
        : `已从「${res.eventTitle}」移出`,
    icon: 'none',
  })
}
</script>

<template>
  <view class="px-3 py-2.5 pb-16 flex flex-col gap-2.5">
    <GlobalTimerBar />

    <!-- 顶部当前在库食材概览 -->
    <view class="bg-white rounded-xl p-3 shadow-sm border border-gray-100">
      <view class="flex items-center justify-between mb-2">
        <text class="text-xs font-bold text-ink">
          当前冰箱在库（{{ kitchenStore.fridgeItems.length }} 样）
        </text>
        <text class="text-xs text-brand font-semibold" @click="goFridgeTab">
          管理冰箱 / 清单 ➔
        </text>
      </view>

      <view v-if="kitchenStore.fridgeItems.length > 0" class="flex flex-wrap gap-1.5">
        <text
          v-for="f in kitchenStore.fridgeItems"
          :key="f.id"
          class="text-xs px-2 py-0.5 rounded-full font-medium"
          :class="
            f.urgent
              ? 'bg-amber-100 text-amber-800 border border-amber-200'
              : 'bg-brandLight text-brand'
          "
        >
          {{ f.urgent ? '🔥 ' : '' }}{{ f.standardName }}{{ formatChipSuffix(f) }}
        </text>
      </view>
      <view v-else class="text-xs text-muted">
        暂无在库食材，可前往「清单冰箱」点选入库
      </view>
    </view>

    <!-- 配菜结果列表 -->
    <view
      v-if="kitchenStore.fridgeMatches.length === 0"
      class="bg-white rounded-xl p-8 text-center text-xs text-muted shadow-sm border border-gray-100"
    >
      当前库存暂未命中私房菜主料，先去「清单冰箱」点选补充几样食材吧。
    </view>

    <view v-else class="flex flex-col gap-2">
      <view
        v-for="m in kitchenStore.fridgeMatches"
        :key="m.recipe.id"
        class="bg-white rounded-xl px-3 py-2.5 shadow-sm border border-gray-100 flex items-center gap-2.5"
        @click="openDetail(m.recipe.id)"
      >
        <image
          v-if="m.recipe.coverImage"
          :src="m.recipe.coverImage"
          mode="aspectFill"
          class="w-12 h-12 rounded-lg shrink-0"
        />

        <view class="flex-1 min-w-0">
          <view class="flex items-center gap-1.5 min-w-0">
            <text class="text-sm font-bold text-ink truncate">{{ m.recipe.title }}</text>
            <text
              class="text-xs px-2 py-0.2 rounded-full font-semibold shrink-0"
              :class="
                m.status === 'ready'
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-amber-100 text-amber-700'
              "
            >
              {{ m.status === 'ready' ? '100% 主料齐备' : `仅差 ${m.missingMain.length} 样` }}
            </text>
            <text
              v-if="m.usesExpiringSoon"
              class="text-xs bg-brandLight text-brand px-1.5 py-0.2 rounded font-semibold shrink-0"
            >
              🔥 消临期
            </text>
          </view>

          <view class="text-xs text-muted mt-1">
            已命中：{{ m.matchedMain.join('、') }}
          </view>
          <view v-if="m.missingMain.length > 0" class="text-xs text-amber-700 mt-0.5">
            还需补买：{{ m.missingMain.join('、') }}
          </view>
        </view>

        <view class="flex items-center gap-1.5 shrink-0" @click.stop>
          <text
            v-if="m.missingMain.length > 0"
            class="text-xs bg-amber-50 text-amber-700 border border-amber-200 px-2 py-1 rounded-lg font-semibold"
            @click="handleBuyMissing(m.recipe.title, m.missingMain)"
          >
            补缺料
          </text>
          <view
            v-if="authStore.canOrder"
            class="quick-add-btn"
            :class="{ 'is-ordered': kitchenStore.orderingDishIds.has(m.recipe.id) }"
            @click="handleQuickOrder(m.recipe.id)"
          >
            <text class="quick-add-icon">
              {{ kitchenStore.orderingDishIds.has(m.recipe.id) ? '✓' : '+' }}
            </text>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.quick-add-btn {
  width: 24px;
  height: 24px;
  border-radius: 9999px;
  border: 1.5px solid #e06d3b;
  background-color: #fff3ec;
  color: #e06d3b;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}

.quick-add-btn.is-ordered {
  background-color: #e06d3b;
  border-color: #e06d3b;
  color: #ffffff;
}

.quick-add-icon {
  font-size: 14px;
  line-height: 1;
  font-weight: 700;
}
</style>
