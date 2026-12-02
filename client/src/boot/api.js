import { defineBoot } from '#q-app/wrappers'
import axios from 'axios'
import { Notify, LocalStorage } from 'quasar'

// Web 開發時 API_URL 留空走 proxy；手機 App 與桌面版會帶完整網址
export const api = axios.create({ baseURL: `${process.env.API_URL || ''}/api`, timeout: 20000 })

/** 從錯誤取出給使用者看的訊息 */
export const errorText = err =>
  err?.response?.data?.error || (err?.code === 'ERR_NETWORK' ? '連不到伺服器，請檢查網路' : '發生錯誤，請稍後再試')

export default defineBoot(({ router }) => {
  api.interceptors.request.use(config => {
    const token = LocalStorage.getItem('token')
    if (token) config.headers.Authorization = `Bearer ${token}`
    return config
  })
  api.interceptors.response.use(
    res => res,
    err => {
      if (err?.response?.status === 401 && !err.config.url.startsWith('/auth/')) {
        LocalStorage.remove('token')
        router.push({ name: 'login' })
      }
      return Promise.reject(err)
    }
  )
})

/** 呼叫 API，失敗時顯示通知並回傳 null；需要自行處理錯誤時直接用 api */
export async function call (fn, okMessage) {
  try {
    const res = await fn(api)
    if (okMessage) Notify.create({ type: 'positive', message: okMessage })
    return res?.data ?? true
  } catch (err) {
    Notify.create({ type: 'negative', message: errorText(err) })
    return null
  }
}
