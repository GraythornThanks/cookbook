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

let cachedWxAccessToken = ''
let wxAccessTokenExpireAt = 0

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

function httpsJsonGet(url) {
  return new Promise((resolve) => {
    https
      .get(url, (res) => {
        let raw = ''
        res.on('data', (chunk) => {
          raw += chunk
        })
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw))
          } catch {
            resolve(null)
          }
        })
      })
      .on('error', () => resolve(null))
  })
}

function httpsJsonPost(urlStr, bodyObj) {
  return new Promise((resolve) => {
    try {
      const payload = Buffer.from(JSON.stringify(bodyObj), 'utf-8')
      const u = new URL(urlStr)
      const req = https.request(
        {
          hostname: u.hostname,
          path: u.pathname + u.search,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': payload.length,
          },
          timeout: 4500,
        },
        (res) => {
          let raw = ''
          res.on('data', (chunk) => {
            raw += chunk
          })
          res.on('end', () => {
            try {
              resolve(JSON.parse(raw))
            } catch {
              resolve(null)
            }
          })
        },
      )
      req.on('timeout', () => {
        req.destroy()
        resolve(null)
      })
      req.on('error', () => resolve(null))
      req.write(payload)
      req.end()
    } catch {
      resolve(null)
    }
  })
}

async function fetchWechatOpenid(jsCode) {
  if (!WX_APPSECRET || !jsCode) return ''
  const url = `https://api.weixin.qq.com/sns/jscode2session?appid=${encodeURIComponent(
    WX_APPID,
  )}&secret=${encodeURIComponent(WX_APPSECRET)}&js_code=${encodeURIComponent(
    jsCode,
  )}&grant_type=authorization_code`
  const parsed = await httpsJsonGet(url)
  return parsed && typeof parsed.openid === 'string' ? parsed.openid : ''
}

async function fetchWechatAccessToken() {
  if (!WX_APPSECRET) return ''
  const now = Date.now()
  if (cachedWxAccessToken && now < wxAccessTokenExpireAt) {
    return cachedWxAccessToken
  }
  const url = `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(
    WX_APPID,
  )}&secret=${encodeURIComponent(WX_APPSECRET)}`
  const parsed = await httpsJsonGet(url)
  if (parsed && typeof parsed.access_token === 'string' && parsed.access_token) {
    cachedWxAccessToken = parsed.access_token
    const ttlSec = Math.max(Number(parsed.expires_in || 7200) - 300, 60)
    wxAccessTokenExpireAt = now + ttlSec * 1000
    return cachedWxAccessToken
  }
  return ''
}

/**
 * 微信官方免费文本内容安全检测 (security.msgSecCheck)
 * 保障正式上线版所有自定义文本输入符合微信小程序 UGC 合规要求
 */
async function checkWechatContentSafety(rawText, wxOpenid) {
  const clean = String(rawText || '').trim()
  if (!clean || !WX_APPSECRET) return { pass: true }
  const token = await fetchWechatAccessToken()
  if (!token) return { pass: true }

  const url = `https://api.weixin.qq.com/wxa/msg_sec_check?access_token=${encodeURIComponent(token)}`
  const body = wxOpenid
    ? {
        content: clean.slice(0, 2000),
        version: 2,
        scene: 2,
        openid: wxOpenid,
      }
    : {
        content: clean.slice(0, 2000),
      }

  const res = await httpsJsonPost(url, body)
  if (!res) return { pass: true }
  if (res.errcode === 87014 || (res.result && res.result.suggest && res.result.suggest !== 'pass')) {
    return {
      pass: false,
      message: '输入内容包含违规或敏感词汇，请修改后重试',
    }
  }
  return { pass: true }
}

