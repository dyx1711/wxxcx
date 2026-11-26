const cloud = require('wx-server-sdk')
cloud.init({ env: 'dyx0214-d4gg0btzz41aeafe8' })
const db = cloud.database()
const APPLICATIONS = 'visitor_applications'
const RECORDS = 'visitor_access_records'
const ok = data => ({ code: 0, data })
const fail = (code, message) => ({ code, message })

async function ownApplication(openid, sessionId) {
  const result = await db.collection(APPLICATIONS).where({ _id: `${openid}_${sessionId}` }).limit(1).get()
  return result.data[0] || null
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  if (!OPENID && event.Type !== 'Timer' && event.type !== 'timer') return fail(401, '无法获取微信身份')
  if ((event.Type === 'Timer' || event.type === 'timer') && !OPENID) {
    let removed = 0
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
    for (let batch = 0; batch < 20; batch++) {
      const result = await db.collection(APPLICATIONS).where({ updatedAt: db.command.lt(cutoff) }).limit(100).get()
      if (!result.data.length) break
      for (const item of result.data) { await db.collection(APPLICATIONS).doc(item._id).remove(); removed++ }
    }
    return ok({ removed })
  }
  const action = event.action || 'status'
  const sessionId = String(event.sessionId || '')
  if (['status', 'submit'].includes(action) && !/^[a-zA-Z0-9-]{8,60}$/.test(sessionId)) return fail(400, '请重新进入小程序后申请')
  if (action === 'status') {
    const item = await ownApplication(OPENID, sessionId)
    return ok(item ? { name: item.name, department: item.department, status: item.status } : { status: 'none' })
  }
  if (action === 'submit') {
    const name = typeof event.name === 'string' ? event.name.trim() : ''
    const department = typeof event.department === 'string' ? event.department.trim() : ''
    if (!name || !department || name.length > 30 || department.length > 60) {
      return fail(400, '请填写姓名（最多30字）和部门（最多60字）')
    }
    return db.runTransaction(async transaction => {
      const collection = transaction.collection(APPLICATIONS)
      const result = await collection.doc(`${OPENID}_${sessionId}`).get().catch(error => {
        if (/not exist|不存在|not found/i.test(error.message || error.errMsg || '')) return { data: null }
        throw error
      })
      const old = result.data
      if (old && ['pending', 'approved'].includes(old.status)) return ok({ status: old.status })
      await collection.doc(`${OPENID}_${sessionId}`).set({ data: {
        openid: OPENID, sessionId, name, department, status: 'pending',
        createdAt: old && old.createdAt || db.serverDate(), updatedAt: db.serverDate()
      } })
      return ok({ status: 'pending' })
    })
  }

  // 管理身份取自云端，不接受客户端传入的角色或 OpenID。
  const users = await db.collection('users').where({ openid: OPENID, status: 'active', role: 'admin' }).limit(1).get()
  if (!users.data.length) return fail(403, '仅管理员可管理访问申请和记录')
  if (action === 'summary') {
    const result = await db.collection(APPLICATIONS).where({ status: 'pending' }).count()
    return ok({ pending: result.total })
  }
  if (action === 'applications' || action === 'records') {
    const page = Math.max(1, Math.floor(Number(event.page) || 1))
    const collection = db.collection(action === 'applications' ? APPLICATIONS : RECORDS)
    const result = await collection.orderBy(action === 'applications' ? 'updatedAt' : 'createdAt', 'desc')
      .skip((page - 1) * 20).limit(21).get()
    return ok({ list: result.data.slice(0, 20), hasMore: result.data.length > 20 })
  }
  if (!event.id || typeof event.id !== 'string') return fail(400, '缺少记录 ID')
  if (action === 'approve' || action === 'reject') {
    const result = await db.collection(APPLICATIONS).where({ _id: event.id, status: 'pending' }).update({ data: {
      status: action === 'approve' ? 'approved' : 'rejected',
      reviewedBy: OPENID, reviewedAt: db.serverDate(), updatedAt: db.serverDate()
    } })
    if (!result.stats.updated) return fail(409, '该申请已处理，请刷新')
    return ok({})
  }
  if (action === 'retain') {
    if (typeof event.retained !== 'boolean') return fail(400, '保留状态无效')
    await db.collection(RECORDS).doc(event.id).update({ data: {
      retained: event.retained, managedBy: OPENID, updatedAt: db.serverDate()
    } })
    return ok({})
  }
  if (action === 'deleteRecord') {
    const result = await db.collection(RECORDS).where({ _id: event.id }).remove()
    if (!result.stats.removed) return fail(409, '记录已保留或已删除，请先取消保留')
    return ok({})
  }
  return fail(400, '不支持的操作')
}
