<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import AppIcon from '@/components/AppIcon.vue'
import StepFlowArrow from '@/components/StepFlowArrow.vue'
import StepHeatBadge from '@/components/StepHeatBadge.vue'
import { useDragSort } from '@/composables/useDragSort'
import { deriveIngredientsFromBowls, extractTimerSeconds, parseRecipeText } from '@/core/parser'
import { matchesSelectedTags, useRecipeStore } from '@/stores/recipe'
import { STEP_HEAT_OPTIONS, type IngredientBowl, type Recipe, type RecipeStep } from '@/types/domain'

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
  showPresets: boolean
  items: BatchItemRow[]
}

interface StepCardDraft {
  uid: string
  text: string
  heat: string
  timerSeconds: number | ''
  showHeatOptions: boolean
  showTimerOptions: boolean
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
  showPresets: false,
  items: [{ uid: nextUid('item'), text: '' }],
})

const createEmptyStep = (): StepCardDraft => ({
  uid: nextUid('step'),
  text: '',
  heat: '',
  timerSeconds: '',
  showHeatOptions: false,
  showTimerOptions: false,
})

const batchCards = ref<BatchCardDraft[]>([createEmptyBatch()])

const stepCards = ref<StepCardDraft[]>([createEmptyStep()])

const showPasteDrawer = ref(false)
const rawMemo = ref('')
const showTagDropdown = ref(false)

// 自动保存状态管理
const hydrating = ref(true)
const isDraftFlag = ref(true)
const autoSaveState = ref<'idle' | 'waiting_title' | 'saving' | 'saved'>('idle')
const lastSavedTime = ref('')
let lastSavedSnapshot = ''
let autoSaveTimer: ReturnType<typeof setTimeout> | null = null
let manualNavigating = false

