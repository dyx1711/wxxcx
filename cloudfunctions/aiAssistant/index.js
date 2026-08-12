const cloud = require('wx-server-sdk')
const https = require('https')

cloud.init({ env: 'dyx0214-d4gg0btzz41aeafe8' })

const db = cloud.database()
const _ = db.command
const DEVICES = 'devices'
const WORKORDERS = 'repair_workorders'
const RECORDS = 'maintenance_records'
const USERS = 'users'
const AI_LOGS = 'ai_logs'
const CONFIG = 'system_config'
const FEATURE_ID = 'feature_flags'
const YUANQI_ENDPOINT = 'https://open.hunyuan.tencent.com/openapi/v1/agent/chat/completions'

const ACTIONS = {
  diagnoseFault: {
    title: 'AI 故障助手',
    prompt: '请基于设备档案、历史维修记录、近期工单和用户描述，输出可能原因、排查步骤、风险提示和建议处理顺序。'
  },
  maintenanceGuide: {
    title: 'AI 保养助手',
    prompt: '请基于设备参数、保养周期、维修指南和历史保养记录，输出本次保养项目、注意事项、建议备件和验收要点。'
  },
  summarizeWorkorder: {
    title: 'AI 工单摘要',
    prompt: '请基于工单信息、处理进度、工作留痕和图片说明，生成规范工单摘要：故障原因、处理动作、处理结果、后续建议。'
  },
  askKnowledge: {
    title: '设备知识库问答',
    prompt: '请基于设备运维知识库、当前系统数据和用户问题回答。无法从资料判断时，请明确说明需要人工确认。'
  },
  summarizeRecord: {
    title: 'AI 整理结论',
    prompt: '请基于维修保养记录内容，整理结论摘要、关键发现、后续建议和可沉淀的知识点。'
  }
}

function ok(data) {
  return { code: 0, data }
}

function fail(code, message, data) {
  return { code, message, data }
}

