<script setup lang="ts">
import { onLaunch } from '@dcloudio/uni-app'
import { useAuthStore } from '@/stores/auth'
import { useKitchenStore } from '@/stores/kitchen'
import { useTimerStore } from '@/stores/timer'

onLaunch(async (launchOpts) => {
  const authStore = useAuthStore()
  const kitchenStore = useKitchenStore()
  const timerStore = useTimerStore()
  const launchToken =
    typeof launchOpts?.query?.token === 'string' ? launchOpts.query.token : undefined
  await authStore.initAuth(launchToken)
  // 受邀微信群好友仅允许停留在纯粹点菜页；主理人与微信审核员/访客进入完整工具工作台
  if (authStore.enforceFriendOrderingOnly(launchOpts?.path)) {
    return
  }
  await Promise.all([
    kitchenStore.ensureInitialized(),
    timerStore.initTimers(),
  ])
})
</script>

<style>
page {
  background-color: #faf8f5;
  color: #262322;
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB',
    'Microsoft YaHei', sans-serif;
  line-height: 1.5;
}
</style>
