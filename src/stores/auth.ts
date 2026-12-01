import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { DEFAULT_FRIEND_TABOOS, repository } from '@/adapters/repository'
import type { UserRole } from '@/types/domain'

export const useAuthStore = defineStore('auth', () => {
  const role = ref<UserRole>('owner')
  const inviteToken = ref<string>('')
  const ownerClaimCode = ref<string>('')
  const friendTaboos = ref<string[]>([...DEFAULT_FRIEND_TABOOS])
  const roleChangeCallbacks: Array<() => Promise<void>> = []

  const isOwner = computed(() => role.value === 'owner')
  const isGuest = computed(() => role.value === 'guest')
  const canUseWorkspace = computed(() => role.value === 'owner' || role.value === 'guest')
  const canOrder = computed(
    () => role.value === 'owner' || role.value === 'friend' || role.value === 'guest',
  )

  const roleLabel = computed(() => {
    const map: Record<UserRole, string> = {
      owner: '厨房主理人（本人）',
      friend: '受邀好友食客',
      guest: '本机离线菜本模式',
    }
    return map[role.value]
  })

  function onRoleChanged(cb: () => Promise<void>): void {
    roleChangeCallbacks.push(cb)
  }

  async function notifyRoleChanged(): Promise<void> {
    await Promise.all(roleChangeCallbacks.map(cb => cb()))
  }

  let inflightInit: Promise<void> | null = null

  async function initAuth(launchInviteToken?: string): Promise<void> {
    if (inflightInit && !launchInviteToken) {
      return inflightInit
    }
    inflightInit = (async () => {
      const prevRole = role.value
      const resolvedRole = await repository.resolveUserRole(launchInviteToken)
      role.value = resolvedRole
      const [savedTaboos, token] = await Promise.all([
        repository.listFriendTaboos(),
        repository.getInviteToken(),
      ])
      friendTaboos.value = savedTaboos
      inviteToken.value = token
      ownerClaimCode.value = repository.getOwnerClaimCode()
      if (prevRole !== resolvedRole) {
        await notifyRoleChanged()
      }
    })().finally(() => {
      inflightInit = null
    })
    return inflightInit
  }

  async function claimOwnerDevice(code: string): Promise<{ ok: boolean; message?: string }> {
    const res = await repository.claimOwnerByCode(code)
    if (res.ok) {
      await initAuth()
      await notifyRoleChanged()
    }
    return res
  }

  async function updateOwnerPasscode(newCode: string): Promise<{ ok: boolean; message?: string }> {
    const res = await repository.updateOwnerPasscode(newCode)
    if (res.ok) {
      ownerClaimCode.value = newCode.trim()
    }
    return res
  }

  /**
   * 受邀群友 (role === 'friend') 仅允许停留在专属点菜页 (/pages-event/invite/index)，
   * 若从微信最近使用列表进入主包 Tab 页则自动重定向回受邀点菜页，不暴露冰箱库存与厨房管理
   */
  function enforceFriendOrderingOnly(launchPath?: string): boolean {
    if (role.value !== 'friend') return false
    const activeRoute =
      launchPath
      || (typeof getCurrentPages === 'function'
        ? getCurrentPages()[getCurrentPages().length - 1]?.route || ''
        : '')
    if (activeRoute.includes('pages-event/invite/index')) {
      return true
    }
    if (typeof uni !== 'undefined' && typeof uni.reLaunch === 'function') {
      const tokenParam = inviteToken.value
        ? `?token=${encodeURIComponent(inviteToken.value)}`
        : ''
      uni.reLaunch({ url: `/pages-event/invite/index${tokenParam}` })
    }
    return true
  }

  async function switchRole(nextRole: UserRole): Promise<void> {
    role.value = nextRole
    await repository.saveUserRole(nextRole)
    friendTaboos.value = await repository.listFriendTaboos()
    await notifyRoleChanged()
  }

  async function rotateInviteToken(): Promise<string> {
    const next = await repository.rotateInviteToken()
    inviteToken.value = next
    return next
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
    inviteToken,
    ownerClaimCode,
    friendTaboos,
    isOwner,
    isGuest,
    canUseWorkspace,
    canOrder,
    roleLabel,
    onRoleChanged,
    initAuth,
    claimOwnerDevice,
    updateOwnerPasscode,
    enforceFriendOrderingOnly,
    switchRole,
    rotateInviteToken,
    addFriendTaboo,
    removeFriendTaboo,
  }
})
