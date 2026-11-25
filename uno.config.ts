import { defineConfig, presetUno } from 'unocss'
import { presetApplet, presetRemRpx } from 'unocss-applet'

const isApplet = process.env.UNI_PLATFORM?.startsWith('mp-') ?? false

export default defineConfig({
  presets: [
    isApplet ? presetApplet() : presetUno(),
    ...(isApplet ? [presetRemRpx({ mode: 'rem2rpx' })] : []),
  ],
  theme: {
    colors: {
      brand: '#e06d3b',
      brandLight: '#fff3ec',
      ink: '#262322',
      muted: '#7a736e',
      surface: '#faf8f5',
    },
  },
})
