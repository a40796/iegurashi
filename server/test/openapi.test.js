import { test } from 'node:test';
import assert from 'node:assert/strict';
import SwaggerParser from '@apidevtools/swagger-parser';
import { createApp } from '../src/app.js';
import { openapi } from '../src/openapi.js';

test('OpenAPI 規格格式正確', async () => {
  await SwaggerParser.validate(structuredClone(openapi));
});

/** 從 Express 取出所有實際註冊的路由 */
function expressRoutes(app) {
  const out = [];
  const walk = (stack, prefix) => {
    for (const layer of stack) {
      if (layer.route) {
        for (const m of Object.keys(layer.route.methods)) out.push(`${m.toUpperCase()} ${prefix}${layer.route.path}`.replace(/\/$/, ''));
      } else if (layer.handle?.stack) {
        const src = layer.regexp.source;
        // 把 express 的 regexp 還原成路徑（只處理本專案用到的形式）
        let p = src.replace('^\\/', '/').replace('\\/?(?=\\/|$)', '').replace(/\\\//g, '/').replace(/\(\?:\/\(\[\^\/\]\+\?\)\)/g, '/:param');
        if (p === '/' || p.startsWith('^')) p = '';
        walk(layer.handle.stack, prefix + p);
      }
    }
  };
  walk(app._router.stack, '');
  return out;
}

test('每個 API 路由都有寫在 OpenAPI 規格裡', () => {
  const app = createApp();
  const documented = new Set();
  for (const [path, ops] of Object.entries(openapi.paths)) {
    for (const m of Object.keys(ops)) documented.add(`${m.toUpperCase()} /api${path}`.replace(/\{[^}]+\}/g, ':param'));
  }
  const actual = expressRoutes(app)
    .filter(r => r.includes('/api/') && !r.includes('/api/docs') && !r.includes('openapi.json'))
    .map(r => r.replace(/:[A-Za-z]+/g, ':param'));
  const missing = [...new Set(actual)].filter(r => !documented.has(r));
  const extra = [...documented].filter(r => !actual.includes(r));
  assert.deepEqual(missing, [], '這些路由沒有寫進 openapi.js');
  assert.deepEqual(extra, [], 'openapi.js 裡有不存在的路由');
});
