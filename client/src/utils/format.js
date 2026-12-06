// 金額、日期、顏色的共用格式化
const pad = n => String(n).padStart(2, '0')
export const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const today = () => isoOf(new Date())
export const thisMonth = () => today().slice(0, 7)

export const fmt = n => Math.round(Math.abs(+n || 0)).toLocaleString('en-US')
export const fmtS = n => (n < 0 ? '−' : '') + fmt(n)
/** 依幣別顯示；主幣別不加前綴 */
export const fmtC = (n, cur, base = 'TWD') => !cur || cur === base
  ? fmtS(n)
  : `${cur} ${n < 0 ? '−' : ''}${Math.abs(+n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`

export const monthLabel = m => `${m.slice(0, 4)} 年 ${+m.slice(5)} 月`
export const shiftMonth = (m, d) => {
  const [y, mm] = m.split('-').map(Number)
  const dt = new Date(y, mm - 1 + d, 1)
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}`
}
export const daysInMonth = m => { const [y, mm] = m.split('-').map(Number); return new Date(y, mm, 0).getDate() }
/** 新增交易預設日期：若正在瀏覽的月份不是本月，用該月份對應的日期（避免記成當下實際月份） */
export const dateInMonth = m => `${m}-${pad(Math.min(new Date().getDate(), daysInMonth(m)))}`
export const daysLeft = m => {
  const cur = thisMonth()
  if (m < cur) return 0
  if (m > cur) return daysInMonth(m)
  return daysInMonth(m) - new Date().getDate() + 1
}
export const md = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`
export const WEEKDAYS = '日一二三四五六'
export const weekday = d => '週' + WEEKDAYS[new Date(d + 'T00:00:00').getDay()]
export const addDays = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return isoOf(x) }

export const COLORS = ['brand', 'food', 'transport', 'home', 'shopping', 'care', 'baby', 'housing', 'other']
export const cvar = c => `var(--c-${c || 'other'})`

export const ACCOUNT_TYPES = { bank: '銀行帳戶', cash: '現金', credit: '信用卡', invest: '投資', foreign: '外幣', other: '其他' }
export const CURRENCIES = { TWD: '新台幣', USD: '美元', JPY: '日圓', EUR: '歐元', CNY: '人民幣', HKD: '港幣', KRW: '韓元' }
export const ROLES = { owner: '管理者', editor: '記帳者', viewer: '檢視者' }
export const ROLE_DESC = {
  owner: '可以做所有事，包含帳戶、分類、成員與設定',
  editor: '可以記帳、編輯交易、存入目標，不能改設定',
  viewer: '只能查看，不能新增或修改',
}
export const TX_TYPES = { expense: '支出', income: '收入', transfer: '轉帳', salary: '薪資' }

/** 伺服器回傳的 /uploads/... 路徑轉成完整網址；手機 App／桌面版用 API_URL，Web 用相對路徑即可 */
export const assetUrl = p => (p ? `${process.env.API_URL || ''}${p}` : null)

export const freqLabel = r => r.unit === 'y'
  ? `每年 ${r.month} 月 ${r.day} 號`
  : r.unit === 'w' ? `每週${WEEKDAYS[r.day]}` : `每月 ${r.day} 號`
