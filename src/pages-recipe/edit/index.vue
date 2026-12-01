<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import AppIcon from '@/components/AppIcon.vue'
import StepFlowArrow from '@/components/StepFlowArrow.vue'
import { useDragSort } from '@/composables/useDragSort'
import { QUICK_BOTTLE_CONDIMENTS } from '@/core/dict/ingredients'
import { deriveIngredientsFromBowls, extractTimerSeconds, parseRecipeText } from '@/core/parser'
import { useRecipeStore } from '@/stores/recipe'
import type { IngredientBowl, Recipe, RecipeStep } from '@/types/domain'

const recipeStore = useRecipeStore()

let uidSeed = 0
const nextUid = (prefix: string) => `${prefix}-${Date.now()}-${++uidSeed}`

interface BatchItemRow {
  uid: string
  text: string
}

interface BatchCardDraft {
  uid: string
  name: string
  showQuickPicker: boolean
  items: BatchItemRow[]
}

interface StepCardDraft {
  uid: string
  text: string
  timerSeconds: number | ''
}

const editingId = ref('')
const isEditMode = computed(() => Boolean(editingId.value))

const title = ref('')
const coverImage = ref('')
const isSignature = ref(false)
const selectedTags = ref<string[]>([])
const quickTagInput = ref('')
const note = ref('')

const createEmptyBatch = (): BatchCardDraft => ({
  uid: nextUid('batch'),
  name: '',
  showQuickPicker: false,
  items: [{ uid: nextUid('item'), text: '' }],
})

const batchCards = ref<BatchCardDraft[]>([createEmptyBatch()])

const stepCards = ref<StepCardDraft[]>([
  { uid: nextUid('step'), text: '', timerSeconds: '' },
])

const showPasteDrawer = ref(false)
const rawMemo = ref('')

const selectableTags = computed(() => {
  const merged = [...recipeStore.allIngredientTags]
  for (const t of selectedTags.value) {
    if (!merged.includes(t)) merged.push(t)
  }
  return merged
})

onLoad(async (query) => {
  await recipeStore.ensureLoaded()
  const id = typeof query?.id === 'string' ? query.id : ''
  if (!id) return

  const existing = recipeStore.getById(id)
  if (!existing) return

  editingId.value = existing.id
  uni.setNavigationBarTitle({ title: '编辑食谱' })

  title.value = existing.title
  coverImage.value = existing.coverImage || ''
  isSignature.value = existing.isSignature
  selectedTags.value = [...existing.tags]
  note.value = existing.note || existing.pinnedTip || ''

  if (existing.ingredientBowls && existing.ingredientBowls.length > 0) {
    batchCards.value = existing.ingredientBowls.map(b => ({
      uid: b.id || nextUid('batch'),
      name: /^(?:碗|材料)\s*\d+$/.test(b.name) ? '' : b.name,
      showQuickPicker: false,
      items:
        b.items.length > 0
          ? b.items.map(line => ({ uid: nextUid('item'), text: line }))
          : [{ uid: nextUid('item'), text: '' }],
    }))
  }

  if (existing.steps.length > 0) {
    stepCards.value = existing.steps.map(s => ({
      uid: nextUid('step'),
      text: s.text,
      timerSeconds: s.timerSeconds ?? '',
    }))
  }
})

onShow(async () => {
  await recipeStore.ensureLoaded()
})

function handleUploadCover() {
  uni.chooseImage({
    count: 1,
    sizeType: ['compressed'],
    sourceType: ['album', 'camera'],
    success: (res) => {
      const tempPath = res.tempFilePaths?.[0]
      if (!tempPath) return
      if (typeof uni.saveFile === 'function') {
        uni.saveFile({
          tempFilePath: tempPath,
          success: (saved) => {
            coverImage.value = saved.savedFilePath || tempPath
          },
          fail: () => {
            coverImage.value = tempPath
          },
        })
      } else {
        coverImage.value = tempPath
      }
    },
  })
}

function previewUploadedCover() {
  if (!coverImage.value) return
  uni.previewImage({ urls: [coverImage.value] })
}

function goTagManager() {
  uni.navigateTo({ url: '/pages-recipe/tags/index' })
}