function formatNowClock(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

const selectableTags = computed(() => {
  const merged = [...recipeStore.managedTags]
  for (const r of recipeStore.recipes) {
    for (const t of r.tags) {
      if (!merged.includes(t)) merged.push(t)
    }
  }
  for (const t of selectedTags.value) {
    if (!merged.includes(t)) merged.push(t)
  }
  return merged
})

onLoad(async (query) => {
  hydrating.value = true
  await recipeStore.ensureLoaded()
  const id = typeof query?.id === 'string' ? query.id : ''
  if (id) {
    const existing = recipeStore.getById(id)
    if (existing) {
      editingId.value = existing.id
      isDraftFlag.value = Boolean(existing.isDraft)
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
          showPresets: false,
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
          heat: s.heat || '',
          timerSeconds: s.timerSeconds ?? '',
          showHeatOptions: Boolean(s.heat),
          showTimerOptions: Boolean(s.timerSeconds && s.timerSeconds > 0),
        }))
      }
    }
  } else {
    isDraftFlag.value = true
  }

  await nextTick()
  lastSavedSnapshot = computeFormSnapshot()
  hydrating.value = false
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
  rawMemo.value = `# 农家辣椒炒肉
碗 1：
五花肉 切薄片
碗 2：
螺丝椒 拍松滚刀切
碗 3：
大蒜 拍碎、豆豉
调料：
食盐、白糖、鸡粉、生抽、蚝油、老抽
做法：
1. 【中火】起锅下五花肉煸炒出油脂至边缘微焦
2. 【大火】下入螺丝椒并撒少许底盐按压煸出虎皮，再下拍蒜与豆豉炒香
3. 【大火】调入白糖、鸡粉、生抽、蚝油与少许老抽，猛火翻炒挂匀出锅`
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
      showPresets: false,
      items: b.items.map(line => ({ uid: nextUid('item'), text: line })),
    }))
  }
  if (parsed.steps.length > 0) {
    stepCards.value = parsed.steps.map(st => ({
      uid: nextUid('step'),
      text: st.text,
      heat: st.heat || '',
      timerSeconds: st.timerSeconds ?? '',
      showHeatOptions: Boolean(st.heat),
      showTimerOptions: Boolean(st.timerSeconds && st.timerSeconds > 0),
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

function commitPendingQuickTagSync(): boolean {
  const raw = quickTagInput.value.trim()
  if (!raw) return false
  const parts = raw
    .split(/[、，,/]+/)
    .map(s => s.trim())
    .filter(s => Boolean(s) && s !== '全部' && s !== '招牌')
  quickTagInput.value = ''
  if (parts.length === 0) return false

  let changed = false
  for (const clean of parts) {
    if (!selectedTags.value.includes(clean)) {
      selectedTags.value.push(clean)
      changed = true
    }
    void recipeStore.addManagedTag(clean)
  }
  return changed
}

function onQuickTagBlur(e: unknown) {
  const val = (e as { detail?: { value?: unknown } } | null)?.detail?.value
  if (typeof val === 'string') {
    quickTagInput.value = val
  }
}

async function addQuickTag() {
  await nextTick()
  commitPendingQuickTagSync()
}

async function toggleTagDropdown() {
  if (showTagDropdown.value) {
    await nextTick()
    const committed = commitPendingQuickTagSync()
    showTagDropdown.value = false
    if (committed) {
      if (autoSaveTimer) {
        clearTimeout(autoSaveTimer)
        autoSaveTimer = null
      }
      await performAutoSave(false)
    }
  } else {
    showTagDropdown.value = true
  }
}

async function confirmTagDropdown() {
  await nextTick()
  const committed = commitPendingQuickTagSync()
  showTagDropdown.value = false
  if (committed) {
    if (autoSaveTimer) {
      clearTimeout(autoSaveTimer)
      autoSaveTimer = null
    }
    await performAutoSave(false)
  }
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

const BATCH_NAME_PRESETS = ['腌肉', '料汁', '粉浆', '香料', '调料'] as const
const editBowlCount = computed(() =>
  batchCards.value.filter(b => b.name.trim() !== '调料').length,
)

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
  } else {
    batch.name = preset
    batch.showPresets = false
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

function addStepCard() {
  stepCards.value.push(createEmptyStep())
}

function removeStepCard(idx: number) {
  if (stepCards.value.length <= 1) {
    stepCards.value[0] = createEmptyStep()
    return
  }
  stepCards.value.splice(idx, 1)
}

function toggleStepHeatPanel(card: StepCardDraft) {
  card.showHeatOptions = !card.showHeatOptions
}

function toggleStepTimerPanel(card: StepCardDraft) {
  card.showTimerOptions = !card.showTimerOptions
}

function selectStepHeat(card: StepCardDraft, opt: string) {
  card.heat = card.heat === opt ? '' : opt
}

function getActiveHeatChipClass(opt: string): string {
  if (opt === '大火') return 'bg-red-500 text-white'
  if (opt === '关火') return 'bg-stone-600 text-white'
  if (opt.includes('小火') && !opt.includes('转')) return 'bg-amber-500 text-white'
  return 'bg-brand text-white'
}

function autoDetectStepTimer(card: StepCardDraft) {
  if (card.timerSeconds !== '') return
  const detected = extractTimerSeconds(card.text)
  if (detected) {
    card.timerSeconds = detected
    card.showTimerOptions = true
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

function collectNormalizedParts() {
  let bowlSeq = 0
  const validBatches: IngredientBowl[] = batchCards.value
    .map(b => ({
      id: b.uid,
      rawName: b.name.trim(),
      items: b.items.map(it => it.text.trim()).filter(Boolean),
    }))
    .filter(b => b.items.length > 0)
    .map((b) => {
      if (b.rawName === '调料') {
        return { id: b.id, name: '调料', items: b.items }
      }
      bowlSeq += 1
      return {
        id: b.id,
        name: b.rawName || `碗 ${bowlSeq}`,
        items: b.items,
      }
    })

  const validSteps: RecipeStep[] = stepCards.value
    .map(c => ({
      text: c.text.trim(),
      heat: c.heat.trim() || undefined,
      timerSeconds: Number(c.timerSeconds) > 0 ? Number(c.timerSeconds) : undefined,
    }))
    .filter(c => Boolean(c.text))
    .map((c, index) => ({
      stepNo: index + 1,
      text: c.text,
      heat: c.heat,
      timerSeconds: c.timerSeconds,
    }))

  const trimmedTitle = title.value.trim()
  const trimmedNote = note.value.trim()
  const hasAnyBodyContent =
    Boolean(coverImage.value)
    || selectedTags.value.length > 0
    || Boolean(trimmedNote)
    || validBatches.length > 0
    || validSteps.length > 0

  return {
    trimmedTitle,
    trimmedNote,
    validBatches,
    validSteps,
    hasAnyBodyContent,
  }
}

function computeFormSnapshot(): string {
  const { trimmedTitle, trimmedNote, validBatches, validSteps } = collectNormalizedParts()
  return JSON.stringify({
    title: trimmedTitle,
    coverImage: coverImage.value || '',
    isSignature: isSignature.value,
    isDraft: isDraftFlag.value,
    tags: selectedTags.value,
    batches: validBatches,
    steps: validSteps,
    note: trimmedNote,
  })
}

async function performAutoSave(allowUntitledFallback = false): Promise<void> {
  if (hydrating.value || manualNavigating) return

  const { trimmedTitle, trimmedNote, validBatches, validSteps, hasAnyBodyContent } =
    collectNormalizedParts()

  let effectiveTitle = trimmedTitle
  if (!effectiveTitle) {
    if (editingId.value) {
      // 编辑已有菜谱时若暂时删空标题，保底沿用原菜名避免丢失改动
      effectiveTitle = recipeStore.getById(editingId.value)?.title || '未命名菜谱'
    } else if (allowUntitledFallback && hasAnyBodyContent) {
      effectiveTitle = '未命名菜谱'
    } else {
      autoSaveState.value = hasAnyBodyContent ? 'waiting_title' : 'idle'
      return
    }
  }

  const currentSnap = computeFormSnapshot()
  if (currentSnap === lastSavedSnapshot && editingId.value) {
    if (!autoSaveTimer) {
      autoSaveState.value = lastSavedTime.value ? 'saved' : 'idle'
    }
    return
  }

  if (!editingId.value) {
    editingId.value = `private-${Date.now()}`
  }

  const prev = recipeStore.getById(editingId.value)
  // 若原本是已完成菜谱但步骤被全部清空，自动保护为暂存态；否则保持原完成/暂存属性
  const effectiveDraft = validSteps.length === 0 ? true : isDraftFlag.value

  const payload: Recipe = {
    id: editingId.value,
    title: effectiveTitle,
    coverImage: coverImage.value || undefined,
    isPublicDemo: prev?.isPublicDemo ?? false,
    isDraft: effectiveDraft,
    isSignature: isSignature.value,
    tags: [...selectedTags.value],
    ingredientBowls: validBatches,
    ingredients: deriveIngredientsFromBowls(validBatches),
    steps: validSteps,
    note: trimmedNote || undefined,
    updatedAt: new Date().toISOString().slice(0, 10),
  }

  autoSaveState.value = 'saving'
  lastSavedSnapshot = currentSnap
  await recipeStore.upsertRecipe(payload)
  if (!autoSaveTimer) {
    autoSaveState.value = 'saved'
    lastSavedTime.value = formatNowClock()
  }
}

function scheduleAutoSave() {
  if (hydrating.value || manualNavigating) return
  const { trimmedTitle, hasAnyBodyContent } = collectNormalizedParts()
  if (!trimmedTitle && !editingId.value) {
    autoSaveState.value = hasAnyBodyContent ? 'waiting_title' : 'idle'
    return
  }
  if (editingId.value && computeFormSnapshot() === lastSavedSnapshot) {
    return
  }
  autoSaveState.value = 'saving'
  if (autoSaveTimer) clearTimeout(autoSaveTimer)
  autoSaveTimer = setTimeout(() => {
    autoSaveTimer = null
    void performAutoSave(false)
  }, 450)
}

function flushAutoSaveNow() {
  commitPendingQuickTagSync()
  if (autoSaveTimer) {
    clearTimeout(autoSaveTimer)
    autoSaveTimer = null
  }
  void performAutoSave(true)
}

watch(
  [title, coverImage, isSignature, selectedTags, note, batchCards, stepCards],
  () => {
    scheduleAutoSave()
  },
  { deep: true },
)

onHide(() => {
  flushAutoSaveNow()
})

onUnload(() => {
  flushAutoSaveNow()
})

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushAutoSaveNow)
  window.addEventListener('pagehide', flushAutoSaveNow)
}

onBeforeUnmount(() => {
  flushAutoSaveNow()
  if (typeof window !== 'undefined') {
    window.removeEventListener('beforeunload', flushAutoSaveNow)
    window.removeEventListener('pagehide', flushAutoSaveNow)
  }
})

async function saveRecipeForm(asDraft = false) {
  commitPendingQuickTagSync()
  if (autoSaveTimer) {
    clearTimeout(autoSaveTimer)
    autoSaveTimer = null
  }

  if (!title.value.trim()) {
    uni.showToast({ title: '请填写菜谱名称', icon: 'none' })
    return
  }

  const { trimmedTitle, trimmedNote, validBatches, validSteps } = collectNormalizedParts()

  if (!asDraft && validSteps.length === 0) {
    uni.showToast({ title: '步骤尚未写完，已自动暂存草稿', icon: 'none' })
    isDraftFlag.value = true
    await performAutoSave(false)
    return
  }

  manualNavigating = true
  isDraftFlag.value = asDraft
  if (!editingId.value) {
    editingId.value = `private-${Date.now()}`
  }
  const prev = recipeStore.getById(editingId.value)

  const payload: Recipe = {
    id: editingId.value,
    title: trimmedTitle,
    coverImage: coverImage.value || undefined,
    isPublicDemo: prev?.isPublicDemo ?? false,
    isDraft: asDraft,
    isSignature: isSignature.value,
    tags: [...selectedTags.value],
    ingredientBowls: validBatches,
    ingredients: deriveIngredientsFromBowls(validBatches),
    steps: validSteps,
    note: trimmedNote || undefined,
    updatedAt: new Date().toISOString().slice(0, 10),
  }

  await recipeStore.upsertRecipe(payload)
  lastSavedSnapshot = computeFormSnapshot()
  autoSaveState.value = 'saved'
  lastSavedTime.value = formatNowClock()
  recipeStore.statusFilter = asDraft ? 'draft' : 'completed'
  if (
    (recipeStore.onlySignature && !payload.isSignature)
    || !matchesSelectedTags(payload.tags, recipeStore.selectedFilterTags)
  ) {
    recipeStore.clearFilters()
  }
  uni.showToast({
    title: asDraft ? '已暂存草稿' : isEditMode.value ? '已保存完成' : '已收入已完成菜谱',
    icon: 'success',
  })
  setTimeout(() => {
    uni.navigateBack()
  }, 300)
}
</script>

<template>
  <view class="responsive-shell px-4 py-4 pb-28 flex flex-col gap-4">
    <!-- 实时自动保存状态提示条（精简无干扰右对齐） -->
    <view class="flex items-center justify-end px-1 -mb-1.5 text-xs">
      <view class="flex items-center gap-1 text-muted">
        <template v-if="autoSaveState === 'saving'">
          <text class="text-brand font-medium">● 自动保存中...</text>
        </template>
        <template v-else-if="autoSaveState === 'saved'">
          <AppIcon name="check" :size="13" color="#059669" :stroke-width="2.6" />
          <text class="text-emerald-700 font-medium">已自动保存 {{ lastSavedTime }}</text>
        </template>
        <template v-else-if="autoSaveState === 'waiting_title'">
          <text class="text-amber-700">填写菜名或返回时自动暂存</text>
        </template>
        <template v-else>
          <text>改动自动保存</text>
        </template>
      </view>
    </view>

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
          placeholder="菜谱名称"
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

      <!-- 分类标签：整合为可展开的多选下拉框 -->
      <view class="relative">
        <view
          class="tag-dropdown-trigger rounded-2xl px-3.5 py-2.5 border flex items-center justify-between gap-2"
          :class="
            showTagDropdown
              ? 'bg-white border-brand shadow-sm'
              : 'bg-gray-50 border-gray-200'
          "
          @click="toggleTagDropdown"
        >
          <view class="flex-1 min-w-0 flex items-center flex-wrap gap-1.5">
            <template v-if="selectedTags.length > 0">
              <view
                v-for="tag in selectedTags"
                :key="tag"
                class="bg-brandLight text-brand px-2.5 py-1 rounded-full text-sm font-medium inline-flex items-center gap-1"
                @click.stop="toggleTag(tag)"
              >
                <text>{{ tag }}</text>
                <AppIcon name="close" :size="13" color="#e06d3b" />
              </view>
            </template>
            <text v-else class="text-sm text-muted py-0.5">
              分类标签（点击下拉多选）
            </text>
          </view>

          <view class="flex items-center gap-1.5 shrink-0">
            <text
              v-if="selectedTags.length > 0"
              class="text-xs bg-brand text-white px-2 py-0.5 rounded-full font-bold"
            >
              {{ selectedTags.length }}
            </text>
            <AppIcon
              :name="showTagDropdown ? 'chevron-up' : 'chevron-down'"
              :size="18"
              :color="showTagDropdown ? '#e06d3b' : '#7a736e'"
            />
          </view>
        </view>

        <!-- 下拉展开面板：双列勾选多选 + 底部快捷新建与标签管理 -->
        <view
          v-if="showTagDropdown"
          class="mt-2 bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden"
        >
          <scroll-view scroll-y class="tag-dropdown-scroll">
            <view
              v-if="selectableTags.length > 0"
              class="grid grid-cols-2 gap-2 p-3"
            >
              <view
                v-for="tag in selectableTags"
                :key="tag"
                class="px-3 py-2.5 rounded-xl border flex items-center gap-2.5"
                :class="
                  selectedTags.includes(tag)
                    ? 'bg-brandLight border-brand/40 text-brand font-semibold'
                    : 'bg-gray-50 border-gray-100 text-ink'
                "
                @click="toggleTag(tag)"
              >
                <view
                  class="tag-check-box shrink-0"
                  :class="{ 'is-checked': selectedTags.includes(tag) }"
                >
                  <AppIcon
                    v-if="selectedTags.includes(tag)"
                    name="check"
                    :size="13"
                    color="#ffffff"
                    :stroke-width="2.8"
                  />
                </view>
                <text class="text-sm truncate">{{ tag }}</text>
              </view>
            </view>
            <view v-else class="py-5 text-center text-sm text-muted">
              暂无标签，可在下方直接新建
            </view>
          </scroll-view>

          <view class="p-2.5 bg-gray-50 border-t border-gray-100 flex items-center gap-2">
            <input
              v-model="quickTagInput"
              placeholder="新建标签"
              class="flex-1 min-w-0 bg-white rounded-xl px-3 text-sm border border-gray-200 h-10"
              maxlength="16"
              @blur="onQuickTagBlur"
              @confirm="addQuickTag"
            />
            <view class="icon-btn icon-btn--sm icon-btn--soft shrink-0" @click="addQuickTag">
              <AppIcon name="plus" :size="18" color="#e06d3b" :stroke-width="2.4" />
            </view>
            <view class="icon-btn icon-btn--sm icon-btn--muted shrink-0" @click="goTagManager">
              <AppIcon name="sliders" :size="17" color="#262322" />
            </view>
            <view
              class="icon-btn icon-btn--sm icon-btn--brand shrink-0"
              @click="confirmTagDropdown"
            >
              <AppIcon name="check" :size="18" color="#ffffff" :stroke-width="2.4" />
            </view>
          </view>
        </view>
      </view>

      <view>
        <textarea
          v-model="note"
          auto-height
          placeholder="心得备注（选填）"
          class="w-full box-border min-h-16 bg-gray-50 rounded-2xl p-3 text-sm leading-relaxed border border-gray-200"
          maxlength="500"
        />
      </view>
    </view>

    <!-- 区域二：分批材料卡片组 -->
    <view class="flex flex-col gap-3.5">
      <view class="flex items-center justify-between px-1">
        <text class="text-base font-bold text-ink">
          {{ editBowlCount > 0 ? `用料（${editBowlCount} 碗）` : '用料' }}
        </text>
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
          <view
            class="flex-1 min-w-0 rounded-xl pl-3 pr-1.5 border h-10 flex items-center gap-1"
            :class="batch.showPresets ? 'bg-white border-brand shadow-sm' : 'bg-gray-50 border-gray-200'"
          >
            <input
              v-model="batch.name"
              placeholder="分组名（选填）"
              class="flex-1 min-w-0 bg-transparent text-sm text-ink h-full"
            />
            <view
              class="batch-preset-toggle w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
              @click.stop="batch.showPresets = !batch.showPresets"
            >
              <AppIcon
                :name="batch.showPresets ? 'chevron-up' : 'chevron-down'"
                :size="16"
                :color="batch.showPresets ? '#e06d3b' : '#7a736e'"
              />
            </view>
          </view>
          <view
            class="icon-btn icon-btn--sm icon-btn--danger shrink-0"
            @click="removeBatchCard(bIdx)"
          >
            <AppIcon name="trash" :size="16" color="#ef4444" />
          </view>
        </view>

        <!-- 预设批次名（点击分组名右侧下三角后展开） -->
        <view v-if="batch.showPresets" class="flex items-center gap-1.5 flex-wrap mb-3">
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

        <view class="flex flex-col gap-2.5">
          <view
            v-for="(item, iIdx) in batch.items"
            :key="item.uid"
            class="flex items-center gap-2"
          >
            <view class="batch-item-box flex-1 min-w-0 bg-gray-50 rounded-xl px-3.5 py-2.5 border border-gray-200">
              <textarea
                v-model="item.text"
                auto-height
                maxlength="500"
                placeholder="用料"
                class="batch-item-textarea w-full text-base text-ink leading-relaxed"
              />
            </view>
            <view
              class="icon-btn icon-btn--sm icon-btn--muted shrink-0"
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

        <view class="flex items-center justify-between gap-2 mb-2.5">
          <view class="flex items-center flex-wrap gap-2 min-w-0">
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
            <text class="w-7 h-7 bg-brand text-white text-sm font-bold rounded-full flex items-center justify-center shrink-0">
              {{ idx + 1 }}
            </text>
            <view v-if="card.heat" @click="toggleStepHeatPanel(card)">
              <StepHeatBadge :heat="card.heat" />
            </view>
            <text
              v-if="Number(card.timerSeconds) > 0"
              class="text-xs text-brand bg-brandLight px-2.5 py-0.5 rounded-full font-semibold"
              @click="toggleStepTimerPanel(card)"
            >
              ⏱ {{ formatTimerHint(card.timerSeconds) }}
            </text>
          </view>

          <view class="flex items-center gap-1.5 shrink-0">
            <view
              class="step-heat-toggle icon-btn icon-btn--sm"
              :class="card.showHeatOptions || card.heat ? 'icon-btn--soft' : 'icon-btn--muted'"
              @click="toggleStepHeatPanel(card)"
            >
              <AppIcon
                name="flame"
                :size="16"
                :color="card.showHeatOptions || card.heat ? '#e06d3b' : '#7a736e'"
              />
            </view>
            <view
              class="step-timer-toggle icon-btn icon-btn--sm"
              :class="
                card.showTimerOptions || Number(card.timerSeconds) > 0
                  ? 'icon-btn--soft'
                  : 'icon-btn--muted'
              "
              @click="toggleStepTimerPanel(card)"
            >
              <AppIcon
                name="timer"
                :size="16"
                :color="
                  card.showTimerOptions || Number(card.timerSeconds) > 0
                    ? '#e06d3b'
                    : '#7a736e'
                "
              />
            </view>
            <view
              class="icon-btn icon-btn--sm icon-btn--danger"
              @click="removeStepCard(idx)"
            >
              <AppIcon name="trash" :size="16" color="#ef4444" />
            </view>
          </view>
        </view>

        <!-- 步骤火候快捷标注（点火焰图标展开，编辑原有已填火候步骤时自动展开） -->
        <view v-if="card.showHeatOptions" class="flex items-center gap-1.5 flex-wrap mb-3">
          <text
            v-for="opt in STEP_HEAT_OPTIONS"
            :key="opt"
            class="px-2.5 py-1 rounded-full text-xs font-semibold"
            :class="
              card.heat === opt
                ? getActiveHeatChipClass(opt)
                : 'bg-gray-100 text-ink'
            "
            @click="selectStepHeat(card, opt)"
          >
            {{ opt }}
          </text>
        </view>

        <textarea
          v-model="card.text"
          auto-height
          :placeholder="`第 ${idx + 1} 步做法`"
          class="w-full box-border min-h-20 bg-gray-50 rounded-2xl p-3 text-base leading-relaxed border border-gray-200"
          maxlength="1000"
          @blur="autoDetectStepTimer(card)"
        />

        <!-- 步骤倒计时联想项（点时钟图标展开，编辑原有已填计时步骤时自动展开） -->
        <view
          v-if="card.showTimerOptions"
          class="flex items-center justify-between flex-wrap gap-2 mt-3 pt-3 border-t border-gray-100"
        >
          <view class="flex items-center gap-2">
            <AppIcon name="timer" :size="18" color="#7a736e" />
            <input
              v-model.number="card.timerSeconds"
              type="number"
              placeholder="秒"
              class="w-16 bg-gray-50 rounded-xl px-2.5 py-1.5 text-sm text-center border border-gray-200 h-9"
            />
          </view>
          <view class="flex items-center flex-wrap gap-1.5">
            <text
              class="text-sm px-2.5 py-1 rounded-xl font-medium"
              :class="card.timerSeconds ? 'bg-gray-100 text-ink' : 'bg-gray-50 text-muted opacity-50'"
              @click="adjustStepTimer(card, -30)"
            >
              -30s
            </text>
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

    <!-- 底部悬浮完成主按钮（中途改动已实时自动暂存，点击完成收入正式菜谱） -->
    <view class="save-bar responsive-fixed-bar fixed bottom-0 left-0 right-0 bg-white px-4 py-3 border-t border-gray-100 flex z-10">
      <view
        class="flex-1 bg-brand text-white py-3.5 rounded-2xl font-bold text-base shadow flex items-center justify-center gap-2 px-4"
        @click="saveRecipeForm(false)"
      >
        <AppIcon name="check" :size="22" color="#ffffff" :stroke-width="2.5" />
        <text>完成</text>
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

.tag-dropdown-trigger {
  min-height: 46px;
}

.tag-dropdown-scroll {
  max-height: 236px;
}

.tag-check-box {
  width: 18px;
  height: 18px;
  border-radius: 5px;
  border: 1.6px solid #c4bcb3;
  background-color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}

.tag-check-box.is-checked {
  background-color: #e06d3b;
  border-color: #e06d3b;
}

.batch-item-box {
  box-sizing: border-box;
}

.batch-item-textarea {
  width: 100%;
  min-height: 24px;
  line-height: 1.5;
  padding: 0;
  margin: 0;
  border: none;
  background-color: transparent;
  box-sizing: border-box;
  word-break: break-word;
}
</style>
