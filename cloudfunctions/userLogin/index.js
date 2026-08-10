const cloud = require('wx-server-sdk')

cloud.init({ env: 'dyx0214-d4gg0btzz41aeafe8' })

const db = cloud.database()
const _ = db.command
const USERS = 'users'
const WHITELIST = 'user_whitelist'

function ok(data) {
  return { code: 0, data }
}

function fail(code, message, data) {
  return { code, message, data }
}

function normalizePermissions(role, permissions = {}) {
  const isAdmin = role === 'admin'
  return {
    canView: permissions.canView !== false || isAdmin,
    canEdit: !!permissions.canEdit || isAdmin,
    canManage: !!permissions.canManage || isAdmin
  }
}

function getRoleName(role) {
  if (role === 'admin') return '管理员'
  if (role === 'editor') return '维护成员'
  if (role === 'visitor') return '访问者'
  return '浏览成员'
}

exports.main = async (event = {}) => {
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  const unionid = wxContext.UNIONID || ''
  const now = db.serverDate()
  const profile = event.profile || {}

  if (!openid) {
    return fail(401, '无法获取微信用户 OpenID')
  }

  const userCount = await db.collection(USERS).where({ role: _.neq('visitor') }).count()
  const isFirstUser = userCount.total === 0
  const whitelistRes = await db.collection(WHITELIST).where({ openid }).limit(1).get()
  const whitelist = whitelistRes.data[0]
  const visitorRequested = event.action === 'visitor'

  if (!visitorRequested && !isFirstUser && (!whitelist || whitelist.status === 'disabled')) {
    return fail(403, '当前微信用户未加入白名单，请联系管理员', { openid, unionid })
  }

  const activeWhitelist = whitelist && whitelist.status !== 'disabled'
  const role = activeWhitelist
    ? (whitelist.role || 'viewer')
    : (visitorRequested ? 'visitor' : (isFirstUser ? 'admin' : 'viewer'))
  const permissions = role === 'visitor'
    ? { canView: false, canEdit: false, canManage: false }
    : normalizePermissions(role, whitelist && whitelist.permissions)
  const userInfo = {
    openid,
    unionid,
    nickName: (whitelist && whitelist.name) || profile.nickName || (role === 'visitor' ? '访问者' : '微信用户'),
    avatarUrl: profile.avatarUrl || '',
    company: (whitelist && whitelist.company) || '未设置',
    department: (whitelist && whitelist.department) || '未设置',
    role,
    roleName: getRoleName(role),
    permissions,
    deviceCount: 0,
    pendingOrders: 0,
    completedOrders: 0,
    status: 'active',
    lastLoginAt: now
  }

  const oldUser = await db.collection(USERS).where({ openid }).limit(1).get()
  if (oldUser.data.length) {
    await db.collection(USERS).doc(oldUser.data[0]._id).update({
      data: {
        ...userInfo,
        updatedAt: now
      }
    })
  } else {
    await db.collection(USERS).add({
      data: {
        ...userInfo,
        createdAt: now,
        updatedAt: now
      }
    })
  }

  if (isFirstUser && !whitelist && role === 'admin') {
    await db.collection(WHITELIST).add({
      data: {
        openid,
        unionid,
        name: userInfo.nickName,
        company: userInfo.company,
        department: userInfo.department,
        role: 'admin',
        permissions,
        status: 'active',
        createdAt: now,
        updatedAt: now,
        createdBy: openid
      }
    })
  }

  return ok(userInfo)
}
