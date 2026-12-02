import { register } from 'register-service-worker'
import { Notify } from 'quasar'

// 有新版本時提示重新整理
register(process.env.SERVICE_WORKER_FILE, {
  updated () {
    Notify.create({
      message: '家暮らし有新版本',
      timeout: 0,
      actions: [{ label: '重新整理', color: 'white', handler: () => window.location.reload() }],
    })
  },
  offline () {
    Notify.create({ message: '目前離線，資料可能不是最新的', color: 'warning' })
  },
})
