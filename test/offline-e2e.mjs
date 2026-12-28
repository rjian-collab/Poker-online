// 離線玩的端對端測試。執行：npm run build && NODE_PATH=... node test/offline-e2e.mjs（要先建置，因為要測 service worker）
// 先上線同桌 → 關掉網站與牽線 → 離線開房、掃一次／短碼／互掃 → 打完一局 → 重整接回
import {createRequire} from 'node:module';import {spawn} from 'node:child_process';import {tmpdir} from 'node:os';import {existsSync} from 'node:fs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');const R=new URL('..', import.meta.url).pathname.replace(/\/$/,''),PORT=Number(process.env.PORT)||4181,SHOTS=process.env.SHOTS||tmpdir(),PE=PORT+1,base=`http://127.0.0.1:${PORT}/`,Q=`peerhost=127.0.0.1&peerport=${PE}`;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));const procs=[spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','-d',R+'/dist'],{stdio:'ignore'}),spawn(R+'/node_modules/.bin/peerjs',['--port',PE,'--host','127.0.0.1'],{stdio:'ignore'})];await sleep(1500);
const bs=[],ps=[],errs=[];const N=['阿明','小美','大華','桌機'];
const T=(p,id)=>p.locator(`[data-testid="${id}"]`).first(),see=async(p,id)=>await T(p,id).isVisible().catch(()=>0)&&await T(p,id).isEnabled().catch(()=>0),tap=(p,id)=>T(p,id).click({timeout:4000});
const until=async(f,w,ms=15000)=>{const e=Date.now()+ms;while(Date.now()<e){if(await f().catch(()=>0))return;await sleep(80)}throw Error('逾時 '+w)};
const seat=(p,n)=>until(async()=>(await p.locator('.seat').allInnerTexts()).some(t=>t.includes(n)),n+' 入座');
let failed=false;const ok=s=>console.log('OK',s,((Date.now()-t0)/1000).toFixed(1));const t0=Date.now();
try{
for(let i=0;i<4;i++){const b=await chromium.launch({executablePath:['/opt/pw-browsers/chromium','/usr/bin/google-chrome'].find(existsSync),proxy:{server:'http://127.0.0.1:9',bypass:'127.0.0.1'},args:['--use-fake-ui-for-media-stream',...(i<3?['--use-fake-device-for-media-stream']:[])]});bs.push(b);const c=await b.newContext({viewport:i==3?{width:1280,height:800}:{width:390,height:844},isMobile:i<3,hasTouch:i<3,permissions:i<3?['camera']:[]});await c.addInitScript(()=>{const m=navigator.mediaDevices;if(!m)return;const real=m.getUserMedia.bind(m);m.getUserMedia=async o=>{const s=await real(o);if(!window.__img||!o.video)return s;const im=new Image();im.src=window.__img;await im.decode();const v=document.createElement('canvas');v.width=1280;v.height=720;const x=v.getContext('2d');const draw=()=>{x.fillStyle='#667';x.fillRect(0,0,1280,720);x.save();x.translate(640,360);x.rotate(.12);x.drawImage(im,-210,-210,420,420);x.restore()};draw();setInterval(draw,100);return v.captureStream(10)}});const p=await c.newPage();ps.push(p);p.on('pageerror',e=>errs.push(i+' '+e.stack.slice(0,300)));}
const [a,b,c,d]=ps;
// 有網路：阿明、小美、桌機同桌（大華沒有）
await a.goto(`${base}?${Q}`);await T(a,'name').fill(N[0]);await tap(a,'create-room');await until(async()=>new URL(a.url()).searchParams.get('room'),'房號');const code=new URL(a.url()).searchParams.get('room');
for(const [p,n] of [[b,N[1]],[d,N[3]]]){await p.goto(`${base}?room=${code}&${Q}`);await T(p,'name').fill(n);await tap(p,'join-room');await seat(p,N[0])}
await c.goto(base);await T(c,'name').fill(N[2]);
await until(async()=>(await a.evaluate(()=>JSON.parse(localStorage['rj-known']||'[]').length))==2,'阿明記住 2 人');await until(async()=>(await d.evaluate(()=>JSON.parse(localStorage['rj-known']||'[]').length))==2,'桌機記住 2 人');
await tap(a,'members');await a.screenshot({path:`${SHOTS}/o-members.png`});await a.locator('.of-star').first().click();ok('線上同桌自動記住 '+await a.evaluate(()=>JSON.stringify(JSON.parse(localStorage['rj-known']).map(x=>[x.name,x.star]))));
for(const p of ps)await until(()=>p.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration())?.active),'SW 存好');
await a.evaluate(()=>document.getElementById('dialog').close());for(const p of [b,d,a]){await p.getByText('離開',{exact:true}).first().click();await tap(p,'leave-yes');}
procs.forEach(p=>p.kill());await sleep(500);
// 沒有網路
for(const p of ps){await p.goto(base);await T(p,'no-net').waitFor({timeout:15000})}ok('斷網後重開網頁，首頁換成離線按鈕');await a.screenshot({path:`${SHOTS}/o-home.png`});
await tap(a,'lan-host');await until(async()=>await T(a,'lan-qr').getAttribute('data-body'),'離線 QR');await until(async()=>{await tap(a,'lan-show-codes');const n=await a.locator('.of-short').count();await a.evaluate(()=>document.getElementById('dialog').close());return n==2},'兩組短碼');
await a.screenshot({path:`${SHOTS}/o-lobby.png`});const qr=await T(a,'lan-qr').getAttribute('data-body');ok('離線開房 QR 長度 '+qr.length);
// 小美：等於手機相機掃到網址
await b.goto(`${base}#L=${qr}`);await b.reload();await seat(b,N[0]);ok('小美掃一次入座');
// 桌機：短碼
await tap(a,'lan-show-codes');await sleep(300);await a.screenshot({path:`${SHOTS}/o-codes.png`});const sc=await a.locator('.of-people li',{hasText:'桌機'}).locator('.of-short').innerText();await a.evaluate(()=>document.getElementById('dialog').close());
await T(d,'name').fill(N[3]);await d.getByText('怎麼玩、輸入短碼').click();await d.screenshot({path:`${SHOTS}/o-help.png`});await T(d,'lan-code').fill(sc.toLowerCase());await tap(d,'lan-code-go');await seat(d,N[0]);ok('桌機用短碼入座 '+sc);
// 大華：不認得，互掃，房主晚點才掃（DELAY 毫秒）
const pic=(p,id)=>T(p,id).evaluate(c=>c.toDataURL());await c.evaluate(x=>window.__img=x,await pic(a,'lan-qr'));await T(c,'name').fill(N[2]);await tap(c,'lan-scan');await sleep(700);await c.screenshot({path:`${SHOTS}/o-scan.png`});
await T(c,'answer-qr').waitFor({timeout:15000});ok('大華用鏡頭掃到房主');await sleep(500);await c.screenshot({path:`${SHOTS}/o-answer.png`});await a.evaluate(x=>window.__img=x,await pic(c,'answer-qr'));await sleep(Number(process.env.DELAY)||1000);await tap(a,'lan-new');await seat(c,N[0]);ok('大華互掃入座');
await until(async()=>(await c.evaluate(()=>JSON.parse(localStorage['rj-known']||'[]').length))==3,'大華也記住大家');
// 重新整理玩家：不用重掃
await b.reload();await seat(b,N[0]);await c.reload();await seat(c,N[0]);ok('玩家重新整理自動接回');
await until(async()=>(await a.locator('.seat').allInnerTexts()).filter(t=>/斷線/.test(t)).length==0,'沒有人斷線');
await tap(a,'start-game');let h=0;const end=Date.now()+90000;let mid=0;
while(Date.now()<end&&!await see(a,'rematch')){for(const p of ps){if(await see(p,'vote-card-bigtwo'))await tap(p,'vote-card-bigtwo').catch(()=>{});else if(await p.locator('[data-testid^="vote-card-"]').count())await p.locator('[data-testid^="vote-card-"]').first().click({timeout:500}).catch(()=>{});for(const x of ['intro','take'])if(await see(p,x))await tap(p,x).catch(()=>{});
 if(await see(p,'hint')){h++;await tap(p,'hint').catch(()=>{});await sleep(30);await tap(p,await see(p,'play')?'play':'pass').catch(()=>{});}
 if(h==8&&!mid){mid=1;await d.reload();await until(async()=>await d.locator('[data-testid="hand-card"]').count(),'桌機局中接回');ok('局中重新整理接回');}}await sleep(30)}
if(!await see(a,'rematch'))throw Error('沒打完 '+h);ok('打完一局，出牌 '+h+' 次');await a.screenshot({path:`${SHOTS}/o-over.png`});
}catch(e){failed=true;console.log('FAIL',e.message.slice(0,400));for(let i=0;i<4;i++)await ps[i]?.screenshot({path:`${SHOTS}/o-fail${i}.png`}).catch(()=>{});console.log(await ps[1].evaluate(()=>localStorage['rj-diag'].slice(-900)).catch(()=>''));console.log(await ps[0].evaluate(()=>localStorage['rj-diag'].slice(-900)).catch(()=>''))}
console.log('頁面錯誤',errs);for(const b of bs)await b.close();procs.forEach(p=>p.kill());process.exit(failed||errs.length?1:0);
