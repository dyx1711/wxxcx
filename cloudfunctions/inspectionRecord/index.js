const cloud = require('wx-server-sdk')

cloud.init({ env: 'dyx0214-d4gg0btzz41aeafe8' })

const db = cloud.database()
const _ = db.command
const RECORDS = 'inspection_records'
const USERS = 'users'
const DEVICES = 'devices'
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000

function ok(data) {
  return { code: 0, data }
}

function fail(code, message) {
  return { code, message }
}

async function getUser(openid) {
  const res = await db.collection(USERS).where({ openid, status: 'active' }).limit(1).get()
  return res.data[0]
}

function canInspect(user) {
  return user && ['admin', 'editor', 'viewer'].includes(user.role)
}

function canViewRecords(user) {
  return user && (user.role === 'admin' || user.role === 'editor')
}

function normalizeStatus(value) {
  return value === 'abnormal' ? 'abnormal' : (value === 'normal' ? 'normal' : '')
}

function formatChinaDateTime(timestamp) {
  const date = new Date(timestamp + 8 * 60 * 60 * 1000)
  const pad = value => String(value).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
}

function normalizeSortText(value = '') {
  return String(value)
    .replace(/[０-９]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xFEE0))
    .replace(/\s+/g, '')
    .trim()
}

function naturalCompare(a = '', b = '') {
  return normalizeSortText(a).localeCompare(normalizeSortText(b), 'zh-Hans-CN', {
    numeric: true,
    sensitivity: 'base'
  })
}

function buildDeviceLookup(devices = []) {
  return devices.reduce((lookup, device) => {
    if (device._id) lookup.byId[device._id] = device
    if (device.name && !lookup.byName[device.name]) lookup.byName[device.name] = device
    return lookup
  }, { byId: {}, byName: {} })
}

function enrichRecordDevice(record = {}, lookup) {
  const device = record.deviceId && lookup.byId[record.deviceId] ||
    record.deviceName && lookup.byName[record.deviceName] || {}
  return {
    ...record,
    deviceType: device.type || record.deviceType || '未分类',
    location: device.location || record.location || '未设置地点',
    area: device.area || record.area || '',
    position: device.position || record.position || ''
  }
}

function pickImages(images) {
  if (!Array.isArray(images)) return []
  return images.slice(0, 3).map(image => ({
    name: String(image.name || '').trim(),
    fileID: String(image.fileID || '').trim(),
    size: Math.max(Number(image.size || 0), 0),
    type: 'image',
    captureSource: String(image.captureSource || '').trim()
  }))
}

function validCameraImages(images) {
  return images.length > 0 && images.length <= 3 && images.every(image => (
    image.fileID && image.captureSource === 'camera'
  ))
}

async function addImageAccessUrls(records = []) {
  const fileIDs = Array.from(new Set(records.flatMap(record => (
    (record.images || []).map(image => image.fileID).filter(Boolean)
  ))))
  if (!fileIDs.length) return records

  const urlMap = {}
  for (let i = 0; i < fileIDs.length; i += 50) {
    const result = await cloud.getTempFileURL({ fileList: fileIDs.slice(i, i + 50) })
      .catch(() => ({ fileList: [] }))
    ;(result.fileList || []).forEach(file => {
      if (file.fileID && file.tempFileURL) urlMap[file.fileID] = file.tempFileURL
    })
  }

  return records.map(record => ({
    ...record,
    images: (record.images || []).map(image => ({
      ...image,
      url: urlMap[image.fileID] || image.fileID
    }))
  }))
}

function recordType(record = {}) {
  return record.deviceType || '未分类'
}

function sortRecords(a, b) {
  const typeDiff = naturalCompare(recordType(a), recordType(b))
  if (typeDiff !== 0) return typeDiff
  return Number(b.checkInAtMs || 0) - Number(a.checkInAtMs || 0)
}

async function deleteCloudFiles(fileIDs = []) {
  const uniqueFileIDs = Array.from(new Set(fileIDs.filter(Boolean)))
  for (let i = 0; i < uniqueFileIDs.length; i += 50) {
    const result = await cloud.deleteFile({ fileList: uniqueFileIDs.slice(i, i + 50) })
    const failed = (result.fileList || []).filter(file => file.status !== 0 && file.status !== -503003)
    if (failed.length) throw new Error('部分巡视照片删除失败，将在下次清理时重试')
  }
  return uniqueFileIDs.length
}

