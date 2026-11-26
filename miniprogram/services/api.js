const { request } = require('../utils/request')

const memoryCache = {}
const pendingRequests = {}

function cacheKey(name, data = {}) {
  const user = getApp().globalData.userInfo
  return `${user && user.openid || ''}:${user && user.role || ''}:${name}:${JSON.stringify(data)}`
}

function callCloud(name, data = {}) {
  return wx.cloud.callFunction({ name, data }).then(res => res.result)
}

function callCloudCached(name, data = {}, maxAge = 20000) {
  const key = cacheKey(name, data)
  const now = Date.now()
  const cached = memoryCache[key]
  if (cached && now - cached.time < maxAge) {
    return Promise.resolve(cached.result)
  }
  if (pendingRequests[key]) {
    return pendingRequests[key]
  }
  pendingRequests[key] = callCloud(name, data)
    .then(result => {
      memoryCache[key] = { time: Date.now(), result }
      return result
    })
    .finally(() => {
      delete pendingRequests[key]
    })
  return pendingRequests[key]
}

function getCachedCloud(name, data = {}, maxAge = 20000) {
  const cached = memoryCache[cacheKey(name, data)]
  if (!cached || Date.now() - cached.time >= maxAge) return null
  return cached.result
}

function clearReadCache() {
  Object.keys(memoryCache).forEach(key => {
    delete memoryCache[key]
  })
}

function mutateCloud(name, data = {}) {
  return callCloud(name, data).then(result => {
    clearReadCache()
    return result
  })
}

function login(profile = {}) {
  return mutateCloud('userLogin', { profile })
}

function enterVisitor() {
  return mutateCloud('userLogin', { action: 'visitor', sessionId: getApp().globalData.visitorSessionId })
}

function getHomeData() {
  return callCloudCached('homeDashboard', {}, 15000)
}

function getDevices(params) {
  return callCloudCached('deviceDirectorySearch', { action: 'list', ...params }, 20000)
}

function getDeviceDetail(id) {
  return callCloudCached('deviceDirectorySearch', { action: 'detail', id }, 45000)
}

function getCachedDeviceDetail(id) {
  return getCachedCloud('deviceDirectorySearch', { action: 'detail', id }, 45000)
}

function prefetchDeviceDetail(id) {
  return getDeviceDetail(id).catch(() => null)
}

function saveDevice(device) {
  return mutateCloud('deviceArchiveEdit', { action: device.id || device._id ? 'update' : 'create', device })
}

function deleteDevice(id) {
  return mutateCloud('deviceArchiveEdit', { action: 'delete', id })
}

function getWorkorders(params) {
  return callCloudCached('repairWorkOrder', { action: 'list', ...params }, 15000)
}

function getWorkorderDetail(id) {
  return callCloudCached('repairWorkOrder', { action: 'detail', id }, 30000)
}

function getCachedWorkorderDetail(id) {
  return getCachedCloud('repairWorkOrder', { action: 'detail', id }, 30000)
}

function prefetchWorkorderDetail(id) {
  return getWorkorderDetail(id).catch(() => null)
}

function saveWorkorder(order) {
  return mutateCloud('repairWorkOrder', { action: order.id || order._id ? 'update' : 'create', order })
}

function dispatchWorkorder(id, assigneeOpenid) {
  return mutateCloud('repairWorkOrder', { action: 'dispatch', id, assigneeOpenid })
}

function startWorkorder(id) {
  return mutateCloud('repairWorkOrder', { action: 'start', id })
}

function completeWorkorder(id, trace) {
  return mutateCloud('repairWorkOrder', { action: 'complete', id, trace })
}

function deleteWorkorder(id) {
  return mutateCloud('repairWorkOrderDelete', { id })
}

function getAssignableUsers() {
  return callCloudCached('repairWorkOrder', { action: 'assignableUsers' }, 30000)
}

function getMaintenanceRecords(params = {}) {
  return callCloudCached('maintenanceRecordEdit', { action: 'list', ...params }, 20000)
}

function getCachedMaintenanceRecords(params = {}) {
  return getCachedCloud('maintenanceRecordEdit', { action: 'list', ...params }, 20000)
}

function getMaintenanceRecord(id) {
  return callCloudCached('maintenanceRecordEdit', { action: 'detail', id }, 30000)
}

function prefetchMaintenanceRecord(id) {
  return getMaintenanceRecord(id).catch(() => null)
}

