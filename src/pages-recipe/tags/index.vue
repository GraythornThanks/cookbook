<script setup lang="ts">
import { ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { INGREDIENT_EMOJI_PALETTE } from '@/core/seed/demoRecipes'
import { useRecipeStore } from '@/stores/recipe'

const recipeStore = useRecipeStore()

const selectedEmoji = ref('🐷')
const newTagLabel = ref('')
const renamingTag = ref('')
const renameDraft = ref('')

onShow(async () => {
  await recipeStore.ensureLoaded()
})

async function handleAddTag() {
  const label = newTagLabel.value.trim()
  const fullTag = label
    ? `${selectedEmoji.value} ${label}`.trim()
    : selectedEmoji.value.trim()

  if (!fullTag) {
    uni.showToast({ title: '请选择食材 Emoji 或填写名称', icon: 'none' })
    return
  }
  const ok = await recipeStore.addManagedTag(fullTag)
  if (!ok) {
    uni.showToast({ title: '该食材标签已存在', icon: 'none' })
    return
  }
  newTagLabel.value = ''
  uni.showToast({ title: `已添加「${fullTag}」`, icon: 'success' })
}

function startRename(tag: string) {
  renamingTag.value = tag
  renameDraft.value = tag
}

function cancelRename() {
  renamingTag.value = ''
  renameDraft.value = ''
}

async function confirmRename(oldName: string) {
  const next = renameDraft.value.trim()
  if (!next || next === oldName) {
    cancelRename()
    return
  }
  const ok = await recipeStore.renameManagedTag(oldName, next)
  if (ok) {
    uni.showToast({ title: '已重命名并同步关联菜谱', icon: 'success' })
  }
  cancelRename()
}

function handleDeleteTag(tag: string) {
  const count = recipeStore.getRecipeCountByTag(tag)
  uni.showModal({
    title: '删除食材标签',
    content:
      count > 0
        ? `标签「${tag}」当前关联了 ${count} 道菜谱，删除后将同步从这些菜谱中移除该标签，确定删除吗？`
        : `确定删除标签「${tag}」吗？`,
    confirmColor: '#ef4444',
    success: async (res) => {
      if (res.confirm) {
        await recipeStore.deleteManagedTag(tag)
        uni.showToast({ title: '已删除标签', icon: 'none' })
      }
    },
  })
}
</script>

<template>
  <view class="p-4 pb-16 flex flex-col gap-4">
    <!-- 顶部新增食材 Emoji 标签 -->
    <view class="bg-white rounded-2xl p-4 shadow-sm">
      <view class="text-sm font-bold text-ink mb-2">新增食材 Emoji 标签</view>
      <view class="text-xs text-muted mb-2">1. 点选食材 Emoji：</view>
      <view class="flex flex-wrap gap-1.5 mb-3">
        <view
          v-for="em in INGREDIENT_EMOJI_PALETTE"
          :key="em"
          class="w-9 h-9 rounded-xl flex items-center justify-center text-lg"
          :class="
            selectedEmoji === em
              ? 'bg-brandLight border-2 border-brand'
              : 'bg-gray-50 border border-gray-100'
          "
          @click="selectedEmoji = em"
        >
          {{ em }}
        </view>
      </view>

      <view class="text-xs text-muted mb-1.5">
        2. 填写食材简称（可留空只用纯 Emoji）：
      </view>
      <view class="flex items-center gap-2">
        <view class="bg-brandLight text-brand px-3 py-2 rounded-xl text-base font-bold">
          {{ selectedEmoji }}
        </view>
        <input
          v-model="newTagLabel"
          placeholder="如：排骨、虾仁、藕（选填）"
          class="flex-1 bg-gray-50 rounded-xl px-3 py-2 text-sm border border-gray-200"
          maxlength="12"
          @confirm="handleAddTag"
        />
        <view
          class="bg-brand text-white px-4 py-2 rounded-xl text-sm font-semibold"
          @click="handleAddTag"
        >
          新增
        </view>
      </view>
    </view>

    <!-- 已有食材标签列表（支持排序、重命名联动更新、删除） -->
    <view class="bg-white rounded-2xl p-4 shadow-sm">
      <view class="flex items-center justify-between mb-3">
        <text class="text-sm font-bold text-ink">
          全部食材标签（{{ recipeStore.managedTags.length }}）
        </text>
        <text class="text-xs text-muted">排序同步作用于首页与录菜页</text>
      </view>

      <view
        v-if="recipeStore.managedTags.length === 0"
        class="py-8 text-center text-xs text-muted"
      >
        暂无食材标签，请在上方添加
      </view>

      <view class="flex flex-col gap-2.5">
        <view
          v-for="(tag, idx) in recipeStore.managedTags"
          :key="tag"
          class="bg-gray-50 rounded-xl p-3 border border-gray-100"
        >
          <!-- 重命名内联编辑态 -->
          <view v-if="renamingTag === tag" class="flex items-center gap-2">
            <input
              v-model="renameDraft"
              class="flex-1 bg-white rounded-lg px-2.5 py-1.5 text-sm border border-brand"
              maxlength="16"
              @confirm="confirmRename(tag)"
            />
            <text
              class="text-xs bg-brand text-white px-2.5 py-1.5 rounded-lg font-semibold"
              @click="confirmRename(tag)"
            >
              保存
            </text>
            <text
              class="text-xs bg-gray-200 text-ink px-2.5 py-1.5 rounded-lg"
              @click="cancelRename"
            >
              取消
            </text>
          </view>

          <!-- 常规展示态 -->
          <view v-else class="flex items-center justify-between gap-2">
            <view class="flex items-center gap-2">
              <text class="text-sm font-bold text-ink">{{ tag }}</text>
              <text class="text-xs bg-white text-muted px-2 py-0.5 rounded-full border border-gray-200">
                {{ recipeStore.getRecipeCountByTag(tag) }} 道菜
              </text>
            </view>

            <view class="flex items-center gap-1">
              <text
                v-if="idx > 0"
                class="text-xs bg-white text-ink px-2 py-1 rounded-lg border border-gray-200"
                @click="recipeStore.moveManagedTag(idx, -1)"
              >
                ↑
              </text>
              <text
                v-if="idx < recipeStore.managedTags.length - 1"
                class="text-xs bg-white text-ink px-2 py-1 rounded-lg border border-gray-200"
                @click="recipeStore.moveManagedTag(idx, 1)"
              >
                ↓
              </text>
              <text
                class="text-xs bg-white text-brand px-2 py-1 rounded-lg border border-gray-200 font-medium"
                @click="startRename(tag)"
              >
                编辑
              </text>
              <text
                class="text-xs bg-red-50 text-red-500 px-2 py-1 rounded-lg"
                @click="handleDeleteTag(tag)"
              >
                删除
              </text>
            </view>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>
