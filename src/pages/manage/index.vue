<script setup lang="ts">
import { onShow } from '@dcloudio/uni-app'
import { deviceAdapter } from '@/adapters/device'
import GlobalTimerBar from '@/components/GlobalTimerBar.vue'
import { useAuthStore } from '@/stores/auth'
import { useKitchenStore } from '@/stores/kitchen'
import { useRecipeStore } from '@/stores/recipe'
import type { UserRole } from '@/types/domain'

const authStore = useAuthStore()
const recipeStore = useRecipeStore()
const kitchenStore = useKitchenStore()

onShow(async () => {
  await recipeStore.ensureLoaded()
})

const roles: { value: UserRole; label: string }[] = [
  { value: 'owner', label: '厨房主理人（本人）' },
  { value: 'friend', label: '受邀好友' },
  { value: 'guest', label: '访客 / 微信提审员' },
]

function goTagManage() {
  uni.navigateTo({ url: '/pages-recipe/tags/index' })
}

async function exportRecipesJson() {
  await recipeStore.ensureLoaded()
  const payload = JSON.stringify(recipeStore.recipes, null, 2)
  const ok = await deviceAdapter.copyText(payload)
  if (ok) {
    uni.showToast({ title: '全部私房菜 JSON 已复制到剪贴板', icon: 'none' })
  }
}
</script>

<template>
  <view class="p-4 pb-20 flex flex-col gap-4">
    <GlobalTimerBar />
    <view class="bg-white rounded-2xl p-4 shadow-sm">
      <view class="text-xs text-muted mb-1">当前身份视角</view>
      <view class="text-lg font-bold text-ink mb-3">{{ authStore.roleLabel }}</view>
      <view class="text-xs text-muted mb-2">本地联调角色切换（验证三态权限与微信提审展示效果）：</view>
      <view class="flex gap-2">
        <view
          v-for="r in roles"
          :key="r.value"
          class="flex-1 text-center py-2 px-1 rounded-xl text-xs font-medium"
          :class="authStore.role === r.value ? 'bg-brand text-white' : 'bg-gray-100 text-muted'"
          @click="authStore.switchRole(r.value)"
        >
          {{ r.label }}
        </view>
      </view>
    </view>

    <view
      v-if="authStore.isOwner"
      class="bg-white rounded-2xl p-4 shadow-sm flex items-center justify-between"
      @click="goTagManage"
    >
      <view>
        <view class="text-sm font-bold text-ink">分类标签管理</view>
        <view class="text-xs text-muted mt-0.5">
          当前共 {{ recipeStore.managedTags.length }} 个自定义分类标签，支持增删、改名联动与排序
        </view>
      </view>
      <text class="text-brand font-bold">➔</text>
    </view>

    <view class="bg-white rounded-2xl p-4 shadow-sm">
      <view class="text-sm font-bold text-ink mb-2">厨房常备底料库（买菜清单默认折叠）</view>
      <view class="flex flex-wrap gap-1.5">
        <text
          v-for="s in kitchenStore.pantryStaples"
          :key="s"
          class="text-xs bg-gray-100 text-muted px-2.5 py-1 rounded-full"
        >
          {{ s }}
        </text>
      </view>
    </view>

    <view v-if="authStore.isOwner" class="bg-white rounded-2xl p-4 shadow-sm">
      <view class="text-sm font-bold text-ink mb-1">私房菜谱数据防丢备份</view>
      <view class="text-xs text-muted mb-3">
        当前共收录 {{ recipeStore.recipes.length }} 道菜谱，支持一键导出标准 JSON 备份至备忘录或本地仓库。
      </view>
      <view
        class="bg-brandLight text-brand text-center py-2.5 rounded-xl text-xs font-bold"
        @click="exportRecipesJson"
      >
        一键复制全部私房菜 JSON 备份
      </view>
    </view>
  </view>
</template>
