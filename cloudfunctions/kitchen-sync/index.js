const crypto = require('node:crypto')
const https = require('node:https')
const tcb = require('@cloudbase/node-sdk')

const app = tcb.init({
  env: process.env.TCB_ENV || process.env.SCF_NAMESPACE || tcb.SYMBOL_CURRENT_ENV,
})

const WX_APPID = process.env.WX_APPID || 'wx82d86bd55c7064bf'
const WX_APPSECRET = process.env.WX_APPSECRET || ''
const ROW_KEY = 'primary_kitchen'

let rowExists = false
let memoryState = null
let memoryLoadedAt = 0
const CACHE_TTL_MS = 2000

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Client-Uid, X-Session-Token',
}

function genToken(prefix = 'inv') {
  return `${prefix}-${crypto.randomBytes(8).toString('hex')}`
}

function signOpenidToken(secret, openid) {
  const sig = crypto.createHmac('sha256', secret).update(openid).digest('hex')
  return `${openid}.${sig}`
}

function verifyOpenidToken(secret, token) {
  if (!secret || !token || typeof token !== 'string') return ''
  const dotIdx = token.lastIndexOf('.')
  if (dotIdx <= 0) return ''
  const openid = token.slice(0, dotIdx)
  const sig = token.slice(dotIdx + 1)
  const expected = crypto.createHmac('sha256', secret).update(openid).digest('hex')
  if (sig.length !== expected.length) return ''
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? openid : ''
}

function fetchWechatOpenid(jsCode) {
  return new Promise((resolve) => {
    if (!WX_APPSECRET || !jsCode) {
      resolve('')
      return
    }
    const url = `https://api.weixin.qq.com/sns/jscode2session?appid=${encodeURIComponent(
      WX_APPID,
    )}&secret=${encodeURIComponent(WX_APPSECRET)}&js_code=${encodeURIComponent(
      jsCode,
    )}&grant_type=authorization_code`

    https
      .get(url, (res) => {
        let raw = ''
        res.on('data', (chunk) => {
          raw += chunk
        })
        res.on('end', () => {
          try {
            const parsed = JSON.parse(raw)
            resolve(typeof parsed.openid === 'string' ? parsed.openid : '')
          } catch {
            resolve('')
          }
        })
      })
      .on('error', () => resolve(''))
  })
}

function createInitialState() {
  return {
    version: 2,
    sessionSecret: genToken('sec'),
    ownerWechatOpenid: '',
    ownerUids: [],
    ownerClaimCode: genToken('own').slice(0, 10),
    inviteToken: genToken('inv'),
    friendTaboos: ['阿杰：不吃香菜', '小林：海鲜过敏'],
    pantryStaples: null,
    hideDemoRecipes: false,
    tags: [],
    recipes: [],
    events: [],
    activeEventId: '',
    updatedAt: new Date().toISOString(),
  }
}

async function loadState(forceFresh = false) {
  const now = Date.now()
  if (!forceFresh && memoryState && now - memoryLoadedAt < CACHE_TTL_MS) {
    return memoryState
  }

  const rdb = app.rdb()
  const { data, error } = await rdb
    .from('kitchen_kv')
    .select('key, payload')
    .eq('key', ROW_KEY)
    .limit(1)

  if (error) {
    throw new Error(error.message || JSON.stringify(error))
  }

  if (Array.isArray(data) && data.length > 0 && data[0].payload) {
    rowExists = true
    const parsed =
      typeof data[0].payload === 'string'
        ? JSON.parse(data[0].payload)
        : data[0].payload
    if (!parsed.sessionSecret) {
      parsed.sessionSecret = genToken('sec')
    }
    memoryState = parsed
    memoryLoadedAt = Date.now()
    return memoryState
  }

  rowExists = false
  return null
}

