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

await sec('링크 바꾸기',async()=>{const A=await make(),url=A.url(),B=await join(url);await A.click('[data-add=pee]');await A.waitForTimeout(400);await poke(B);await soon(async()=>await B.locator('#days li').count()===1,'공유');
 // 옮기는 사이 A와 B가 모두 약을 기록
 let hold=true;await A.route('**/api/events',async r=>{if(hold&&r.request().method()==='POST'){hold=false;await new Promise(x=>setTimeout(x,2500))}r.continue().catch(()=>{})});
 await A.click('#menu');await A.click('#rotate');await A.waitForTimeout(900);await med(B,'상대약');await A.click('[data-add=med]');await A.fill('#medname','내약');await A.click('#meds .main');await soon(async()=>/링크를 바꿨어요/.test(await T(A,'#toast')),'링크 바꿈');await A.unroute('**/api/events');const url2=A.url();ok(url2!==url,'새 주소');
 const C=await join(url2,'할머니'.slice(0,0)||'아빠');await soon(async()=>{const t=await T(C,'#days');return /상대약/.test(t)&&/내약/.test(t)&&/소변/.test(t)},'옮기는 사이의 기록이 새 보드에 모두 있음');
 // B: 끊긴 채로 남은 기록 옮기기
 await B.context().setOffline(true);await med(B,'못보낸약');await B.context().setOffline(false);await poke(B);await soon(async()=>/더 이상 쓸 수 없어요.*1건/.test(await T(B,'#warn')),'끊긴 쪽에 못 보낸 건수');ok(await B.isDisabled('[data-add=pee]'),'끊긴 보드에는 기록 못 함');B.dlg.length=0;await B.goto('about:blank');await B.goto(url2);await soon(async()=>B.dlg.some(d=>/옮길까요/.test(d)),'옮길지 물음');await poke(C);await soon(async()=>/못보낸약/.test(await T(C,'#days')),'못 보낸 기록이 새 보드로 옮겨짐');
 // 끊긴 링크 아이콘으로 열기
 B.dlg.length=0;await B.goto('about:blank');await B.goto(url);await B.waitForTimeout(800);ok(B.url()===url2&&B.dlg.length===0,'끊긴 링크를 열면 쓰던 보드로',[B.url()===url2,B.dlg]);
 // 이전 링크를 못 끊었을 때 다시 끊기
 await A.route('**/api/board?*',r=>r.abort());await A.click('#menu');await A.click('#rotate');await soon(async()=>/자동으로 끊을게요/.test(await T(A,'#warn')),'못 끊었다고 알림');const url3=A.url();await med(C,'그사이약');await A.unroute('**/api/board?*');await soon(async()=>!(await A.isVisible('#warn')),'다시 시도해 끊음');await soon(async()=>/그사이약/.test(await T(A,'#days')),'그사이 기록도 옮김');await poke(C);await soon(async()=>/더 이상 쓸 수 없어요/.test(await T(C,'#warn')),'이전 링크 끊김');ok(A.url()===url3,'새 링크 유지');
 await wipe(A)});
await sec('만든 사람',async()=>{const A=await phone();await A.goto(U);await A.click('#make');await A.waitForSelector('#who[open]');await A.click('#who .main');await A.click('#kids [data-close]');await A.reload();await A.waitForSelector('#who[open]');ok(!(await A.isVisible('#joined'))&&!(await A.isVisible('#notmine')),'만든 사람에게 초대받았다고 안 함');await A.click('#names button');const url=A.url();
 const B=await phone();await B.goto(url);await B.waitForSelector('#who[open]');ok(await B.isVisible('#joined')&&await B.isVisible('#notmine'),'초대받은 사람에게는 안내');await B.click('#names button');await wipe(A);await B.waitForTimeout(300);await poke(B);await soon(async()=>/더 이상 쓸 수 없어요/.test(await T(B,'#warn')),'지운 보드 안내');await B.click('#menu');await B.click('#wipe');await soon(()=>B.isVisible('#make'),'끊긴 보드에서 새로 시작')});
ok(!errs.length,'콘솔 오류',errs);console.log('pass',pass,'fail',fail);await b.close()})()
