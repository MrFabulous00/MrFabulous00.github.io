const {chromium}=require(process.env.PLAYWRIGHT??'playwright-core');const U='http://localhost:8799/',O=(process.argv[2]??'e2e/out');
let pass=0,fail=0;const ok=(c,m,x)=>{c?pass++:(fail++,console.log('FAIL',m,x??''))};
const slow=p=>{const c=p.click.bind(p);let last={s:'',t:0};p.click=async(s,o)=>{if(s==='[data-add=sleep]')await p.waitForTimeout(1050);else if(/^\[data-add/.test(s)&&s===last.s&&Date.now()-last.t<750)await p.waitForTimeout(750);await c(s,o);last={s,t:Date.now()};if(/^#meds \.main|^#medlist/.test(s))await p.waitForTimeout(700)};const pr=p.press.bind(p);p.press=async(s,k,o)=>{await pr(s,k,o);if(s==='#medname')await p.waitForTimeout(700)};return p};
(async()=>{const b=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{channel:'chrome'});const errs=[];
const phone=async(o={})=>{const c=await b.newContext({viewport:{width:390,height:844},locale:'ko-KR',timezoneId:'Asia/Seoul',permissions:['clipboard-read','clipboard-write'],...o});const p=await c.newPage();p.setDefaultTimeout(6000);p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&!/ERR_INTERNET|404|Failed to load/.test(m.text())&&errs.push(m.text()));p.dlg=[];p.on('dialog',d=>{p.dlg.push(d.message());p.no?d.dismiss():d.accept()});return slow(p)};
const T=(p,s)=>p.innerText(s),soon=async(f,m,ms=14000)=>{const t=Date.now();while(Date.now()-t<ms){if(await f().catch(()=>0))return ok(1,m);await new Promise(r=>setTimeout(r,150))}ok(0,m)};

const ready=p=>p.waitForFunction(()=>!document.querySelector('[data-add=feed]').disabled);
const make=async(n='엄마')=>{const p=await phone();await p.goto(U);await p.click('#make');await p.click(`#names button:has-text("${n}")`);await p.click('#kids [data-close]');await ready(p);return p};
const join=async(url,n='아빠')=>{const p=await phone();await p.goto(url);await p.click(`#names button:has-text("${n}")`);await ready(p);return p};
const poke=p=>p.evaluate(()=>dispatchEvent(new Event('online')));
const med=async(p,n)=>{await p.click('[data-add=med]');await p.fill('#medname',n);await p.click('#meds .main')};
const twins=async(p,a,b)=>{await p.click('#menu');await p.click('#setkids');await p.locator('#kidrows input').nth(0).fill(a);await p.click('#addkid');await p.locator('#kidrows input').nth(1).fill(b);await p.click('#kids .main')};
const wipe=async p=>{p.no=false;await p.goto('about:blank');await p.goto(U);await p.waitForTimeout(500);if(await p.isVisible('#board')){await p.click('#menu');await p.click('#wipe');await soon(()=>p.isVisible('#make'),'지우기')}};
const ls=(p,f)=>p.evaluate(f);const sec=async(m,f)=>{try{await f()}catch(e){ok(0,m+' 중단: '+e.message.slice(0,260))}};



for(const gap of [0,150])await sec('간격 '+gap,async()=>{const A=await make(),B=await join(A.url());const go=async p=>{await p.click('#menu');await p.click('#rotate')};await B.click('#menu');if(gap){await B.route('**/api/events?*',async r=>{await new Promise(x=>setTimeout(x,900));r.continue().catch(()=>{})})}await Promise.all([go(A),(async()=>{await B.click('#rotate')})()]);await A.waitForTimeout(3500);
const t=[await T(A,'#toast p'),await T(B,'#toast p')];ok(t.filter(x=>/^링크를 바꿨어요/.test(x)).length===1&&t.filter(x=>/같은 링크를 쓰는지|상대방이 먼저 링크를/.test(x)).length===1,'한쪽만 바꿨다고 하고 다른 쪽에는 바르게 안내',t);await wipe(A);await wipe(B)});
ok(!errs.length,'콘솔 오류',errs);console.log('pass',pass,'fail',fail);await b.close()})()
