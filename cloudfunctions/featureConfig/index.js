const cloud = require('wx-server-sdk')

cloud.init({ env: 'dyx0214-d4gg0btzz41aeafe8' })

const db = cloud.database()
const USERS = 'users'
const CONFIG = 'system_config'
const FEATURE_ID = 'feature_flags'

function ok(data) {
  return { code: 0, data }
}

function fail(code, message) {
  return { code, message }
}

async function getUser(openid) {
  const res = await db.collection(USERS).where({ openid, status: 'active' }).limit(1).get()
    .catch(() => ({ data: [] }))
  return res.data[0]
}

async function getFeatureFlags() {
  const res = await db.collection(CONFIG).doc(FEATURE_ID).get().catch(() => null)
  return {
    aiEnabled: !!(res && res.data && res.data.aiEnabled)
  }
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  const user = await getUser(OPENID)
  const action = event.action || 'get'

  if (action === 'get') {
    if (!user) return ok({ aiEnabled: false })
    return ok(await getFeatureFlags())
  }

  if (action === 'setAiEnabled') {
    if (!user || user.role !== 'admin') return fail(403, '仅管理员可设置 AI 功能')
    const aiEnabled = event.enabled === true
    await db.createCollection(CONFIG).catch(() => null)
    await db.collection(CONFIG).doc(FEATURE_ID).set({
      data: {
        aiEnabled,
        updatedAt: db.serverDate(),
        updatedBy: OPENID
      }
    })
    return ok({ aiEnabled })
  }

  return fail(400, '不支持的操作')
}
