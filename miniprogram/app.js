const auth = require('./utils/auth')
require('./utils/page-guard')

function getRoleName(role) {
  if (role === 'admin') return '管理员'
  if (role === 'editor') return '维护成员'
  if (role === 'visitor') return '访问者'
  return '成员'
}

function normalizeUserInfo(userInfo) {
  if (!userInfo) return null
  return {
    ...userInfo,
    roleName: getRoleName(userInfo.role)
  }
}

App({
  globalData: {
    userInfo: null,
    isLoggedIn: false,
    aiEnabled: false,
    catalogMineOnly: false,
    catalogNeedsRefresh: false
  },

  onLaunch() {
    if (wx.cloud) {
      wx.cloud.init({
        env: 'dyx0214-d4gg0btzz41aeafe8',
        traceUser: true
      })
    }
    const userInfo = normalizeUserInfo(auth.getUserInfo())
    if (userInfo && (userInfo.role !== 'visitor' || userInfo.visitorExpiresAt > Date.now())) {
      this.globalData.userInfo = userInfo
      this.globalData.isLoggedIn = true
      auth.saveUserInfo(userInfo)
    } else if (userInfo) {
      auth.clearUserInfo()
    }
  },

  onShow() {
    if (this.isVisitor() && !(this.globalData.userInfo.visitorExpiresAt > Date.now())) {
      this.setUserInfo(null)
      this.globalData.visitorSessionId = null
    }
    if (!this.globalData.visitorSessionId) {
      this.globalData.visitorSessionId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 14)
      this.visitorWasHidden = false
    }
    if (this.isVisitor()) this.setUserInfo(this.globalData.userInfo)
  },

  onHide() {},

  setUserInfo(userInfo) {
    const normalized = normalizeUserInfo(userInfo)
    if (normalized && normalized.role === 'visitor' && !(Number(normalized.visitorExpiresAt) > Date.now())) {
      wx.showToast({ title: '访客认证已失效，请重新申请；若刚获批，请管理员更新登录云函数', icon: 'none' })
      return false
    }
    this.globalData.userInfo = normalized
    this.globalData.isLoggedIn = !!normalized
    if (this.visitorExpiryTimer) clearTimeout(this.visitorExpiryTimer)
    if (normalized && normalized.role === 'visitor') {
      this.visitorExpiryTimer = setTimeout(() => { this.setUserInfo(null); this.globalData.visitorSessionId = null; this.onShow(); wx.switchTab({ url: '/pages/index/index' }) }, Math.max(0, normalized.visitorExpiresAt - Date.now()))
    }
    this.globalData.aiEnabled = false
    if (normalized) {
      auth.saveUserInfo(normalized)
    } else {
      auth.clearUserInfo()
    }
    return true
  },

  checkLogin(showTip) {
    if (this.globalData.isLoggedIn) return true
    if (showTip) {
      wx.showToast({ title: '请先登录', icon: 'none' })
    }
    return false
  },

  isVisitor() {
    return !!(this.globalData.userInfo && this.globalData.userInfo.role === 'visitor')
  },

  async refreshAiFeature() {
    if (!this.globalData.isLoggedIn || this.isVisitor()) {
      this.globalData.aiEnabled = false
      return false
    }
    try {
      const res = await wx.cloud.callFunction({
        name: 'featureConfig',
        data: { action: 'get' }
      })
      const enabled = !!(res.result && res.result.code === 0 && res.result.data && res.result.data.aiEnabled)
      this.globalData.aiEnabled = enabled
      return enabled
    } catch (e) {
      this.globalData.aiEnabled = false
      return false
    }
  },

  setAiEnabled(enabled) {
    this.globalData.aiEnabled = enabled === true
  }
})
