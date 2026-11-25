<script setup lang="ts">
import { ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { deviceAdapter } from '@/adapters/device'
import GlobalTimerBar from '@/components/GlobalTimerBar.vue'
import { useKitchenStore } from '@/stores/kitchen'

const kitchenStore = useKitchenStore()
const activeTab = ref<'shopping' | 'fridge'>('shopping')
const newFridgeName = ref('')

onShow(async () => {
  await kitchenStore.ensureInitialized()
})

async function handleRestock() {
  const count = await kitchenStore.restockCheckedToFridge()
  if (count === 0) {
    uni.showToast({ title: '请先勾选已买好的生鲜食材', icon: 'none' })
    return
  }
  uni.showToast({ title: `已将 ${count} 项食材入库冰箱`, icon: 'success' })
  activeTab.value = 'fridge'
}

async function copyShoppingText() {
  const lines = kitchenStore.shoppingItems
    .filter(i => !i.checked && !i.isStaple)
    .map(i => `□ ${i.standardName} ${i.displayAmount}（${i.sources.join('/')}）`)
  const ok = await deviceAdapter.copyText(`【买菜清单】\n${lines.join('\n')}`)
  if (ok) uni.showToast({ title: '清单已复制，可发微信', icon: 'success' })
}

async function quickAddFridge() {
  if (!newFridgeName.value.trim()) return
  await kitchenStore.addQuickFridgeItem(newFridgeName.value.trim(), 1, '份')
  newFridgeName.value = ''
}

function goMatchPage() {
  uni.navigateTo({ url: '/pages-event/match/index' })
}
</script>

<template>
  <view class="p-4 pb-20">
    <GlobalTimerBar />
    <!-- 顶部分段切换 -->
    <view class="flex bg-white rounded-2xl p-1 mb-4 shadow-sm">
      <view
        class="flex-1 text-center py-2 rounded-xl text-sm font-semibold"
        :class="activeTab === 'shopping' ? 'bg-brand text-white' : 'text-muted'"
        @click="activeTab = 'shopping'"
      >
        🛒 买菜清单 ({{ kitchenStore.shoppingItems.length }})
      </view>
      <view
        class="flex-1 text-center py-2 rounded-xl text-sm font-semibold"
        :class="activeTab === 'fridge' ? 'bg-brand text-white' : 'text-muted'"
        @click="activeTab = 'fridge'"
      >
        🧊 虚拟冰箱 ({{ kitchenStore.fridgeItems.length }})
      </view>
    </view>

    <!-- 买菜清单视图 -->
    <view v-if="activeTab === 'shopping'">
      <view v-if="kitchenStore.shoppingItems.length === 0" class="bg-white rounded-2xl p-8 text-center text-sm text-muted">
        当前清单为空，可在「点菜饭局」页一键汇总多道菜所需食材。
      </view>

      <view v-else>
        <view class="flex gap-2 mb-3">
          <view
            class="flex-1 bg-white text-center py-2 rounded-xl text-xs font-semibold text-ink border border-gray-200"
            @click="copyShoppingText"
          >
            📋 复制纯文本发微信
          </view>
          <view
            class="flex-1 bg-brandLight text-center py-2 rounded-xl text-xs font-semibold text-brand"
            @click="handleRestock"
          >
            📥 已勾选食材一键入库冰箱
          </view>
        </view>

        <view
          v-for="[groupName, items] in kitchenStore.groupedShopping"
          :key="groupName"
          class="bg-white rounded-2xl p-4 mb-3 shadow-sm"
        >
          <view class="text-xs font-bold text-brand mb-2">{{ groupName }}</view>
          <view
            v-for="item in items"
            :key="item.id"
            class="flex items-center justify-between py-2 border-b border-gray-100"
            @click="kitchenStore.toggleShoppingCheck(item.id)"
          >
            <view class="flex items-center gap-2">
              <text class="text-base">{{ item.checked ? '✅' : '⬜' }}</text>
              <view>
                <view
                  class="text-sm font-medium"
                  :class="item.checked ? 'line-through text-muted' : 'text-ink'"
                >
                  {{ item.standardName }} · {{ item.displayAmount }}
                </view>
                <view class="text-xs text-muted">
                  来自：{{ item.sources.join('、') }}
                  <text v-if="item.inFridgeHint" class="text-brand ml-1">({{ item.inFridgeHint }})</text>
                </view>
              </view>
            </view>
          </view>
        </view>
      </view>
    </view>

    <!-- 虚拟冰箱视图 -->
    <view v-else>
      <view class="flex gap-2 mb-3">
        <input
          v-model="newFridgeName"
          class="flex-1 bg-white rounded-xl px-3 py-2 text-sm border border-gray-200"
          placeholder="快捷入库食材（如：西红柿、肥牛）"
        />
        <view
          class="bg-brand text-white px-4 py-2 rounded-xl text-sm font-semibold"
          @click="quickAddFridge"
        >
          入库
        </view>
      </view>

      <view
        class="bg-brandLight text-brand rounded-2xl p-3 mb-3 text-sm font-semibold flex items-center justify-between"
        @click="goMatchPage"
      >
        <text>✨ 用冰箱现有食材匹配可做私房菜 ({{ kitchenStore.fridgeMatches.length }}道)</text>
        <text>➔</text>
      </view>

      <view class="flex flex-col gap-2">
        <view
          v-for="f in kitchenStore.fridgeItems"
          :key="f.id"
          class="bg-white rounded-2xl p-3.5 flex items-center justify-between shadow-sm"
        >
          <view>
            <view class="text-sm font-bold text-ink">
              {{ f.standardName }} · {{ f.quantity }}{{ f.unit }}
            </view>
            <view class="text-xs text-muted mt-0.5">
              分区：{{ f.category }} · 保鲜期至 {{ f.expireDate }}
            </view>
          </view>
          <text class="text-xs text-muted px-2 py-1" @click="kitchenStore.removeFridgeItem(f.id)">
            消耗完
          </text>
        </view>
      </view>
    </view>
  </view>
</template>
