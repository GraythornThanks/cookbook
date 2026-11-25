import type { AisleCategory, IngredientDictEntry } from '@/types/domain'

export const INGREDIENT_DICT: IngredientDictEntry[] = [
  { standardName: '番茄', aliases: ['西红柿', '洋柿子'], category: '蔬果区', defaultUnit: '个', defaultShelfDays: 5, isDefaultStaple: false },
  { standardName: '马铃薯', aliases: ['土豆', '洋芋'], category: '蔬果区', defaultUnit: '个', defaultShelfDays: 14, isDefaultStaple: false },
  { standardName: '白萝卜', aliases: ['萝卜', '清甜白萝卜'], category: '蔬果区', defaultUnit: '根', defaultShelfDays: 10, isDefaultStaple: false },
  { standardName: '西兰花', aliases: ['青花菜', '绿花菜'], category: '蔬果区', defaultUnit: '朵', defaultShelfDays: 4, isDefaultStaple: false },
  { standardName: '青椒', aliases: ['尖椒', '菜椒', '柿子椒'], category: '蔬果区', defaultUnit: '个', defaultShelfDays: 5, isDefaultStaple: false },
  { standardName: '洋葱', aliases: ['圆葱', '紫皮洋葱'], category: '蔬果区', defaultUnit: '个', defaultShelfDays: 14, isDefaultStaple: false },
  { standardName: '鸡蛋', aliases: ['土鸡蛋', '鲜鸡蛋'], category: '肉禽蛋', defaultUnit: '个', defaultShelfDays: 21, isDefaultStaple: false },
  { standardName: '鸡中翅', aliases: ['鸡翅', '鸡翅中'], category: '肉禽蛋', defaultUnit: '个', defaultShelfDays: 2, isDefaultStaple: false },
  { standardName: '猪梅花肉', aliases: ['梅花肉', '梅头肉', '瘦肉', '猪里脊'], category: '肉禽蛋', defaultUnit: 'g', defaultShelfDays: 2, isDefaultStaple: false },
  { standardName: '五花肉', aliases: ['猪五花', '带皮五花肉'], category: '肉禽蛋', defaultUnit: 'g', defaultShelfDays: 2, isDefaultStaple: false },
  { standardName: '牛腩', aliases: ['牛肋条', '坑腩', '牛腩肉'], category: '肉禽蛋', defaultUnit: 'g', defaultShelfDays: 3, isDefaultStaple: false },
  { standardName: '肥牛卷', aliases: ['肥牛', '牛肉卷'], category: '肉禽蛋', defaultUnit: 'g', defaultShelfDays: 30, isDefaultStaple: false },
  { standardName: '鲫鱼', aliases: ['鲜鲫鱼'], category: '水产区', defaultUnit: '条', defaultShelfDays: 1, isDefaultStaple: false },
  { standardName: '虾仁', aliases: ['鲜虾', '基围虾', '青虾仁'], category: '水产区', defaultUnit: 'g', defaultShelfDays: 2, isDefaultStaple: false },
  { standardName: '嫩豆腐', aliases: ['内酯豆腐', '水豆腐', '豆腐'], category: '豆制品冷藏', defaultUnit: '盒', defaultShelfDays: 3, isDefaultStaple: false },
  { standardName: '紫菜', aliases: ['干紫菜', '头水紫菜'], category: '粮油调味', defaultUnit: 'g', defaultShelfDays: 180, isDefaultStaple: false },
  { standardName: '可乐', aliases: ['百事可乐', '可口可乐'], category: '酒水零食其他', defaultUnit: 'ml', defaultShelfDays: 180, isDefaultStaple: false },
  { standardName: '柱侯酱', aliases: ['柱候酱'], category: '粮油调味', defaultUnit: '勺', defaultShelfDays: 180, isDefaultStaple: false },
  { standardName: '叉烧酱', aliases: ['李锦记叉烧酱'], category: '粮油调味', defaultUnit: '勺', defaultShelfDays: 180, isDefaultStaple: false },
  { standardName: '豆瓣酱', aliases: ['郫县豆瓣酱', '红油豆瓣酱'], category: '粮油调味', defaultUnit: '勺', defaultShelfDays: 180, isDefaultStaple: false },
  { standardName: '黄豆酱', aliases: ['海天黄豆酱', '豆酱'], category: '粮油调味', defaultUnit: '勺', defaultShelfDays: 180, isDefaultStaple: false },
  { standardName: '腐乳', aliases: ['南乳', '红腐乳', '白腐乳'], category: '粮油调味', defaultUnit: '块', defaultShelfDays: 180, isDefaultStaple: false },
  { standardName: '小葱', aliases: ['葱', '香葱', '葱花'], category: '蔬果区', defaultUnit: '根', defaultShelfDays: 4, isDefaultStaple: true },
  { standardName: '生姜', aliases: ['姜', '姜片', '姜丝'], category: '蔬果区', defaultUnit: '片', defaultShelfDays: 14, isDefaultStaple: true },
  { standardName: '大蒜', aliases: ['蒜', '蒜末', '蒜瓣', '蒜子'], category: '蔬果区', defaultUnit: '瓣', defaultShelfDays: 21, isDefaultStaple: true },
  { standardName: '食用油', aliases: ['油', '植物油', '菜籽油', '花生油'], category: '粮油调味', defaultUnit: '勺', defaultShelfDays: 365, isDefaultStaple: true },
  { standardName: '食盐', aliases: ['盐', '细盐'], category: '粮油调味', defaultUnit: 'g', defaultShelfDays: 365, isDefaultStaple: true },
  { standardName: '白砂糖', aliases: ['白糖', '糖', '冰糖'], category: '粮油调味', defaultUnit: 'g', defaultShelfDays: 365, isDefaultStaple: true },
  { standardName: '生抽', aliases: ['酱油', '味极鲜', '蒸鱼豉油'], category: '粮油调味', defaultUnit: '勺', defaultShelfDays: 365, isDefaultStaple: true },
  { standardName: '老抽', aliases: ['红烧酱油'], category: '粮油调味', defaultUnit: '勺', defaultShelfDays: 365, isDefaultStaple: true },
  { standardName: '蚝油', aliases: ['耗油', '鲜味蚝油'], category: '粮油调味', defaultUnit: '勺', defaultShelfDays: 180, isDefaultStaple: true },
  { standardName: '料酒', aliases: ['黄酒', '广东米酒'], category: '粮油调味', defaultUnit: '勺', defaultShelfDays: 365, isDefaultStaple: true },
  { standardName: '香醋', aliases: ['陈醋', '白醋', '米醋', '醋'], category: '粮油调味', defaultUnit: '勺', defaultShelfDays: 365, isDefaultStaple: true },
  { standardName: '香油', aliases: ['芝麻油', '麻油'], category: '粮油调味', defaultUnit: '勺', defaultShelfDays: 365, isDefaultStaple: true },
  { standardName: '白胡椒粉', aliases: ['胡椒粉', '黑胡椒粉', '黑胡椒'], category: '粮油调味', defaultUnit: 'g', defaultShelfDays: 365, isDefaultStaple: true },
  { standardName: '淀粉', aliases: ['生粉', '玉米淀粉', '水淀粉'], category: '粮油调味', defaultUnit: '勺', defaultShelfDays: 365, isDefaultStaple: true },
]

