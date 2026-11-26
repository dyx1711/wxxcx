const api = require('../../services/api')
const app = getApp()
const STATUS = { pending: '待审核', approved: '已同意', rejected: '未通过', used: '已使用' }
function dateText(value) {
  if (!value) return ''
  const date = new Date(value.$date || value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

Page({
  data: { isAdmin: false, mode: 'applications', items: [], page: 1, hasMore: false, loading: false, busy: false, error: false },
  onLoad(options) {
    this.setData({ mode: options.mode === 'records' ? 'records' : 'applications' })
    wx.setNavigationBarTitle({ title: this.data.mode === 'records' ? '访问记录' : '访问申请' })
  },
  onShow() {
    const isAdmin = !!(app.globalData.userInfo && app.globalData.userInfo.role === 'admin')
    this.setData({ isAdmin })
    if (!isAdmin) {
      this.setData({ items: [] })
      wx.showToast({ title: '仅管理员可使用', icon: 'none' })
      return
    }
    this.load(true)
  },
  async load(reset = false) {
    if (!this.data.isAdmin || this.data.loading) return
    const page = reset ? 1 : this.data.page + 1
    this.setData({ loading: true, error: false })
    try {
      const res = await api.visitorAccess({ action: this.data.mode, page })
      if (res.code !== 0) throw new Error(res.message)
      const items = res.data.list.map(item => ({
        ...item, statusText: STATUS[item.status] || '',
        timeText: dateText(this.data.mode === 'records' ? item.createdAt : item.updatedAt)
      }))
      this.setData({ items: reset ? items : this.data.items.concat(items), page, hasMore: res.data.hasMore })
    } catch (error) {
      this.setData({ error: true })
      wx.showToast({ title: error.message || '加载失败，请重试', icon: 'none' })
    } finally {
      this.setData({ loading: false })
    }
  },
  retry() { return this.load(true) },
  onReachBottom() { if (this.data.hasMore) this.load() },
  async onPullDownRefresh() {
    try { await this.load(true) } finally { wx.stopPullDownRefresh() }
  },
  copyOpenid(e) { wx.setClipboardData({ data: e.currentTarget.dataset.openid }) },
  review(e) {
    if (this.data.busy) return
    const { id, action } = e.currentTarget.dataset
    wx.showModal({
      title: action === 'approve' ? '同意访问申请' : '拒绝访问申请',
      content: action === 'approve' ? '同意后可体验1小时，到期需重新申请。' : '拒绝后，申请人可修改信息重新提交。',
      success: res => { if (res.confirm) this.mutate({ action, id }) }
    })
  },
  toggleRetain(e) {
    const { id } = e.currentTarget.dataset
    const item = this.data.items.find(item => item._id === id)
    if (item) this.mutate({ action: 'retain', id, retained: !item.retained })
  },
  deleteRecord(e) {
    if (this.data.busy) return
    const { id } = e.currentTarget.dataset
    wx.showModal({ title: '删除访问记录', content: '删除后无法恢复。此操作不会取消该访客已获批的体验权限。', confirmColor: '#dc2626',
      success: res => { if (res.confirm) this.mutate({ action: 'deleteRecord', id }) }
    })
  },
  async mutate(params) {
    if (!this.data.isAdmin || this.data.busy || this.data.loading) return
    this.setData({ busy: true })
    try {
      const res = await api.visitorAccess(params)
      if (res.code !== 0) throw new Error(res.message)
      await this.load(true)
    } catch (error) {
      wx.showToast({ title: error.message || '操作失败，请重试', icon: 'none' })
    } finally {
      this.setData({ busy: false })
    }
  }
})
