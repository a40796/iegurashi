// 只暴露必要的資訊給前端，保持 contextIsolation
import { contextBridge } from 'electron'

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
})
