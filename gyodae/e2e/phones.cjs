const {chromium}=require(process.env.PLAYWRIGHT??'playwright-core');const U='http://localhost:8799/',O=(process.argv[2]??'e2e/out');
let pass=0,fail=0;const ok=(c,m,x)=>{c?pass++:(fail++,console.log('FAIL',m,x??''))};
const slow=p=>{const c=p.click.bind(p);let last={s:'',t:0};p.click=async(s,o)=>{if(s==='[data-add=sleep]')await p.waitForTimeout(1050);else if(/^\[data-add/.test(s)&&s===last.s&&Date.now()-last.t<750)await p.waitForTimeout(750);await c(s,o);last={s,t:Date.now()};if(/^#meds \.main|^#medlist/.test(s))await p.waitForTimeout(700)};const pr=p.press.bind(p);p.press=async(s,k,o)=>{await pr(s,k,o);if(s==='#medname')await p.waitForTimeout(700)};return p};
(async()=>{const b=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{channel:'chrome'});const errs=[];
const phone=async(o={})=>{const c=await b.newContext({viewport:{width:390,height:844},locale:'ko-KR',timezoneId:'Asia/Seoul',permissions:['clipboard-read','clipboard-write'],...o});const p=await c.newPage();p.setDefaultTimeout(6000);p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&!/ERR_INTERNET|404|Failed to load/.test(m.text())&&errs.push(m.text()));p.dlg=[];p.on('dialog',d=>{p.dlg.push(d.message());p.no?d.dismiss():d.accept()});return slow(p)};
const T=(p,s)=>p.innerText(s),soon=async(f,m,ms=14000)=>{const t=Date.now();while(Date.now()-t<ms){if(await f().catch(()=>0))return ok(1,m);await new Promise(r=>setTimeout(r,150))}ok(0,m)};
try{
const A=await phone();await A.goto(U);await A.screenshot({path:O+'/start.png'});ok(await A.isVisible('#make'),'시작 화면');
await A.click('#make');await A.waitForSelector('#who[open]');await A.screenshot({path:O+'/who.png'});await A.click('#names button:has-text("엄마")');await soon(()=>A.isVisible('#kids'),'아이 이름 묻기');await A.click('#kids [data-close]');
const link=A.url();ok(/#[\w-]{22}$/.test(link),'링크에 비밀값',link);await soon(()=>A.isVisible('#invite'),'초대 안내');await A.screenshot({path:O+'/empty.png'});
await A.click('#invite .share');await A.click('#sendboard');await soon(async()=>(await A.evaluate(()=>navigator.clipboard.readText()))===link,'링크 복사');
const B=await phone();const sent=[];B.on('request',r=>sent.push(r.url()+' '+(r.postData()||'')));await B.goto(link);await B.waitForSelector('#who[open]');await B.fill('#me','아빠');await B.click('#who .main');
const pos=()=>A.evaluate(()=>[...document.querySelectorAll('[data-add]')].map(b=>Math.round(b.getBoundingClientRect().top)).join());const p0=await pos();await A.click('[data-add=feed]');ok(p0===await pos(),'눌러도 버튼이 안 움직임',p0+' / '+await pos());ok((await T(A,'#feed .ago'))==='방금','수유 바로 표시',await T(A,'#feed .ago'));
await A.click('.pick button:text-is("분유")');await A.click('.pick button:text-is("120")');await A.click('.pick button:text-is("30분 전")');ok((await A.locator('#toast .pick button[aria-pressed=true]').allInnerTexts()).join()==='분유,120,30분 전','누른 것 표시',await A.locator('.pick button[aria-pressed=true]').allInnerTexts());await A.screenshot({path:O+'/quick.png'});await A.click('#detail');ok((await A.inputValue('[name=ml]'))==='120','직접 넣기에 이어짐');await A.screenshot({path:O+'/edit.png'});await A.click('#edit [data-close]');
ok((await T(A,'#feed .ago')).startsWith('30분'),'30분 앞으로',await T(A,'#feed .ago'));ok(/분유 120ml, .*엄마/.test(await T(A,'#feed .meta')),'자세한 내용');
await soon(async()=>/분유 120ml/.test(await T(B,'#feed .meta')),'상대방 화면에 반영');
await B.click('[data-add=poo]');await B.click('[data-add=sleep]');ok((await T(B,'#sleep .name'))==='자는 중'&&/째$/.test(await T(B,'#sleep .ago')),'자는 중');ok((await T(B,'[data-add=sleep]'))==='잠 끝','잠 끝 버튼');
await soon(async()=>(await T(A,'#sleep .name'))==='자는 중'&&/아빠/.test(await T(A,'#poo .meta')),'반대 방향 반영');ok(!(await A.isVisible('#invite')),'상대가 오면 초대 안내 사라짐');
await A.click('[data-add=sleep]');await soon(async()=>(await T(B,'#sleep .name'))==='깨어 있어요','상대가 깨움');
// 약
await A.click('[data-add=med]');await soon(async()=>/확인했어요/.test(await T(A,'#medstate')),'약 확인 문구');await A.fill('#medname','<img src=x>해열제');await A.press('#medname','Enter');ok(/<img src=x>해열제/.test(await T(A,'#med .meta')),'태그는 글자로');
await soon(async()=>/해열제/.test(await T(B,'#med .meta')),'약 반영');B.no=true;await B.click('[data-add=med]');await B.screenshot({path:O+'/med.png'});await B.click('#medlist button');await soon(async()=>B.dlg.length>0,'중복 확인창 뜸',6000);ok(B.dlg.length===1&&/엄마, .*이미 기록/.test(B.dlg[0]),'한 시간 안 중복 확인',B.dlg);ok(await B.isVisible('#meds'),'취소하면 기록 안 함');await B.click('#meds [data-close]');B.no=false;
// 오프라인
await A.context().setOffline(true);await A.click('[data-add=pee]');await soon(async()=>await A.isVisible('#warn')&&/1건은 연결되면/.test(await T(A,'#warn')),'끊김 경고');await A.click('[data-add=med]');ok(/직접 물어보세요/.test(await T(A,'#medstate')),'끊긴 채 약 경고');await A.screenshot({path:O+'/offmed.png'});await A.click('#meds [data-close]');await A.screenshot({path:O+'/off.png'});
await A.context().setOffline(false);await A.evaluate(()=>dispatchEvent(new Event('online')));await soon(async()=>!(await A.isVisible('#warn')),'다시 연결');await soon(async()=>/엄마/.test(await T(B,'#pee .meta')),'밀린 기록 전달');
// 새로고침해도 보내지 않은 기록 유지
await A.context().setOffline(true);await A.click('[data-add=feed]');await A.context().setOffline(false);await A.reload();await soon(async()=>/분유 120ml/.test(await T(A,'#feed .meta'))&&/전$|방금/.test(await T(A,'#feed .ago'))&&!(await T(A,'#feed .ago')).startsWith('3'),'새로고침 뒤 유지');
await soon(async()=>(await B.locator('#days li:has-text("수유")').count())===2,'새로고침 뒤 전달');
// 마지막 기록을 누르면 고치기
await A.click('#med');ok((await T(A,'#edit-h'))==='약 기록','줄을 누르면 그 기록이 열림');await A.click('#edit [data-close]');
// 되돌리기
const n=await A.locator('#days li').count();await A.click('[data-add=pee]');await A.click('#undo');ok((await A.locator('#days li').count())===n,'되돌리기');
await A.locator('#days li button',{hasText:'대변'}).click();await A.click('#del');ok((await A.locator('#days li').count())===n-1,'지우기');await A.click('#undo');ok((await A.locator('#days li').count())===n,'지운 것 되돌리기');await soon(async()=>(await B.locator('#days li').count())===n,'상대방도 같은 수',14000);
// 입력 검사
await A.locator('#days li button',{hasText:'수유'}).first().click();await A.fill('[name=ml]','9999');ok((await A.inputValue('[name=ml]')).length<=3,'양 3자리');await A.fill('[name=ml]','999');await A.click('#edit .main');ok(await A.isVisible('#edit'),'500 초과 거절');await A.click('#edit [data-close]');
await A.locator('#days li button',{hasText:'잤어요'}).click();const at=await A.inputValue('[name=at]');await A.fill('[name=end]','2026-01-01T00:00');await A.click('#edit .main');ok(await A.isVisible('#edit'),'깬 시각이 앞서면 거절');await A.click('#edit [data-close]');
// 비밀값이 서버로 안 간다
const sec=link.split('#')[1];ok(!sent.some(s=>s.includes(sec)),'링크 비밀값은 전송 안 됨');ok(!sent.some(s=>/아빠|엄마|해열제|feed|diaper/.test(s)),'내용은 암호문만');ok(sent.every(s=>s.startsWith(U)),'다른 곳에 접속 안 함');
// 링크 바꾸기
await A.click('#menu');await A.screenshot({path:O+'/settings.png'});await A.click('#rotate');await soon(async()=>A.url()!==link&&/바꿨어요/.test(await T(A,'#toast')),'새 링크');ok((await A.locator('#days li').count())===n,'기록 옮김',await A.locator('#days li').count());
await soon(async()=>/더 이상 쓸 수 없어요/.test(await T(B,'#warn')),'이전 링크 끊김');ok(await B.isDisabled('[data-add=feed]'),'끊긴 보드는 기록 못 함');await B.screenshot({path:O+'/gone.png'});
const nl=A.url();await B.goto(nl);await soon(async()=>(await B.locator('#days li').count())===n,'새 링크로 이어감');
await B.goto(U);await soon(async()=>B.url()===nl,'주소만 열어도 마지막 보드');
await A.click('#menu');await A.click('#wipe');await soon(async()=>await A.isVisible('#make'),'보드 지우기');ok((await A.evaluate(()=>Object.keys(localStorage).filter(k=>/gyodae:(b|o|last)/.test(k)).length))===0,'휴대폰에도 안 남음');
const D=await phone();await D.route('**/api/**',async r=>{await new Promise(x=>setTimeout(x,1500));r.continue().catch(()=>{})});await D.goto(U+'#'+'A'.repeat(22));await D.click('#names button');ok((await T(D,'#med .ago'))==='확인하는 중','확인 전에는 없다고 안 함',await T(D,'#med .ago'));await soon(async()=>(await T(D,'#med .ago'))==='확인 못 했어요','모르는 보드면 확인 못 함');
const C=await phone();await C.goto(U+'#abc');ok(/잘렸거나/.test(await T(C,'#startmsg')),'잘린 링크 안내');
}catch(e){ok(0,'중단: '+e.message.slice(0,500))}
ok(!errs.length,'콘솔 오류',errs);console.log('pass',pass,'fail',fail);await b.close()})()
