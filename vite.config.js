// 開發與本機預覽時的玩家檔案 API。正式站由 Vercel 執行 api/profile.js，這段不會進到成品。
// 預設存在記憶體；設 PROFILE_DB=資料夾 就存成檔案。
function profileApi() {
  const use = async server => {
    const { createApi, memoryStore } = await import('./api/_profile.js'), fs = await import('node:fs'), dir = process.env.PROFILE_DB; if (dir) fs.mkdirSync(`${dir}/photo`, { recursive: true });
    const api = createApi({ limits: { rate: 100 }, store: memoryStore(dir && { load: n => { try { return fs.readFileSync(`${dir}/${n}`, 'utf8'); } catch { return null; } }, save: (n, t) => fs.writeFileSync(`${dir}/${n}`, t), del: n => fs.rmSync(`${dir}/${n}`, { force: true }) }) });
    server.middlewares.use('/api/profile', async (q, r) => {
      const body = []; for await (const b of q) body.push(b);
      const x = await api(new Request(`http://${q.headers.host}${q.originalUrl}`, { method: q.method, headers: q.headers, ...(body.length && { body: Buffer.concat(body) }) }));
      r.statusCode = x.status; x.headers.forEach((v, k) => r.setHeader(k, v)); r.end(await x.text());
    });
  };
  return { name: 'profile-api', configureServer: use, configurePreviewServer: use };
}
// 沒有網路也打得開：建置完把要存進裝置的檔案列進 sw.js。影片太大，由 src/pwa.js 之後慢慢存；mqtt 是線上備援才用的。
function offline() {
  let dir = 'dist';
  return { name: 'offline-sw', apply: 'build', configResolved(c) { dir = c.build.outDir; }, async writeBundle() {
    const fs = await import('node:fs'), path = await import('node:path'), { createHash } = await import('node:crypto'), hash = createHash('sha256');
    const list = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => path.relative(dir, path.join(f.parentPath, f.name)).split(path.sep).join('/')).filter(f => !/\.(mp4|txt|map)$|^sw\.js$|mqtt/.test(f)).sort();
    for (const f of list) hash.update(f).update(fs.readFileSync(path.join(dir, f)));
    fs.writeFileSync(path.join(dir, 'sw.js'), `const VERSION = '${hash.digest('hex').slice(0, 12)}', FILES = ${JSON.stringify(list.map(f => f === 'index.html' ? '/' : `/${f}`))};\n${fs.readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8')}`);
  } };
}
// 相容到 iOS Safari 15.4：語法降到 safari15，CSS 只留得住的寫法
export default { plugins: [profileApi(), offline()], server: process.env.NO_HMR ? { hmr: false, watch: null } : {}, build: { target: ['safari15', 'chrome100', 'firefox100'], cssTarget: ['safari15', 'chrome100', 'firefox100'] } };
