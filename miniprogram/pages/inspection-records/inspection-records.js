const api = require('../../services/api')

const app = getApp()

function canViewInspectionRecords(user) {
  return !!(user && (user.role === 'admin' || user.role === 'editor'))
}

function decorateGroups(records = []) {
  let lastType = ''
  return records.map(record => {
    const type = record.deviceType || '未分类'
    const showTypeHeader = type !== lastType
    lastType = type
    return { ...record, type, showTypeHeader }
  })
}

Page({
  data: {
    deviceId: '',
    records: [],
    loading: true,
    loadedOnce: false,
    locations: ['全部'],
    types: ['全部'],
    selectedLocation: '全部',
    selectedType: '全部',
    selectedLocationIndex: 0,
    selectedTypeIndex: 0
  },

  onLoad(options = {}) {
    if (!canViewInspectionRecords(app.globalData.userInfo)) {
      wx.showToast({ title: '仅管理员和维护成员可查看巡视记录', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 800)
      return
    }
    this.setData({ deviceId: options.deviceId || '' })
    this.loadRecords()
  },

  onShow() {
    if (this.data.loadedOnce) this.loadRecords()
  },

  async onPullDownRefresh() {
    await this.loadRecords()
    wx.stopPullDownRefresh()
  },

  async loadRecords() {
    this.setData({ loading: true })
    try {
      const res = await api.getInspectionRecords({
        deviceId: this.data.deviceId,
        location: this.data.selectedLocation,
        type: this.data.selectedType
      })
      if (res.code === 0) {
        const locations = res.data.locations || ['全部']
        const types = res.data.types || ['全部']
        this.setData({
          records: decorateGroups(res.data.list || []),
          locations,
          types,
          selectedLocationIndex: Math.max(locations.indexOf(this.data.selectedLocation), 0),
          selectedTypeIndex: Math.max(types.indexOf(this.data.selectedType), 0),
          loading: false,
          loadedOnce: true
        })
      } else {
        wx.showToast({ title: res.message || '加载失败', icon: 'none' })
        this.setData({ loading: false, loadedOnce: true })
      }
    } catch (e) {
      wx.showToast({ title: '巡视记录加载失败', icon: 'none' })
      this.setData({ loading: false, loadedOnce: true })
    }
  },

  onLocationChange(e) {
    const index = Number(e.detail.value)
    this.setData({
      selectedLocationIndex: index,
      selectedLocation: this.data.locations[index] || '全部'
    })
    this.loadRecords()
  },

  onTypeChange(e) {
    const index = Number(e.detail.value)
    this.setData({
      selectedTypeIndex: index,
      selectedType: this.data.types[index] || '全部'
    })
    this.loadRecords()
  },

  resetFilters() {
    this.setData({
      selectedLocation: '全部',
      selectedType: '全部',
      selectedLocationIndex: 0,
      selectedTypeIndex: 0
    })
    this.loadRecords()
  },

  addInspection() {
    if (!this.data.deviceId) return
    wx.navigateTo({ url: `/pages/inspection-checkin/inspection-checkin?deviceId=${this.data.deviceId}` })
  },

  previewPhoto(e) {
    const recordIndex = Number(e.currentTarget.dataset.recordIndex)
    const current = e.currentTarget.dataset.fileid
    const record = this.data.records[recordIndex]
    const urls = record && (record.images || []).map(image => image.url || image.fileID)
    if (urls && urls.length) wx.previewImage({ current, urls })
  }
})