async function saveState(state) {
  state.updatedAt = new Date().toISOString()
  const rdb = app.rdb()

  if (rowExists) {
    const { error } = await rdb
      .from('kitchen_kv')
      .update({
        payload: state,
        updated_at: state.updatedAt,
      })
      .eq('key', ROW_KEY)
    if (error) throw new Error(error.message || JSON.stringify(error))
  } else {
    const { error } = await rdb.from('kitchen_kv').insert({
      key: ROW_KEY,
      payload: state,
      updated_at: state.updatedAt,
    })
    if (error) {
      const retry = await rdb
        .from('kitchen_kv')
        .update({
          payload: state,
          updated_at: state.updatedAt,
        })
        .eq('key', ROW_KEY)
      if (retry.error) throw new Error(retry.error.message || JSON.stringify(retry.error))
    }
    rowExists = true
  }

  memoryState = state
  memoryLoadedAt = Date.now()
}

/**
 * 免备案体验版极简两态鉴权：
 * 1. 本人微信 (openid === ownerWechatOpenid) 或已认领的桌面端 (ownerUids) ➔ 'owner'（直接主理人）
 * 2. 其他任何微信体验成员登录 ➔ 'friend'（只能进入点菜页点菜、填忌口与备注）
 */
function resolveExperienceRole(wxOpenid, clientUid, state) {
  if (wxOpenid && state.ownerWechatOpenid && wxOpenid === state.ownerWechatOpenid) {
    return 'owner'
  }
  if (clientUid && Array.isArray(state.ownerUids) && state.ownerUids.includes(clientUid)) {
    return 'owner'
  }
  return 'friend'
}

