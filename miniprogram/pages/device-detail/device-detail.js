const api = require('../../services/api')
const app = getApp()

Page({
  data: {
    device: null,
    activeTab: 0,
    loading: true,
    canEdit: false,
    canInspect: false,
    canViewInspectionRecords: false,
    aiEnabled: false,
    isVisitor: false,
    generatingQr: false,
    savingQr: false,
    qrVisible: false,
    qrInfo: null,
    needAlbumAuth: false,
    pendingQrPath: '',
    waitingAlbumAuth: false
  },

  onLoad(options) {
    const userInfo = app.globalData.userInfo
    this.setData({
      canEdit: !!(userInfo && (userInfo.role === 'admin' || userInfo.role === 'editor')),
      canInspect: !!(userInfo && ['admin', 'editor', 'viewer'].includes(userInfo.role)),
      canViewInspectionRecords: !!(userInfo && (
        userInfo.role === 'admin' || userInfo.role === 'editor'
      )),
      isVisitor: !!(userInfo && userInfo.role === 'visitor')
    })
    const id = options.id || this.getIdFromScene(options.scene)
    if (id) {
      this.loadDevice(id)
    }
  },

  onShow() {
    this.refreshAiFeature()
    if (!this.data.waitingAlbumAuth || !this.data.pendingQrPath) return
    const filePath = this.data.pendingQrPath
    this.setData({ waitingAlbumAuth: false, savingQr: true, needAlbumAuth: false })
    wx.showLoading({ title: '保存中' })
    this.saveTempQrImage(filePath)
  },

  async refreshAiFeature() {
    const aiEnabled = await app.refreshAiFeature()
    this.setData({ aiEnabled })
  },

  getIdFromScene(scene) {
    if (!scene) return ''
    const decoded = decodeURIComponent(scene)
    const params = decoded.split('&')
    for (const item of params) {
      const [key, value] = item.split('=')
      if (key === 'id') return value || ''
    }
    return ''
  },

  async loadDevice(id) {
    const cached = api.getCachedDeviceDetail(id)
    if (cached && cached.code === 0 && cached.data) {
      this.setData({ device: cached.data, loading: false })
    } else {
      this.setData({ loading: true })
    }
    try {
      const res = await api.getDeviceDetail(id)
      if (res.code === 0 && res.data) {
        this.setData({
          device: res.data,
          isVisitor: this.data.isVisitor || !!res.data.visitorView,
          loading: false
        })
        wx.setNavigationBarTitle({ title: '设备详情' })
      } else {
        wx.showToast({ title: res.message || '设备不存在', icon: 'none' })
        this.setData({ loading: false })
      }
    } catch (e) {
      wx.showToast({ title: '加载失败', icon: 'none' })
      this.setData({ loading: false })
    }
  },

  switchTab(e) {
    if (this.data.isVisitor) return
    const index = Number(e.currentTarget.dataset.index)
    if (!this.data.device) return
    if (index === 1) {
      api.getMaintenanceRecords({ deviceId: this.data.device.id }).catch(() => {})
      wx.navigateTo({ url: `/pages/maintenance-records/maintenance-records?deviceId=${this.data.device.id}` })
      return
    }
    if (index === 2) {
      api.getEnergyTrend({ deviceId: this.data.device.id, periodType: 'day' }).catch(() => {})
      api.getEnergyReport({ deviceId: this.data.device.id }).catch(() => {})
      wx.navigateTo({ url: `/pages/energy-report/energy-report?deviceId=${this.data.device.id}` })
      return
    }
    if (index === 3) {
      if (!this.data.canViewInspectionRecords) return
      wx.navigateTo({ url: `/pages/inspection-records/inspection-records?deviceId=${this.data.device.id}` })
      return
    }
    this.setData({ activeTab: index })
  },

  editDevice() {
    if (!this.data.device || !this.data.canEdit || this.data.isVisitor) return
    wx.navigateTo({ url: `/pages/device-edit/device-edit?id=${this.data.device.id}` })
  },

  reportRepair() {
    if (!this.data.device || this.data.isVisitor) return
    wx.navigateTo({ url: `/pages/workorder-edit/workorder-edit?deviceId=${this.data.device.id}` })
  },

  startInspection() {
    if (!this.data.device || !this.data.canInspect || this.data.isVisitor) return
    wx.navigateTo({ url: `/pages/inspection-checkin/inspection-checkin?deviceId=${this.data.device.id}` })
  },

  goAiFault() {
    if (!this.data.device || !this.data.aiEnabled || this.data.isVisitor) return
    wx.navigateTo({ url: `/pages/ai-assistant/ai-assistant?action=diagnoseFault&deviceId=${this.data.device.id}` })
  },

  goAiMaintenance() {
    if (!this.data.device || !this.data.aiEnabled || this.data.isVisitor) return
    wx.navigateTo({ url: `/pages/ai-assistant/ai-assistant?action=maintenanceGuide&deviceId=${this.data.device.id}` })
  },

  goWorkorder(e) {
    const { id } = e.currentTarget.dataset
    if (!id) return
    api.prefetchWorkorderDetail(id)
    wx.navigateTo({ url: `/pages/workorder-detail/workorder-detail?id=${id}` })
  },

  openGuideFile(e) {
    const { fileid, url, type } = e.currentTarget.dataset
    if (!fileid && !url) return
    if (url && (!fileid || url !== fileid)) {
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

  async generateQrCode() {
    if (!this.data.device || this.data.generatingQr) return
    this.setData({ generatingQr: true })
    wx.showLoading({ title: '生成中' })
    try {
      const accountInfo = wx.getAccountInfoSync()
      const envVersion = (accountInfo && accountInfo.miniProgram && accountInfo.miniProgram.envVersion) || 'release'
      const res = await api.generateDeviceQrCode(this.data.device.id, envVersion)
      wx.hideLoading()
      if (res.code === 0) {
        this.setData({ qrInfo: res.data, qrVisible: true })
      } else {
        wx.showToast({ title: res.message || '生成失败', icon: 'none' })
      }
    } catch (e) {
      wx.hideLoading()
      wx.showToast({ title: e && e.errMsg ? e.errMsg.slice(0, 18) : '生成失败', icon: 'none' })
    }
    this.setData({ generatingQr: false })
  },

  closeQr() {
    this.setData({ qrVisible: false, needAlbumAuth: false, pendingQrPath: '', waitingAlbumAuth: false })
  },

  noop() {},

  saveQrImage() {
    const qrInfo = this.data.qrInfo
    if (!qrInfo || !qrInfo.fileID || this.data.savingQr) return
    this.setData({ savingQr: true, needAlbumAuth: false, pendingQrPath: '', waitingAlbumAuth: false })
    wx.showLoading({ title: '保存中' })
    wx.cloud.downloadFile({
      fileID: qrInfo.fileID,
      success: res => this.drawAndSaveQr(res.tempFilePath),
      fail: () => {
        wx.hideLoading()
        this.setData({ savingQr: false })
        wx.showToast({ title: '二维码下载失败', icon: 'none' })
      }
    })
  },

  drawAndSaveQr(qrPath) {
    const deviceName = (this.data.device && this.data.device.name) || '设备详情'
    wx.createSelectorQuery()
      .select('#qrCanvas')
      .fields({ node: true, size: true })
      .exec(res => {
        const canvas = res && res[0] && res[0].node
        if (!canvas) {
          wx.hideLoading()
          this.setData({ savingQr: false })
          wx.showToast({ title: '保存失败', icon: 'none' })
          return
        }

        const width = 320
        const height = 380
        const dpr = wx.getSystemInfoSync().pixelRatio || 1
        canvas.width = width * dpr
        canvas.height = height * dpr
        const ctx = canvas.getContext('2d')
        ctx.scale(dpr, dpr)
        ctx.fillStyle = '#FFFFFF'
        ctx.fillRect(0, 0, width, height)

        const image = canvas.createImage()
        image.onload = () => {
          ctx.drawImage(image, 40, 24, 240, 240)
          ctx.fillStyle = '#111827'
          ctx.font = 'bold 18px sans-serif'
          ctx.textAlign = 'center'
          this.drawQrName(ctx, deviceName, width / 2, 304, 260, 26)
          wx.canvasToTempFilePath({
            canvas,
            fileType: 'png',
            quality: 1,
            success: temp => {
              this.saveTempQrImage(temp.tempFilePath)
            },
            fail: () => {
              wx.hideLoading()
              this.setData({ savingQr: false })
              wx.showToast({ title: '保存失败', icon: 'none' })
            }
          }, this)
        }
        image.onerror = () => {
          wx.hideLoading()
          this.setData({ savingQr: false })
          wx.showToast({ title: '二维码读取失败', icon: 'none' })
        }
        image.src = qrPath
      })
  },

  saveTempQrImage(filePath) {
    this.ensureAlbumPermission(filePath, () => {
      wx.saveImageToPhotosAlbum({
        filePath,
        success: () => {
          wx.hideLoading()
          this.setData({ savingQr: false, needAlbumAuth: false, pendingQrPath: '' })
          wx.showToast({ title: '已保存', icon: 'success' })
        },
        fail: err => {
          wx.hideLoading()
          const msg = err && err.errMsg ? err.errMsg : ''
          if (this.isAlbumAuthError(msg)) {
            this.showAlbumAuthButton(filePath)
            return
          }
          this.setData({ savingQr: false })
          wx.showToast({
            title: '保存失败',
            icon: 'none'
          })
        }
      })
    })
  },

  isAlbumAuthError(msg) {
    return msg.indexOf('auth deny') > -1 ||
      msg.indexOf('authorize no response') > -1 ||
      msg.indexOf('permission') > -1 ||
      msg.indexOf('scope.writePhotosAlbum') > -1
  },

  ensureAlbumPermission(filePath, next) {
    wx.getSetting({
      success: setting => {
        const auth = setting.authSetting || {}
        if (auth['scope.writePhotosAlbum']) {
          next()
          return
        }
        if (auth['scope.writePhotosAlbum'] === false) {
          this.showAlbumAuthButton(filePath)
          return
        }
        wx.authorize({
          scope: 'scope.writePhotosAlbum',
          success: next,
          fail: () => this.showAlbumAuthButton(filePath)
        })
      },
      fail: () => next()
    })
  },

  showAlbumAuthButton(filePath) {
    wx.hideLoading()
    this.setData({
      savingQr: false,
      needAlbumAuth: true,
      pendingQrPath: filePath,
      waitingAlbumAuth: false
    })
    wx.showToast({ title: '请开启微信相册权限', icon: 'none' })
  },

  openAlbumAuthorizeSetting() {
    if (!this.data.pendingQrPath) return
    this.setData({ waitingAlbumAuth: true })
    if (wx.openAppAuthorizeSetting) {
      wx.openAppAuthorizeSetting({
        fail: () => {
          this.setData({ waitingAlbumAuth: false })
          wx.showModal({
            title: '开启相册权限',
            content: '请到手机系统设置中，允许微信访问照片/相册后再返回保存。',
            showCancel: false
          })
        }
      })
      return
    }
    wx.openSetting({
      complete: () => {
        this.setData({ waitingAlbumAuth: false })
        wx.showModal({
          title: '开启相册权限',
          content: '如果这里没有相册选项，请到手机系统设置中允许微信访问照片/相册。',
          showCancel: false
        })
      }
    })
  },

  drawQrName(ctx, text, x, y, maxWidth, lineHeight) {
    let line = ''
    const lines = []
    for (let i = 0; i < text.length; i += 1) {
      const testLine = line + text[i]
      if (ctx.measureText(testLine).width > maxWidth && line) {
        lines.push(line)
        line = text[i]
      } else {
        line = testLine
      }
    }
    if (line) lines.push(line)
    lines.slice(0, 2).forEach((item, index) => {
      ctx.fillText(item, x, y + index * lineHeight)
    })
  }
})
