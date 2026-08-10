const auth = require('./utils/auth')

function getRoleName(role) {
  if (role === 'admin') return '管理员'
  if (role === 'editor') return '维护成员'
  if (role === 'visitor') return '访问者'
  return '浏览成员'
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
    if (userInfo && userInfo.role !== 'visitor') {
      this.globalData.userInfo = userInfo
      this.globalData.isLoggedIn = true
      auth.saveUserInfo(userInfo)
    } else if (userInfo) {
      auth.clearUserInfo()
    }
  },

  setUserInfo(userInfo) {
    const normalized = normalizeUserInfo(userInfo)
    this.globalData.userInfo = normalized
    this.globalData.isLoggedIn = !!normalized
    if (normalized && normalized.role !== 'visitor') {
      auth.saveUserInfo(normalized)
    } else {
      auth.clearUserInfo()
    }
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
  }
})