async function handleAction(payload, headerUid, headerSessionToken) {
  const action = payload.action || 'bootstrap'
  const uid = String(payload.clientUid || headerUid || '').trim()
  const rawToken = String(payload.sessionToken || headerSessionToken || '').trim()

  let state = await loadState(action !== 'pullAll')
  let dirty = false
  if (!state) {
    state = createInitialState()
    dirty = true
  }

  // 校验已有微信会话签名或通过 wx.login() 临时 code 换取真实微信 openid
  let wxOpenid = verifyOpenidToken(state.sessionSecret, rawToken)
  if (!wxOpenid && payload.wxCode) {
    wxOpenid = await fetchWechatOpenid(String(payload.wxCode))
  }

  // 首次登录绑定主理人：
  // - 若开启了 WX_APPSECRET，首个微信登录者永久绑定为唯一 ownerWechatOpenid；
  // - 若尚未配 WX_APPSECRET（或本地桌面浏览器首次启动），回退至首个设备 UID 绑定为主理人。
  if (payload.allowInitOwner !== false) {
    if (wxOpenid && !state.ownerWechatOpenid) {
      state.ownerWechatOpenid = wxOpenid
      dirty = true
    } else if (!WX_APPSECRET && !state.ownerWechatOpenid && state.ownerUids.length === 0 && uid) {
      state.ownerUids.push(uid)
      dirty = true
    }
  }

  if (dirty) {
    await saveState(state)
  }

  const sessionToken = wxOpenid ? signOpenidToken(state.sessionSecret, wxOpenid) : ''
  const role = resolveExperienceRole(wxOpenid, uid, state)

  if (action === 'bootstrap') {
    return {
      ok: true,
      role,
      sessionToken: sessionToken || undefined,
      wxBound: Boolean(state.ownerWechatOpenid),
      inviteToken: state.inviteToken,
      ownerClaimCode: role === 'owner' ? state.ownerClaimCode : '',
      friendTaboos: state.friendTaboos || [],
    }
  }

  if (action === 'claimOwner') {
    const code = String(payload.claimCode || '').trim()
    if (!code || code !== state.ownerClaimCode) {
      return { ok: false, message: '主理人登录口令不正确' }
    }
    if (wxOpenid) {
      state.ownerWechatOpenid = wxOpenid
    }
    if (uid && !state.ownerUids.includes(uid)) {
      state.ownerUids.push(uid)
    }
    await saveState(state)
    return {
      ok: true,
      role: 'owner',
      sessionToken: sessionToken || undefined,
      inviteToken: state.inviteToken,
      ownerClaimCode: state.ownerClaimCode,
      friendTaboos: state.friendTaboos || [],
      recipes: state.recipes || [],
      events: state.events || [],
      tags: state.tags || [],
      activeEventId: state.activeEventId || '',
    }
  }

  if (action === 'setOwnerPasscode') {
    if (role !== 'owner') {
      return { ok: false, message: '仅主理人可修改登录口令' }
    }
    const nextCode = String(payload.newPasscode || '').trim()
    if (nextCode.length < 4) {
      return { ok: false, message: '登录口令至少需 4 位字符' }
    }
    state.ownerClaimCode = nextCode.slice(0, 32)
    await saveState(state)
    return { ok: true, ownerClaimCode: state.ownerClaimCode }
  }

  if (action === 'rotateInviteToken') {
    if (role !== 'owner') {
      return { ok: false, message: '仅厨房主理人可重置邀请口令' }
    }
    state.inviteToken = genToken('inv')
    await saveState(state)
    return { ok: true, inviteToken: state.inviteToken }
  }

  if (action === 'enterEventInvite') {
    // 体验版模式下：主理人可看全部，其他登录成员自动作为点菜好友进入当前开放饭局
    const token = String(payload.inviteToken || '').trim()
    if (role !== 'owner' && token && token !== state.inviteToken) {
      return { ok: false, message: '该聚餐邀约链接已过期，请联系主理人获取最新卡片' }
    }

    const openEvents = (state.events || []).filter(e =>
      role === 'owner' ? true : e.status !== 'done',
    )
    const targetEvent =
      openEvents.find(e => e.id === payload.eventId)
      || openEvents.find(e => e.id === state.activeEventId && e.status !== 'done')
      || openEvents.find(e => e.status === 'open')
      || openEvents[0]
      || null

    return {
      ok: true,
      role,
      sessionToken: sessionToken || undefined,
      inviteToken: state.inviteToken,
      event: targetEvent,
      events: role === 'owner' ? state.events || [] : targetEvent ? [targetEvent] : [],
      recipes: state.recipes || [],
      tags: state.tags || [],
      hideDemoRecipes: Boolean(state.hideDemoRecipes),
      friendTaboos: state.friendTaboos || [],
    }
  }

  if (action === 'friendMutateOrder') {
    state = (await loadState(true)) || state

    if (payload.op === 'addTaboo' && payload.tabooRule) {
      const rule = String(payload.tabooRule).trim().slice(0, 40)
      if (rule && !state.friendTaboos.includes(rule)) {
        state.friendTaboos.push(rule)
        await saveState(state)
      }
      return { ok: true, friendTaboos: state.friendTaboos }
    }

    const target = (state.events || []).find(e => e.id === payload.eventId)
    if (!target) {
      return { ok: false, message: '未找到对应饭局' }
    }
    if (target.status !== 'open') {
      return { ok: false, message: '本场饭局已截单锁定，无法继续修改菜品', event: target }
    }

    const dishes = Array.isArray(target.orderedDishes) ? [...target.orderedDishes] : []
    const recipeId = payload.recipeId
    const diner = String(payload.orderedBy || '好友').trim().slice(0, 16) || '好友'
    const idx = dishes.findIndex(d => d.recipeId === recipeId)

    if (payload.op === 'orderOrSecond') {
      if (idx < 0) {
        dishes.push({
          recipeId,
          portions: 1,
          orderedBy: diner,
          note: payload.note ? String(payload.note).trim().slice(0, 60) : undefined,
        })
      } else {
        const orderers = String(dishes[idx].orderedBy || '')
          .split('、')
          .map(s => s.trim())
          .filter(Boolean)
        if (orderers.length === 1 && orderers[0] === diner) {
          dishes.splice(idx, 1)
        } else if (orderers.includes(diner)) {
          dishes[idx].orderedBy = orderers.filter(n => n !== diner).join('、')
        } else {
          dishes[idx].orderedBy = [...orderers, diner].join('、')
        }
      }
    } else if (payload.op === 'updateNote' && idx >= 0) {
      if (payload.note !== undefined) {
        dishes[idx].note = String(payload.note).trim().slice(0, 60) || undefined
      }
      if (role === 'owner' && payload.portions && Number(payload.portions) > 0) {
        dishes[idx].portions = Math.min(Number(payload.portions), 10)
      }
    } else if (payload.op === 'removeDish' && idx >= 0 && role === 'owner') {
      dishes.splice(idx, 1)
    }

    target.orderedDishes = dishes
    await saveState(state)
    return { ok: true, event: target }
  }

  if (action === 'pullAll') {
    const allRecipes = state.recipes || []
    return {
      ok: true,
      role,
      sessionToken: sessionToken || undefined,
      inviteToken: state.inviteToken,
      ownerClaimCode: role === 'owner' ? state.ownerClaimCode : '',
      friendTaboos: state.friendTaboos || [],
      pantryStaples: role === 'owner' ? state.pantryStaples || null : null,
      hideDemoRecipes: Boolean(state.hideDemoRecipes),
      tags: state.tags || [],
      recipes: allRecipes,
      events:
        role === 'owner'
          ? state.events || []
          : (state.events || []).filter(e => e.status !== 'done'),
      activeEventId: state.activeEventId || '',
    }
  }

  if (action === 'pushEvents' && role === 'owner') {
    if (Array.isArray(payload.events)) {
      state.events = payload.events
    }
    if (payload.activeEventId !== undefined) {
      state.activeEventId = payload.activeEventId
    }
    await saveState(state)
    return { ok: true }
  }

  if (action === 'pushRecipes' && role === 'owner') {
    if (Array.isArray(payload.recipes)) {
      state.recipes = payload.recipes
      await saveState(state)
    }
    return { ok: true }
  }

  if (action === 'pushSpaceMeta') {
    if (Array.isArray(payload.friendTaboos)) {
      state.friendTaboos = payload.friendTaboos
    }
    if (role === 'owner') {
      if (Array.isArray(payload.tags)) state.tags = payload.tags
      if (Array.isArray(payload.pantryStaples)) state.pantryStaples = payload.pantryStaples
      if (typeof payload.hideDemoRecipes === 'boolean') {
        state.hideDemoRecipes = payload.hideDemoRecipes
      }
    }
    await saveState(state)
    return { ok: true }
  }

  return { ok: false, message: `未知或无权限的操作: ${action}` }
}