function fillSampleMemo() {
  rawMemo.value = `# 柱侯酱焖牛腩
主料：
牛腩 600g切块
配料：
白萝卜 1根滚刀块、姜片 5片
香料：
八角 1颗、桂皮 1小段、香叶 2片
调料：
柱侯酱 2大勺、蚝油 1勺、生抽 1勺、冰糖 4颗
做法：
1. 牛腩冷水下锅加姜片料酒焯水 5 分钟捞出洗净
2. 热锅炒香姜片香料，下牛腩与调料翻炒均匀，加热水慢炖 50 分钟
3. 下入白萝卜继续焖煮 15 分钟大火收汁即可`
}

function applyParsedMemo() {
  if (!rawMemo.value.trim()) {
    uni.showToast({ title: '请先粘贴食谱文本', icon: 'none' })
    return
  }

  const parsed = parseRecipeText(rawMemo.value)
  if (parsed.title) {
    title.value = parsed.title
  }
  if (parsed.ingredientBowls.length > 0) {
    batchCards.value = parsed.ingredientBowls.map(b => ({
      uid: nextUid('batch'),
      name: /^(?:碗|材料)\s*\d+$/.test(b.name) ? '' : b.name,
      showQuickPicker: false,
      items: b.items.map(line => ({ uid: nextUid('item'), text: line })),
    }))
  }
  if (parsed.steps.length > 0) {
    stepCards.value = parsed.steps.map(st => ({
      uid: nextUid('step'),
      text: st.text,
      timerSeconds: st.timerSeconds ?? '',
    }))
  }

  showPasteDrawer.value = false
  uni.showToast({
    title: `已拆出 ${parsed.ingredientBowls.length} 批材料与 ${parsed.steps.length} 步`,
    icon: 'none',
  })
}

function toggleTag(tag: string) {
  const idx = selectedTags.value.indexOf(tag)
  if (idx >= 0) {
    selectedTags.value.splice(idx, 1)
  } else {
    selectedTags.value.push(tag)
  }
}

async function addQuickTag() {
  const clean = quickTagInput.value.trim()
  if (!clean) return
  await recipeStore.addManagedTag(clean)
  if (!selectedTags.value.includes(clean)) {
    selectedTags.value.push(clean)
  }
  quickTagInput.value = ''
}

function addBatchCard() {
  batchCards.value.push(createEmptyBatch())
}

function removeBatchCard(bIdx: number) {
  if (batchCards.value.length <= 1) {
    batchCards.value[0] = createEmptyBatch()
    return
  }
  batchCards.value.splice(bIdx, 1)
}

const BATCH_NAME_PRESETS = ['主料', '配料', '香料', '调料', '可选'] as const

const batchSort = useDragSort({
  selector: '.batch-drag-item',
  gap: 14,
  defaultHeight: 200,
  getList: () => batchCards.value,
  onSwap: (fromIdx, toIdx) => {
    const temp = batchCards.value[fromIdx]
    batchCards.value[fromIdx] = batchCards.value[toIdx]
    batchCards.value[toIdx] = temp
  },
})

const stepSort = useDragSort({
  selector: '.step-drag-item',
  gap: 14,
  defaultHeight: 190,
  getList: () => stepCards.value,
  onSwap: (fromIdx, toIdx) => {
    const temp = stepCards.value[fromIdx]
    stepCards.value[fromIdx] = stepCards.value[toIdx]
    stepCards.value[toIdx] = temp
  },
})

function selectBatchNamePreset(batch: BatchCardDraft, preset: string) {
  if (batch.name === preset) {
    batch.name = ''
    return
  }
  batch.name = preset
  if (preset === '调料' && batch.items.every(i => !i.text.trim())) {
    batch.showQuickPicker = true
  }
}

function addBatchItem(batch: BatchCardDraft) {
  batch.items.push({ uid: nextUid('item'), text: '' })
}

function removeBatchItem(batch: BatchCardDraft, iIdx: number) {
  if (batch.items.length <= 1) {
    batch.items[0] = { uid: nextUid('item'), text: '' }
    return
  }
  batch.items.splice(iIdx, 1)
}

function isQuickItemInBatch(batch: BatchCardDraft, name: string): boolean {
  return batch.items.some(
    r => r.text.trim() === name || r.text.trim().startsWith(`${name} `),
  )
}

function toggleQuickItemInBatch(batch: BatchCardDraft, name: string) {
  const hitIdx = batch.items.findIndex(
    r => r.text.trim() === name || r.text.trim().startsWith(`${name} `),
  )
  if (hitIdx >= 0) {
    removeBatchItem(batch, hitIdx)
    return
  }
  const emptyRow = batch.items.find(r => !r.text.trim())
  if (emptyRow) {
    emptyRow.text = `${name} `
  } else {
    batch.items.push({ uid: nextUid('item'), text: `${name} ` })
  }
}

