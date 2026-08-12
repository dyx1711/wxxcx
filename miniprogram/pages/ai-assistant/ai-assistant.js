const api = require('../../services/api')
const app = getApp()

const ACTION_CONFIG = {
  diagnoseFault: {
    title: 'AI 故障助手',
    subtitle: '描述故障现象，AI 会结合设备档案、历史记录和近期工单给出排查建议。',
    placeholder: '例如：运行时异响，压力波动，现场有轻微漏油...',
    button: '生成故障排查建议',
    presets: ['分析可能原因', '给出排查步骤', '提示安全风险']
  },
  maintenanceGuide: {
    title: 'AI 保养助手',
    subtitle: 'AI 会结合设备参数、保养周期、维修指南和历史保养记录生成保养建议。',
    placeholder: '例如：准备做季度保养，需要检查哪些项目...',
    button: '生成保养建议',
    presets: ['生成保养项目', '列出注意事项', '建议备件清单']
  },
  summarizeWorkorder: {
    title: 'AI 工单摘要',
    subtitle: 'AI 会根据工单描述、处理进度和工作留痕整理规范摘要。',
    placeholder: '可补充处理细节、图片说明或希望重点强调的内容...',
    button: '生成工单摘要',
    presets: ['整理故障原因', '整理处理动作', '给出后续建议']
  },
  summarizeRecord: {
    title: 'AI 整理结论',
    subtitle: 'AI 会根据维修保养记录整理结论、关键发现和后续建议。',
    placeholder: '可补充本次记录需要重点整理的方向...',
    button: '整理记录结论',
    presets: ['整理结论摘要', '提炼关键发现', '沉淀知识点']
  },
  askKnowledge: {
    title: 'AI设备助手',
    subtitle: '询问设备维修、保养、工单处理等问题，AI 会结合知识库和系统数据回答。',
    placeholder: '例如：输水泵季度保养要做哪些检查？',
    button: '询问 AI',
    presets: ['输水泵季度保养要做哪些检查？', '空压机异响怎么排查？', 'PLC 控制器故障如何处理？']
  }
}

Page({
  data: {
    action: 'askKnowledge',
    title: 'AI 助手',
    subtitle: '',
    placeholder: '',
    button: '询问 AI',
    presets: [],
    deviceId: '',
    workorderId: '',
    recordId: '',
    input: '',
    answer: '',
    loading: false
  },

  async onLoad(options = {}) {
    const aiEnabled = await app.refreshAiFeature()
    if (!aiEnabled) {
      wx.showToast({ title: 'AI 功能当前已关闭', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 800)
      return
    }
    const action = ACTION_CONFIG[options.action] ? options.action : 'askKnowledge'
    const config = ACTION_CONFIG[action]
    this.setData({
      action,
      title: config.title,
      subtitle: config.subtitle,
      placeholder: config.placeholder,
      button: config.button,
      presets: config.presets,
      deviceId: options.deviceId || '',
      workorderId: options.workorderId || '',
      recordId: options.recordId || ''
    })
    wx.setNavigationBarTitle({ title: config.title })
  },

  onInput(e) {
    this.setData({ input: e.detail.value })
  },

  usePreset(e) {
    const text = e.currentTarget.dataset.text || ''
    this.setData({ input: text })
  },

  async submit() {
    if (this.data.loading) return
    const aiEnabled = await app.refreshAiFeature()
    if (!aiEnabled) {
      wx.showToast({ title: 'AI 功能当前已关闭', icon: 'none' })
      return
    }
    if (this.data.action === 'askKnowledge' && !this.data.input.trim()) {
      wx.showToast({ title: '请输入问题', icon: 'none' })
      return
    }
    this.setData({ loading: true, answer: '' })
    wx.showLoading({ title: 'AI 思考中' })
    try {
      const res = await api.callAiAssistant({
        action: this.data.action,
        deviceId: this.data.deviceId,
        workorderId: this.data.workorderId,
        recordId: this.data.recordId,
        input: this.data.input
      })
      wx.hideLoading()
      if (res.code === 0) {
        this.setData({ answer: res.data.answer || 'AI 暂未返回内容' })
      } else {
        wx.showToast({ title: res.message || 'AI 调用失败', icon: 'none' })
      }
    } catch (e) {
      wx.hideLoading()
      console.error('callAiAssistant failed', e)
      const message = e && (e.errMsg || e.message) || 'AI 调用失败'
      wx.showModal({
        title: 'AI 调用失败',
        content: message,
        showCancel: false
      })
    }
    this.setData({ loading: false })
  },

  copyAnswer() {
    if (!this.data.answer) return
    wx.setClipboardData({ data: this.data.answer })
  }
})