exports.main = async (event) => {
  const isHttp = Boolean(
    event && (event.httpMethod || typeof event.body === 'string' || event.headers),
  )

  if (isHttp && event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: CORS_HEADERS,
      body: '',
    }
  }

  let payload = event || {}
  if (isHttp && typeof event.body === 'string' && event.body.trim()) {
    try {
      const rawBody = event.isBase64Encoded
        ? Buffer.from(event.body, 'base64').toString('utf-8')
        : event.body
      payload = JSON.parse(rawBody)
    } catch {
      return {
        statusCode: 400,
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: false, message: '请求 JSON 格式错误' }),
      }
    }
  }

  const headerUid =
    event?.headers?.['x-client-uid'] || event?.headers?.['X-Client-Uid'] || ''
  const headerSessionToken =
    event?.headers?.['x-session-token'] || event?.headers?.['X-Session-Token'] || ''

  try {
    const result = await handleAction(payload, headerUid, headerSessionToken)
    if (isHttp) {
      return {
        statusCode: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify(result),
      }
    }
    return result
  } catch (err) {
    const errPayload = {
      ok: false,
      message: err?.message || 'cloud_function_error',
    }
    if (isHttp) {
      return {
        statusCode: 500,
        headers: CORS_HEADERS,
        body: JSON.stringify(errPayload),
      }
    }
    return errPayload
  }
}
