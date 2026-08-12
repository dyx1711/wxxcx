const api = require('../../services/api')

const app = getApp()

function inferCategory(record) {
  if (record.category === 'maintain' || record.category === 'repair') return record.category
  const text = `${record.type || ''}${record.result || ''}`
  if (text.includes('保养') || text.toLowerCase().includes('maintain')) return 'maintain'
  return 'repair'
}

function decorateRecord(record) {
  const category = inferCategory(record)
  return {
    ...record,
    category,
    categoryLabel: category === 'maintain' ? '保养' : '维修'
  }
}

Page({
  data: {
    allRecords: [],
    records: [],
    tabs: [
      { key: 'all', label: '全部' },
      { key: 'maintain', label: '保养' },
      { key: 'repair', label: '维修' }
    ],
    activeTab: 'all',
    locations: ['全部'],
    types: ['全部'],
    selectedLocation: '全部',
    selectedType: '全部',
    selectedLocationIndex: 0,
    selectedTypeIndex: 0,
    loading: true,
    deviceId: '',
    canEdit: false,
    canDelete: false,
    aiEnabled: false,
    loadedOnce: false
  },

  onLoad(options = {}) {
    const permissions = app.globalData.userInfo && app.globalData.userInfo.permissions
    const userInfo = app.globalData.userInfo
    this.setData({
      deviceId: options.deviceId || '',
      canEdit: !!(permissions && permissions.canEdit),
      canDelete: !!(userInfo && userInfo.role === 'admin')
    })
    this.loadRecords()
  },

  onShow() {
    this.refreshAiFeature()
    if (this.data.loadedOnce && (this.data.deviceId || this.data.allRecords.length)) {
      this.loadRecords()
    }
  },

  async refreshAiFeature() {
    const aiEnabled = await app.refreshAiFeature()
    this.setData({ aiEnabled })
  },

  async loadRecords() {
    const cached = api.getCachedMaintenanceRecords({ deviceId: this.data.deviceId })
    if (cached && cached.code === 0) {
      const data = cached.data || {}
      const allRecords = (data.list || []).map(decorateRecord)
      const locations = data.locations || ['全部']
      const types = data.types || ['全部']
      const selectedLocation = locations.includes(this.data.selectedLocation) ? this.data.selectedLocation : '全部'
      const selectedType = types.includes(this.data.selectedType) ? this.data.selectedType : '全部'
      this.setData({
        allRecords,
        locations,
        types,
        selectedLocation,
        selectedType,
        selectedLocationIndex: Math.max(locations.indexOf(selectedLocation), 0),
        selectedTypeIndex: Math.max(types.indexOf(selectedType), 0),
        loading: false
      })
      this.applyFilter()
    } else {
      this.setData({ loading: true })
    }
    try {
      const res = await api.getMaintenanceRecords({ deviceId: this.data.deviceId })
      if (res.code === 0) {
        const allRecords = (res.data.list || []).map(decorateRecord)
        const locations = res.data.locations || ['全部']
        const types = res.data.types || ['全部']
        const selectedLocation = locations.includes(this.data.selectedLocation) ? this.data.selectedLocation : '全部'
        const selectedType = types.includes(this.data.selectedType) ? this.data.selectedType : '全部'
        this.setData({
          allRecords,
          locations,
          types,
          selectedLocation,
          selectedType,
          selectedLocationIndex: Math.max(locations.indexOf(selectedLocation), 0),
          selectedTypeIndex: Math.max(types.indexOf(selectedType), 0),
          loading: false,
          loadedOnce: true
        })
        this.applyFilter()
      } else {
        wx.showToast({ title: res.message || '加载失败', icon: 'none' })
        this.setData({ loading: false, loadedOnce: true })
      }
    } catch (e) {
      wx.showToast({ title: '加载失败', icon: 'none' })
      this.setData({ loading: false, loadedOnce: true })
    }
  },

  switchTab(e) {
    this.setData({ activeTab: e.currentTarget.dataset.key })
    this.applyFilter()
  },

  applyFilter() {
    const { activeTab, allRecords, selectedLocation, selectedType } = this.data
    const records = allRecords.filter(item => (
      (activeTab === 'all' || item.category === activeTab) &&
      (selectedLocation === '全部' || item.location === selectedLocation) &&
      (selectedType === '全部' || item.deviceType === selectedType)
    ))
    this.setData({ records })
  },

  onLocationChange(e) {
    const index = Number(e.detail.value)
    this.setData({
      selectedLocationIndex: index,
      selectedLocation: this.data.locations[index] || '全部'
    })
    this.applyFilter()
  },

  onTypeChange(e) {
    const index = Number(e.detail.value)
    this.setData({
      selectedTypeIndex: index,
      selectedType: this.data.types[index] || '全部'
    })
    this.applyFilter()
  },

  resetDeviceFilters() {
    this.setData({
      selectedLocation: '全部',
      selectedType: '全部',
      selectedLocationIndex: 0,
      selectedTypeIndex: 0
    })
    this.applyFilter()
  },

  addRecord() {
    const query = this.data.deviceId ? `?deviceId=${this.data.deviceId}` : ''
    wx.navigateTo({ url: `/pages/maintenance-edit/maintenance-edit${query}` })
  },

  editRecord(e) {
    if (!this.data.canEdit) return
    const { id } = e.currentTarget.dataset
    api.prefetchMaintenanceRecord(id)
    wx.navigateTo({ url: `/pages/maintenance-edit/maintenance-edit?id=${id}` })
  },

  summarizeRecord(e) {
    if (!this.data.aiEnabled) return
    const { id } = e.currentTarget.dataset
    if (!id) return
    wx.navigateTo({ url: `/pages/ai-assistant/ai-assistant?action=summarizeRecord&recordId=${id}` })
  },

  deleteRecord(e) {
    const { id } = e.currentTarget.dataset
    wx.showModal({
      title: '删除记录',
      content: '确认删除这条维修保养记录吗？',
      confirmColor: '#EF4444',
      success: async res => {
        if (!res.confirm) return
        wx.showLoading({ title: '删除中' })
        try {
          const result = await api.deleteMaintenanceRecord(id)
          wx.hideLoading()
          if (result.code === 0) {
            wx.showToast({ title: '已删除', icon: 'success' })
            this.loadRecords()
          } else {
            wx.showToast({ title: result.message || '删除失败', icon: 'none' })
          }
        } catch (err) {
          wx.hideLoading()
          wx.showToast({ title: '删除失败', icon: 'none' })
        }
      }
    })
  },

  openFile(e) {
    const { fileid, url, type } = e.currentTarget.dataset
    if (!fileid) return
    if (url && url !== fileid) {
      wx.showLoading({ title: '文件加载中' })
      wx.downloadFile({
        url,
        success: res => {
          wx.hideLoading()
          wx.openDocument({
            filePath: res.tempFilePath,
            fileType: type || undefined,
            showMenu: true,
            fail: () => wx.showToast({ title: '文件无法打开', icon: 'none' })
          })
        },
        fail: () => {
          wx.hideLoading()
          wx.showToast({ title: '文件下载失败', icon: 'none' })
        }
      })
      return
    }
    wx.cloud.downloadFile({
      fileID: fileid,
      success: res => wx.openDocument({ filePath: res.tempFilePath, fileType: type || undefined, showMenu: true }),
      fail: () => wx.showToast({ title: '文件打开失败', icon: 'none' })
    })
  },

  previewImage(e) {
    const { fileid, recordIndex } = e.currentTarget.dataset
    const record = this.data.records[Number(recordIndex)]
    const urls = (record.images || []).map(item => item.url || item.fileID)
    wx.previewImage({ current: fileid, urls })
  }
})
