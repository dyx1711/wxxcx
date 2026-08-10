const api = require('../../services/api')

Page({
  data: {
    loading: true,
    logs: []
  },

  onLoad() {
    this.loadLogs()
  },

  async loadLogs() {
    this.setData({ loading: true })
    try {
      const res = await api.getAiLogs({ pageSize: 50 })
      if (res.code === 0) {
        this.setData({ logs: res.data.list || [], loading: false })
      } else {
        wx.showToast({ title: res.message || '加载失败', icon: 'none' })
        this.setData({ loading: false })
      }
    } catch (e) {
      wx.showToast({ title: '加载失败', icon: 'none' })
      this.setData({ loading: false })
    }
  },

  copyAnswer(e) {
    const index = Number(e.currentTarget.dataset.index)
    const item = this.data.logs[index]
    if (!item || !item.answer) return
    wx.setClipboardData({ data: item.answer })
  }
})
