import { deriveIngredientsFromBowls, extractStepHeat, extractTimerSeconds } from '@/core/parser'
import type { IngredientBowl, Recipe, RecipeStep } from '@/types/domain'

/** 统一导入日期（YYYY-MM-DD） */
export const IMPORT_DATE = '2026-12-01'

/** 材料批次：[批次名, 用料行]，对应录入页的「材料批次卡片」，每行「名称 用量 处理」 */
export type BowlInput = readonly [name: string, items: readonly string[]]

/** 步骤卡片：纯文本；或 [文本, 倒计时秒数]，传 null 表示本步不设倒计时 */
export type StepInput = string | readonly [text: string, timerSeconds: number | null]

export interface RecipeInput {
  tags?: readonly string[]
  /** 笔记标题带 ✅（做过且验证过）→ 招牌菜 */
  sig?: boolean
  /** 内容明显不完整 → 暂存草稿（不进入点菜池 / 冰箱配菜） */
  draft?: boolean
  note?: string
  bowls?: readonly BowlInput[]
  steps?: readonly StepInput[]
}

/**
 * 按 system 的 Recipe 结构组装一道菜：补齐 id 体系、派生 ingredients 索引，
 * 步骤倒计时与录入页保持一致（未显式指定时取正文第一个时间短语）。
 */
export function defineRecipe(id: string, title: string, input: RecipeInput): Recipe {
  const bowls: IngredientBowl[] = (input.bowls ?? [])
    .filter(([, items]) => items.length > 0)
    .map(([name, items], idx) => ({ id: `${id}-b${idx + 1}`, name, items: [...items] }))

  const steps: RecipeStep[] = (input.steps ?? []).map((raw, idx) => {
    const [text, timer] = typeof raw === 'string' ? [raw, undefined] as const : raw
    const timerSeconds = timer === null ? undefined : (timer ?? extractTimerSeconds(text))
    return {
      stepNo: idx + 1,
      text,
      heat: extractStepHeat(text),
      timerSeconds: timerSeconds && timerSeconds > 0 ? timerSeconds : undefined,
    }
  })

  const isDraft = input.draft === true || steps.length === 0

  return {
    id,
    title,
    isPublicDemo: false,
    isDraft: isDraft || undefined,
    isSignature: input.sig === true,
    tags: [...(input.tags ?? [])],
    ingredientBowls: bowls,
    ingredients: deriveIngredientsFromBowls(bowls),
    steps,
    note: input.note?.trim() || undefined,
    updatedAt: IMPORT_DATE,
  }
}
