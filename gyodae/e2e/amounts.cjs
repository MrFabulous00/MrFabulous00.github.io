const {chromium}=require(process.env.PLAYWRIGHT??'playwright-core');const U='http://localhost:8799/',O=(process.argv[2]??'e2e/out');
let pass=0,fail=0;const ok=(c,m,x)=>{c?pass++:(fail++,console.log('FAIL',m,x??''))};
const slow=p=>{const c=p.click.bind(p);let last={s:'',t:0};p.click=async(s,o)=>{if(s==='[data-add=sleep]')await p.waitForTimeout(1050);else if(/^\[data-add/.test(s)&&s===last.s&&Date.now()-last.t<750)await p.waitForTimeout(750);await c(s,o);last={s,t:Date.now()};if(/^#meds \.main|^#medlist/.test(s))await p.waitForTimeout(700)};const pr=p.press.bind(p);p.press=async(s,k,o)=>{await pr(s,k,o);if(s==='#medname')await p.waitForTimeout(700)};return p};
(async()=>{const b=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{channel:'chrome'});const errs=[];
const phone=async(o={})=>{const c=await b.newContext({viewport:{width:390,height:844},locale:'ko-KR',timezoneId:'Asia/Seoul',permissions:['clipboard-read','clipboard-write'],...o});const p=await c.newPage();p.setDefaultTimeout(6000);p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&!/ERR_INTERNET|404|Failed to load/.test(m.text())&&errs.push(m.text()));p.dlg=[];p.on('dialog',d=>{p.dlg.push(d.message());p.no?d.dismiss():d.accept()});return slow(p)};
const T=(p,s)=>p.innerText(s),soon=async(f,m,ms=14000)=>{const t=Date.now();while(Date.now()-t<ms){if(await f().catch(()=>0))return ok(1,m);await new Promise(r=>setTimeout(r,150))}ok(0,m)};
try{
const A=await phone();await A.goto(U);await A.click('#make');await A.click('#names button:has-text("엄마")');await A.click('#kids [data-close]');const link=A.url();
const B=await phone();await B.goto(link);await B.click('#names button:has-text("아빠")');
const P=(p,t)=>p.click(`#toast .pick button:text-is("${t}")`),on=async p=>(await p.locator('#toast .pick button[aria-pressed=true]').allInnerTexts()).join();
// 적게, 많게
await A.click('[data-add=pee]');await A.waitForTimeout(400);ok((await on(A))==='지금','안 고르면 비어 있음',await on(A));await P(A,'적게');ok(/^적게, /.test(await T(A,'#pee .meta')),'소변 적게',await T(A,'#pee .meta'));
await P(A,'많게');ok((await on(A))==='많게,지금','하나만 고름',await on(A));await P(A,'많게');ok((await on(A))==='지금'&&!/많게|적게/.test(await T(A,'#pee .meta')),'다시 누르면 취소');
await A.click('[data-add=poo]');await P(A,'많게');await soon(async()=>/^많게, /.test(await T(B,'#poo .meta')),'상대방에게도 대변 많게');ok(/대변 많게/.test(await T(A,'#days')),'목록에도 표시');
await A.click('#poo');ok(await A.isChecked('[name=amt][value=more]'),'고치기 화면에 이어짐');await A.click('#edit label:has-text("안 적음")');await A.click('#edit .main');ok(!/많게/.test(await T(A,'#poo .meta')),'고치기에서 비우기');
// 수유량
await A.click('[data-add=feed]');await P(A,'분유');const g=await A.locator('#toast .grid button').allInnerTexts();ok(g.join()===[...Array(17)].map((_,i)=>40+i*10).join()+',직접','40부터 200까지',g);
await P(A,'120');ok(!(await A.isVisible('#ask'))&&/다음부터 120ml/.test(await T(A,'#toast')),'처음 고른 양이 기본이 됨, 묻지 않음',await T(A,'#toast>p'));
await A.click('[data-add=feed]');ok(/분유 120ml/.test(await T(A,'#feed .meta'))&&/120ml를 기록/.test(await T(A,'#toast>p')),'다음엔 바로 기본으로');await P(A,'120');ok(!(await A.isVisible('#ask')),'같은 양이면 안 물음');
await P(A,'130');ok(await A.isVisible('#ask')&&/120ml예요\. 130ml로/.test(await T(A,'#ask-h')),'다르면 물어봄',await T(A,'#ask-h'));await A.click('#ask-no');ok(/분유 130ml/.test(await T(A,'#feed .meta')),'이번만도 기록은 130');
await A.click('[data-add=feed]');ok(/분유 120ml/.test(await T(A,'#feed .meta')),'이번만이면 기본 그대로');await P(A,'150');await A.click('#ask-yes');await A.click('[data-add=feed]');ok(/분유 150ml/.test(await T(A,'#feed .meta')),'바꾸기를 고르면 기본이 바뀜');
await soon(async()=>{await B.click('#menu');const s=await T(B,'#nowml');await B.keyboard.press('Escape');return /150ml/.test(s)},'상대방 휴대폰도 같은 기본');await B.click('[data-add=feed]');ok(/분유 150ml, .*아빠/.test(await T(B,'#feed .meta')),'상대방도 기본으로 기록');
await P(A,'160');await A.keyboard.press('Escape');ok(!(await A.isVisible('#ask')),'Esc는 이번만');
// 묻지 않기
await P(A,'170');await A.check('#noask');await A.click('#ask-no');await P(A,'180');ok(!(await A.isVisible('#ask')),'묻지 않기');await A.click('#menu');ok(/150ml, 달라도 묻지 않아요/.test(await T(A,'#nowml')),'설정에 지금 상태',await T(A,'#nowml'));
// 설정
await A.click('#setml');ok((await A.inputValue('#defml'))==='150'&&!(await A.isChecked('#askon')),'설정 화면 값');await A.fill('#defml','999');await A.click('#amount .main');ok(await A.isVisible('#amount'),'500 초과 거절');await A.fill('#defml','abc');await A.click('#amount .main');ok(await A.isVisible('#amount'),'글자 거절');
await A.click('#defgrid button:text-is("90")');ok((await A.inputValue('#defml'))==='90','눌러서 고르기');await A.check('#askon');await A.click('#amount .main');await A.click('[data-add=feed]');ok(/분유 90ml/.test(await T(A,'#feed .meta')),'설정한 기본으로 기록');await P(A,'100');ok(await A.isVisible('#ask'),'다시 물어보기 켜짐');await A.click('#ask-no');
// 직접 넣은 양
await A.click('#feed');await A.fill('[name=ml]','95');await A.click('#edit .main');ok(await A.isVisible('#ask')&&/95ml로/.test(await T(A,'#ask-h')),'직접 넣어도 물어봄');await A.click('#ask-yes');await A.click('[data-add=feed]');ok(/분유 95ml/.test(await T(A,'#feed .meta'))&&/^95$/m.test(await on(A).then(s=>s.split(',')[1])),'95도 기본이 됨',await on(A));
const old=A.locator('#days li button',{hasText:'수유'}).last();await A.click('#hush');await A.waitForTimeout(300);await old.click();await A.fill('[name=ml]','60');await A.click('#edit .main');ok(!(await A.isVisible('#ask')),'지난 기록 고칠 때는 안 물음');
// 모유
await A.click('[data-add=feed]');await P(A,'모유 왼쪽');ok(/모유 왼쪽/.test(await T(A,'#feed .meta'))&&!(await A.locator('#toast .grid').count()),'모유는 양 없음');await A.click('[data-add=feed]');ok(!/ml/.test(await T(A,'#feed .meta')),'모유 다음엔 양 안 붙음');await P(A,'유축');ok(/유축 95ml/.test(await T(A,'#feed .meta')),'유축으로 바꾸면 기본 양');
await soon(async()=>/아빠/.test(await T(A,'#days')),'상대방 기록까지 받음');const n=await A.locator('#days li').count();ok(!/undefined|pref/.test(await T(A,'body')),'설정값이 기록으로 안 보임');
await A.reload();await soon(async()=>/유축 95ml/.test(await T(A,'#feed .meta')),'새로고침 뒤 유지');
await A.click('#menu');await A.click('#rotate');await soon(async()=>A.url()!==link&&/바꿨어요/.test(await T(A,'#toast')),'새 링크');ok((await A.locator('#days li').count())===n,'기록 수 그대로');await A.click('#menu');ok(/95ml/.test(await T(A,'#nowml')),'링크 바꿔도 기본 유지');
await A.click('#setml');await A.fill('#defml','');await A.click('#amount .main');await A.click('[data-add=feed]');ok(/유축/.test(await T(A,'#feed .meta'))&&!/ml/.test(await T(A,'#feed .meta')),'기본을 비우면 양 없이 기록',await T(A,'#feed .meta'));
await A.click('#menu');await A.click('#wipe');await soon(()=>A.isVisible('#make'),'지우기');
}catch(e){ok(0,'중단: '+e.message.slice(0,500))}
ok(!errs.length,'콘솔 오류',errs);console.log('pass',pass,'fail',fail);await b.close()})()
