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

await sec('약',async()=>{const A=await make(),B=await join(A.url());
 await A.route('**/api/events?*',async r=>{await new Promise(x=>setTimeout(x,1200));r.continue().catch(()=>{})});
 await med(B,'타이레놀');await B.waitForTimeout(300);A.dlg.length=0;A.no=true;await A.click('[data-add=med]');ok(/확인하는 중/.test(await T(A,'#medstate')),'확인 전에는 확인했다고 안 함',await T(A,'#medstate'));await A.fill('#medname','타이 레놀');await A.click('#meds .main');await soon(async()=>A.dlg.length===1&&/아빠.*이미 기록/.test(A.dlg[0]),'상대방이 방금 먹인 약을 기다렸다 알림(띄어쓰기 달라도)');ok(await A.isVisible('#meds')&&await A.isEnabled('#medgo'),'취소하면 다시 고를 수 있음');await A.click('#meds [data-close]');A.no=false;
 A.dlg.length=0;await A.click('[data-add=med]');await A.fill('#medname','철분');const n=await A.locator('#days li').count();await A.press('#medname','Enter').catch(()=>{});if(await A.isVisible('#meds'))await A.click('#meds [data-close]');await A.waitForTimeout(2600);
 await A.unroute('**/api/events?*');
 // 서로 모르고 오프라인에서 같은 약
 await A.context().setOffline(true);await B.context().setOffline(true);await poke(A);await poke(B);await soon(async()=>await A.isVisible('#warn')&&await B.isVisible('#warn'),'둘 다 끊김');A.dlg.length=0;await med(A,'해열제');ok(A.dlg.length===1&&/확인하지 못했어요/.test(A.dlg[0]),'끊겼을 때는 확인 못 했다고 묻고 기록',A.dlg);await med(B,'해열제');
 await A.context().setOffline(false);await poke(A);await A.waitForTimeout(900);await B.context().setOffline(false);await poke(B);await soon(async()=>/해열제.*두 번 기록/.test(await T(B,'#warn')),'나중에 이은 쪽에 중복 알림');await soon(async()=>/해열제.*두 번 기록/.test(await T(A,'#warn')),'먼저 이은 쪽에도 중복 알림');
 await wipe(A)});
await sec('더블 되돌리기',async()=>{const A=await make();await A.click('[data-add=pee]');await A.click('#hush');await A.click('#days li button');await A.click('#del');await A.evaluate(()=>{const u=document.querySelector('#undo');u.click();u.click()});ok(await A.locator('#days li').count()===1,'되돌리기 두 번 → 1건');
 // 저장 공간 부족
 await A.evaluate(()=>{Storage.prototype.setItem=()=>{throw Error('full')}});await A.context().setOffline(true);await A.click('[data-add=poo]');await A.waitForTimeout(500);ok(/저장할 공간이 없어요/.test(await T(A,'#warn')),'저장 공간 경고가 남아 있음',await T(A,'#warn'));await A.context().setOffline(false);await poke(A);await soon(async()=>!(await A.isVisible('#warn')),'보내고 나면 경고가 사라짐');await wipe(A)});
ok(!errs.length,'콘솔 오류',errs);console.log('pass',pass,'fail',fail);await b.close()})()
