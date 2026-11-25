<script setup lang="ts">
import { computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import GlobalTimerBar from '@/components/GlobalTimerBar.vue'
import { useAuthStore } from '@/stores/auth'
import { useKitchenStore } from '@/stores/kitchen'
import { useRecipeStore } from '@/stores/recipe'

const authStore = useAuthStore()
const kitchenStore = useKitchenStore()
const recipeStore = useRecipeStore()

onShow(async () => {
  await kitchenStore.ensureInitialized()
})

const orderedCards = computed(() => {
  const evt = kitchenStore.activeEvent
  if (!evt) return []
  return evt.orderedDishes.map(dish => ({
    ...dish,
    recipe: recipeStore.getById(dish.recipeId),
  }))
})

async function generateShopping() {
  await kitchenStore.rebuildShoppingFromEvent()
  uni.showToast({ title: '已汇总至买菜清单', icon: 'success' })
  setTimeout(() => {
    uni.switchTab({ url: '/pages/kitchen/index' })
  }, 400)
}

function goBrowseToOrder() {
  uni.switchTab({ url: '/pages/recipes/index' })
}
</script>

<template>
  <view class="p-4 pb-24">
    <GlobalTimerBar />
    <view v-if="kitchenStore.activeEvent" class="bg-white rounded-2xl p-4 mb-4 shadow-sm">
      <view class="flex items-center justify-between mb-1">
        <text class="text-lg font-bold text-ink">{{ kitchenStore.activeEvent.title }}</text>
        <text class="text-xs bg-brandLight text-brand px-2 py-1 rounded-full">
          {{ kitchenStore.activeEvent.headcount }} 人用餐
        </text>
      </view>
      <view class="text-xs text-muted">
        日期：{{ kitchenStore.activeEvent.mealDate }} · {{ kitchenStore.activeEvent.mealSlot }}
      </view>
      <view class="mt-3 p-2.5 bg-gray-50 rounded-xl text-xs text-muted">
        好友忌口备忘：{{ authStore.friendTaboos.join('；') }}
      </view>
    </view>

    <view class="flex items-center justify-between mb-3">
      <text class="text-sm font-bold text-ink">已点菜品 ({{ orderedCards.length }})</text>
      <text class="text-xs text-brand font-medium" @click="goBrowseToOrder">+ 去菜本加菜</text>
    </view>

    <view v-if="orderedCards.length === 0" class="bg-white rounded-2xl p-8 text-center text-muted text-sm">
      还没有点菜，快去私房菜本挑选想吃的拿手菜吧！
    </view>

    <view class="flex flex-col gap-3 mb-6">
      <view
        v-for="item in orderedCards"
        :key="item.recipeId"
        class="bg-white rounded-2xl p-4 flex items-center justify-between shadow-sm"
      >
        <view class="flex items-center gap-3">
          <image
            v-if="item.recipe?.coverImage"
            :src="item.recipe.coverImage"
            mode="aspectFill"
            class="w-12 h-12 rounded-xl shrink-0"
          />
          <view>
            <view class="text-sm font-bold text-ink">{{ item.recipe?.title || item.recipeId }}</view>
            <view class="text-xs text-muted mt-0.5">
              点单人：{{ item.orderedBy }}
              <text v-if="item.note">（{{ item.note }}）</text>
            </view>
          </view>
        </view>
        <text
          v-if="authStore.canOrder"
          class="text-xs text-red-500 px-2 py-1"
          @click="kitchenStore.removeDishFromEvent(item.recipeId)"
        >
          移除
        </text>
      </view>
    </view>

    <view
      v-if="orderedCards.length > 0"
      class="bg-brand text-white text-center py-3 rounded-2xl font-bold text-sm shadow"
      @click="generateShopping"
    >
      一键汇总生成本局买菜清单
    </view>
  </view>
</template>
