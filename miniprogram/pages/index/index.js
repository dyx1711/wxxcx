const api = require('../../services/api')
const { formatDate } = require('../../utils/format')

const app = getApp()

Page({
  data: {
    isLoggedIn: false,
    isVisitor: false,
    identityLoading: false,
    identityChecked: false,
    identityError: false,
    visitorOpenid: '',
    visitorEntering: false,
    loading: true,
    dateStr: '',
    userInfo: null,
    aiEnabled: false,
    stats: null,
    todos: [],
    maintenanceTypes: [],
    energyPeriod: 'week',
    energyData: null,
    statusOverview: null,
    statusPieStyle: '',
    mainDeviceAreas: []
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      const tabBar = this.getTabBar()
      tabBar.setData({ selected: 0 })
      if (tabBar.syncRole) tabBar.syncRole(app.globalData.userInfo && app.globalData.userInfo.role)
    }
    const isVisitor = app.isVisitor()
    const needsIdentityReset = this.data.isLoggedIn && !app.globalData.isLoggedIn
    this.setData({
      isLoggedIn: app.globalData.isLoggedIn,
      isVisitor,
      userInfo: app.globalData.userInfo,
      identityChecked: needsIdentityReset ? false : this.data.identityChecked,
      visitorOpenid: needsIdentityReset ? '' : this.data.visitorOpenid,
      dateStr: formatDate(new Date())
    })
    if (app.globalData.isLoggedIn) {
      this.refreshAiFeature()
      this.loadData()
    } else {
      this.setData({ loading: false })
      this.loadIdentity()
    }
  },

  async refreshAiFeature() {
    const aiEnabled = await app.refreshAiFeature()
    this.setData({ aiEnabled })
  },

  async loadIdentity() {
    if (this.data.identityLoading || this.data.identityChecked) return
    this.setData({ identityLoading: true, identityError: false })
    try {
      const res = await api.login()
      if (res.code === 0 && res.data) {
        app.setUserInfo(res.data)
        this.setData({
          isLoggedIn: true,
          isVisitor: false,
          userInfo: res.data,
          identityChecked: true,
          identityLoading: false
        })
        const tabBar = typeof this.getTabBar === 'function' && this.getTabBar()
        if (tabBar && tabBar.syncRole) tabBar.syncRole(res.data.role)
        this.refreshAiFeature()
        this.loadData()
        return
      }
      if (res.code === 403 && res.data && res.data.openid) {
        this.setData({
          visitorOpenid: res.data.openid,
          identityChecked: true,
          identityLoading: false
        })
        return
      }
      this.setData({ identityChecked: true, identityLoading: false, identityError: true })
    } catch (e) {
      this.setData({ identityLoading: false, identityError: true })
    }
  },

  retryIdentity() {
    this.setData({ identityChecked: false })
    this.loadIdentity()
  },

  copyOpenid() {
    const openid = this.data.visitorOpenid || this.data.userInfo && this.data.userInfo.openid
    if (openid) wx.setClipboardData({ data: openid })
  },

  handleVisitorEntry() {
    if (!this.data.visitorOpenid || this.data.visitorEntering) return
    wx.showModal({
      title: '访问者模式说明',
      content: '访问者仅能浏览指定设备和基本信息，维修指南文件可以打开，其余功能不可用。完整体验请告知管理员您的 OpenID。',
      confirmText: '继续进入',
      success: res => {
        if (res.confirm) this.enterVisitor()
      }
    })
  },

  async enterVisitor() {
    this.setData({ visitorEntering: true })
    try {
      const res = await api.enterVisitor()
      if (res.code !== 0 || !res.data) {
        wx.showToast({ title: res.message || '进入失败，请重试', icon: 'none' })
        return
      }
      app.setUserInfo(res.data)
      const isVisitor = res.data.role === 'visitor'
      this.setData({
        isLoggedIn: true,
        isVisitor,
        userInfo: res.data,
        visitorEntering: false
      })
      const tabBar = typeof this.getTabBar === 'function' && this.getTabBar()
      if (tabBar && tabBar.syncRole) tabBar.syncRole(res.data.role)
      this.loadData()
    } catch (e) {
      wx.showToast({ title: '进入失败，请重试', icon: 'none' })
    } finally {
      this.setData({ visitorEntering: false })
    }
  },

  onPullDownRefresh() {
    if (!app.globalData.isLoggedIn) {
      wx.stopPullDownRefresh()
      return
    }
    this.loadData().finally(() => wx.stopPullDownRefresh())
  },

  async loadData() {
    this.setData({ loading: true })
    try {
      const res = await api.getHomeData()
      if (res.code === 0) {
        const { todos, energyDay, energyWeek, energyMonth, statusOverview, mainDeviceAreas, ...stats } = res.data
        this.setData({
          stats,
          todos,
          maintenanceTypes: res.data.maintenanceTypes || [],
          statusOverview,
          statusPieStyle: this.buildStatusPieStyle(statusOverview),
          mainDeviceAreas: mainDeviceAreas || [],
          energyData: this.pickEnergyData(this.data.energyPeriod, { energyDay, energyWeek, energyMonth }),
          energyDay,
          energyWeek,
          energyMonth,
          loading: false
        })
      } else {
        this.setData({ loading: false })
      }
    } catch (e) {
      wx.showToast({ title: '加载失败', icon: 'none' })
      this.setData({ loading: false })
    }
  },

  goLogin() {
    wx.switchTab({ url: '/pages/mine/mine' })
  },

  switchEnergy(e) {
    const period = e.currentTarget.dataset.period
    this.setData({
      energyPeriod: period,
      energyData: this.pickEnergyData(period, this.data)
    })
  },

  pickEnergyData(period, source) {
    const empty = { total: 0, unit: 'kWh', data: [] }
    if (period === 'day') return source.energyDay || empty
    if (period === 'month') return source.energyMonth || empty
    return source.energyWeek || empty
  },

  buildStatusPieStyle(statusOverview) {
    if (!statusOverview || !statusOverview.pie || !statusOverview.pie.length) {
      return 'background: #E5E7EB;'
    }
    const total = Math.max(Number(statusOverview.total || 0), 0)
    if (!total) return 'background: #E5E7EB;'

    let start = 0
    const parts = statusOverview.pie.map(part => {
      const count = Number(part.count || 0)
      const angle = count / total * 360
      const end = start + angle
      const segment = `${part.color} ${start.toFixed(2)}deg ${end.toFixed(2)}deg`
      start = end
      return segment
    })
    return `background: conic-gradient(from -90deg, ${parts.join(', ')});`
  },

  drawStatusPie() {
    const statusOverview = this.data.statusOverview
    if (!statusOverview || !statusOverview.pie) return
    const query = wx.createSelectorQuery().in(this)
    query.select('#statusPie').fields({ node: true, size: true }).exec(res => {
      const item = res && res[0]
      if (!item || !item.node) return
      const canvas = item.node
      const ctx = canvas.getContext('2d')
      const dpr = wx.getSystemInfoSync().pixelRatio
      canvas.width = item.width * dpr
      canvas.height = item.height * dpr
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, item.width, item.height)
      const cx = item.width / 2
      const cy = item.height / 2
      const radius = Math.min(item.width, item.height) / 2 - 4
      const total = Math.max(statusOverview.total || 0, 1)
      let start = -Math.PI / 2
      statusOverview.pie.forEach(part => {
        const angle = Math.PI * 2 * (part.count || 0) / total
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.arc(cx, cy, radius, start, start + angle)
        ctx.closePath()
        ctx.fillStyle = part.color
        ctx.fill()
        start += angle
      })
      ctx.beginPath()
      ctx.arc(cx, cy, radius * 0.55, 0, Math.PI * 2)
      ctx.fillStyle = '#FFFFFF'
      ctx.fill()
      ctx.fillStyle = '#111827'
      ctx.font = 'bold 16px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(String(statusOverview.total || 0), cx, cy + 2)
      ctx.fillStyle = '#9CA3AF'
      ctx.font = '10px sans-serif'
      ctx.fillText('总计', cx, cy + 18)
    })
  },

  goCatalog() {
    if (!app.checkLogin(true)) return
    wx.switchTab({ url: '/pages/catalog/catalog' })
  },

  showMaintenanceTypes() {
    this.goPendingMaintain()
  },

  goWorkorders() {
    if (!app.checkLogin(true)) return
    wx.navigateTo({ url: '/pages/my-workorders/my-workorders' })
  },

  goPendingMaintain() {
    if (!app.checkLogin(true)) return
    wx.navigateTo({ url: '/pages/my-workorders/my-workorders?status=pending&repairType=maintain' })
  },

  goPendingRepair() {
    if (!app.checkLogin(true)) return
    wx.navigateTo({ url: '/pages/my-workorders/my-workorders?status=pending&repairType=repair' })
  },

  goEnergyReport() {
    if (!app.checkLogin(true)) return
    wx.navigateTo({ url: '/pages/energy-report/energy-report' })
  },

  goAiKnowledge() {
    if (!app.checkLogin(true) || !this.data.aiEnabled) return
    wx.navigateTo({ url: '/pages/ai-assistant/ai-assistant?action=askKnowledge' })
  },

  goMainDeviceDetail(e) {
    if (!app.checkLogin(true)) return
    const { id, name } = e.currentTarget.dataset
    if (!id) {
      wx.showToast({ title: `${name || '设备'}未录入`, icon: 'none' })
      return
    }
    api.getDeviceDetail(id).catch(() => {})
    wx.navigateTo({ url: `/pages/device-detail/device-detail?id=${id}` })
  },

  goWorkorderDetail(e) {
    if (!app.checkLogin(true)) return
    const { id } = e.currentTarget.dataset
    api.getWorkorderDetail(id).catch(() => {})
    wx.navigateTo({ url: `/pages/workorder-detail/workorder-detail?id=${id}` })
  },

  onReachBottom() {
    wx.showToast({ title: '加载更多历史记录', icon: 'none' })
  }
})
