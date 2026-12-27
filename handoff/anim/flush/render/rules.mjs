import { BASE, launch } from './play.mjs';
const b = await launch(), p = await b.newPage({ viewport: { width: 360, height: 640 } }); await p.goto(BASE);
await p.getByText('先看規則說明').click(); console.log('首頁規則有 AI 註記：', await p.locator('#dialog', { hasText: '同花順背景由 AI 生成' }).count()); await b.close();