function addStepCard() {
  stepCards.value.push({ uid: nextUid('step'), text: '', timerSeconds: '' })
}

function removeStepCard(idx: number) {
  if (stepCards.value.length <= 1) {
    stepCards.value[0] = { uid: nextUid('step'), text: '', timerSeconds: '' }
    return
  }
  stepCards.value.splice(idx, 1)
}

function autoDetectStepTimer(card: StepCardDraft) {
  if (card.timerSeconds !== '') return
  const detected = extractTimerSeconds(card.text)
  if (detected) {
    card.timerSeconds = detected
  }
}

function adjustStepTimer(card: StepCardDraft, deltaSec: number) {
  const base = Number(card.timerSeconds) || 0
  const next = Math.max(0, base + deltaSec)
  card.timerSeconds = next > 0 ? next : ''
}

function formatTimerHint(sec: number | ''): string {
  const val = Number(sec)
  if (!val || val <= 0) return ''
  const m = Math.floor(val / 60)
  const s = val % 60
  if (m > 0 && s > 0) return `${m}分${s}秒`
  if (m > 0) return `${m}分钟`
  return `${s}秒`
}

async function saveRecipeForm() {
  if (!title.value.trim()) {
    uni.showToast({ title: '请填写菜谱名称', icon: 'none' })
    return
  }

  const validBatches: IngredientBowl[] = batchCards.value
    .map((b, idx) => ({
      id: b.uid,
      name: b.name.trim() || `材料 ${idx + 1}`,
      items: b.items.map(it => it.text.trim()).filter(Boolean),
    }))
    .filter(b => b.items.length > 0)

  const validSteps: RecipeStep[] = stepCards.value
    .map(c => ({
      text: c.text.trim(),
      timerSeconds: Number(c.timerSeconds) > 0 ? Number(c.timerSeconds) : undefined,
    }))
    .filter(c => Boolean(c.text))
    .map((c, index) => ({
      stepNo: index + 1,
      text: c.text,
      timerSeconds: c.timerSeconds,
    }))

  if (validSteps.length === 0) {
    uni.showToast({ title: '请至少填写 1 步做法', icon: 'none' })
    return
  }

  const prev = editingId.value ? recipeStore.getById(editingId.value) : undefined
  const trimmedNote = note.value.trim()

  const payload: Recipe = {
    id: prev?.id || `private-${Date.now()}`,
    title: title.value.trim(),
    coverImage: coverImage.value || undefined,
    isPublicDemo: prev?.isPublicDemo ?? false,
    isSignature: isSignature.value,
    tags: [...selectedTags.value],
    ingredientBowls: validBatches,
    ingredients: deriveIngredientsFromBowls(validBatches),
    steps: validSteps,
    note: trimmedNote || undefined,
    updatedAt: new Date().toISOString().slice(0, 10),
  }

  await recipeStore.upsertRecipe(payload)
  uni.showToast({ title: isEditMode.value ? '已保存' : '已收入菜本', icon: 'success' })
  setTimeout(() => {
    uni.navigateBack()
  }, 350)
}
</script>

