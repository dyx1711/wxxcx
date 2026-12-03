// 所有外部入口统一先经过首页的身份验证和访客确认。
const registerPage = Page
const entryRoute = 'pages/index/index'

Page = function (options) {
  const onLoad = options.onLoad
  const onShow = options.onShow
  function allowPage(page) {
    const app = getApp()
    if (page.route === entryRoute || app.globalData.isLoggedIn) return true
    if (!app.redirectingToEntry) {
      app.redirectingToEntry = true
      wx.switchTab({
        url: '/' + entryRoute,
        complete() { app.redirectingToEntry = false }
      })
    }
    return false
  }
  options.onLoad = function (...args) {
    this.entryLoadArgs = args
    this.entryBlocked = !allowPage(this)
    if (!this.entryBlocked && onLoad) return onLoad.apply(this, args)
  }
  options.onShow = function (...args) {
    if (!allowPage(this)) return
    if (this.entryBlocked) {
      this.entryBlocked = false
      if (onLoad) onLoad.apply(this, this.entryLoadArgs || [])
    }
    if (onShow) return onShow.apply(this, args)
  }
  return registerPage(options)
}
