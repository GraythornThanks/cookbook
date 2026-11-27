import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { DEFAULT_FRIEND_TABOOS, repository } from '@/adapters/repository'
import type { UserRole } from '@/types/domain'

export const useAuthStore = defineStore('auth', () => {
  const role = ref<UserRole>('owner')
  const friendTaboos = ref<string[]>([...DEFAULT_FRIEND_TABOOS])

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
    const [resolvedRole, savedTaboos] = await Promise.all([
      repository.resolveUserRole(),
      repository.listFriendTaboos(),
    ])
    role.value = resolvedRole
    friendTaboos.value = savedTaboos
  }

  async function switchRole(nextRole: UserRole): Promise<void> {
    role.value = nextRole
    await repository.saveUserRole(nextRole)
  }

  async function addFriendTaboo(rawRule: string): Promise<boolean> {
    const clean = rawRule.trim()
    if (!clean || friendTaboos.value.includes(clean)) return false
    friendTaboos.value.push(clean)
    await repository.saveFriendTaboos(friendTaboos.value)
    return true
  }

  async function removeFriendTaboo(targetRule: string): Promise<void> {
    friendTaboos.value = friendTaboos.value.filter(t => t !== targetRule)
    await repository.saveFriendTaboos(friendTaboos.value)
  }

  return {
    role,
    friendTaboos,
    isOwner,
    canOrder,
    roleLabel,
    initAuth,
    switchRole,
    addFriendTaboo,
    removeFriendTaboo,
  }
})
