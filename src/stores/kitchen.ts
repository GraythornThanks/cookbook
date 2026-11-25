import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { repository } from '@/adapters/repository'
import { aggregateShoppingList } from '@/core/aggregator'
import { DEFAULT_PANTRY_STAPLES, normalizeIngredient } from '@/core/dict/ingredients'
import { matchRecipesByFridge } from '@/core/matcher'
import type { FridgeItem, MealEvent, ShoppingItem } from '@/types/domain'
import { useRecipeStore } from './recipe'

export const useKitchenStore = defineStore('kitchen', () => {
  const activeEvent = ref<MealEvent | null>(null)
  const fridgeItems = ref<FridgeItem[]>([])
  const shoppingItems = ref<ShoppingItem[]>([])
  const pantryStaples = ref<string[]>([...DEFAULT_PANTRY_STAPLES])
  const initialized = ref(false)

  const recipeStore = useRecipeStore()

  const fridgeMatches = computed(() =>
    matchRecipesByFridge(recipeStore.visibleRecipes, fridgeItems.value, pantryStaples.value),
  )

  const groupedShopping = computed(() => {
    const groups = new Map<string, ShoppingItem[]>()
    for (const item of shoppingItems.value) {
      const groupName = item.isStaple ? '常备调料（可核对）' : item.category
      const arr = groups.get(groupName) || []
      arr.push(item)
      groups.set(groupName, arr)
    }
    return Array.from(groups.entries())
  })

  async function ensureInitialized(): Promise<void> {
    if (initialized.value) return
    await recipeStore.ensureLoaded()
    activeEvent.value = await repository.getActiveEvent()
    fridgeItems.value = await repository.listFridgeItems()
    shoppingItems.value = await repository.getShoppingList()
    initialized.value = true
  }

  async function addDishToEvent(recipeId: string, orderedBy = '我', note = ''): Promise<void> {
    await ensureInitialized()
    if (!activeEvent.value) return
    const existing = activeEvent.value.orderedDishes.find(d => d.recipeId === recipeId)
    if (!existing) {
      activeEvent.value.orderedDishes.push({
        recipeId,
        servings: activeEvent.value.headcount,
        orderedBy,
        note,
      })
      await repository.saveActiveEvent(activeEvent.value)
    }
  }

  async function removeDishFromEvent(recipeId: string): Promise<void> {
    if (!activeEvent.value) return
    activeEvent.value.orderedDishes = activeEvent.value.orderedDishes.filter(
      d => d.recipeId !== recipeId,
    )
    await repository.saveActiveEvent(activeEvent.value)
  }

  async function rebuildShoppingFromEvent(): Promise<void> {
    await ensureInitialized()
    if (!activeEvent.value) return
    const plans = activeEvent.value.orderedDishes
      .map((dish) => {
        const recipe = recipeStore.getById(dish.recipeId)
        return recipe ? { recipe, servings: dish.servings } : null
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))

    shoppingItems.value = aggregateShoppingList(plans, pantryStaples.value, fridgeItems.value)
    await repository.saveShoppingList(shoppingItems.value)
  }

  async function toggleShoppingCheck(id: string): Promise<void> {
    const target = shoppingItems.value.find(i => i.id === id)
    if (target) {
      target.checked = !target.checked
      await repository.saveShoppingList(shoppingItems.value)
    }
  }

  async function restockCheckedToFridge(): Promise<number> {
    const checkedGoods = shoppingItems.value.filter(i => i.checked && !i.isStaple)
    if (checkedGoods.length === 0) return 0

    for (const good of checkedGoods) {
      const norm = normalizeIngredient(good.standardName)
      const expire = new Date()
      expire.setDate(expire.getDate() + norm.defaultShelfDays)
      const expireDate = expire.toISOString().slice(0, 10)

      const exist = fridgeItems.value.find(f => f.standardName === good.standardName)
      if (exist) {
        exist.quantity += good.totalAmount || 1
        exist.expireDate = expireDate
      } else {
        fridgeItems.value.unshift({
          id: `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          standardName: good.standardName,
          category: good.category,
          quantity: good.totalAmount || 1,
          unit: good.unit || '份',
          expireDate,
        })
      }
    }

    shoppingItems.value = shoppingItems.value.filter(i => !i.checked)
    await repository.saveFridgeItems(fridgeItems.value)
    await repository.saveShoppingList(shoppingItems.value)
    return checkedGoods.length
  }

  async function addQuickFridgeItem(rawName: string, quantity = 1, unit = '份'): Promise<void> {
    const norm = normalizeIngredient(rawName)
    const expire = new Date()
    expire.setDate(expire.getDate() + norm.defaultShelfDays)
    fridgeItems.value.unshift({
      id: `f-${Date.now()}`,
      standardName: norm.standardName,
      category: norm.category,
      quantity,
      unit,
      expireDate: expire.toISOString().slice(0, 10),
    })
    await repository.saveFridgeItems(fridgeItems.value)
  }

  async function removeFridgeItem(id: string): Promise<void> {
    fridgeItems.value = fridgeItems.value.filter(i => i.id !== id)
    await repository.saveFridgeItems(fridgeItems.value)
  }

  return {
    activeEvent,
    fridgeItems,
    shoppingItems,
    pantryStaples,
    fridgeMatches,
    groupedShopping,
    ensureInitialized,
    addDishToEvent,
    removeDishFromEvent,
    rebuildShoppingFromEvent,
    toggleShoppingCheck,
    restockCheckedToFridge,
    addQuickFridgeItem,
    removeFridgeItem,
  }
})
