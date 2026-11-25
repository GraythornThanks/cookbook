const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

/**
 * 微信小程序官方免费文本安全检测封装 (msgSecCheck v2.0)
 * 满足个人主体小程序自定义文本提交审核合规红线
 */
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext()
  const content = String(event.content || '').trim()

  if (!content) {
    return { pass: true }
  }

  try {
    const res = await cloud.openapi.security.msgSecCheck({
      openid: OPENID,
      scene: 2,
      version: 2,
      content,
    })
    const pass = res?.result?.suggest === 'pass'
    return {
      pass,
      label: res?.result?.label,
    }
  } catch (err) {
    return {
      pass: false,
      error: err.message || 'security_check_failed',
    }
  }
}