function saveMaintenanceRecord(record) {
  return mutateCloud('maintenanceRecordEdit', { action: record.id || record._id ? 'update' : 'create', record })
}

function deleteMaintenanceRecord(id) {
  return mutateCloud('maintenanceRecordDelete', { id })
}

function getInspectionRecords(params = {}) {
  return callCloudCached('inspectionRecord', { action: 'list', ...params }, 15000)
}

function saveInspectionRecord(record) {
  return mutateCloud('inspectionRecord', { action: 'create', record })
}

function getPermissionUsers() {
  return callCloudCached('userPermissionManage', { action: 'list' }, 30000)
}

function savePermissionUser(user) {
  return mutateCloud('userPermissionManage', { action: 'upsert', user })
}

function removePermissionUser(openid) {
  return mutateCloud('userPermissionManage', { action: 'remove', openid })
}

function getSubscribeMessageStatus() {
  return callCloudCached('messageSubscribe', { action: 'status' }, 10000)
}

function saveSubscribeMessageStatus(result, type) {
  return mutateCloud('messageSubscribe', { action: 'save', result, type })
}

function getFeatureConfig() {
  return callCloud('featureConfig', { action: 'get' })
}

function setAiEnabled(enabled) {
  return mutateCloud('featureConfig', { action: 'setAiEnabled', enabled: enabled === true })
}

function getEnergyReport(params = {}) {
  return callCloudCached('energyAnalysis', { action: 'report', ...params }, 20000)
}

function getCachedEnergyReport(params = {}) {
  return getCachedCloud('energyAnalysis', { action: 'report', ...params }, 20000)
}

function getEnergyDevices() {
  return callCloudCached('energyAnalysis', { action: 'devices' }, 30000)
}

function getCachedEnergyDevices() {
  return getCachedCloud('energyAnalysis', { action: 'devices' }, 30000)
}

function saveEnergyData(record) {
  return mutateCloud('energyAnalysis', { action: 'save', record })
}

function getEnergyTrend(params = {}) {
  return callCloudCached('energyAnalysis', { action: 'trend', ...params }, 20000)
}

function getCachedEnergyTrend(params = {}) {
  return getCachedCloud('energyAnalysis', { action: 'trend', ...params }, 20000)
}

function calculateEnergy(params = {}) {
  return callCloudCached('energyAnalysis', { action: 'calculate', ...params }, 20000)
}

function createEnergyReport(params = {}) {
  return callCloudCached('energyAnalysis', { action: 'createReport', ...params }, 20000)
}

function generateDeviceQrCode(id, envVersion = 'release') {
  return callCloud('deviceQrCode', { id, envVersion })
}

function callAiAssistant(params = {}) {
  return mutateCloud('aiAssistant', params)
}

function getAiLogs(params = {}) {
  return callCloudCached('aiAssistant', { action: 'logs', ...params }, 10000)
}

module.exports = {
  visitorAccess: (params = {}) => mutateCloud('visitorAccess', { ...params, sessionId: getApp().globalData.visitorSessionId }),
  login,
  enterVisitor,
  getHomeData,
  getDevices,
  getDeviceDetail,
  getCachedDeviceDetail,
  prefetchDeviceDetail,
  saveDevice,
  deleteDevice,
  getWorkorders,
  getWorkorderDetail,
  getCachedWorkorderDetail,
  prefetchWorkorderDetail,
  saveWorkorder,
  dispatchWorkorder,
  startWorkorder,
  completeWorkorder,
  deleteWorkorder,
  getAssignableUsers,
  getMaintenanceRecords,
  getCachedMaintenanceRecords,
  getMaintenanceRecord,
  prefetchMaintenanceRecord,
  saveMaintenanceRecord,
  deleteMaintenanceRecord,
  getInspectionRecords,
  saveInspectionRecord,
  getEnergyReport,
  getCachedEnergyReport,
  getEnergyDevices,
  getCachedEnergyDevices,
  saveEnergyData,
  getEnergyTrend,
  getCachedEnergyTrend,
  calculateEnergy,
  createEnergyReport,
  generateDeviceQrCode,
  getPermissionUsers,
  savePermissionUser,
  removePermissionUser,
  getSubscribeMessageStatus,
  saveSubscribeMessageStatus,
  getFeatureConfig,
  setAiEnabled,
  callAiAssistant,
  getAiLogs
}
