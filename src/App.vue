<script setup lang="ts">
import { onLaunch } from '@dcloudio/uni-app'
import { useAuthStore } from '@/stores/auth'
import { useKitchenStore } from '@/stores/kitchen'
import { useTimerStore } from '@/stores/timer'

onLaunch(async () => {
  const authStore = useAuthStore()
  const kitchenStore = useKitchenStore()
  const timerStore = useTimerStore()
  await Promise.all([
    authStore.initAuth(),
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
