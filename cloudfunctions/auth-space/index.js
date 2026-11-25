const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

/**
 * 极简三态角色解析与邀请口令加入云函数
 * event.action: 'resolveRole' | 'joinWithInvite'
 */
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext()
  const ownerOpenid = process.env.OWNER_OPENID || ''

  if (ownerOpenid && OPENID === ownerOpenid) {
    return { role: 'owner', openid: OPENID }
  }

  const membersCol = db.collection('members')

  if (event.action === 'joinWithInvite' && event.inviteToken) {
    const spaceRes = await db
      .collection('kitchen_space')
      .where({ invite_token: event.inviteToken })
      .limit(1)
      .get()

    if (spaceRes.data.length === 0) {
      return { ok: false, message: '邀请口令无效或已过期' }
    }

    const exist = await membersCol.where({ openid: OPENID }).limit(1).get()
    if (exist.data.length === 0) {
      await membersCol.add({
        data: {
          space_id: spaceRes.data[0]._id,
          openid: OPENID,
          role: 'friend',
          nickname: event.nickname || '受邀好友',
          joined_at: db.serverDate(),
        },
      })
    }
    return { ok: true, role: 'friend', openid: OPENID }
  }

  const memberHit = await membersCol.where({ openid: OPENID }).limit(1).get()
  if (memberHit.data.length > 0) {
    return { role: 'friend', openid: OPENID }
  }

  return { role: 'guest', openid: OPENID }
}
