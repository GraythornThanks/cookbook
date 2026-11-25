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
  const keyword = ref('')
  const isMultiSelect = ref(false)
  const selectedFilterTags = ref<string[]>([])
  const onlySignature = ref(false)
  const loaded = ref(false)

  const authStore = useAuthStore()

  const visibleRecipes = computed(() => {
    const base = authStore.role === 'guest'
      ? recipes.value.filter(r => r.isPublicDemo)
      : recipes.value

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
    for (const r of recipes.value) {
      for (const t of r.tags) {
        if (!set.has(t)) {
          set.add(t)
          ordered.push(t)
        }
      }
    }
    return ordered
  })

  function toggleMultiSelectMode(): void {
    isMultiSelect.value = !isMultiSelect.value
    // 从多选切回默认单选时，收敛至最多保留 1 个筛选项
    if (!isMultiSelect.value) {
      if (selectedFilterTags.value.length > 0) {
        onlySignature.value = false
        selectedFilterTags.value = [selectedFilterTags.value[0]]
      }
    }
  }

  function handleSignatureClick(): void {
    if (isMultiSelect.value) {
      onlySignature.value = !onlySignature.value
      return
    }
    if (onlySignature.value && selectedFilterTags.value.length === 0) {
      onlySignature.value = false
    } else {
      selectedFilterTags.value = []
      onlySignature.value = true
    }
  }

  function handleTagClick(tag: string): void {
    if (!isMultiSelect.value) {
      onlySignature.value = false
      if (selectedFilterTags.value.length === 1 && selectedFilterTags.value[0] === tag) {
        selectedFilterTags.value = []
      } else {
        selectedFilterTags.value = [tag]
      }
      return
    }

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

  async function ensureLoaded(): Promise<void> {
    if (!loaded.value) {
      const [loadedRecipes, loadedTags] = await Promise.all([
        repository.listRecipes(),
        repository.listTags(),
      ])
      recipes.value = loadedRecipes
      managedTags.value = loadedTags
      loaded.value = true
    }
  }

  function getById(id: string): Recipe | undefined {
    return recipes.value.find(r => r.id === id)
  }

  async function upsertRecipe(recipe: Recipe): Promise<void> {
    for (const t of recipe.tags) {
      if (!managedTags.value.includes(t)) {
        managedTags.value.push(t)
      }
    }
    await Promise.all([
      repository.saveRecipe(recipe),
      repository.saveTags(managedTags.value),
    ])
    recipes.value = await repository.listRecipes()
  }

  async function removeRecipe(id: string): Promise<void> {
    await repository.deleteRecipe(id)
    recipes.value = await repository.listRecipes()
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

  async function moveManagedTag(idx: number, delta: number): Promise<void> {
    const target = idx + delta
    if (target < 0 || target >= managedTags.value.length) return
    const temp = managedTags.value[idx]
    managedTags.value[idx] = managedTags.value[target]
    managedTags.value[target] = temp
    await repository.saveTags(managedTags.value)
  }

  function pickRandomCombo(): Recipe[] {
    const pool = visibleRecipes.value.length > 0 ? visibleRecipes.value : recipes.value
    const shuffled = [...pool].sort(() => Math.random() - 0.5)
    return shuffled.slice(0, 2)
  }

  return {
    recipes,
    managedTags,
    keyword,
    isMultiSelect,
    selectedFilterTags,
    onlySignature,
    visibleRecipes,
    allIngredientTags,
    toggleMultiSelectMode,
    handleSignatureClick,
    handleTagClick,
    clearFilters,
    ensureLoaded,
    getById,
    upsertRecipe,
    removeRecipe,
    getRecipeCountByTag,
    addManagedTag,
    renameManagedTag,
    deleteManagedTag,
    moveManagedTag,
    pickRandomCombo,
  }
})
