// 開發與本機預覽時的玩家檔案 API。正式站由 Vercel 執行 api/profile.js，這段不會進到成品。
// 預設存在記憶體；設 PROFILE_DB=資料夾 就存成檔案。
function profileApi() {
  const use = async server => {
    const { createApi, memoryStore } = await import('./api/_profile.js'), fs = await import('node:fs'), dir = process.env.PROFILE_DB; if (dir) fs.mkdirSync(dir, { recursive: true });
    const api = createApi({ limits: { rate: 100 }, store: memoryStore(dir && { load: n => { try { return fs.readFileSync(`${dir}/${n}`, 'utf8'); } catch { return null; } }, save: (n, t) => fs.writeFileSync(`${dir}/${n}`, t) }) });
    server.middlewares.use('/api/profile', async (q, r) => {
      const body = []; for await (const b of q) body.push(b);
      const x = await api(new Request(`http://${q.headers.host}${q.originalUrl}`, { method: q.method, headers: q.headers, ...(body.length && { body: Buffer.concat(body) }) }));
      r.statusCode = x.status; x.headers.forEach((v, k) => r.setHeader(k, v)); r.end(await x.text());
    });
  };
  return { name: 'profile-api', configureServer: use, configurePreviewServer: use };
}
// 相容到 iOS Safari 15.4：語法降到 safari15，CSS 只留得住的寫法
export default { plugins: [profileApi()], server: process.env.NO_HMR ? { hmr: false, watch: null } : {}, build: { target: ['safari15', 'chrome100', 'firefox100'], cssTarget: ['safari15', 'chrome100', 'firefox100'] } };
