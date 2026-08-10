const FULL_LIST = [
  { pagePath: '/pages/index/index', text: '首页', icon: 'home' },
  { pagePath: '/pages/catalog/catalog', text: '目录', icon: 'grid' },
  { pagePath: '/pages/mine/mine', text: '我的', icon: 'user' }
]

Component({
  data: {
    selected: 0,
    list: FULL_LIST
  },

  methods: {
    syncRole(role) {
      this.setData({ list: role === 'visitor' ? FULL_LIST.slice(0, 2) : FULL_LIST })
    },

    switchTab(e) {
      const { path, index } = e.currentTarget.dataset
      wx.switchTab({ url: path })
      this.setData({ selected: index })
    }
  }
})
