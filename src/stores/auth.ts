import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { DEFAULT_FRIEND_TABOOS, repository } from '@/adapters/repository'
import { parseTabooRule } from '@/core/taboo'
import type { UserRole } from '@/types/domain'

export interface PersonTabooGroup {
  person: string
  items: Array<{
    label: string
    raw: string
  }>
}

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

  /**
   * 按人名归组展示忌口档案（如：小帅 -> [香菜, 葱]，小美 -> [葱, 姜]）
   */
  const tabooGroups = computed<PersonTabooGroup[]>(() => {
    const map = new Map<string, Array<{ label: string; raw: string }>>()
    for (const raw of friendTaboos.value) {
      const parsed = parseTabooRule(raw)
      if (!parsed) continue
      const person = parsed.person || '好友'
      const list = map.get(person) || []
      if (!list.some(it => it.label === parsed.reason)) {
        list.push({ label: parsed.reason, raw })
      }
      map.set(person, list)
    }
    return Array.from(map.entries()).map(([person, items]) => ({ person, items }))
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

  /**
   * 人名与具体忌口分离录入：支持一次填入多项（以空格、顿号或逗号分隔，如「香菜 葱」）
   */
  async function addPersonTaboos(rawPerson: string, rawReasons: string): Promise<number> {
    const person = rawPerson.trim().replace(/[：:]/g, '') || '好友'
    const parts = rawReasons
      .split(/[、，,/\s;；]+/)
      .map(s => s.trim())
      .filter(Boolean)
    if (parts.length === 0) return 0

    let addedCount = 0
    for (const reason of parts) {
      const rule = `${person}：${reason}`
      if (!friendTaboos.value.includes(rule)) {
        friendTaboos.value.push(rule)
        addedCount += 1
      }
    }
    if (addedCount > 0) {
      await repository.saveFriendTaboos(friendTaboos.value)
    }
    return addedCount
  }

  async function removeFriendTaboo(targetRule: string): Promise<void> {
    friendTaboos.value = friendTaboos.value.filter(t => t !== targetRule)
    await repository.saveFriendTaboos(friendTaboos.value)
  }

  async function removePersonAllTaboos(personName: string): Promise<void> {
    friendTaboos.value = friendTaboos.value.filter((raw) => {
      const parsed = parseTabooRule(raw)
      return !parsed || parsed.person !== personName
    })
    await repository.saveFriendTaboos(friendTaboos.value)
  }

  return {
    role,
    inviteToken,
    ownerClaimCode,
    friendTaboos,
    tabooGroups,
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
    addPersonTaboos,
    removeFriendTaboo,
    removePersonAllTaboos,
  }
})
