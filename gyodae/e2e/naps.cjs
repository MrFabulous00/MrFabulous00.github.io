const {chromium}=require(process.env.PLAYWRIGHT??'playwright-core');const U='http://localhost:8799/',O=(process.argv[2]??'e2e/out');
let reqs=0;const T0=Date.now();let pass=0,fail=0;const ok=(c,m,x)=>{c?pass++:(fail++,console.log('FAIL',m,x??''))};
const slow=p=>{const c=p.click.bind(p);let last={s:'',t:0};p.click=async(s,o)=>{if(s==='[data-add=sleep]')await p.waitForTimeout(1050);else if(/^\[data-add/.test(s)&&s===last.s&&Date.now()-last.t<750)await p.waitForTimeout(750);await c(s,o);last={s,t:Date.now()};if(/^#meds \.main|^#medlist/.test(s))await p.waitForTimeout(700)};const pr=p.press.bind(p);p.press=async(s,k,o)=>{await pr(s,k,o);if(s==='#medname')await p.waitForTimeout(700)};return p};
(async()=>{const b=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{channel:'chrome'});const errs=[];
const phone=async(o={})=>{const c=await b.newContext({viewport:{width:390,height:844},locale:'ko-KR',timezoneId:'Asia/Seoul',permissions:['clipboard-read','clipboard-write'],...o});const p=await c.newPage();p.setDefaultTimeout(6000);p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&!/ERR_INTERNET|404|Failed to load/.test(m.text())&&errs.push(m.text()));p.dlg=[];p.on('response',x=>x.status()===429&&console.log('429',((Date.now()-T0)/1000).toFixed(1)+'s'));p.on('request',x=>/api/.test(x.url())&&reqs++);p.on('dialog',d=>{p.dlg.push(d.message());p.no?d.dismiss():d.accept()});return slow(p)};
const T=(p,s)=>p.innerText(s),soon=async(f,m,ms=14000)=>{const t=Date.now();while(Date.now()-t<ms){if(await f().catch(()=>0))return ok(1,m);await new Promise(r=>setTimeout(r,150))}ok(0,m)};
try{
const A=await phone();await A.goto(U);await A.click('#make');await A.click('#names button:has-text("엄마")');await A.fill('#kidrows input','지안');await A.click('#addkid');await A.locator('#kidrows input').nth(1).fill('서안');await A.click('#kids .main');
const B=await phone();await B.goto(A.url());await B.click('#names button:has-text("아빠")');await B.waitForSelector('#kidbar button',{timeout:14000});
await A.click('#kidbar button:has-text("지안")');await A.click('[data-add=sleep]');await A.waitForTimeout(500);await B.click('[data-add=sleep]');await A.waitForTimeout(500);await A.click('[data-add=sleep]');
const s=i=>B.innerText(`[data-f=sleep-${i}]`);await soon(async()=>/깨어/.test(await s(1))&&/자는 중/.test(await s(2)),'동시에 재운 뒤 깨우면 겹친 잠도 깸');await A.waitForTimeout(500);ok(/깨어/.test(await T(A,'#sleep .name')),'깨운 쪽도 깨어 있음',await T(A,'#sleep .name'));
// 오래된 아이 정보는 새로 고쳐 30일 뒤에도 남는다
const age=()=>A.evaluate(()=>{const k=Object.keys(localStorage).find(k=>k.startsWith('gyodae:b:'));return JSON.parse(localStorage[k]).events.filter(e=>e[1].k==='kid').map(e=>Date.now()-e[1].at)});
await A.evaluate(()=>{const k=Object.keys(localStorage).find(k=>k.startsWith('gyodae:b:')),b=JSON.parse(localStorage[k]);b.events.forEach(e=>{if(e[1].k==='kid')e[1].at-=40*864e5});localStorage[k]=JSON.stringify(b)});await A.reload();
await soon(async()=>{const x=await age();return x.length===2&&x.every(n=>n<60000)},'오래된 아이 정보 새로 고침');ok((await A.locator('#kidbar button').count())===3,'아이 그대로');
// 처음 여는 휴대폰은 아이가 몇 명인지 받기 전에는 기록할 수 없다
const C=await phone();await C.route('**/api/**',async r=>{await new Promise(x=>setTimeout(x,1200));r.continue().catch(()=>{})});await C.goto(A.url());await C.click('#names button');ok(await C.isDisabled('[data-add=feed]'),'받기 전에는 버튼 잠금');await soon(async()=>!(await C.isDisabled('[data-add=feed]'))&&await C.isVisible('#kidbar'),'받은 뒤 열림');
}catch(e){ok(0,'중단: '+e.message.slice(0,500))}
ok(!errs.length,'콘솔 오류',errs);console.log('요청',reqs,((Date.now()-T0)/1000).toFixed(0)+'s');console.log('pass',pass,'fail',fail);await b.close()})()
