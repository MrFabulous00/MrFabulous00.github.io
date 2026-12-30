// 직전 수유 표시와 어제 기록 보기
const {chromium}=require(process.env.PLAYWRIGHT??'playwright-core');const U='http://localhost:8799/',O=(process.argv[2]??'e2e/out');
let pass=0,fail=0;const ok=(c,m,x)=>{c?pass++:(fail++,console.log('FAIL',m,x??''))};
(async()=>{const b=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{channel:'chrome'});const errs=[];
const phone=async(o={})=>{const c=await b.newContext({viewport:{width:390,height:844},locale:'ko-KR',timezoneId:'Asia/Seoul',...o});const p=await c.newPage();p.setDefaultTimeout(8000);p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&!/ERR_INTERNET|404|Failed to load/.test(m.text())&&errs.push(m.text()));p.on('dialog',d=>d.accept());return p};
const T=async(p,s)=>(await p.innerText(s)).replace(/\s+/g,' '),soon=async(f,m,ms=16000)=>{const t=Date.now();while(Date.now()-t<ms){if(await f().catch(()=>0))return ok(1,m);await new Promise(r=>setTimeout(r,150))}ok(0,m)};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
// 지난 기록을 서버에 바로 넣는다
const seed=(p,evs)=>p.evaluate(async evs=>{const l=await import('/lib.js'),k=await l.openKeys(location.hash.slice(1)),items=[];for(const e of evs){const id=l.randomId(),ev=l.clean({by:'엄마',...e});items.push({id,data:await l.seal(k.key,id,ev),at:ev.at})}const r=await fetch('/api/events',{method:'POST',headers:{authorization:'Bearer '+k.token},body:JSON.stringify({items})});if(!r.ok)throw Error(r.status)},evs);
const P=(p,t)=>p.click(`#toast .pick button:text-is("${t}")`),prev=p=>p.locator('#toast .prev').allTextContents();
try{
const A=await phone();await A.goto(U);await A.click('#make');await A.click('#names button:has-text("엄마")');const link=A.url();await A.click('#kids [data-close]');
ok(!(await A.isVisible('#yday')),'어제 기록이 없으면 버튼도 없음');
await A.click('[data-add=feed]');ok((await prev(A)).join()==='직전 수유 기록이 없어요','첫 수유',await prev(A));await A.click('#undo');
const now=Date.now(),H=36e5,M=6e4,y0=new Date(now+9*H);y0.setUTCHours(0,0,0,0);const Y=+y0-9*H-24*H;   // 한국 시각 어제 0시
await seed(A,[{k:'feed',v:'formula',ml:120,at:now-190*M},{k:'feed',v:'formula',ml:90,at:now-400*M}]);
await A.reload();await soon(async()=>/120ml/.test(await T(A,'#feed')),'지난 수유 받음');
await A.click('[data-add=feed]');const clock=t=>new Intl.DateTimeFormat('ko-KR',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Seoul'}).format(t);
let s=(await prev(A))[0];ok(s.includes(clock(now-190*M))&&s.includes('분유 120ml')&&/3시간 1\d분 전/.test(s),'직전 수유의 시각, 양, 지난 시간',s);await A.screenshot({path:O+'/prev.png'});
await P(A,'100');await P(A,'30분 전');s=(await prev(A))[0];ok(/분유 120ml/.test(s)&&/2시간 4\d분 전/.test(s),'시각을 앞당기면 간격도 바뀜',s);
await A.click('#ask-no').catch(()=>{});
// 상대방이 방금 먹인 것도 직전 수유로 보인다
const B=await phone();await B.goto(link);await B.click('#names button:has-text("아빠")');await soon(async()=>/100ml/.test(await T(B,'#feed')),'상대방 화면');
await B.click('[data-add=feed]');s=(await prev(B))[0];ok(/분유 100ml/.test(s)&&/3\d분 전/.test(s),'상대방이 먹인 수유가 직전으로',s);
await P(B,'모유 왼쪽');await soon(async()=>/모유/.test(await T(A,'#feed')),'모유로 바꿈');await wait(800);
await A.click('[data-add=feed]');s=(await prev(A))[0];ok(/모유 왼쪽/.test(s)&&!/안 적었/.test(s),'모유는 양을 묻지 않음',s);await A.click('#undo');
await A.click('[data-add=pee]');ok(!(await prev(A)).length,'수유가 아니면 보이지 않음');await A.click('#undo');
// 어제
await seed(A,[{k:'feed',v:'formula',ml:110,at:Y+9*H},{k:'feed',v:'formula',ml:130,at:Y+13*H},{k:'feed',v:'breast',side:'R',at:Y+17*H},{k:'diaper',v:'pee',at:Y+10*H},{k:'med',name:'비타민',at:Y+11*H}]);
await A.reload();await soon(async()=>/소변 1번/.test(await T(A,'#yday')),'어제 버튼');s=await T(A,'#yday');
const y=await A.evaluate(y=>{const n=document.querySelector(`#days [data-day="${y}"]`);const x=[];for(let e=n.nextElementSibling;e&&e.tagName!=='H3';e=e.nextElementSibling)x.push(e);return {sum:x[0].innerText,n:x.at(-1).children.length}},Y);
ok(/수유 \d+번 \d+ml, 소변 1번, 약 1번/.test(s)&&s.includes(y.sum),'어제 요약이 목록과 같음',[s,y]);
await A.screenshot({path:O+'/yday.png'});await A.click('#yday');await wait(400);const top=await A.locator(`#days [data-day="${Y}"]`).evaluate(e=>[e.innerText,e.getBoundingClientRect().top,document.activeElement===e]);
ok(top[0]==='어제'&&top[1]>=0&&top[1]<600&&top[2],'누르면 어제 기록으로 감',top);await A.screenshot({path:O+'/yday2.png'});
await A.click(`#days [data-day="${Y}"] ~ ul button`);ok(await A.isVisible('#edit'),'어제 기록을 눌러 고치기');await A.click('#edit [data-close]');
// 쌍둥이
await A.click('#menu');await A.click('#setkids');await A.locator('#kidrows input').first().fill('지안');await A.click('#addkid');await A.locator('#kidrows input[maxlength]').nth(1).fill('서안');await A.click('#kids .main');await A.waitForSelector('#kidbar:not([hidden])');
await A.click('[data-add=feed]');let ps=await prev(A);ok(ps.length===2&&/^지안 직전 수유 .*모유 왼쪽/.test(ps[0])&&ps[1]==='서안 직전 수유 기록이 없어요','둘 다면 아이마다',ps);await A.screenshot({path:O+'/prevtwins.png'});
await P(A,'서안');ps=await prev(A);ok(ps.length===1&&/^서안/.test(ps[0]),'한 아이로 바꾸면 그 아이만',ps);await A.click('#hush');
ok(/오[전후] \d+:\d\d, 모유 왼쪽/.test(await T(A,'[data-f=feed-1]')),'나란히 보기에도 수유 시각',await T(A,'[data-f=feed-1]'));
ok(/지안 수유/.test(await T(A,'#yday')),'어제 요약에 아이 이름');await A.click('#kidbar button:has-text("서안")');ok(!(await A.isVisible('#yday')),'어제 기록이 없는 아이는 버튼 없음');
await A.click('#kidbar button:has-text("둘 다")');
for(const [w,h] of [[320,568],[360,740],[768,1024],[1280,800]]){await A.setViewportSize({width:w,height:h});await wait(150);ok(await A.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'넘침 없음 '+w);await A.screenshot({path:O+`/prev${w}.png`})}
await A.click('#menu');await A.click('#wipe');await soon(()=>A.isVisible('#make'),'지우기');
}catch(e){ok(0,'중단: '+e.message.slice(0,500))}
ok(!errs.length,'콘솔 오류',errs);console.log('pass',pass,'fail',fail);await b.close()})()
