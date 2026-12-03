<script setup lang="ts">
import { onLaunch } from '@dcloudio/uni-app'
import { useAuthStore } from '@/stores/auth'
import { useKitchenStore } from '@/stores/kitchen'
import { useTimerStore } from '@/stores/timer'

// #ifdef MP-WEIXIN
let mpUpdateBound = false
function ensureMpUpdateListener() {
  if (mpUpdateBound) return
  if (typeof uni !== 'undefined' && typeof uni.getUpdateManager === 'function') {
    mpUpdateBound = true
    const updateManager = uni.getUpdateManager()
    updateManager.onUpdateReady(() => {
      uni.showModal({
        title: '发现新版本',
        content: '新版本已准备就绪，是否立即重启更新？',
        confirmText: '立即更新',
        success: (res) => {
          if (res.confirm) {
            updateManager.applyUpdate()
          }
        },
      })
    })
  }
}
// #endif

onLaunch(async (launchOpts) => {
  // #ifdef MP-WEIXIN
  ensureMpUpdateListener()
  // #endif

  const authStore = useAuthStore()
  const kitchenStore = useKitchenStore()
  const timerStore = useTimerStore()
  const launchToken =
    typeof launchOpts?.query?.token === 'string' ? launchOpts.query.token : undefined
  await authStore.initAuth(launchToken)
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
html {
  scroll-padding-bottom: calc(5.5rem + env(safe-area-inset-bottom, 0px));
}

body,
page {
  background-color: #f7f4ef;
  color: #262322;
  font-size: 16px;
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB',
    'Microsoft YaHei', sans-serif;
  line-height: 1.6;
  overflow-wrap: break-word;
}

/* 跨机型与平板自适应居中容器（手机全宽、平板居中限宽防拉扯） */
.responsive-shell {
  width: 100%;
  max-width: 920px;
  margin-left: auto;
  margin-right: auto;
  box-sizing: border-box;
}

.responsive-fixed-bar {
  max-width: 920px;
  margin-left: auto;
  margin-right: auto;
  padding-left: max(1rem, env(safe-area-inset-left, 0px));
  padding-right: max(1rem, env(safe-area-inset-right, 0px));
  box-sizing: border-box;
}

@media (min-width: 768px) {
  .responsive-fixed-bar {
    border-top-left-radius: 18px;
    border-top-right-radius: 18px;
    box-shadow: 0 -4px 20px rgba(38, 35, 34, 0.06);
  }
}

/* 全局通用图标按钮底座：宽敞触控热区、克制圆角、无汉字干扰 */
.icon-btn {
  position: relative;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-sizing: border-box;
  transition: opacity 0.15s ease, transform 0.12s ease;
}

/* 触屏粗指针设备下为紧凑图标按钮扩展隐形热区至 >= 44px */
/* #ifdef H5 */
@media (pointer: coarse) {
  .icon-btn--sm::after {
    content: '';
    position: absolute;
    inset: -5px;
  }
}
/* #endif */

.icon-btn:active {
  opacity: 0.78;
  transform: scale(0.96);
}

.icon-btn--sm {
  width: 34px;
  height: 34px;
  border-radius: 10px;
}

.icon-btn--lg {
  width: 46px;
  height: 46px;
  border-radius: 14px;
}

.icon-btn--brand {
  background-color: #e06d3b;
}

.icon-btn--soft {
  background-color: #fff3ec;
  border: 1px solid #f5d5c3;
}

.icon-btn--muted {
  background-color: #f2eee9;
}

.icon-btn--ghost {
  background-color: #ffffff;
  border: 1px solid #e7e2da;
}

.icon-btn--danger {
  background-color: #fef2f2;
  border: 1px solid #fecaca;
}

.icon-btn--success {
  background-color: #ecfdf5;
  border: 1px solid #a7f3d0;
}

.icon-btn--warn {
  background-color: #fffbeb;
  border: 1px solid #fde68a;
}
</style>