async function cleanupExpiredRecords() {
  const cutoff = Date.now() - RETENTION_MS
  let deletedRecords = 0
  let deletedFiles = 0

  for (let batch = 0; batch < 20; batch += 1) {
    const res = await db.collection(RECORDS).where({
      checkInAtMs: _.lt(cutoff)
    }).field({
      _id: true,
      images: true
    }).limit(100).get().catch(() => ({ data: [] }))
    const records = res.data || []
    if (!records.length) break

    const fileIDs = records.flatMap(record => (
      (record.images || []).map(image => image.fileID).filter(Boolean)
    ))
    try {
      deletedFiles += await deleteCloudFiles(fileIDs)
    } catch (error) {
      console.error('inspection expired photo cleanup failed', error)
      break
    }

    const results = await Promise.all(records.map(record => (
      db.collection(RECORDS).doc(record._id).remove()
        .then(() => 1)
        .catch(error => {
          console.error('inspection expired record cleanup failed', record._id, error)
          return 0
        })
    )))
    deletedRecords += results.reduce((sum, count) => sum + count, 0)
    if (records.length < 100) break
  }

  return { deletedRecords, deletedFiles, cutoff }
}

exports.main = async (event = {}) => {
  const action = event.action || 'list'
  const isTimer = event.Type === 'Timer' || event.type === 'timer'
  if (isTimer) {
    const cleanup = await cleanupExpiredRecords()
    return ok(cleanup)
  }

  const { OPENID } = cloud.getWXContext()
  const user = await getUser(OPENID)
  if (action === 'list' && !canViewRecords(user)) return fail(403, '仅管理员和维护成员可查看巡视记录')
  if (action === 'create' && !canInspect(user)) return fail(403, '无巡视打卡权限')
  if (!['list', 'create'].includes(action)) return fail(400, '不支持的操作')
  await cleanupExpiredRecords().catch(error => {
    console.error('inspection opportunistic cleanup failed', error)
  })

  if (action === 'list') {
    const res = await db.collection(RECORDS).where({ deleted: _.neq(true) })
      .limit(1000).get()
    const devicesRes = await db.collection(DEVICES).where({ deleted: _.neq(true) }).field({
      _id: true,
      name: true,
      type: true,
      location: true,
      area: true,
      position: true
    }).limit(1000).get().catch(() => ({ data: [] }))
    const lookup = buildDeviceLookup(devicesRes.data || [])
    const allRecords = (res.data || []).map(item => (
      enrichRecordDevice({ ...item, id: item._id }, lookup)
    ))
    const locations = Array.from(new Set(allRecords.map(item => item.location).filter(Boolean)))
      .sort(naturalCompare)
    const types = Array.from(new Set(allRecords.map(recordType).filter(Boolean)))
      .sort(naturalCompare)

    let records = allRecords
    if (event.deviceId) records = records.filter(item => item.deviceId === event.deviceId)
    if (event.location && event.location !== '全部') {
      records = records.filter(item => item.location === event.location)
    }
    if (event.type && event.type !== '全部') {
      records = records.filter(item => recordType(item) === event.type)
    }
    records.sort(sortRecords)
    const list = await addImageAccessUrls(records)
    return ok({
      list,
      total: list.length,
      locations: ['全部', ...locations],
      types: ['全部', ...types]
    })
  }

  if (action === 'create') {
    const input = event.record || {}
    const deviceId = String(input.deviceId || '').trim()
    const status = normalizeStatus(input.status)
    const issueDescription = String(input.issueDescription || '').trim().slice(0, 500)
    const images = pickImages(input.images)

    if (!deviceId) return fail(400, '缺少设备 ID')
    if (!status) return fail(400, '请选择设备状态')
    if (status === 'abnormal' && !issueDescription) return fail(400, '设备异常时必须填写问题描述')
    if (!validCameraImages(images)) return fail(400, '请使用现场拍照并至少上传一张照片')

    const deviceRes = await db.collection(DEVICES).doc(deviceId).get().catch(() => null)
    const device = deviceRes && deviceRes.data
    if (!device || device.deleted) return fail(404, '设备不存在')

    const timestamp = Date.now()
    const record = {
      deviceId,
      deviceName: device.name || '',
      deviceCode: device.code || '',
      deviceType: device.type || '未分类',
      location: device.location || '',
      area: device.area || '',
      position: device.position || '',
      status,
      statusLabel: status === 'abnormal' ? '异常' : '正常',
      issueDescription: status === 'abnormal' ? issueDescription : '',
      images,
      inspectorOpenid: OPENID,
      inspectorName: user.nickName || user.name || '微信用户',
      checkInAt: db.serverDate(),
      checkInAtMs: timestamp,
      checkInAtText: formatChinaDateTime(timestamp),
      deleted: false,
      createdAt: db.serverDate(),
      createdBy: OPENID
    }
    try {
      const addRes = await db.collection(RECORDS).add({ data: record })
      return ok({ id: addRes._id, checkInAtText: record.checkInAtText })
    } catch (error) {
      console.error('inspection record create failed', error)
      const message = error && (error.errMsg || error.message) || ''
      if (message.includes('collection') && (message.includes('not exist') || message.includes('不存在'))) {
        return fail(500, '云数据库缺少 inspection_records 集合，请先创建该集合')
      }
      return fail(500, message ? `巡视记录保存失败：${message.slice(0, 100)}` : '巡视记录保存失败')
    }
  }

  return fail(400, '不支持的操作')
}
