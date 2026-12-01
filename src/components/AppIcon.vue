<script setup lang="ts">
import { computed } from 'vue'

export type IconName =
  | 'search'
  | 'dice'
  | 'fridge'
  | 'plus'
  | 'minus'
  | 'check'
  | 'close'
  | 'edit'
  | 'trash'
  | 'grip'
  | 'arrow-up'
  | 'arrow-down'
  | 'arrow-left'
  | 'arrow-right'
  | 'chevron-down'
  | 'chevron-up'
  | 'chevron-right'
  | 'sliders'
  | 'refresh'
  | 'copy'
  | 'share'
  | 'lock'
  | 'unlock'
  | 'archive'
  | 'restore'
  | 'duplicate'
  | 'timer'
  | 'play'
  | 'pause'
  | 'camera'
  | 'paste'
  | 'star'
  | 'star-fill'
  | 'flame'
  | 'cart'
  | 'inbox-in'
  | 'download'
  | 'upload'
  | 'file-text'
  | 'code'
  | 'logout'
  | 'key'
  | 'eye'
  | 'cards'
  | 'swipe'
  | 'pot'
  | 'alert'
  | 'user'
  | 'calendar'
  | 'cloud'

const props = withDefaults(
  defineProps<{
    name: IconName
    size?: number
    color?: string
    strokeWidth?: number
  }>(),
  {
    size: 20,
    color: '#262322',
    strokeWidth: 2,
  },
)

const ICON_PATHS: Record<IconName, string> = {
  search: `<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>`,
  dice: `<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.2" fill="CURRENT"/><circle cx="15.5" cy="8.5" r="1.2" fill="CURRENT"/><circle cx="12" cy="12" r="1.2" fill="CURRENT"/><circle cx="8.5" cy="15.5" r="1.2" fill="CURRENT"/><circle cx="15.5" cy="15.5" r="1.2" fill="CURRENT"/>`,
  fridge: `<rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M5 10h14M8.5 6v2M8.5 13v3"/>`,
  plus: `<path d="M12 5v14M5 12h14"/>`,
  minus: `<path d="M5 12h14"/>`,
  check: `<path d="M20 6 9 17l-5-5"/>`,
  close: `<path d="M18 6 6 18M6 6l12 12"/>`,
  edit: `<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>`,
  trash: `<path d="M3 6h18"/><path d="M8 6V4a1.5 1.5 0 0 1 1.5-1.5h5A1.5 1.5 0 0 1 16 4v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>`,
  grip: `<circle cx="9" cy="5.5" r="1.5" fill="CURRENT" stroke="none"/><circle cx="15" cy="5.5" r="1.5" fill="CURRENT" stroke="none"/><circle cx="9" cy="12" r="1.5" fill="CURRENT" stroke="none"/><circle cx="15" cy="12" r="1.5" fill="CURRENT" stroke="none"/><circle cx="9" cy="18.5" r="1.5" fill="CURRENT" stroke="none"/><circle cx="15" cy="18.5" r="1.5" fill="CURRENT" stroke="none"/>`,
  'arrow-up': `<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>`,
  'arrow-down': `<path d="M12 5v14"/><path d="m18 13-6 6-6-6"/>`,
  'arrow-left': `<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>`,
  'arrow-right': `<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>`,
  'chevron-down': `<path d="m6 9 6 6 6-6"/>`,
  'chevron-up': `<path d="m18 15-6-6-6 6"/>`,
  'chevron-right': `<path d="m9 6 6 6-6 6"/>`,
  sliders: `<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="#ffffff"/><circle cx="15" cy="12" r="2" fill="#ffffff"/><circle cx="10" cy="18" r="2" fill="#ffffff"/>`,
  refresh: `<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>`,
  copy: `<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>`,
  share: `<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>`,
  lock: `<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>`,
  unlock: `<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.8-1"/>`,
  archive: `<rect x="2" y="4" width="20" height="5" rx="1.5"/><path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/>`,
  restore: `<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>`,
  duplicate: `<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>`,
  timer: `<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M9 2h6M12 2v3"/>`,
  play: `<polygon points="6 4 20 12 6 20 6 4" fill="CURRENT"/>`,
  pause: `<rect x="6" y="4" width="4" height="16" rx="1" fill="CURRENT"/><rect x="14" y="4" width="4" height="16" rx="1" fill="CURRENT"/>`,
  camera: `<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z"/><circle cx="12" cy="13" r="3.5"/>`,
  paste: `<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M8 11h8M8 15h5"/>`,
  star: `<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>`,
  'star-fill': `<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="CURRENT"/>`,
  flame: `<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>`,
  cart: `<circle cx="8" cy="21" r="1.5"/><circle cx="19" cy="21" r="1.5"/><path d="M2.5 3h2.5l2.2 11.2a2 2 0 0 0 2 1.6h9.5a2 2 0 0 0 1.9-1.4L22 7H6"/>`,
  'inbox-in': `<path d="M12 3v10"/><path d="m8 9 4 4 4-4"/><path d="M4 13h3.5l1.5 2.5h6L16.5 13H20v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6Z"/>`,
  download: `<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>`,
  upload: `<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>`,
  'file-text': `<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="14" y2="17"/>`,
  code: `<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>`,
  logout: `<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>`,
  key: `<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3"/><path d="m17 6 3 3M14 9l2 2"/>`,
  eye: `<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>`,
  cards: `<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/>`,
  swipe: `<rect x="5" y="4" width="14" height="16" rx="2.5"/><path d="M2 12h1M21 12h1"/>`,
  pot: `<path d="M4 11h16v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-6Z"/><path d="M2 11h20M9 7h6M12 4v3"/>`,
  alert: `<path d="m10.3 3.9-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3.1l-8-14a2 2 0 0 0-3.4 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><circle cx="12" cy="17" r="0.8" fill="CURRENT"/>`,
  user: `<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5"/>`,
  calendar: `<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>`,
  cloud: `<path d="M17.5 19H7a5 5 0 0 1-.5-9.97A6.5 6.5 0 0 1 19 10.5a4.25 4.25 0 0 1-1.5 8.5Z"/>`,
}

const dataUri = computed(() => {
  const rawBody = (ICON_PATHS[props.name] || '').replace(/CURRENT/g, props.color)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${props.color}" stroke-width="${props.strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${rawBody}</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
})

const boxStyle = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
}))
</script>

<template>
  <image :src="dataUri" :style="boxStyle" mode="aspectFit" class="app-icon" />
</template>

<style scoped>
.app-icon {
  display: inline-block;
  vertical-align: middle;
  flex-shrink: 0;
}
</style>
