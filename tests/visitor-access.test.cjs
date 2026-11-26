const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')

function environment() {
  let current = 'visitor-1'
  let nextId = 0
  const tables = { users: [{ _id: 'admin-user', openid: 'admin', role: 'admin', status: 'active' }],
    user_whitelist: [], visitor_applications: [], visitor_access_records: [] }
  const matches = (row, query) => Object.entries(query).every(([key, value]) =>
    value && value.neq !== undefined ? row[key] !== value.neq : row[key] === value)
  function collection(name) {
    const rows = tables[name] || (tables[name] = [])
    let query = {}, offset = 0, limit = Infinity, id
    const selected = () => rows.filter(row => id === undefined ? matches(row, query) : row._id === id)
    const api = {
      where(value) { query = value; return api },
      doc(value) { id = value; return api },
      field() { return api }, orderBy() { return api },
      limit(value) { limit = value; return api }, skip(value) { offset = value; return api },
      async get() {
        if (id !== undefined) {
          const row = selected()[0]
          if (!row) throw new Error('document does not exist')
          return { data: { ...row } }
        }
        return { data: selected().slice(offset, offset + limit).map(row => ({ ...row })) }
      },
      async count() { return { total: selected().length } },
      async set({ data }) {
        const old = selected()[0]
        if (old) rows.splice(rows.indexOf(old), 1)
        rows.push({ ...data, _id: id })
      },
      async add({ data }) { rows.push({ ...data, _id: String(++nextId) }) },
      async update({ data }) { const found = selected(); found.forEach(row => Object.assign(row, data)); return { stats: { updated: found.length } } },
      async remove() { const found = selected(); found.forEach(row => rows.splice(rows.indexOf(row), 1)); return { stats: { removed: found.length } } }
    }
    return api
  }
  const db = { collection, command: { neq: value => ({ neq: value }) }, serverDate: () => '2026-11-26T08:00:00.000Z',
    runTransaction: callback => callback({ collection }) }
  const cloud = { init() {}, database: () => db, getWXContext: () => ({ OPENID: current }) }
  function load(name) {
    const context = vm.createContext({ require: () => cloud, exports: {}, console })
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../cloudfunctions', name, 'index.js'), 'utf8'), context)
    return { call: event => context.exports.main({ sessionId: 'session-one', ...event }), context }
  }
  return { tables, load, as(openid) { current = openid } }
}

test('必须填报并获批；重复提交不覆盖审批，拒绝后可重新申请', async () => {
  const env = environment(), access = env.load('visitorAccess').call, login = env.load('userLogin').call
  assert.equal((await login({ action: 'visitor' })).code, 403)
  assert.equal((await access({ action: 'submit', name: ' ', department: '部门' })).code, 400)
  assert.equal((await access({ action: 'submit', name: '张三', department: '技术部', openid: 'someone-else', status: 'approved' })).data.status, 'pending')
  assert.equal(env.tables.visitor_applications[0].openid, 'visitor-1')
  assert.equal((await login({ action: 'visitor' })).code, 403)
  env.as('admin')
  assert.equal((await access({ action: 'summary' })).data.pending, 1)
  assert.equal((await access({ action: 'reject', id: 'visitor-1_session-one' })).code, 0)
  env.as('visitor-1')
  assert.equal((await login({ action: 'visitor' })).code, 403)
  await access({ action: 'submit', name: '张三', department: '运维部' })
  env.as('admin')
  assert.equal((await access({ action: 'approve', id: 'visitor-1_session-one' })).code, 0)
  assert.equal((await access({ action: 'reject', id: 'visitor-1_session-one' })).code, 409)
  env.as('visitor-1')
  assert.equal((await access({ action: 'submit', name: '替换姓名', department: '替换部门' })).data.status, 'approved')
  const result = await login({ action: 'visitor' })
  assert.equal(result.code, 0)
  assert.equal(result.data.role, 'visitor')
  assert.equal(result.data.visitorApproved, true)
  assert.equal(result.data.department, '运维部')
  assert.equal(result.data.permissions.canView, false)
  assert.equal(env.tables.visitor_access_records.length, 1)
  assert.equal(env.tables.visitor_access_records[0].name, '张三')
  assert.equal((await login({ action: 'visitor' })).code, 403)
  assert.equal((await access({ action: 'status', sessionId: 'session-two' })).data.status, 'none')
  assert.equal((await login({ action: 'visitor', sessionId: 'session-two' })).code, 403)
  await access({ action: 'submit', sessionId: 'session-two', name: '张三', department: '运维部' })
  assert.equal(env.tables.visitor_applications.length, 2)
  env.as('admin')
  await access({ action: 'approve', id: 'visitor-1_session-two' })
  env.as('visitor-1')
  assert.equal((await login({ action: 'visitor', sessionId: 'session-two' })).code, 0)
  assert.equal(env.tables.visitor_access_records.length, 2)
})

test('只有管理员可审批和手动删除访问记录', async () => {
  const env = environment(), access = env.load('visitorAccess').call
  for (const action of ['summary', 'applications', 'records', 'approve', 'reject', 'retain', 'deleteRecord']) {
    assert.equal((await access({ action, id: 'x', role: 'admin', openid: 'admin' })).code, 403)
  }
  env.tables.users.push({ _id: 'editor', openid: 'editor', role: 'editor', status: 'active' })
  env.as('editor')
  assert.equal((await access({ action: 'records' })).code, 403)
  env.tables.visitor_access_records.push({ _id: 'record', name: '张三', retained: false })
  env.as('admin')
  assert.equal((await access({ action: 'retain', id: 'record', retained: true })).code, 0)
  assert.equal((await access({ action: 'deleteRecord', id: 'record' })).code, 0)
  assert.equal(env.tables.visitor_access_records.length, 0)
})

test('原有未审批访客在云端不能读取首页、目录或设备详情', async () => {
  const env = environment()
  env.tables.users.push({ _id: 'old', openid: 'visitor-1_session-one', role: 'visitor', status: 'active', permissions: { canView: true } })
  for (const name of ['homeDashboard', 'deviceDirectorySearch']) {
    const { call } = env.load(name)
    assert.equal((await call({ action: 'list' })).code, 403)
    assert.equal((await call({ action: 'detail', id: 'private-device' })).code, 403)
  }
})

test('访客认证一小时到期后云端拒绝读取', () => {
  const env = environment()
  for (const name of ['homeDashboard', 'deviceDirectorySearch']) {
    const { context } = env.load(name)
    context.user = { role: 'visitor', visitorApproved: true, visitorExpiresAt: Date.now() + 3600000 }
    assert.equal(vm.runInContext('canView(user)', context), true)
    context.user.visitorExpiresAt = Date.now() - 1
    assert.equal(vm.runInContext('canView(user)', context), false)
  }
})
