// Quasar 設定：同一份程式碼輸出 SPA / PWA / Capacitor（Android、iOS）/ Electron（Windows、macOS、Linux）
import { defineConfig } from '#q-app/wrappers'

export default defineConfig((ctx) => ({
  boot: ['api'],
  css: ['app.scss'],
  extras: ['material-icons'],

  build: {
    target: { browser: ['es2022', 'firefox115', 'chrome115', 'safari15'], node: 'node20' },
    // hash 模式：App 與桌面版用檔案載入時路由才不會失效
    vueRouterMode: 'hash',
    env: {
      // Web（SPA / PWA）強制留空走同源相對路徑；App 與桌面版一定要帶 API_URL 環境變數指定對外網域
      API_URL: (ctx.mode.spa || ctx.mode.pwa) ? '' : (process.env.API_URL || 'https://api.example.com'),
    },
  },

  devServer: {
    open: false,
    port: 9000,
    proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: true } },
  },

  framework: {
    lang: 'zh-TW',
    iconSet: 'material-icons',
    config: { dark: 'auto', notify: { position: 'top', timeout: 2500 } },
    plugins: ['Notify', 'Dialog', 'LocalStorage', 'Loading'],
  },

  pwa: {
    workboxMode: 'GenerateSW',
    injectPwaMetaTags: true,
    swFilename: 'sw.js',
    manifestFilename: 'manifest.json',
  },

  capacitor: { hideSplashscreen: true },

  electron: {
    preloadScripts: ['electron-preload'],
    inspectPort: 5858,
    bundler: 'packager',
    packager: {},
    builder: { appId: 'app.jiazhangben' },
  },
}))