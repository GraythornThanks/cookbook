<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'

const props = withDefaults(
  defineProps<{
    heat: string
    inline?: boolean
  }>(),
  {
    inline: false,
  },
)

const tone = computed(() => {
  const h = props.heat.trim()
  if (h.includes('关火')) {
    return { cls: 'heat-badge--off', iconColor: '#57534e' }
  }
  if (h.includes('转')) {
    return { cls: 'heat-badge--shift', iconColor: '#c2410c' }
  }
  if (h === '大火' || h === '猛火' || h === '旺火') {
    return { cls: 'heat-badge--high', iconColor: '#dc2626' }
  }
  if (h.includes('小火') || h.includes('微火') || h.includes('文火')) {
    return { cls: 'heat-badge--low', iconColor: '#b45309' }
  }
  return { cls: 'heat-badge--mid', iconColor: '#e06d3b' }
})
</script>

<template>
  <view
    v-if="heat"
    class="heat-badge"
    :class="[tone.cls, { 'is-inline': inline }]"
  >
    <AppIcon v-if="!heat.includes('关火')" name="flame" :size="13" :color="tone.iconColor" />
    <text class="heat-badge__label">{{ heat }}</text>
  </view>
</template>

<style scoped>
.heat-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 9px;
  border-radius: 9999px;
  font-size: 13px;
  line-height: 1.45;
  font-weight: 700;
  box-sizing: border-box;
  white-space: nowrap;
}

.heat-badge.is-inline {
  margin-right: 6px;
  vertical-align: 1px;
}

.heat-badge__label {
  line-height: 1.4;
}

.heat-badge--high {
  color: #dc2626;
  background-color: #fef2f2;
  border: 1px solid #fecaca;
}

.heat-badge--mid {
  color: #c2410c;
  background-color: #fff3ec;
  border: 1px solid #f5d5c3;
}

.heat-badge--low {
  color: #b45309;
  background-color: #fffbeb;
  border: 1px solid #fde68a;
}

.heat-badge--shift {
  color: #c2410c;
  background-color: #fff7ed;
  border: 1px solid #fed7aa;
}

.heat-badge--off {
  color: #57534e;
  background-color: #f5f5f4;
  border: 1px solid #e7e5e4;
}
</style>
