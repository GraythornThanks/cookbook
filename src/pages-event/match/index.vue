<script setup lang="ts">
import { onShow } from '@dcloudio/uni-app'
import { useKitchenStore } from '@/stores/kitchen'

const kitchenStore = useKitchenStore()

onShow(async () => {
  await kitchenStore.ensureInitialized()
})

function openDetail(id: string) {
  uni.navigateTo({ url: `/pages-recipe/detail/index?id=${id}` })
}
</script>

<template>
  <view class="p-4 pb-16">
    <view class="bg-white rounded-2xl p-4 mb-4 shadow-sm">
      <view class="text-sm font-bold text-ink mb-2">当前冰箱在库食材</view>
      <view class="flex flex-wrap gap-1.5">
        <text
          v-for="f in kitchenStore.fridgeItems"
          :key="f.id"
          class="text-xs bg-brandLight text-brand px-2.5 py-1 rounded-full font-medium"
        >
          {{ f.standardName }} {{ f.quantity }}{{ f.unit }}
        </text>
      </view>
    </view>

    <view v-if="kitchenStore.fridgeMatches.length === 0" class="bg-white rounded-2xl p-8 text-center text-sm text-muted">
      当前库存暂未命中私房菜主料，先去「清单冰箱」补充几样食材吧。
    </view>

    <view class="flex flex-col gap-3">
      <view
        v-for="m in kitchenStore.fridgeMatches"
        :key="m.recipe.id"
        class="bg-white rounded-2xl p-4 shadow-sm flex items-center gap-3"
        @click="openDetail(m.recipe.id)"
      >
        <image
          v-if="m.recipe.coverImage"
          :src="m.recipe.coverImage"
          mode="aspectFill"
          class="w-14 h-14 rounded-xl shrink-0"
        />

        <view class="flex-1 min-w-0">
          <view class="flex items-center justify-between gap-2 mb-1">
            <text class="text-base font-bold text-ink truncate">{{ m.recipe.title }}</text>
            <text
              class="text-xs px-2.5 py-0.5 rounded-full font-semibold whitespace-nowrap"
              :class="
                m.status === 'ready'
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-amber-100 text-amber-700'
              "
            >
              {{ m.status === 'ready' ? '100% 主料齐备' : `仅差 ${m.missingMain.length} 样` }}
            </text>
          </view>

          <view class="text-xs text-muted mt-1">
            已命中：{{ m.matchedMain.join('、') }}
            <text v-if="m.usesExpiringSoon" class="text-brand font-semibold ml-1">
              （优先消耗临期食材）
            </text>
          </view>
          <view v-if="m.missingMain.length > 0" class="text-xs text-amber-700 mt-1">
            还需补买：{{ m.missingMain.join('、') }}
          </view>
        </view>
      </view>
    </view>
  </view>
</template>
