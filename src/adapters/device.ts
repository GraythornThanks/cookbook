interface WakeLockSentinelLike {
  release: () => Promise<void>
}

let h5WakeSentinel: WakeLockSentinelLike | null = null

/**
 * H5 端将选择的本地图片压缩转为轻量 JPEG DataURL，确保刷新页面与 localStorage 持久化不失效
 */
function compressImageOnH5(srcUrl: string, maxSide = 720, quality = 0.8): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      let width = img.width
      let height = img.height
      if (width > maxSide || height > maxSide) {
        if (width >= height) {
          height = Math.round((height * maxSide) / width)
          width = maxSide
        } else {
          width = Math.round((width * maxSide) / height)
          height = maxSide
        }
      }
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        resolve(srcUrl)
        return
      }
      ctx.drawImage(img, 0, 0, width, height)
      resolve(canvas.toDataURL('image/jpeg', quality))
    }
    img.onerror = err => reject(err)
    img.src = srcUrl
  })
}

export const deviceAdapter = {
  async setKeepScreenOn(enable: boolean): Promise<boolean> {
    if (typeof uni !== 'undefined' && typeof uni.setKeepScreenOn === 'function') {
      // #ifdef MP-WEIXIN
      return new Promise((resolve) => {
        uni.setKeepScreenOn({
          keepScreenOn: enable,
          success: () => resolve(true),
          fail: () => resolve(false),
        })
      })
      // #endif
    }

    // #ifdef H5
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> }
      }
      if (enable && nav.wakeLock) {
        h5WakeSentinel = await nav.wakeLock.request('screen')
        return true
      }
      const currentSentinel = h5WakeSentinel
      if (!enable && currentSentinel) {
        await currentSentinel.release()
        h5WakeSentinel = null
      }
      return enable
    } catch {
      return false
    }
    // #endif
  },

  vibrateAlert(): void {
    // #ifdef MP-WEIXIN
    uni.vibrateLong({ fail: () => {} })
    // #endif

    // #ifdef H5
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([350, 150, 350])
    }
    // #endif
  },

  copyText(content: string): Promise<boolean> {
    return new Promise((resolve) => {
      uni.setClipboardData({
        data: content,
        success: () => resolve(true),
        fail: () => resolve(false),
      })
    })
  },

  /**
   * 选择并压缩上传菜谱图片（H5 转持久化压缩 DataURL；微信小程序支持压缩与云存储上传）
   */
  pickRecipeImage(): Promise<string | null> {
    return new Promise((resolve) => {
      uni.chooseImage({
        count: 1,
        sizeType: ['compressed'],
        sourceType: ['album', 'camera'],
        success: async (res) => {
          const rawPath = Array.isArray(res.tempFilePaths) ? res.tempFilePaths[0] : ''
          if (!rawPath) {
            resolve(null)
            return
          }

          // #ifdef H5
          if (typeof document !== 'undefined') {
            try {
              const dataUrl = await compressImageOnH5(rawPath)
              resolve(dataUrl)
              return
            } catch {
              resolve(rawPath)
              return
            }
          }
          // #endif

          // #ifdef MP-WEIXIN
          const wxGlobal = globalThis as unknown as {
            wx?: {
              cloud?: {
                uploadFile: (opts: {
                  cloudPath: string
                  filePath: string
                }) => Promise<{ fileID: string }>
              }
            }
          }
          const envId = import.meta.env.VITE_CLOUDBASE_ENV_ID as string | undefined
          const cloudApi = wxGlobal.wx?.cloud
          if (envId && cloudApi) {
            try {
              const ext = rawPath.split('.').pop() || 'jpg'
              const uploaded = await cloudApi.uploadFile({
                cloudPath: `recipes/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`,
                filePath: rawPath,
              })
              resolve(uploaded.fileID)
              return
            } catch {
              resolve(rawPath)
              return
            }
          }
          resolve(rawPath)
          // #endif
        },
        fail: () => resolve(null),
      })
    })
  },
}