/**
 * 录入页一键点选追加的常用“免装碗·瓶瓶罐罐”调料快捷词
 */
export const QUICK_BOTTLE_CONDIMENTS: string[] = [
  '生抽',
  '老抽',
  '蚝油',
  '料酒',
  '陈醋',
  '柱侯酱',
  '豆瓣酱',
  '黄豆酱',
  '叉烧酱',
  '腐乳',
  '食盐',
  '白糖',
  '冰糖',
  '白胡椒粉',
  '香油',
]

const lookupMap = new Map<string, IngredientDictEntry>()
for (const entry of INGREDIENT_DICT) {
  lookupMap.set(entry.standardName, entry)
  for (const alias of entry.aliases) {
    lookupMap.set(alias, entry)
  }
}

export function normalizeIngredient(rawName: string): {
  standardName: string
  category: AisleCategory
  isDefaultStaple: boolean
  defaultShelfDays: number
} {
  const cleaned = rawName.trim()
  const exact = lookupMap.get(cleaned)
  if (exact) {
    return {
      standardName: exact.standardName,
      category: exact.category,
      isDefaultStaple: exact.isDefaultStaple,
      defaultShelfDays: exact.defaultShelfDays,
    }
  }

  for (const entry of INGREDIENT_DICT) {
    if (cleaned.includes(entry.standardName) || entry.aliases.some(a => cleaned.includes(a))) {
      return {
        standardName: entry.standardName,
        category: entry.category,
        isDefaultStaple: entry.isDefaultStaple,
        defaultShelfDays: entry.defaultShelfDays,
      }
    }
  }

  return {
    standardName: cleaned,
    category: '蔬果区',
    isDefaultStaple: false,
    defaultShelfDays: 5,
  }
}

export const DEFAULT_PANTRY_STAPLES: string[] = INGREDIENT_DICT
  .filter(item => item.isDefaultStaple)
  .map(item => item.standardName)
