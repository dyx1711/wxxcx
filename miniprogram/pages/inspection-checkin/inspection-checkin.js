const api = require('../../services/api')

const app = getApp()

function canInspect(user) {
  return !!(user && ['admin', 'editor', 'viewer'].includes(user.role))
}

function errorMessage(error, fallback) {
  const message = error && (error.errMsg || error.message) || ''
  if (!message) return fallback
  if (message.includes('FUNCTION_NOT_FOUND') || message.includes('-501000')) {
    return '巡视云函数未部署到当前云环境，请重新部署 inspectionRecord'
  }
  if (message.includes('collection') && (message.includes('not exist') || message.includes('不存在'))) {
    return '云数据库缺少 inspection_records 集合，请先创建后重试'
  }
  return message.replace(/^cloud\.[^:]+:\s*/i, '').slice(0, 160)
}

function compressPhoto(filePath) {
  return new Promise(resolve => {
    wx.compressImage({
      src: filePath,
      quality: 55,
      compressedWidth: 1280,
      compressedHeight: 1280,
      success: res => resolve(res.tempFilePath || filePath),
      fail: () => resolve(filePath)
    })
  })
}

function uploadCloudFile(options, onProgress) {
  return new Promise((resolve, reject) => {
    const task = wx.cloud.uploadFile({
      cloudPath: options.cloudPath,
      filePath: options.filePath,
      success: resolve,
      fail: reject
    })
    if (task && task.onProgressUpdate && onProgress) task.onProgressUpdate(onProgress)
  })
}

Page({
  data: {
    device: null,
    loading: true,
    uploading: false,
    uploadProgress: 0,
    pendingPhoto: null,
    saving: false,
    form: {
      deviceId: '',
      status: 'normal',
      issueDescription: '',
      images: []
    }
  },

  onLoad(options = {}) {
    const user = app.globalData.userInfo
    if (!canInspect(user)) {
      wx.showToast({ title: '无巡视打卡权限', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 800)
      return
    }
    if (!options.deviceId) {
      wx.showToast({ title: '缺少设备信息', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 800)
      return
    }
    this.setData({ 'form.deviceId': options.deviceId })
    this.loadDevice(options.deviceId)
  },

  async loadDevice(deviceId) {
    try {
      const res = await api.getDeviceDetail(deviceId)
      if (res.code === 0 && res.data) {
        this.setData({ device: res.data, loading: false })
        return
      }
      wx.showToast({ title: res.message || '设备不存在', icon: 'none' })
    } catch (e) {
      wx.showToast({ title: '设备加载失败', icon: 'none' })
    }
    this.setData({ loading: false })
  },

  selectStatus(e) {
    const status = e.currentTarget.dataset.status
    if (!['normal', 'abnormal'].includes(status)) return
    const updates = { 'form.status': status }
    if (status === 'normal') updates['form.issueDescription'] = ''
    this.setData(updates)
  },

  onIssueInput(e) {
    this.setData({ 'form.issueDescription': e.detail.value })
  },

  takePhoto() {
    if (this.data.uploading || this.data.form.images.length >= 3) return
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['camera'],
      camera: 'back',
      success: res => {
        const file = res.tempFiles && res.tempFiles[0]
        if (file) {
          this.setData({ pendingPhoto: file })
          this.uploadPhoto(file)
        }
      },
      fail: err => {
        const message = err && err.errMsg || ''
        if (!message.includes('cancel')) {
          wx.showToast({ title: '无法打开相机，请检查相机权限', icon: 'none' })
        }
      }
    })
  },

  async uploadPhoto(file) {
    const filePath = file.tempFilePath || file.path
    if (!filePath) return
    this.setData({ uploading: true, uploadProgress: 0 })
    wx.showLoading({ title: '照片上传中' })
    try {
      const uploadPath = await compressPhoto(filePath)
      const cloudPath = `inspection/images/${Date.now()}-${Math.random().toString(16).slice(2)}.jpg`
      const uploadRes = await uploadCloudFile(
        { cloudPath, filePath: uploadPath },
        progress => this.setData({ uploadProgress: progress.progress || 0 })
      )
      if (!uploadRes || !uploadRes.fileID) throw new Error('云存储未返回文件 ID')
      const image = {
        name: cloudPath.split('/').pop(),
        fileID: uploadRes.fileID,
        size: file.size || 0,
        type: 'image',
        captureSource: 'camera'
      }
      this.setData({
        'form.images': this.data.form.images.concat(image),
        pendingPhoto: null,
        uploadProgress: 100
      })
      wx.hideLoading()
      wx.showToast({ title: '照片已上传', icon: 'success' })
    } catch (e) {
      console.error('inspection photo upload failed', e)
      wx.hideLoading()
      wx.showModal({
        title: '照片上传失败',
        content: `${errorMessage(e, '云存储上传失败，请检查网络后重试')}\n\n已保留本次现场照片，可直接点击重新上传。`,
        showCancel: false
      })
    } finally {
      wx.hideLoading()
      this.setData({ uploading: false })
    }
  },

  retryPhotoUpload() {
    if (!this.data.pendingPhoto || this.data.uploading) return
    this.uploadPhoto(this.data.pendingPhoto)
  },

  discardPendingPhoto() {
    if (this.data.uploading) return
    this.setData({ pendingPhoto: null, uploadProgress: 0 })
  },

  removePhoto(e) {
    if (this.data.uploading || this.data.saving) return
    const index = Number(e.currentTarget.dataset.index)
    const images = this.data.form.images.slice()
    images.splice(index, 1)
    this.setData({ 'form.images': images })
  },

  previewPhoto(e) {
    const current = e.currentTarget.dataset.fileid
    const urls = this.data.form.images.map(image => image.url || image.fileID)
    wx.previewImage({ current, urls })
  },

  async submitInspection() {
    if (this.data.saving || this.data.uploading) return
    const form = this.data.form
    if (!form.images.length) {
      wx.showToast({ title: '请先现场拍照', icon: 'none' })
      return
    }
    if (form.status === 'abnormal' && !form.issueDescription.trim()) {
      wx.showToast({ title: '请填写异常问题描述', icon: 'none' })
      return
    }

    this.setData({ saving: true })
    wx.showLoading({ title: '提交打卡中' })
    try {
      const res = await api.saveInspectionRecord(form)
      wx.hideLoading()
      if (res.code === 0) {
        wx.showToast({ title: '巡视打卡成功', icon: 'success' })
        setTimeout(() => wx.navigateBack(), 700)
      } else {
        wx.showToast({ title: res.message || '提交失败', icon: 'none' })
      }
    } catch (e) {
      console.error('inspection submit failed', e)
      wx.hideLoading()
      wx.showModal({
        title: '巡视记录提交失败',
        content: errorMessage(e, '提交失败，请检查网络后重试'),
        showCancel: false
      })
    } finally {
      this.setData({ saving: false })
    }
  }
})
