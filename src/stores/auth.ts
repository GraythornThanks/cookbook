import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { repository } from '@/adapters/repository'
import type { UserRole } from '@/types/domain'

export const useAuthStore = defineStore('auth', () => {
  const role = ref<UserRole>('owner')
  const friendTaboos = ref<string[]>(['阿杰：不吃香菜', '小林：海鲜过敏'])

  const isOwner = computed(() => role.value === 'owner')
  const canOrder = computed(() => role.value === 'owner' || role.value === 'friend')

  const roleLabel = computed(() => {
    const map: Record<UserRole, string> = {
      owner: '厨房主理人（本人）',
      friend: '受邀好友食客',
      guest: '公开访客 / 提审预览态',
    }
    return map[role.value]
  })

  async function initAuth(): Promise<void> {
    role.value = await repository.resolveUserRole()
  }

  async function switchRole(nextRole: UserRole): Promise<void> {
    role.value = nextRole
    await repository.saveUserRole(nextRole)
  }

  return {
    role,
    friendTaboos,
    isOwner,
    canOrder,
    roleLabel,
    initAuth,
    switchRole,
  }
})