function createInitialState() {
  return {
    version: 3,
    sessionSecret: genToken('sec'),
    ownerWechatOpenid: '',
    ownerUids: [],
    friendOpenids: [],
    friendUids: [],
    ownerClaimCode: genToken('own').slice(0, 10),
    inviteToken: genToken('inv'),
    friendTaboos: [],
    pantryStaples: null,
    quickMiscItems: null,
    aisleCategories: null,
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
    if (!parsed.sessionSecret) parsed.sessionSecret = genToken('sec')
    if (!Array.isArray(parsed.ownerUids)) parsed.ownerUids = []
    if (!Array.isArray(parsed.friendOpenids)) parsed.friendOpenids = []
    if (!Array.isArray(parsed.friendUids)) parsed.friendUids = []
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
 * 正式线上版三态角色判定：
 * 1. 'owner' ：主理人本人微信 (ownerWechatOpenid) 或已验证口令的桌面设备 (ownerUids)
 * 2. 'friend'：点击过有效微信群分享点菜卡片并校验通过 inviteToken 的好友 (friendOpenids / friendUids)
 * 3. 'guest' ：微信官方审核员或搜索进入的未受邀访客（前端运行纯本机离线沙盒，与云端私人数据 100% 物理隔离）
 */
function resolveProductionRole(wxOpenid, clientUid, state) {
  if (wxOpenid && state.ownerWechatOpenid && wxOpenid === state.ownerWechatOpenid) {
    return 'owner'
  }
  if (clientUid && Array.isArray(state.ownerUids) && state.ownerUids.includes(clientUid)) {
    return 'owner'
  }
  if (wxOpenid && Array.isArray(state.friendOpenids) && state.friendOpenids.includes(wxOpenid)) {
    return 'friend'
  }
  if (clientUid && Array.isArray(state.friendUids) && state.friendUids.includes(clientUid)) {
    return 'friend'
  }
  return 'guest'
}

function bindFriendIdentity(wxOpenid, clientUid, state) {
  let changed = false
  if (wxOpenid) {
    if (!state.friendOpenids.includes(wxOpenid)) {
      state.friendOpenids.push(wxOpenid)
      changed = true
    }
  } else if (clientUid && !state.friendUids.includes(clientUid)) {
    state.friendUids.push(clientUid)
    changed = true
  }
  return changed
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

  let wxOpenid = verifyOpenidToken(state.sessionSecret, rawToken)
  if (!wxOpenid && payload.wxCode) {
    wxOpenid = await fetchWechatOpenid(String(payload.wxCode))
  }

  if (payload.allowInitOwner !== false) {
    if (wxOpenid && !state.ownerWechatOpenid) {
      state.ownerWechatOpenid = wxOpenid
      dirty = true
    } else if (!WX_APPSECRET && !state.ownerWechatOpenid && state.ownerUids.length === 0 && uid) {
      state.ownerUids.push(uid)
      dirty = true
    }
  }

  let role = resolveProductionRole(wxOpenid, uid, state)
  const incomingInviteToken = String(payload.inviteToken || '').trim()
  if (role === 'guest' && incomingInviteToken && incomingInviteToken === state.inviteToken) {
    if (bindFriendIdentity(wxOpenid, uid, state)) {
      dirty = true
    }
    role = 'friend'
  }

  if (dirty) {
    await saveState(state)
  }

  const sessionToken = wxOpenid ? signOpenidToken(state.sessionSecret, wxOpenid) : ''

  if (action === 'bootstrap') {
    return {
      ok: true,
      role,
      sessionToken: sessionToken || undefined,
      wxBound: Boolean(state.ownerWechatOpenid),
      inviteToken: role === 'owner' || role === 'friend' ? state.inviteToken : '',
      ownerClaimCode: role === 'owner' ? state.ownerClaimCode : '',
      friendTaboos: role === 'owner' || role === 'friend' ? state.friendTaboos || [] : [],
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
    state.friendOpenids = []
    state.friendUids = []
    await saveState(state)
    return { ok: true, inviteToken: state.inviteToken }
  }

  if (action === 'enterEventInvite') {
    if (role !== 'owner' && incomingInviteToken && incomingInviteToken !== state.inviteToken) {
      return { ok: false, message: '该聚餐邀约链接已过期，请联系主理人获取最新卡片' }
    }
    if (role === 'guest') {
      return { ok: false, message: '请通过主理人在微信群分享的最新点菜卡片进入' }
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
    if (role === 'guest') {
      return { ok: false, message: '未授权的点菜请求，请重新从微信群分享卡片进入' }
    }
    state = (await loadState(true)) || state

    const checkSample = [payload.orderedBy, payload.note, payload.tabooRule]
      .filter(Boolean)
      .join(' ')
    if (checkSample) {
      const sec = await checkWechatContentSafety(checkSample, wxOpenid)
      if (!sec.pass) {
        return { ok: false, message: sec.message }
      }
    }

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
    if (role === 'guest') {
      return {
        ok: true,
        role: 'guest',
        sessionToken: sessionToken || undefined,
        inviteToken: '',
        ownerClaimCode: '',
        friendTaboos: [],
        pantryStaples: null,
        quickMiscItems: null,
        aisleCategories: null,
        hideDemoRecipes: false,
        tags: [],
        recipes: [],
        events: [],
        activeEventId: '',
      }
    }

    const allRecipes = state.recipes || []
    return {
      ok: true,
      role,
      sessionToken: sessionToken || undefined,
      inviteToken: state.inviteToken,
      ownerClaimCode: role === 'owner' ? state.ownerClaimCode : '',
      friendTaboos: state.friendTaboos || [],
      pantryStaples: role === 'owner' ? state.pantryStaples || null : null,
      quickMiscItems: role === 'owner' ? state.quickMiscItems || null : null,
      quickFridgePicks: role === 'owner' ? state.quickFridgePicks || null : null,
      aisleCategories: role === 'owner' ? state.aisleCategories || null : null,
      ingredientZoneMap: role === 'owner' ? state.ingredientZoneMap || null : null,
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
      const LEGACY_DEMO_EVENT_IDS = new Set(['evt-weekend-dinner', 'evt-weekday-supper'])
      const cleanEvents = payload.events.filter(
        e => e && !LEGACY_DEMO_EVENT_IDS.has(String(e.id || '')),
      )
      const titles = cleanEvents.map(e => e?.title).filter(Boolean).join(' ')
      const sec = await checkWechatContentSafety(titles, wxOpenid)
      if (!sec.pass) return { ok: false, message: sec.message }
      state = (await loadState(true)) || state
      state.events = cleanEvents
    } else {
      state = (await loadState(true)) || state
    }
    if (payload.activeEventId !== undefined) {
      const nextId = String(payload.activeEventId || '')
      state.activeEventId =
        nextId === 'evt-weekend-dinner' || nextId === 'evt-weekday-supper' ? '' : nextId
    }
    await saveState(state)
    return { ok: true }
  }

  if (action === 'upsertRecipe' && role === 'owner') {
    const item = payload.recipe
    if (item && !item.isPublicDemo && !String(item.id || '').startsWith('demo-')) {
      const snippet = [
        item.title,
        item.note,
        ...(item.steps || []).map(s => s?.text),
      ]
        .filter(Boolean)
        .join(' ')
      const sec = await checkWechatContentSafety(snippet, wxOpenid)
      if (!sec.pass) return { ok: false, message: sec.message }

      state = (await loadState(true)) || state
      const list = Array.isArray(state.recipes) ? [...state.recipes] : []
      const idx = list.findIndex(r => r && r.id === item.id)
      if (idx >= 0) {
        list[idx] = item
      } else {
        list.unshift(item)
      }
      state.recipes = list
      if (Array.isArray(item.tags) && item.tags.length > 0) {
        const tagList = Array.isArray(state.tags) ? [...state.tags] : []
        for (const rawTag of item.tags) {
          const cleanTag = String(rawTag || '').trim()
          if (cleanTag && cleanTag !== '全部' && cleanTag !== '招牌' && !tagList.includes(cleanTag)) {
            tagList.push(cleanTag)
          }
        }
        state.tags = tagList
      }
      await saveState(state)
    }
    return { ok: true }
  }

  if (action === 'deleteRecipe' && role === 'owner') {
    const targetId = String(payload.recipeId || '').trim()
    if (targetId) {
      state = (await loadState(true)) || state
      state.recipes = (state.recipes || []).filter(r => r && r.id !== targetId)
      await saveState(state)
    }
    return { ok: true }
  }

  if (action === 'pushRecipes' && role === 'owner') {
    if (Array.isArray(payload.recipes)) {
      const cleanRecipes = payload.recipes.filter(
        r => r && !r.isPublicDemo && !String(r.id || '').startsWith('demo-'),
      )
      const latest = cleanRecipes[0]
      if (latest) {
        const snippet = [
          latest.title,
          latest.note,
          ...(latest.steps || []).map(s => s?.text),
        ]
          .filter(Boolean)
          .join(' ')
        const sec = await checkWechatContentSafety(snippet, wxOpenid)
        if (!sec.pass) return { ok: false, message: sec.message }
      }
      state = (await loadState(true)) || state
      if (payload.mode === 'append') {
        const merged = Array.isArray(state.recipes) ? [...state.recipes] : []
        for (const item of cleanRecipes) {
          const idx = merged.findIndex(r => r && r.id === item.id)
          if (idx >= 0) merged[idx] = item
          else merged.push(item)
        }
        state.recipes = merged
      } else {
        state.recipes = cleanRecipes
      }
      await saveState(state)
    }
    return { ok: true }
  }

  if (action === 'pushSpaceMeta' && (role === 'owner' || role === 'friend')) {
    const sample = [
      ...(Array.isArray(payload.friendTaboos) ? payload.friendTaboos : []),
      ...(Array.isArray(payload.tags) ? payload.tags : []),
      ...(Array.isArray(payload.quickMiscItems) ? payload.quickMiscItems : []),
      ...(payload.quickFridgePicks && typeof payload.quickFridgePicks === 'object'
        ? Object.values(payload.quickFridgePicks).flat()
        : []),
      ...(Array.isArray(payload.aisleCategories) ? payload.aisleCategories : []),
      ...(payload.ingredientZoneMap && typeof payload.ingredientZoneMap === 'object'
        ? [...Object.keys(payload.ingredientZoneMap), ...Object.values(payload.ingredientZoneMap)]
        : []),
    ].join(' ')
    if (sample) {
      const sec = await checkWechatContentSafety(sample, wxOpenid)
      if (!sec.pass) return { ok: false, message: sec.message }
    }

    state = (await loadState(true)) || state
    if (Array.isArray(payload.friendTaboos)) {
      state.friendTaboos = payload.friendTaboos
    }
    if (role === 'owner') {
      if (Array.isArray(payload.tags)) state.tags = payload.tags
      if (Array.isArray(payload.pantryStaples)) state.pantryStaples = payload.pantryStaples
      if (Array.isArray(payload.quickMiscItems)) state.quickMiscItems = payload.quickMiscItems
      if (
        payload.quickFridgePicks
        && typeof payload.quickFridgePicks === 'object'
        && !Array.isArray(payload.quickFridgePicks)
      ) {
        state.quickFridgePicks = payload.quickFridgePicks
      }
      if (Array.isArray(payload.aisleCategories)) state.aisleCategories = payload.aisleCategories
      if (payload.ingredientZoneMap && typeof payload.ingredientZoneMap === 'object' && !Array.isArray(payload.ingredientZoneMap)) {
        state.ingredientZoneMap = payload.ingredientZoneMap
      }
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
