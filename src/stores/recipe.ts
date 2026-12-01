import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { repository } from '@/adapters/repository'
import { normalizeIngredient } from '@/core/dict/ingredients'
import type { Recipe } from '@/types/domain'
import { useAuthStore } from './auth'

export function matchesSelectedTags(recipeTags: string[], selectedTags: string[]): boolean {
  if (selectedTags.length === 0) return true
  return selectedTags.every(tag => recipeTags.includes(tag))
}

export const useRecipeStore = defineStore('recipe', () => {
  const recipes = ref<Recipe[]>([])
  const managedTags = ref<string[]>([])
  const hideDemoRecipes = ref(false)
  const statusFilter = ref<'completed' | 'draft'>('completed')
  const keyword = ref('')
  const selectedFilterTags = ref<string[]>([])
  const onlySignature = ref(false)
  const loaded = ref(false)

  const authStore = useAuthStore()

  // 已完成的正式菜谱池（进入点菜池、群友受邀页、随机抽菜与冰箱配菜）
  const completedRecipes = computed(() => {
    const nonDraft = recipes.value.filter(r => !r.isDraft)
    if (authStore.role === 'guest') {
      return nonDraft
    }
    if (hideDemoRecipes.value) {
      return nonDraft.filter(r => !r.isPublicDemo)
    }
    return nonDraft
  })

  // 未完成暂存的草稿菜谱池
  const draftRecipes = computed(() => recipes.value.filter(r => Boolean(r.isDraft)))

  const browseableRecipes = computed(() => completedRecipes.value)

  const visibleRecipes = computed(() => {
    const base =
      statusFilter.value === 'draft' ? draftRecipes.value : completedRecipes.value

    const kw = keyword.value.trim().toLowerCase()
    const normKw = kw ? normalizeIngredient(kw).standardName.toLowerCase() : ''

    return base.filter((recipe) => {
      if (onlySignature.value && !recipe.isSignature) return false
      if (!matchesSelectedTags(recipe.tags, selectedFilterTags.value)) return false
      if (!kw) return true

      const noteText = (recipe.note || recipe.pinnedTip || '').toLowerCase()
      const hitBowlText = recipe.ingredientBowls?.some(
        b =>
          b.name.toLowerCase().includes(kw)
          || b.items.some(line => line.toLowerCase().includes(kw)),
      )

      return (
        recipe.title.toLowerCase().includes(kw)
        || noteText.includes(kw)
        || Boolean(hitBowlText)
        || recipe.tags.some(t => t.toLowerCase().includes(kw))
        || recipe.ingredients.some(
          i =>
            i.rawName.toLowerCase().includes(kw)
            || i.standardName.toLowerCase().includes(normKw),
        )
      )
    })
  })

  const allIngredientTags = computed(() => {
    const ordered: string[] = [...managedTags.value]
    const set = new Set(ordered)
    const pool = statusFilter.value === 'draft' ? draftRecipes.value : completedRecipes.value
    for (const r of pool) {
      for (const t of r.tags) {
        if (!set.has(t)) {
          set.add(t)
          ordered.push(t)
        }
      }
    }
    return ordered
  })

  // 点击标签行文字：默认单选（若当前仅选中该项则取消回「全部」）
  function handleSignatureClick(): void {
    if (onlySignature.value && selectedFilterTags.value.length === 0) {
      onlySignature.value = false
    } else {
      selectedFilterTags.value = []
      onlySignature.value = true
    }
  }

  // 点击左侧勾选框：叠加/取消多选
  function toggleSignatureCheck(): void {
    onlySignature.value = !onlySignature.value
  }

  // 点击标签行文字：默认单选切换
  function handleTagClick(tag: string): void {
    if (
      !onlySignature.value
      && selectedFilterTags.value.length === 1
      && selectedFilterTags.value[0] === tag
    ) {
      selectedFilterTags.value = []
    } else {
      onlySignature.value = false
      selectedFilterTags.value = [tag]
    }
  }

  // 点击左侧勾选框：叠加/取消多选交集
  function toggleTagCheck(tag: string): void {
    const idx = selectedFilterTags.value.indexOf(tag)
    if (idx >= 0) {
      selectedFilterTags.value.splice(idx, 1)
    } else {
      selectedFilterTags.value.push(tag)
    }
  }

  function clearFilters(): void {
    selectedFilterTags.value = []
    onlySignature.value = false
  }

  async function reloadFromStorage(): Promise<void> {
    const loadedRecipes = await repository.listRecipes()
    const [loadedTags, savedHideDemos] = await Promise.all([
      repository.listTags(),
      repository.getHideDemoRecipes(),
    ])
    recipes.value = loadedRecipes
    managedTags.value = loadedTags
    hideDemoRecipes.value = savedHideDemos
    loaded.value = true
  }

  authStore.onRoleChanged(async () => {
    if (loaded.value) {
      await reloadFromStorage()
    }
  })

  async function ensureLoaded(): Promise<void> {
    if (!loaded.value) {
      await reloadFromStorage()
    }
  }

  async function setHideDemoRecipes(hide: boolean): Promise<void> {
    hideDemoRecipes.value = hide
    await repository.saveHideDemoRecipes(hide)
  }

  async function importRecipes(
    incoming: Recipe[],
    mode: 'merge' | 'replace',
    extraTags?: string[],
  ): Promise<number> {
    await ensureLoaded()
    const tagSet = new Set(mode === 'replace' ? [] : managedTags.value)
    if (extraTags) {
      for (const t of extraTags) {
        if (t && t !== '全部' && t !== '招牌') tagSet.add(t)
      }
    }
    for (const r of incoming) {
      for (const t of r.tags) {
        if (t && t !== '全部' && t !== '招牌') tagSet.add(t)
      }
    }
    managedTags.value = Array.from(tagSet)

    if (mode === 'replace') {
      // 全量覆盖时仍保留内置示例菜在底层（可通过「隐藏内置示例菜」开关隐藏），保障微信访客态永不空白
      const demos = recipes.value.filter(r => r.isPublicDemo)
      const incomingIds = new Set(incoming.map(r => r.id))
      recipes.value = [
        ...incoming,
        ...demos.filter(d => !incomingIds.has(d.id)),
      ]
    } else {
      const merged = [...recipes.value]
      for (const item of incoming) {
        const idx = merged.findIndex(r => r.id === item.id || r.title === item.title)
        if (idx >= 0) {
          merged[idx] = { ...item, id: merged[idx].id }
        } else {
          merged.unshift(item)
        }
      }
      recipes.value = merged
    }

    await Promise.all([
      repository.saveAllRecipes(recipes.value),
      repository.saveTags(managedTags.value),
    ])
    return incoming.length
  }

  function getById(id: string): Recipe | undefined {
    return recipes.value.find(r => r.id === id)
  }

  async function upsertRecipe(recipe: Recipe): Promise<void> {
    let tagAdded = false
    for (const t of recipe.tags) {
      if (!managedTags.value.includes(t)) {
        managedTags.value.push(t)
        tagAdded = true
      }
    }

    // 同步立即更新内存态，确保自动保存或返回上一页时零延迟反映最新内容
    const idx = recipes.value.findIndex(r => r.id === recipe.id)
    if (idx >= 0) {
      recipes.value[idx] = recipe
    } else {
      recipes.value.unshift(recipe)
    }

    const tasks: Promise<unknown>[] = [repository.saveRecipe(recipe)]
    if (tagAdded) {
      tasks.push(repository.saveTags(managedTags.value))
    }
    await Promise.all(tasks)
  }

  async function removeRecipe(id: string): Promise<void> {
    recipes.value = recipes.value.filter(r => r.id !== id)
    await repository.deleteRecipe(id)
  }

  async function markRecipeCompleted(id: string): Promise<boolean> {
    const target = recipes.value.find(r => r.id === id)
    if (!target || target.steps.length === 0) return false
    const updated: Recipe = {
      ...target,
      isDraft: false,
      updatedAt: new Date().toISOString().slice(0, 10),
    }
    await upsertRecipe(updated)
    return true
  }

  function getRecipeCountByTag(tagName: string): number {
    return recipes.value.filter(r => r.tags.includes(tagName)).length
  }

  async function addManagedTag(rawName: string): Promise<boolean> {
    const clean = rawName.trim()
    if (!clean || clean === '全部' || clean === '招牌') return false
    if (managedTags.value.includes(clean)) return false
    managedTags.value.push(clean)
    await repository.saveTags(managedTags.value)
    return true
  }

  async function renameManagedTag(oldName: string, rawNewName: string): Promise<boolean> {
    const newName = rawNewName.trim()
    if (!newName || newName === oldName || newName === '全部' || newName === '招牌') {
      return false
    }
    const idx = managedTags.value.indexOf(oldName)
    if (idx < 0) return false

    if (managedTags.value.includes(newName)) {
      managedTags.value.splice(idx, 1)
    } else {
      managedTags.value[idx] = newName
    }

    for (const recipe of recipes.value) {
      if (recipe.tags.includes(oldName)) {
        recipe.tags = Array.from(
          new Set(recipe.tags.map(t => (t === oldName ? newName : t))),
        )
      }
    }

    const filterIdx = selectedFilterTags.value.indexOf(oldName)
    if (filterIdx >= 0) {
      selectedFilterTags.value = Array.from(
        new Set(selectedFilterTags.value.map(t => (t === oldName ? newName : t))),
      )
    }

    await Promise.all([
      repository.saveTags(managedTags.value),
      repository.saveAllRecipes(recipes.value),
    ])
    return true
  }

  async function deleteManagedTag(targetName: string): Promise<void> {
    managedTags.value = managedTags.value.filter(t => t !== targetName)
    selectedFilterTags.value = selectedFilterTags.value.filter(t => t !== targetName)

    for (const recipe of recipes.value) {
      if (recipe.tags.includes(targetName)) {
        recipe.tags = recipe.tags.filter(t => t !== targetName)
      }
    }

    await Promise.all([
      repository.saveTags(managedTags.value),
      repository.saveAllRecipes(recipes.value),
    ])
  }

  function swapManagedTag(fromIdx: number, toIdx: number): void {
    if (
      fromIdx < 0
      || toIdx < 0
      || fromIdx >= managedTags.value.length
      || toIdx >= managedTags.value.length
    ) {
      return
    }
    const temp = managedTags.value[fromIdx]
    managedTags.value[fromIdx] = managedTags.value[toIdx]
    managedTags.value[toIdx] = temp
  }

  async function persistManagedTags(): Promise<void> {
    await repository.saveTags(managedTags.value)
  }

  async function moveManagedTag(idx: number, delta: number): Promise<void> {
    const target = idx + delta
    if (target < 0 || target >= managedTags.value.length) return
    swapManagedTag(idx, target)
    await persistManagedTags()
  }

  function pickRandomCombo(): Recipe[] {
    const activeCompleted = visibleRecipes.value.filter(r => !r.isDraft)
    const pool = activeCompleted.length > 0 ? activeCompleted : browseableRecipes.value
    const shuffled = [...pool].sort(() => Math.random() - 0.5)
    return shuffled.slice(0, 2)
  }

  return {
    recipes,
    completedRecipes,
    draftRecipes,
    statusFilter,
    managedTags,
    hideDemoRecipes,
    browseableRecipes,
    keyword,
    selectedFilterTags,
    onlySignature,
    visibleRecipes,
    allIngredientTags,
    handleSignatureClick,
    toggleSignatureCheck,
    handleTagClick,
    toggleTagCheck,
    clearFilters,
    ensureLoaded,
    setHideDemoRecipes,
    importRecipes,
    getById,
    upsertRecipe,
    removeRecipe,
    markRecipeCompleted,
    getRecipeCountByTag,
    addManagedTag,
    renameManagedTag,
    deleteManagedTag,
    swapManagedTag,
    persistManagedTags,
    moveManagedTag,
    pickRandomCombo,
  }
})