<template>
  <view class="px-4 py-4 pb-28 flex flex-col gap-4">
    <!-- 顶部快捷入口：备忘录文本粘贴智能拆解 -->
    <view class="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
      <view
        class="flex items-center justify-between"
        @click="showPasteDrawer = !showPasteDrawer"
      >
        <view class="flex items-center gap-2.5">
          <view class="icon-btn icon-btn--sm icon-btn--soft">
            <AppIcon name="paste" :size="18" color="#e06d3b" />
          </view>
          <view>
            <view class="text-base font-bold text-ink">粘贴文本拆解</view>
            <view class="text-sm text-muted">备忘录食谱自动拆入材料与步骤</view>
          </view>
        </view>
        <AppIcon
          :name="showPasteDrawer ? 'chevron-up' : 'chevron-down'"
          :size="20"
          color="#e06d3b"
        />
      </view>

      <view v-if="showPasteDrawer" class="mt-3.5 pt-3.5 border-t border-gray-100">
        <view class="flex items-center justify-between mb-2">
          <text class="text-sm text-muted">按标题（主料：/ 调料：）自动分批</text>
          <text class="text-sm text-brand font-semibold" @click="fillSampleMemo">示例</text>
        </view>
        <textarea
          v-model="rawMemo"
          class="w-full h-40 bg-gray-50 rounded-2xl p-3 text-sm leading-relaxed border border-gray-200"
          placeholder="粘贴整段菜谱文字..."
          maxlength="3000"
        />
        <view
          class="mt-3 bg-brand text-white py-3 rounded-2xl text-base font-bold flex items-center justify-center gap-2"
          @click="applyParsedMemo"
        >
          <AppIcon name="check" :size="20" color="#ffffff" :stroke-width="2.4" />
          <text>拆解填入</text>
        </view>
      </view>
    </view>

    <!-- 卡片一：基础信息、图片上传与食材标签 -->
    <view class="bg-white rounded-2xl p-4 shadow-sm flex flex-col gap-4 border border-gray-100">
      <view class="flex items-center gap-2.5">
        <input
          v-model="title"
          placeholder="菜谱名称（如：柱侯酱焖牛腩）"
          class="flex-1 bg-gray-50 rounded-2xl px-3.5 py-2.5 text-base border border-gray-200 font-bold h-11"
        />
        <view
          class="icon-btn"
          :class="isSignature ? 'icon-btn--brand' : 'icon-btn--muted'"
          @click="isSignature = !isSignature"
        >
          <AppIcon
            :name="isSignature ? 'star-fill' : 'star'"
            :size="20"
            :color="isSignature ? '#ffffff' : '#7a736e'"
          />
        </view>
      </view>

      <!-- 图片上传：纯图标交互 -->
      <view>
        <view v-if="coverImage" class="flex items-center gap-3">
          <image
            :src="coverImage"
            mode="aspectFill"
            class="w-24 h-24 rounded-2xl border border-gray-200"
            @click="previewUploadedCover"
          />
          <view class="flex items-center gap-2.5">
            <view class="icon-btn icon-btn--muted" @click="handleUploadCover">
              <AppIcon name="camera" :size="20" color="#262322" />
            </view>
            <view class="icon-btn icon-btn--danger" @click="coverImage = ''">
              <AppIcon name="trash" :size="20" color="#ef4444" />
            </view>
          </view>
        </view>
        <view
          v-else
          class="border border-dashed border-gray-300 bg-gray-50 rounded-2xl py-4 flex items-center justify-center gap-2 text-sm text-muted"
          @click="handleUploadCover"
        >
          <AppIcon name="camera" :size="20" color="#7a736e" />
          <text>成品配图（选填）</text>
        </view>
      </view>

      <!-- 食材标签 -->
      <view>
        <view class="flex items-center justify-between mb-2">
          <text class="text-sm font-semibold text-muted">分类标签</text>
          <view class="icon-btn icon-btn--sm icon-btn--soft" @click="goTagManager">
            <AppIcon name="sliders" :size="16" color="#e06d3b" />
          </view>
        </view>

        <view v-if="selectableTags.length > 0" class="flex flex-wrap gap-2">
          <text
            v-for="tag in selectableTags"
            :key="tag"
            class="px-3 py-1 rounded-full text-sm font-medium"
            :class="
              selectedTags.includes(tag) ? 'bg-brand text-white' : 'bg-gray-100 text-muted'
            "
            @click="toggleTag(tag)"
          >
            {{ tag }}
          </text>
        </view>

        <view class="flex items-center gap-2 mt-3">
          <input
            v-model="quickTagInput"
            placeholder="新建标签（如：🦆 鸭肉）"
            class="flex-1 bg-gray-50 rounded-2xl px-3.5 py-2 text-sm border border-gray-200 h-10"
            maxlength="16"
            @confirm="addQuickTag"
          />
          <view class="icon-btn icon-btn--muted" @click="addQuickTag">
            <AppIcon name="plus" :size="20" color="#262322" />
          </view>
        </view>
      </view>

      <view>
        <textarea
          v-model="note"
          auto-height
          placeholder="心得备注（选填，如火候或口味要点）"
          class="w-full min-h-16 bg-gray-50 rounded-2xl p-3 text-sm leading-relaxed border border-gray-200"
          maxlength="500"
        />
      </view>
    </view>

    <!-- 区域二：分批材料卡片组 -->
    <view class="flex flex-col gap-3.5">
      <view class="flex items-center justify-between px-1">
        <text class="text-base font-bold text-ink">用料（{{ batchCards.length }}）</text>
      </view>

      <view
        v-for="(batch, bIdx) in batchCards"
        :key="batch.uid"
        class="batch-drag-item bg-white rounded-2xl p-4 shadow-sm border border-gray-100"
        :style="batchSort.getItemStyle(bIdx)"
      >
        <view class="flex items-center gap-2 mb-3">
          <view
            v-if="batchCards.length > 1"
            class="drag-handle"
            @touchstart="batchSort.onTouchStart(bIdx, $event)"
            @touchmove.stop.prevent="batchSort.onTouchMove($event)"
            @touchend="batchSort.onTouchEnd"
            @touchcancel="batchSort.onTouchEnd"
            @mousedown.prevent="batchSort.onMouseDown(bIdx, $event)"
          >
            <AppIcon
              name="grip"
              :size="20"
              :color="batchSort.draggingIdx.value === bIdx ? '#e06d3b' : '#9ca3af'"
            />
          </view>
          <text class="bg-brandLight text-brand text-sm font-bold px-2.5 py-1.5 rounded-xl whitespace-nowrap shrink-0">
            #{{ bIdx + 1 }}
          </text>
          <input
            v-model="batch.name"
            placeholder="分组名（选填）"
            class="flex-1 min-w-0 bg-gray-50 rounded-xl px-3 py-2 text-sm border border-gray-200 h-10"
          />
          <view
            class="icon-btn icon-btn--sm icon-btn--danger shrink-0"
            @click="removeBatchCard(bIdx)"
          >
            <AppIcon name="trash" :size="16" color="#ef4444" />
          </view>
        </view>

        <!-- 预设批次名 + 调料快选开关 -->
        <view class="flex items-center justify-between gap-2 mb-3">
          <view class="flex items-center gap-1.5 flex-wrap">
            <text
              v-for="preset in BATCH_NAME_PRESETS"
              :key="preset"
              class="px-3 py-1 rounded-full text-sm font-medium"
              :class="
                batch.name === preset
                  ? 'bg-brand text-white'
                  : 'bg-gray-100 text-ink'
              "
              @click="selectBatchNamePreset(batch, preset)"
            >
              {{ preset }}
            </text>
          </view>

          <view
            class="px-3 py-1 rounded-xl text-sm font-medium shrink-0 flex items-center gap-1"
            :class="
              batch.showQuickPicker
                ? 'bg-brand text-white'
                : 'bg-gray-100 text-ink'
            "
            @click="batch.showQuickPicker = !batch.showQuickPicker"
          >
            <text>调料</text>
            <AppIcon
              :name="batch.showQuickPicker ? 'chevron-up' : 'chevron-down'"
              :size="14"
              :color="batch.showQuickPicker ? '#ffffff' : '#262322'"
            />
          </view>
        </view>

        <view
          v-if="batch.showQuickPicker"
          class="flex flex-wrap gap-2 mb-3 p-3 bg-gray-50 rounded-2xl"
        >
          <text
            v-for="cond in QUICK_BOTTLE_CONDIMENTS"
            :key="cond"
            class="px-3 py-1 rounded-full text-sm font-medium"
            :class="
              isQuickItemInBatch(batch, cond)
                ? 'bg-brand text-white'
                : 'bg-white text-ink border border-gray-200'
            "
            @click="toggleQuickItemInBatch(batch, cond)"
          >
            {{ cond }}
          </text>
        </view>

        <view class="flex flex-col gap-2.5">
          <view
            v-for="(item, iIdx) in batch.items"
            :key="item.uid"
            class="flex items-center gap-2"
          >
            <input
              v-model="item.text"
              placeholder="如：牛腩 600g / 生抽 1勺"
              class="flex-1 bg-gray-50 rounded-xl px-3.5 py-2 text-base border border-gray-200 h-11"
              @confirm="addBatchItem(batch)"
            />
            <view
              class="icon-btn icon-btn--sm icon-btn--muted"
              @click="removeBatchItem(batch, iIdx)"
            >
              <AppIcon name="close" :size="16" color="#7a736e" />
            </view>
          </view>
        </view>

        <view
          class="mt-3 bg-gray-50 rounded-xl py-2.5 flex items-center justify-center border border-gray-200"
          @click="addBatchItem(batch)"
        >
          <AppIcon name="plus" :size="20" color="#262322" />
        </view>
      </view>

      <view
        class="bg-white border-2 border-dashed border-brand rounded-2xl py-3 flex items-center justify-center"
        @click="addBatchCard"
      >
        <AppIcon name="plus" :size="22" color="#e06d3b" :stroke-width="2.4" />
      </view>
    </view>

    <!-- 区域三：烹饪步骤卡片组 -->
    <view class="flex flex-col gap-3.5">
      <view class="flex items-center justify-between px-1">
        <text class="text-base font-bold text-ink">步骤（{{ stepCards.length }}）</text>
      </view>

      <view
        v-for="(card, idx) in stepCards"
        :key="card.uid"
        class="step-drag-item relative bg-white rounded-2xl p-4 shadow-sm border border-gray-100"
        :style="stepSort.getItemStyle(idx)"
      >
        <StepFlowArrow v-if="idx > 0" :offset-x="40" />

        <view class="flex items-center justify-between mb-3">
          <view class="flex items-center gap-2">
            <view
              v-if="stepCards.length > 1"
              class="drag-handle"
              @touchstart="stepSort.onTouchStart(idx, $event)"
              @touchmove.stop.prevent="stepSort.onTouchMove($event)"
              @touchend="stepSort.onTouchEnd"
              @touchcancel="stepSort.onTouchEnd"
              @mousedown.prevent="stepSort.onMouseDown(idx, $event)"
            >
              <AppIcon
                name="grip"
                :size="20"
                :color="stepSort.draggingIdx.value === idx ? '#e06d3b' : '#9ca3af'"
              />
            </view>
            <text class="w-7 h-7 bg-brand text-white text-sm font-bold rounded-full flex items-center justify-center">
              {{ idx + 1 }}
            </text>
            <text
              v-if="Number(card.timerSeconds) > 0"
              class="text-sm text-brand bg-brandLight px-2.5 py-0.5 rounded-full font-semibold"
            >
              ⏱ {{ formatTimerHint(card.timerSeconds) }}
            </text>
          </view>

          <view
            class="icon-btn icon-btn--sm icon-btn--danger shrink-0"
            @click="removeStepCard(idx)"
          >
            <AppIcon name="trash" :size="16" color="#ef4444" />
          </view>
        </view>

        <textarea
          v-model="card.text"
          auto-height
          :placeholder="`第 ${idx + 1} 步做法...`"
          class="w-full min-h-20 bg-gray-50 rounded-2xl p-3 text-base leading-relaxed border border-gray-200"
          maxlength="1000"
          @blur="autoDetectStepTimer(card)"
        />

        <view class="flex items-center justify-between flex-wrap gap-2 mt-3 pt-3 border-t border-gray-100">
          <view class="flex items-center gap-2">
            <AppIcon name="timer" :size="18" color="#7a736e" />
            <input
              v-model.number="card.timerSeconds"
              type="number"
              placeholder="秒"
              class="w-16 bg-gray-50 rounded-xl px-2.5 py-1.5 text-sm text-center border border-gray-200 h-9"
            />
          </view>
          <view class="flex items-center gap-1.5">
            <text
              class="text-sm bg-gray-100 text-ink px-2.5 py-1 rounded-xl font-medium"
              @click="adjustStepTimer(card, 30)"
            >
              +30s
            </text>
            <text
              class="text-sm bg-gray-100 text-ink px-2.5 py-1 rounded-xl font-medium"
              @click="adjustStepTimer(card, 60)"
            >
              +1m
            </text>
            <text
              class="text-sm bg-gray-100 text-ink px-2.5 py-1 rounded-xl font-medium"
              @click="adjustStepTimer(card, 300)"
            >
              +5m
            </text>
            <view
              v-if="card.timerSeconds"
              class="icon-btn icon-btn--sm icon-btn--muted"
              @click="card.timerSeconds = ''"
            >
              <AppIcon name="close" :size="15" color="#7a736e" />
            </view>
          </view>
        </view>
      </view>

      <view
        class="bg-white border-2 border-dashed border-brand rounded-2xl py-3 flex items-center justify-center"
        @click="addStepCard"
      >
        <AppIcon name="plus" :size="22" color="#e06d3b" :stroke-width="2.4" />
      </view>
    </view>

    <!-- 底部悬浮保存栏 -->
    <view class="save-bar fixed bottom-0 left-0 right-0 bg-white px-4 py-3 border-t border-gray-100 z-10">
      <view
        class="bg-brand text-white py-3.5 rounded-2xl font-bold text-base shadow flex items-center justify-center gap-2"
        @click="saveRecipeForm"
      >
        <AppIcon name="check" :size="22" color="#ffffff" :stroke-width="2.5" />
        <text>保存</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.save-bar {
  padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px));
}

.drag-handle {
  width: 34px;
  height: 34px;
  margin-left: -4px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  cursor: grab;
  touch-action: none;
}

.drag-handle:active {
  background-color: #fff3ec;
  cursor: grabbing;
}
</style>
