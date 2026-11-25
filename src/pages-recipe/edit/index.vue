<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { deviceAdapter } from '@/adapters/device'
import StepFlowArrow from '@/components/StepFlowArrow.vue'
import { QUICK_BOTTLE_CONDIMENTS } from '@/core/dict/ingredients'
import {
  deriveIngredientsFromBowls,
  extractTimerSeconds,
  parseRecipeText,
} from '@/core/parser'
import { useRecipeStore } from '@/stores/recipe'
import type { IngredientBowl, Recipe, RecipeStep } from '@/types/domain'

interface LineItemDraft {
  uid: string
  text: string
}

interface BatchCardDraft {
  uid: string
  name: string
  showQuickPicker: boolean
  items: LineItemDraft[]
}

interface StepCardDraft {
  uid: string
  text: string
  timerSeconds: number | ''
}

const recipeStore = useRecipeStore()

const editingId = ref('')
const showPasteDrawer = ref(false)
const rawMemo = ref('')

const title = ref('')
const coverImage = ref('')
const isSignature = ref(false)
const selectedTags = ref<string[]>([])
const quickTagInput = ref('')
const note = ref('')

let uidSeed = 1
function nextUid(prefix: string): string {
  uidSeed += 1
  return `${prefix}-${Date.now()}-${uidSeed}`
}

function createEmptyBatch(): BatchCardDraft {
  return {
    uid: nextUid('batch'),
    name: '',
    showQuickPicker: false,
    items: [
      { uid: nextUid('item'), text: '' },
      { uid: nextUid('item'), text: '' },
    ],
  }
}

const batchCards = ref<BatchCardDraft[]>([createEmptyBatch()])

const stepCards = ref<StepCardDraft[]>([
  { uid: nextUid('step'), text: '', timerSeconds: '' },
])

const isEditMode = computed(() => Boolean(editingId.value))

const selectableTags = computed(() => {
  const list = [...recipeStore.managedTags]
  for (const t of selectedTags.value) {
    if (!list.includes(t)) list.push(t)
  }
  return list
})

onLoad(async (query) => {
  await recipeStore.ensureLoaded()
  const targetId = (query?.id as string) || ''
  if (!targetId) return

  const existing = recipeStore.getById(targetId)
  if (!existing) return

  editingId.value = existing.id
  title.value = existing.title
  coverImage.value = existing.coverImage || ''
  isSignature.value = existing.isSignature
  selectedTags.value = [...existing.tags]
  note.value = existing.note ?? existing.pinnedTip ?? ''

  if (existing.ingredientBowls && existing.ingredientBowls.length > 0) {
    batchCards.value = existing.ingredientBowls.map(b => ({
      uid: nextUid('batch'),
      name: /^(?:碗|材料)\s*\d+$/.test(b.name) ? '' : b.name,
      showQuickPicker: false,
      items:
        b.items.length > 0
          ? b.items.map(line => ({ uid: nextUid('item'), text: line }))
          : [{ uid: nextUid('item'), text: '' }],
    }))
  }

  stepCards.value =
    existing.steps.length > 0
      ? existing.steps.map(st => ({
          uid: nextUid('step'),
          text: st.text,
          timerSeconds: st.timerSeconds ?? '',
        }))
      : [{ uid: nextUid('step'), text: '', timerSeconds: '' }]

  uni.setNavigationBarTitle({ title: '编辑私房菜' })
})

onShow(async () => {
  await recipeStore.ensureLoaded()
  if (!editingId.value && selectedTags.value.length > 0) {
    selectedTags.value = selectedTags.value.filter(t => recipeStore.managedTags.includes(t))
  }
})

async function handleUploadCover() {
  const picked = await deviceAdapter.pickRecipeImage()
  if (picked) {
    coverImage.value = picked
  }
}

function previewUploadedCover() {
  if (!coverImage.value) return
  uni.previewImage({ urls: [coverImage.value] })
}

function goTagManager() {
  uni.navigateTo({ url: '/pages-recipe/tags/index' })
}

