// 打包離線版。執行：npm run offline [-- node.exe 的路徑]，成品在 dist-offline/。給了 node.exe 就一起放進去，使用者不必安裝任何東西。
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'vite';
const OUT = 'dist-offline', exe = process.argv[2];
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT);
await build({ mode: 'offline', build: { outDir: `${OUT}/web`, emptyOutDir: true }, logLevel: 'warn' });
await build({ configFile: false, publicDir: false, logLevel: 'warn', ssr: { noExternal: true }, build: { ssr: 'offline/server.mjs', outDir: OUT, emptyOutDir: false, target: 'node22', rollupOptions: { external: ['@vercel/blob'], output: { entryFileNames: 'server.mjs' } } } });
if (exe) copyFileSync(exe, `${OUT}/node.exe`);
// 批次檔只能用英文與 CRLF，中文由 server.mjs 印
writeFileSync(`${OUT}/start.bat`, ['@echo off', 'chcp 65001 >nul', 'cd /d "%~dp0"', 'if exist node.exe (node.exe server.mjs) else (node server.mjs)', 'pause', ''].join('\r\n'));
copyFileSync('offline/README.txt', `${OUT}/README.txt`);
console.log(`完成：${OUT}/`);
