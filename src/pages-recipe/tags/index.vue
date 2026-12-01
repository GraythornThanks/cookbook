<script setup lang="ts">
import { ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import AppIcon from '@/components/AppIcon.vue'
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
    uni.showToast({ title: '请选择图标或填写名称', icon: 'none' })
    return
  }
  const ok = await recipeStore.addManagedTag(fullTag)
  if (!ok) {
    uni.showToast({ title: '该标签已存在', icon: 'none' })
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
    uni.showToast({ title: '已同步更新', icon: 'success' })
  }
  cancelRename()
}

function handleDeleteTag(tag: string) {
  const count = recipeStore.getRecipeCountByTag(tag)
  uni.showModal({
    title: '移除标签',
    content:
      count > 0
        ? `「${tag}」关联了 ${count} 道菜，移除后同步取消关联，确定吗？`
        : `确定移除「${tag}」吗？`,
    confirmColor: '#ef4444',
    success: async (res) => {
      if (res.confirm) {
        await recipeStore.deleteManagedTag(tag)
      }
    },
  })
}
</script>

<template>
  <view class="p-4 pb-16 flex flex-col gap-4">
    <!-- 顶部新增食材 Emoji 标签 -->
    <view class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
      <view class="text-base font-bold text-ink mb-3">新增分类标签</view>
      <view class="flex flex-wrap gap-2 mb-4">
        <view
          v-for="em in INGREDIENT_EMOJI_PALETTE"
          :key="em"
          class="w-11 h-11 rounded-xl flex items-center justify-center text-xl"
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

      <view class="flex items-center gap-2.5">
        <view class="bg-brandLight text-brand w-11 h-11 rounded-xl text-xl font-bold flex items-center justify-center shrink-0">
          {{ selectedEmoji }}
        </view>
        <input
          v-model="newTagLabel"
          placeholder="简称（如排骨、虾仁，可留空）"
          class="flex-1 bg-gray-50 rounded-xl px-3.5 text-base border border-gray-200 h-11"
          maxlength="12"
          @confirm="handleAddTag"
        />
        <view
          class="icon-btn icon-btn--lg icon-btn--brand shadow-sm"
          @click="handleAddTag"
        >
          <AppIcon name="plus" :size="22" color="#ffffff" :stroke-width="2.4" />
        </view>
      </view>
    </view>

    <!-- 已有食材标签列表（纯图标排序/编辑/删除） -->
    <view class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
      <view class="flex items-center justify-between mb-3.5">
        <text class="text-base font-bold text-ink">
          全部标签（{{ recipeStore.managedTags.length }}）
        </text>
      </view>

      <view
        v-if="recipeStore.managedTags.length === 0"
        class="py-10 text-center text-sm text-muted"
      >
        暂无分类标签
      </view>

      <view class="flex flex-col gap-3">
        <view
          v-for="(tag, idx) in recipeStore.managedTags"
          :key="tag"
          class="bg-gray-50 rounded-2xl px-3.5 py-3 border border-gray-100"
        >
          <!-- 重命名内联编辑态 -->
          <view v-if="renamingTag === tag" class="flex items-center gap-2">
            <input
              v-model="renameDraft"
              class="flex-1 bg-white rounded-xl px-3 text-base border border-brand h-10"
              maxlength="16"
              @confirm="confirmRename(tag)"
            />
            <view
              class="icon-btn icon-btn--sm icon-btn--brand"
              @click="confirmRename(tag)"
            >
              <AppIcon name="check" :size="18" color="#ffffff" :stroke-width="2.4" />
            </view>
            <view
              class="icon-btn icon-btn--sm icon-btn--ghost"
              @click="cancelRename"
            >
              <AppIcon name="close" :size="18" color="#7a736e" />
            </view>
          </view>

          <!-- 常规展示态 -->
          <view v-else class="flex items-center justify-between gap-2">
            <view class="flex items-center gap-2.5 min-w-0">
              <text class="text-base font-bold text-ink truncate">{{ tag }}</text>
              <text class="text-sm bg-white text-muted px-2.5 py-0.5 rounded-full border border-gray-200 shrink-0">
                {{ recipeStore.getRecipeCountByTag(tag) }}
              </text>
            </view>

            <view class="flex items-center gap-1.5 shrink-0">
              <view
                v-if="idx > 0"
                class="icon-btn icon-btn--sm icon-btn--ghost"
                @click="recipeStore.moveManagedTag(idx, -1)"
              >
                <AppIcon name="arrow-up" :size="16" color="#262322" />
              </view>
              <view
                v-if="idx < recipeStore.managedTags.length - 1"
                class="icon-btn icon-btn--sm icon-btn--ghost"
                @click="recipeStore.moveManagedTag(idx, 1)"
              >
                <AppIcon name="arrow-down" :size="16" color="#262322" />
              </view>
              <view
                class="icon-btn icon-btn--sm icon-btn--soft"
                @click="startRename(tag)"
              >
                <AppIcon name="edit" :size="16" color="#e06d3b" />
              </view>
              <view
                class="icon-btn icon-btn--sm icon-btn--danger"
                @click="handleDeleteTag(tag)"
              >
                <AppIcon name="trash" :size="16" color="#ef4444" />
              </view>
            </view>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>
