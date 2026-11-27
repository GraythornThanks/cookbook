<script setup lang="ts">
import { onLaunch } from '@dcloudio/uni-app'
import { useAuthStore } from '@/stores/auth'
import { useKitchenStore } from '@/stores/kitchen'
import { useTimerStore } from '@/stores/timer'

onLaunch(async (launchOpts) => {
  const authStore = useAuthStore()
  const kitchenStore = useKitchenStore()
  const timerStore = useTimerStore()
  await authStore.initAuth()
  // 免备案体验版：除主理人本人外，其他微信成员打开直接进入纯粹的点菜页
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
