import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { requireAuth } from './auth.js';
import { loadBook } from './bookAccess.js';
import { errorHandler } from './errors.js';
import swaggerUi from 'swagger-ui-express';
import { openapi } from './openapi.js';
import authRoutes from './routes/auth.js';
import bookRoutes from './routes/books.js';
import { members, invites, join } from './routes/members.js';
import accounts from './routes/accounts.js';
import categories from './routes/categories.js';
import transactions from './routes/transactions.js';
import budgets from './routes/budgets.js';
import fundNotes from './routes/fundNotes.js';
import stocks from './routes/stocks.js';
import rules from './routes/rules.js';
import recurring from './routes/recurring.js';
import reports from './routes/reports.js';
import shopping from './routes/shopping.js';
import chores from './routes/chores.js';
import babies from './routes/babies.js';
import ai from './routes/ai.js';
import { lineWebhook } from './routes/line.js';
import { uploadsRoot } from './services/uploads.js';
import path from 'path';
import { fileURLToPath } from 'url';

// ▼ 補上這兩行，否則下方 __dirname 會報錯
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp() {
  const app = express();
  const origins = (process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);

  // ▼ 關閉 CSP 避免阻擋 Quasar 前端靜態資源與圖示
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({ origin: (o, cb) => cb(null, !o || o === 'null' || origins.includes(o)) }));
  // LINE webhook 要用原始 body 驗證簽章，必須放在 express.json 之前
  app.post('/api/line/webhook', express.raw({ type: '*/*', limit: '1mb' }), lineWebhook);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  if (process.env.ENABLE_DOCS === 'true' || (process.env.NODE_ENV !== 'production' && process.env.ENABLE_DOCS !== 'false')) {
    app.get('/api/openapi.json', (_req, res) => res.json(openapi));
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapi, {
      customSiteTitle: '家暮らし API 文件',
      swaggerOptions: { persistAuthorization: true, docExpansion: 'none', tagsSorter: undefined, tryItOutEnabled: true },
    }));
  }
  app.use('/api/auth', authRoutes);
  app.use('/api', requireAuth);
  app.use('/api/invites', join);
  app.use('/api/books', bookRoutes);

  const book = express.Router({ mergeParams: true });
  book.use(loadBook);
  book.use('/members', members);
  book.use('/invites', invites);
  book.use('/accounts', accounts);
  book.use('/categories', categories);
  book.use('/transactions', transactions);
  book.use('/budgets', budgets);
  book.use('/fund-notes', fundNotes);
  book.use('/stocks', stocks);
  book.use('/rules', rules);
  book.use('/recurring', recurring);
  book.use('/reports', reports);
  book.use('/shopping', shopping);
  book.use('/chores', chores);
  book.use('/babies', babies);
  book.use('/ai', ai);
  app.use('/api/books/:bookId', book);

  app.use('/api', (_req, res) => res.status(404).json({ error: '找不到這個 API' }));

  // ▼ 上傳的照片（檔名是亂數，沒有登入檢查，跟靜態資源一樣公開）
  app.use('/uploads', express.static(uploadsRoot));

  // ▼ 託管 Quasar 打包後的靜態檔案
  const clientDistPath = path.resolve(__dirname, '../../client/dist/spa');
  app.use(express.static(clientDistPath));

  // ▼ Vue Router History 模式支援
  app.get('*', (req, res) => {
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });

  // ▼ 錯誤處理放最後
  app.use(errorHandler);

  return app;
}