function nowText() {
  const date = new Date()
  const pad = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

async function getUser(openid) {
  const res = await db.collection(USERS).where({ openid, status: 'active' }).limit(1).get()
  return res.data[0]
}

function canView(user) {
  return user && (user.role === 'admin' || user.permissions && user.permissions.canView)
}

function canManage(user) {
  return user && user.role === 'admin'
}

async function isAiEnabled() {
  const res = await db.collection(CONFIG).doc(FEATURE_ID).get().catch(() => null)
  return !!(res && res.data && res.data.aiEnabled)
}

function displayName(user = {}) {
  return user.nickName || user.name || user.openid || '微信用户'
}

function compactText(value, max = 1200) {
  const text = String(value || '').replace(/\r/g, '').trim()
  return text.length > max ? `${text.slice(0, max)}...` : text
}

function formatList(title, list = [], formatter) {
  if (!list.length) return `${title}：暂无`
  return `${title}：\n${list.map((item, index) => `${index + 1}. ${formatter(item)}`).join('\n')}`
}

function summarizeDevice(device = {}) {
  if (!device._id) return '未关联设备'
  const guide = device.maintenanceGuide || {}
  return [
    `设备名称：${device.name || '-'}`,
    `设备编号：${device.code || '-'}`,
    `类型/型号：${device.typeLabel || device.type || '-'} / ${device.model || '-'}`,
    `厂家：${device.manufacturer || '-'}`,
    `位置：${[device.location, device.area, device.position].filter(Boolean).join(' · ') || '-'}`,
    `状态：${device.displayStatusLabel || device.status || '-'}`,
    `保养周期：${device.maintenanceCycleMonths || '-'}个月`,
    `上次保养：${device.maintenanceLastAtText || '-'}`,
    `下次保养：${device.maintenanceNextAtText || '-'}`,
    `关键参数：${compactText(device.parameters || device.power || '-', 500)}`,
    `维修指南：${compactText(guide.text || '-', 1000)}`
  ].join('\n')
}

function summarizeOrder(order = {}) {
  return [
    `工单号：${order.no || order._id || '-'}`,
    `标题：${order.title || '-'}`,
    `类型：${order.repairTypeLabel || order.typeLabel || order.repairType || '-'}`,
    `状态：${order.status || '-'}`,
    `优先级：${order.priority || '-'}`,
    `设备：${order.deviceName || '-'}`,
    `位置：${order.location || '-'}`,
    `故障类型：${order.faultType || '-'}`,
    `期望完成：${order.deadline || '-'}`,
    `报修描述：${compactText(order.description || '-', 1000)}`,
    `处理人：${order.assigneeName || '待派工'}`,
    `工作留痕：${formatTrace(order.traces)}`
  ].join('\n')
}

function formatTrace(traces = []) {
  if (!Array.isArray(traces) || !traces.length) return '暂无'
  return traces.slice(-5).map(trace => (
    `${trace.createdAtText || ''} ${trace.createdByName || ''}：${compactText(trace.content || '仅上传图片', 500)}`
  )).join('\n')
}

function summarizeRecord(record = {}) {
  return [
    `设备：${record.deviceName || '-'}`,
    `记录类型：${record.type || '-'}`,
    `日期：${record.date || '-'}`,
    `操作人：${record.operator || '-'}`,
    `结果：${record.result || '-'}`,
    `内容：${compactText(record.content || '-', 1200)}`
  ].join('\n')
}

async function getDeviceById(id) {
  if (!id) return null
  const res = await db.collection(DEVICES).doc(id).get().catch(() => null)
  if (!res || !res.data || res.data.deleted) return null
  return res.data
}

async function getOrderById(id) {
  if (!id) return null
  const res = await db.collection(WORKORDERS).doc(id).get().catch(() => null)
  if (!res || !res.data || res.data.deleted) return null
  return res.data
}

async function getRecordById(id) {
  if (!id) return null
  const res = await db.collection(RECORDS).doc(id).get().catch(() => null)
  if (!res || !res.data || res.data.deleted) return null
  return res.data
}

async function getRecentOrders(device) {
  if (!device || !device._id) return []
  const tasks = [
    db.collection(WORKORDERS).where({
      deleted: _.neq(true),
      deviceId: device._id
    }).orderBy('updatedAt', 'desc').limit(8).get().catch(() => ({ data: [] }))
  ]
  if (device.name) {
    tasks.push(db.collection(WORKORDERS).where({
      deleted: _.neq(true),
      deviceName: device.name
    }).orderBy('updatedAt', 'desc').limit(8).get().catch(() => ({ data: [] })))
  }
  const map = {}
  const results = await Promise.all(tasks)
  results.forEach(res => {
    ;(res.data || []).forEach(item => {
      if (item._id) map[item._id] = item
    })
  })
  return Object.keys(map).map(id => map[id]).slice(0, 8)
}

async function getRecentRecords(device) {
  if (!device || !device._id) return []
  const tasks = [
    db.collection(RECORDS).where({
      deleted: _.neq(true),
      deviceId: device._id
    }).orderBy('date', 'desc').limit(8).get().catch(() => ({ data: [] }))
  ]
  if (device.name) {
    tasks.push(db.collection(RECORDS).where({
      deleted: _.neq(true),
      deviceName: device.name
    }).orderBy('date', 'desc').limit(8).get().catch(() => ({ data: [] })))
  }
  const map = {}
  const results = await Promise.all(tasks)
  results.forEach(res => {
    ;(res.data || []).forEach(item => {
      if (item._id) map[item._id] = item
    })
  })
  return Object.keys(map).map(id => map[id]).slice(0, 8)
}

async function getKnowledgeSnapshot() {
  const [devicesRes, ordersRes, recordsRes] = await Promise.all([
    db.collection(DEVICES).where({ deleted: _.neq(true) }).field({
      _id: true,
      name: true,
      type: true,
      typeLabel: true,
      location: true,
      status: true,
      maintenanceNextAtText: true
    }).limit(30).get().catch(() => ({ data: [] })),
    db.collection(WORKORDERS).where({ deleted: _.neq(true) }).field({
      _id: true,
      title: true,
      deviceName: true,
      repairTypeLabel: true,
      status: true,
      faultType: true,
      updatedAtText: true
    }).orderBy('updatedAt', 'desc').limit(10).get().catch(() => ({ data: [] })),
    db.collection(RECORDS).where({ deleted: _.neq(true) }).field({
      _id: true,
      deviceName: true,
      type: true,
      result: true,
      date: true
    }).orderBy('date', 'desc').limit(10).get().catch(() => ({ data: [] }))
  ])
  return [
    formatList('设备概览', devicesRes.data || [], item => `${item.name || '-'}｜${item.typeLabel || item.type || '-'}｜${item.location || '-'}｜${item.status || '-'}｜下次保养 ${item.maintenanceNextAtText || '-'}`),
    formatList('近期工单', ordersRes.data || [], item => `${item.deviceName || '-'}｜${item.title || '-'}｜${item.repairTypeLabel || '-'}｜${item.status || '-'}｜${item.faultType || '-'}`),
    formatList('近期维修保养记录', recordsRes.data || [], item => `${item.date || '-'}｜${item.deviceName || '-'}｜${item.type || '-'}｜${item.result || '-'}`)
  ].join('\n\n')
}

async function buildContext(action, event = {}) {
  const input = compactText(event.input || event.question || event.description || '', 1500)
  const parts = [`用户输入：${input || '无补充输入'}`]
  const related = {}

  if (action === 'diagnoseFault' || action === 'maintenanceGuide') {
    const device = await getDeviceById(event.deviceId)
    if (!device) throw fail(404, '设备不存在')
    const [orders, records] = await Promise.all([getRecentOrders(device), getRecentRecords(device)])
    related.deviceId = device._id
    parts.push(`设备档案：\n${summarizeDevice(device)}`)
    parts.push(formatList('近期工单', orders, summarizeOrder))
    parts.push(formatList('历史维修保养记录', records, summarizeRecord))
  }

  if (action === 'summarizeWorkorder') {
    const order = await getOrderById(event.workorderId || event.id)
    if (!order) throw fail(404, '工单不存在')
    const device = await getDeviceById(order.deviceId)
    related.workorderId = order._id
    if (device) related.deviceId = device._id
    parts.push(`工单详情：\n${summarizeOrder(order)}`)
    if (device) parts.push(`关联设备：\n${summarizeDevice(device)}`)
  }

  if (action === 'summarizeRecord') {
    const record = await getRecordById(event.recordId || event.id)
    if (!record) throw fail(404, '记录不存在')
    const device = await getDeviceById(record.deviceId)
    related.recordId = record._id
    if (device) related.deviceId = device._id
    parts.push(`维修保养记录：\n${summarizeRecord(record)}`)
    if (device) parts.push(`关联设备：\n${summarizeDevice(device)}`)
  }

  if (action === 'askKnowledge') {
    parts.push(`系统数据摘要：\n${await getKnowledgeSnapshot()}`)
  }

  return { context: parts.join('\n\n'), related }
}

function yuanqiRequest(payload, appKey) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload)
    const req = https.request(YUANQI_ENDPOINT, {
      method: 'POST',
      headers: {
        'X-Source': 'openapi',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${appKey}`,
        'Content-Length': Buffer.byteLength(body)
      },
      timeout: 60000
    }, res => {
      let data = ''
      res.on('data', chunk => { data += chunk })
      res.on('end', () => {
        let parsed = null
        try {
          parsed = data ? JSON.parse(data) : {}
        } catch (e) {
          return reject(new Error(`元器返回解析失败：${data.slice(0, 120)}`))
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error(parsed.error && parsed.error.message || parsed.message || `元器请求失败：${res.statusCode}`))
        }
        resolve(parsed)
      })
    })
    req.on('timeout', () => {
      req.destroy(new Error('元器响应超时'))
    })
    req.on('error', reject)
    req.write(body)
    req.end()
  })
}

function extractAnswer(response = {}) {
  const choice = response.choices && response.choices[0]
  if (choice && choice.message && choice.message.content) {
    return typeof choice.message.content === 'string'
      ? choice.message.content
      : JSON.stringify(choice.message.content)
  }
  if (response.answer) return response.answer
  if (response.output) return typeof response.output === 'string' ? response.output : JSON.stringify(response.output)
  if (response.content) return response.content
  return JSON.stringify(response)
}

async function callYuanqi(action, context, user) {
  const appId = process.env.YUANQI_APP_ID || process.env.YUANQI_ASSISTANT_ID || ''
  const appKey = process.env.YUANQI_APP_KEY || process.env.YUANQI_TOKEN || ''
  if (!appId || !appKey) {
    throw new Error('未配置 YUANQI_APP_ID 或 YUANQI_APP_KEY')
  }
  const meta = ACTIONS[action]
  const prompt = [
    '你是设备全生命周期管理系统的 AI 运维助手。回答必须谨慎、可执行、结构清晰。',
    '所有建议仅供运维人员参考，涉及安全、停机、拆装、电气操作时必须提醒人工确认和执行安全规程。',
    meta.prompt,
    '',
    '业务上下文如下：',
    context
  ].join('\n')

  const response = await yuanqiRequest({
    assistant_id: appId,
    user_id: user.openid || 'unknown',
    stream: false,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: prompt
          }
        ]
      }
    ]
  }, appKey)
  return {
    answer: extractAnswer(response),
    raw: response
  }
}

async function writeLog(data) {
  await db.createCollection(AI_LOGS).catch(() => null)
  return db.collection(AI_LOGS).add({
    data: {
      ...data,
      createdAt: db.serverDate(),
      createdAtText: nowText()
    }
  }).catch(err => {
    console.warn('write ai log failed', err)
    return null
  })
}

async function listLogs(event = {}) {
  await db.createCollection(AI_LOGS).catch(() => null)
  const pageSize = Math.min(Math.max(Number(event.pageSize || 30), 1), 100)
  const res = await db.collection(AI_LOGS).orderBy('createdAt', 'desc').limit(pageSize).get()
  return ok({
    list: res.data.map(item => ({
      ...item,
      id: item._id
    }))
  })
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  const user = await getUser(OPENID)
  const action = event.action || 'askKnowledge'

  if (!canView(user)) return fail(403, '无 AI 助手使用权限')
  if (!await isAiEnabled()) return fail(403, 'AI 功能当前已关闭')
  if (action === 'logs') {
    if (!canManage(user)) return fail(403, '仅管理员可查看 AI 记录')
    return listLogs(event)
  }

  if (!ACTIONS[action]) return fail(400, '不支持的 AI 助手类型')

  let related = {}
  let context = ''
  try {
    const built = await buildContext(action, event)
    related = built.related
    context = built.context
    const result = await callYuanqi(action, context, { ...user, openid: OPENID })
    await writeLog({
      action,
      actionTitle: ACTIONS[action].title,
      input: compactText(event.input || event.question || event.description || '', 1500),
      answer: compactText(result.answer, 8000),
      related,
      userOpenid: OPENID,
      userName: displayName(user),
      status: 'success'
    })
    return ok({
      action,
      title: ACTIONS[action].title,
      answer: result.answer,
      related
    })
  } catch (err) {
    const message = err && err.message || 'AI 助手调用失败'
    await writeLog({
      action,
      actionTitle: ACTIONS[action].title,
      input: compactText(event.input || event.question || event.description || '', 1500),
      answer: '',
      related,
      userOpenid: OPENID,
      userName: displayName(user),
      status: 'failed',
      error: message
    })
    if (err && err.code) return err
    return fail(500, message)
  }
}