function fillSampleMemo() {
  rawMemo.value = `# 柱侯酱焖牛腩\n主料：\n牛腩 600g切块\n配料：\n白萝卜 1根切滚刀块\n生姜 5片、蒜子 6瓣\n香料：\n八角 1颗、香叶 2片\n调料：\n柱侯酱 2大勺、蚝油 1勺、生抽 1勺、料酒 1圈、冰糖 4颗\n做法：\n1. 牛腩冷水下锅淋料酒焯水 5 分钟洗净\n2. 爆香蒜子香料与牛腩，加入柱侯酱与蚝油炒香，加水慢炖 45 分钟\n3. 下白萝卜继续焖煮 15 分钟收浓汤汁`
}

function applyParsedMemo() {
  if (!rawMemo.value.trim()) {
    uni.showToast({ title: '请先粘贴菜谱文本', icon: 'none' })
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

function moveBatchCard(bIdx: number, delta: number) {
  const target = bIdx + delta
  if (target < 0 || target >= batchCards.value.length) return
  const temp = batchCards.value[bIdx]
  batchCards.value[bIdx] = batchCards.value[target]
  batchCards.value[target] = temp
}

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

function moveStepCard(idx: number, delta: number) {
  const target = idx + delta
  if (target < 0 || target >= stepCards.value.length) return
  const temp = stepCards.value[idx]
  stepCards.value[idx] = stepCards.value[target]
  stepCards.value[target] = temp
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
  if (!val || val <= 0) return '未设定时'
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
    uni.showToast({ title: '请至少填写 1 张步骤卡片', icon: 'none' })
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
  uni.showToast({ title: isEditMode.value ? '修改已保存' : '已收入私房菜本', icon: 'success' })
  setTimeout(() => {
    uni.navigateBack()
  }, 350)
}
</script>

<template>
  <view class="px-3 py-2.5 pb-24 flex flex-col gap-3">
    <!-- 顶部快捷入口：备忘录文本粘贴智能拆解 -->
    <view class="bg-white rounded-xl p-3.5 shadow-sm border border-gray-100">
      <view
        class="flex items-center justify-between"
        @click="showPasteDrawer = !showPasteDrawer"
      >
        <view>
          <view class="text-sm font-bold text-brand">文本粘贴拆解</view>
          <view class="text-xs text-muted mt-0.5">
            粘贴备忘录文字可一键拆入下方各批材料与步骤卡
          </view>
        </view>
        <text class="text-xs font-semibold text-brand px-2 py-1 bg-brandLight rounded-lg">
          {{ showPasteDrawer ? '收起 ▲' : '展开 ▼' }}
        </text>
      </view>

      <view v-if="showPasteDrawer" class="mt-3 pt-2.5 border-t border-gray-100">
        <view class="flex items-center justify-between mb-1.5">
          <text class="text-xs text-muted">支持按标题（如 主料：/ 调料：）自动分批：</text>
          <text class="text-xs text-brand font-medium" @click="fillSampleMemo">填入示例</text>
        </view>
        <textarea
          v-model="rawMemo"
          class="w-full h-36 bg-gray-50 rounded-xl p-2.5 text-xs leading-relaxed border border-gray-200"
          placeholder="例如：&#10;# 柱侯酱焖牛腩&#10;主料：&#10;牛腩 600g切块&#10;调料：&#10;柱侯酱 2大勺、蚝油 1勺、生抽 1勺&#10;做法：&#10;1. 冷水焯水 5 分钟&#10;2. 炒香慢炖 45 分钟"
          maxlength="3000"
        />
        <view
          class="mt-2 bg-brand text-white text-center py-2 rounded-xl text-xs font-bold"
          @click="applyParsedMemo"
        >
          拆解并填入下方表单
        </view>
      </view>
    </view>

    <!-- 卡片一：基础信息、自定义图片上传与食材标签 -->
    <view class="bg-white rounded-xl p-3.5 shadow-sm flex flex-col gap-3">
      <view class="flex items-center justify-between">
        <text class="text-sm font-bold text-ink">基础信息</text>
        <view
          class="px-2.5 py-0.5 rounded-full text-xs font-semibold"
          :class="isSignature ? 'bg-brand text-white' : 'bg-gray-100 text-muted'"
          @click="isSignature = !isSignature"
        >
          {{ isSignature ? '招牌拿手菜' : '设为招牌菜' }}
        </view>
      </view>

      <view>
        <text class="text-xs font-medium text-muted">菜谱名称 *</text>
        <input
          v-model="title"
          placeholder="如：柱侯酱焖牛腩、鲫鱼豆腐汤"
          class="bg-gray-50 rounded-xl px-3 py-2 text-sm mt-1 border border-gray-200 font-medium"
        />
      </view>

      <view>
        <text class="text-xs font-medium text-muted">菜谱图片（选填，不传不显示）</text>
        <view v-if="coverImage" class="mt-1.5 flex items-center gap-3">
          <image
            :src="coverImage"
            mode="aspectFill"
            class="w-20 h-20 rounded-xl border border-gray-200"
            @click="previewUploadedCover"
          />
          <view class="flex flex-col gap-1.5">
            <text
              class="text-xs bg-gray-100 text-ink px-3 py-1 rounded-lg text-center font-medium"
              @click="handleUploadCover"
            >
              更换图片
            </text>
            <text
              class="text-xs bg-red-50 text-red-500 px-3 py-1 rounded-lg text-center"
              @click="coverImage = ''"
            >
              移除图片
            </text>
          </view>
        </view>
        <view
          v-else
          class="mt-1.5 border border-dashed border-gray-300 bg-gray-50 rounded-xl py-3 text-center text-xs text-muted"
          @click="handleUploadCover"
        >
          + 上传菜谱成品图片
        </view>
      </view>

      <view>
        <view class="flex items-center justify-between">
          <text class="text-xs font-medium text-muted">食材标签（可多选）</text>
          <text
            class="text-xs text-brand font-semibold"
            @click="goTagManager"
          >
            管理标签 ➔
          </text>
        </view>

        <view v-if="selectableTags.length > 0" class="flex flex-wrap gap-1 mt-1.5">
          <text
            v-for="tag in selectableTags"
            :key="tag"
            class="px-2 py-0.5 rounded-full text-xs font-medium"
            :class="
              selectedTags.includes(tag) ? 'bg-brand text-white' : 'bg-gray-100 text-muted'
            "
            @click="toggleTag(tag)"
          >
            {{ tag }}
          </text>
        </view>

        <view class="flex gap-2 mt-2">
          <input
            v-model="quickTagInput"
            placeholder="快捷新建标签（如：🦆 鸭肉）"
            class="flex-1 bg-gray-50 rounded-xl px-3 py-1.5 text-xs border border-gray-200"
            maxlength="16"
            @confirm="addQuickTag"
          />
          <view
            class="bg-gray-100 text-ink px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center"
            @click="addQuickTag"
          >
            + 新建
          </view>
        </view>
      </view>

      <view>
        <text class="text-xs font-medium text-muted">备注</text>
        <textarea
          v-model="note"
          auto-height
          placeholder="选填，记录火候心得、口味微调或注意事项"
          class="w-full min-h-14 bg-gray-50 rounded-xl p-2.5 text-xs leading-relaxed mt-1 border border-gray-200"
          maxlength="500"
        />
      </view>
    </view>

    <!-- 区域二：统一的「分批材料」卡片组（不强行区分碗或瓶罐，按批自由组织） -->
    <view class="flex flex-col gap-2.5">
      <view class="flex items-center justify-between px-0.5">
        <text class="text-sm font-bold text-ink">食材用料（共 {{ batchCards.length }} 批）</text>
        <text class="text-xs text-muted">按碗、盘或调料批次自由分组</text>
      </view>

      <view
        v-for="(batch, bIdx) in batchCards"
        :key="batch.uid"
        class="bg-white rounded-xl p-3.5 shadow-sm border border-gray-100"
      >
        <!-- 第 1 行：材料序号 + 自由名称输入（不截断）+ 调序/删除 -->
        <view class="flex items-center gap-1.5 mb-2">
          <text class="bg-brandLight text-brand text-xs font-bold px-2 py-1 rounded-lg whitespace-nowrap shrink-0">
            材料 {{ bIdx + 1 }}
          </text>
          <input
            v-model="batch.name"
            placeholder="分组名称（选填）"
            class="flex-1 min-w-0 bg-gray-50 rounded-lg px-2.5 py-1 text-xs border border-gray-200"
          />
          <view class="flex items-center gap-1 shrink-0">
            <text
              v-if="bIdx > 0"
              class="text-xs bg-gray-100 text-ink px-1.5 py-1 rounded-lg"
              @click="moveBatchCard(bIdx, -1)"
            >
              ↑
            </text>
            <text
              v-if="bIdx < batchCards.length - 1"
              class="text-xs bg-gray-100 text-ink px-1.5 py-1 rounded-lg"
              @click="moveBatchCard(bIdx, 1)"
            >
              ↓
            </text>
            <text
              class="text-xs bg-red-50 text-red-500 px-2 py-1 rounded-lg"
              @click="removeBatchCard(bIdx)"
            >
              删除
            </text>
          </view>
        </view>

        <!-- 第 2 行：备选名称胶囊（主料 / 配料 / 香料 / 调料 / 可选）+ 常用调料开关 -->
        <view class="flex items-center justify-between gap-1.5 mb-2.5">
          <view class="flex items-center gap-1 flex-wrap">
            <text
              v-for="preset in BATCH_NAME_PRESETS"
              :key="preset"
              class="px-2 py-0.5 rounded-full text-xs font-medium"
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

          <text
            class="text-xs px-2 py-0.5 rounded-lg font-medium shrink-0"
            :class="
              batch.showQuickPicker
                ? 'bg-brand text-white'
                : 'bg-gray-100 text-ink'
            "
            @click="batch.showQuickPicker = !batch.showQuickPicker"
          >
            常用调料
          </text>
        </view>

        <!-- 按需展开的常用调料快捷胶囊 -->
        <view
          v-if="batch.showQuickPicker"
          class="flex flex-wrap gap-1.5 mb-2.5 p-2 bg-gray-50 rounded-xl"
        >
          <text
            v-for="cond in QUICK_BOTTLE_CONDIMENTS"
            :key="cond"
            class="px-2.5 py-0.5 rounded-full text-xs font-medium"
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

        <view class="flex flex-col gap-1.5">
          <view
            v-for="(item, iIdx) in batch.items"
            :key="item.uid"
            class="flex items-center gap-2"
          >
            <input
              v-model="item.text"
              placeholder="自由输入，如：牛腩 600g / 柱侯酱 2大勺 / 蚝油 1勺"
              class="flex-1 bg-gray-50 rounded-xl px-3 py-1.5 text-sm border border-gray-200"
              @confirm="addBatchItem(batch)"
            />
            <view
              class="w-6 h-6 rounded-full bg-gray-100 text-muted flex items-center justify-center text-xs shrink-0"
              @click="removeBatchItem(batch, iIdx)"
            >
              ✕
            </view>
          </view>
        </view>

        <view
          class="mt-2 bg-gray-50 text-ink text-center py-1.5 rounded-xl text-xs font-semibold border border-gray-200"
          @click="addBatchItem(batch)"
        >
          + 添加一项材料
        </view>
      </view>

      <view
        class="bg-white border-2 border-dashed border-brand text-brand text-center py-2.5 rounded-xl text-xs font-bold"
        @click="addBatchCard"
      >
        + 新增一批材料
      </view>
    </view>

    <!-- 区域三：分卡片式结构化步骤填写区 -->
    <view class="flex flex-col gap-2">
      <view class="flex items-center justify-between px-0.5">
        <text class="text-sm font-bold text-ink">烹饪步骤（共 {{ stepCards.length }} 张步骤卡）</text>
        <text class="text-xs text-muted">每步独立卡片，可上下调序</text>
      </view>

      <view
        v-for="(card, idx) in stepCards"
        :key="card.uid"
        class="relative bg-white rounded-xl p-3.5 shadow-sm border border-gray-100"
      >
        <StepFlowArrow v-if="idx > 0" :offset-x="36" />

        <view class="flex items-center justify-between mb-2">
          <view class="flex items-center gap-2">
            <text class="bg-brand text-white text-xs font-bold px-2 py-0.5 rounded-full">
              步骤 {{ idx + 1 }}
            </text>
            <text
              v-if="Number(card.timerSeconds) > 0"
              class="text-xs text-brand bg-brandLight px-2 py-0.5 rounded-full font-medium"
            >
              {{ formatTimerHint(card.timerSeconds) }}
            </text>
          </view>

          <view class="flex items-center gap-1">
            <text
              v-if="idx > 0"
              class="text-xs bg-gray-100 text-ink px-2 py-0.5 rounded-lg"
              @click="moveStepCard(idx, -1)"
            >
              ↑ 上移
            </text>
            <text
              v-if="idx < stepCards.length - 1"
              class="text-xs bg-gray-100 text-ink px-2 py-0.5 rounded-lg"
              @click="moveStepCard(idx, 1)"
            >
              ↓ 下移
            </text>
            <text
              class="text-xs bg-red-50 text-red-500 px-2 py-0.5 rounded-lg"
              @click="removeStepCard(idx)"
            >
              删除
            </text>
          </view>
        </view>

        <textarea
          v-model="card.text"
          auto-height
          :placeholder="`填写第 ${idx + 1} 步具体操作`"
          class="w-full min-h-16 bg-gray-50 rounded-xl p-2.5 text-sm leading-snug border border-gray-200"
          maxlength="1000"
          @blur="autoDetectStepTimer(card)"
        />

        <view class="flex items-center justify-between flex-wrap gap-2 mt-2 pt-2 border-t border-gray-100">
          <view class="flex items-center gap-1.5">
            <text class="text-xs text-muted">倒计时(秒)：</text>
            <input
              v-model.number="card.timerSeconds"
              type="number"
              placeholder="可选"
              class="w-14 bg-gray-50 rounded-lg px-2 py-0.5 text-xs text-center border border-gray-200"
            />
          </view>
          <view class="flex items-center gap-1">
            <text
              class="text-xs bg-gray-100 text-ink px-2 py-0.5 rounded-lg"
              @click="adjustStepTimer(card, 30)"
            >
              +30秒
            </text>
            <text
              class="text-xs bg-gray-100 text-ink px-2 py-0.5 rounded-lg"
              @click="adjustStepTimer(card, 60)"
            >
              +1分
            </text>
            <text
              class="text-xs bg-gray-100 text-ink px-2 py-0.5 rounded-lg"
              @click="adjustStepTimer(card, 300)"
            >
              +5分
            </text>
            <text
              v-if="card.timerSeconds"
              class="text-xs text-muted px-1.5 py-0.5"
              @click="card.timerSeconds = ''"
            >
              清空
            </text>
          </view>
        </view>
      </view>

      <view
        class="bg-white border-2 border-dashed border-brand text-brand text-center py-2.5 rounded-xl text-xs font-bold"
        @click="addStepCard"
      >
        + 新增一张步骤卡片
      </view>
    </view>

    <!-- 底部悬浮保存栏 -->
    <view class="fixed bottom-0 left-0 right-0 bg-white px-3 py-2 border-t border-gray-100 z-10">
      <view
        class="bg-brand text-white text-center py-2.5 rounded-xl font-bold text-sm shadow"
        @click="saveRecipeForm"
      >
        {{ isEditMode ? '保存菜谱修改' : '保存至我的私房菜本' }}
      </view>
    </view>
  </view>
</template>
