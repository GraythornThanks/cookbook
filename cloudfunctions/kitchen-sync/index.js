const crypto = require('node:crypto')
const tcb = require('@cloudbase/node-sdk')

const app = tcb.init({
  env: process.env.TCB_ENV || process.env.SCF_NAMESPACE || tcb.SYMBOL_CURRENT_ENV,
})

const ROW_KEY = 'primary_kitchen'

let rowExists = false
let memoryState = null
let memoryLoadedAt = 0
const CACHE_TTL_MS = 2000

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Client-Uid',
}

function genToken(prefix = 'inv') {
  return `${prefix}-${crypto.randomBytes(5).toString('hex')}`
}

function createInitialState(firstOwnerUid) {
  return {
    version: 1,
    ownerUids: firstOwnerUid ? [firstOwnerUid] : [],
    ownerClaimCode: genToken('own').slice(0, 10),
    friendUids: [],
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
    memoryState =
      typeof data[0].payload === 'string'
        ? JSON.parse(data[0].payload)
        : data[0].payload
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
      // 并发首次插入冲突时回退为 update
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

function resolveRole(uid, state) {
  if (!uid || !state) return 'guest'
  if (Array.isArray(state.ownerUids) && state.ownerUids.includes(uid)) {
    return 'owner'
  }
  if (Array.isArray(state.friendUids) && state.friendUids.includes(uid)) {
    return 'friend'
  }
  return 'guest'
}

async function handleAction(payload, headerUid) {
  const action = payload.action || 'bootstrap'
  const uid = String(payload.clientUid || headerUid || '').trim()

  let state = await loadState(action !== 'pullAll')
  if (!state) {
    const firstOwner = payload.allowInitOwner !== false && uid ? uid : ''
    state = createInitialState(firstOwner)
    await saveState(state)
  } else if (state.ownerUids.length === 0 && payload.allowInitOwner !== false && uid) {
    state.ownerUids.push(uid)
    await saveState(state)
  }

  let role = resolveRole(uid, state)

  if (action === 'bootstrap') {
    return {
      ok: true,
      role,
      inviteToken: role === 'guest' ? '' : state.inviteToken,
      ownerClaimCode: role === 'owner' ? state.ownerClaimCode : '',
      friendTaboos: role === 'guest' ? [] : state.friendTaboos || [],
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

  if (action === 'claimOwner') {
    const code = String(payload.claimCode || '').trim()
    if (!uid) return { ok: false, message: '缺少设备标识' }
    if (!code || code !== state.ownerClaimCode) {
      return { ok: false, message: '主理人认领口令不正确' }
    }
    if (!state.ownerUids.includes(uid)) {
      state.ownerUids.push(uid)
      await saveState(state)
    }
    return {
      ok: true,
      role: 'owner',
      inviteToken: state.inviteToken,
      ownerClaimCode: state.ownerClaimCode,
      friendTaboos: state.friendTaboos || [],
      recipes: state.recipes || [],
      events: state.events || [],
      tags: state.tags || [],
      activeEventId: state.activeEventId || '',
    }
  }

  if (action === 'rotateInviteToken') {
    if (role !== 'owner') {
      return { ok: false, message: '仅厨房主理人可重置邀请口令' }
    }
    state.inviteToken = genToken('inv')
    state.friendUids = []
    await saveState(state)
    return { ok: true, inviteToken: state.inviteToken }
  }

  if (action === 'enterEventInvite') {
    const token = String(payload.inviteToken || '').trim()
    if (role === 'guest') {
      if (!token || token !== state.inviteToken) {
        return { ok: false, message: '该饭局邀约链接已失效，请联系主理人重新分享' }
      }
      if (uid && !state.friendUids.includes(uid)) {
        state.friendUids.push(uid)
        await saveState(state)
      }
      role = 'friend'
    }

    const allEvents = (state.events || []).filter(e =>
      role === 'owner' ? true : e.status !== 'done',
    )
    const targetEvent =
      allEvents.find(e => e.id === payload.eventId)
      || allEvents.find(e => e.status === 'open')
      || null

    return {
      ok: true,
      role,
      inviteToken: state.inviteToken,
      event: targetEvent,
      events: targetEvent ? [targetEvent] : [],
      recipes: state.recipes || [],
      tags: state.tags || [],
      hideDemoRecipes: Boolean(state.hideDemoRecipes),
      friendTaboos: state.friendTaboos || [],
    }
  }

  if (action === 'friendMutateOrder') {
    const token = String(payload.inviteToken || '').trim()
    if (role === 'guest' && token && token === state.inviteToken) {
      if (uid && !state.friendUids.includes(uid)) {
        state.friendUids.push(uid)
      }
      role = 'friend'
    }

    if (role !== 'owner' && role !== 'friend') {
      return { ok: false, message: '无点菜权限，请通过主理人分享卡片进入' }
    }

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
      if (payload.portions && Number(payload.portions) > 0) {
        dishes[idx].portions = Math.min(Number(payload.portions), 10)
      }
    } else if (payload.op === 'removeDish' && idx >= 0) {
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
      inviteToken: role === 'guest' ? '' : state.inviteToken,
      ownerClaimCode: role === 'owner' ? state.ownerClaimCode : '',
      friendTaboos: role === 'guest' ? [] : state.friendTaboos || [],
      pantryStaples: role === 'owner' ? state.pantryStaples || null : null,
      hideDemoRecipes: role === 'guest' ? false : Boolean(state.hideDemoRecipes),
      tags: state.tags || [],
      recipes: role === 'guest' ? allRecipes.filter(r => r.isPublicDemo) : allRecipes,
      events: role === 'owner'
        ? state.events || []
        : role === 'friend'
          ? (state.events || []).filter(e => e.status !== 'done')
          : [],
      activeEventId: role === 'guest' ? '' : state.activeEventId || '',
    }
  }

  if (action === 'pushEvents' && (role === 'owner' || role === 'friend')) {
    if (Array.isArray(payload.events)) {
      state.events = payload.events
    }
    if (role === 'owner' && payload.activeEventId !== undefined) {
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

  if (action === 'pushSpaceMeta' && (role === 'owner' || role === 'friend')) {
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

  try {
    const result = await handleAction(payload, headerUid)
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
