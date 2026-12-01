import type { Recipe } from '@/types/domain'
import { BEEF } from './beef'
import { CHICKEN } from './chicken'
import { FISH } from './fish'
import { FRIED } from './fried'
import { LAMB } from './lamb'
import { PORK } from './pork'
import { RICE_NOODLES } from './rice-noodles'
import { SHELLFISH } from './shellfish'

/** 按笔记文件的顺序排列 */
export const RECIPES: Recipe[] = [
  ...RICE_NOODLES,
  ...FRIED,
  ...SHELLFISH,
  ...LAMB,
  ...CHICKEN,
  ...FISH,
  ...BEEF,
  ...PORK,
]

/** 现有标签覆盖不到的主料，按录入页 Emoji 调色板新增的分类标签 */
export const NEW_TAGS: string[] = ['🍚 米饭', '🍜 米粉', '🍜 面食', '🍟 炸物', '🐸 牛蛙', '🐚 贝螺', '🍆 茄子']
