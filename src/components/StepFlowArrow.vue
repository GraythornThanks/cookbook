<script setup lang="ts">
withDefaults(
  defineProps<{
    done?: boolean
    /** 距离卡片内左边缘（padding-box）的水平中心像素坐标：默认 39px 精准落于左侧序号圆标与正文首字之间的空隙正上方 */
    offsetX?: number
  }>(),
  {
    done: false,
    offsetX: 39,
  },
)
</script>

<template>
  <view
    class="step-flow-anchor"
    :class="{ 'is-done': done }"
    :style="{ left: `${offsetX}px` }"
  >
    <view class="step-flow__badge">
      <view class="step-flow__shaft" />
      <view class="step-flow__head" />
    </view>
  </view>
</template>

<style scoped>
.step-flow-anchor {
  position: absolute;
  top: -9px;
  transform: translateX(-50%);
  z-index: 3;
  pointer-events: none;
}

.step-flow__badge {
  width: 16px;
  height: 16px;
  border-radius: 9999px;
  background-color: #fff3ec;
  border: 1.5px solid #eca988;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  box-shadow: 0 0 0 1.5px #faf8f5, 0 1px 2px rgba(224, 109, 59, 0.14);
  transition: all 0.2s ease;
}

.step-flow__shaft {
  width: 1.5px;
  height: 5.5px;
  background-color: #e06d3b;
  border-radius: 1px;
  margin-bottom: -3.5px;
}

.step-flow__head {
  width: 4.5px;
  height: 4.5px;
  border-right: 1.5px solid #e06d3b;
  border-bottom: 1.5px solid #e06d3b;
  transform: rotate(45deg);
  margin-bottom: 1px;
}

.step-flow-anchor.is-done .step-flow__badge {
  background-color: #ecfdf5;
  border-color: #6ee7b7;
  box-shadow: 0 0 0 1.5px #faf8f5, 0 1px 2px rgba(16, 185, 129, 0.14);
}

.step-flow-anchor.is-done .step-flow__shaft {
  background-color: #059669;
}

.step-flow-anchor.is-done .step-flow__head {
  border-right-color: #059669;
  border-bottom-color: #059669;
}
</style>
