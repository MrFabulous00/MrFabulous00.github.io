const {chromium}=require(process.env.PLAYWRIGHT??'playwright-core');const U='http://localhost:8799/',O=(process.argv[2]??'e2e/out');
let pass=0,fail=0;const ok=(c,m,x)=>{c?pass++:(fail++,console.log('FAIL',m,x??''))};
const slow=p=>{const c=p.click.bind(p);let last={s:'',t:0};p.click=async(s,o)=>{if(s==='[data-add=sleep]')await p.waitForTimeout(1050);else if(/^\[data-add/.test(s)&&s===last.s&&Date.now()-last.t<750)await p.waitForTimeout(750);await c(s,o);last={s,t:Date.now()};if(/^#meds \.main|^#medlist/.test(s))await p.waitForTimeout(700)};const pr=p.press.bind(p);p.press=async(s,k,o)=>{await pr(s,k,o);if(s==='#medname')await p.waitForTimeout(700)};return p};
(async()=>{const b=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{channel:'chrome'});const errs=[];
const phone=async(o={})=>{const c=await b.newContext({viewport:{width:390,height:844},locale:'ko-KR',timezoneId:'Asia/Seoul',permissions:['clipboard-read','clipboard-write'],...o});const p=await c.newPage();p.setDefaultTimeout(6000);p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&!/ERR_INTERNET|404|Failed to load/.test(m.text())&&errs.push(m.text()));p.dlg=[];p.on('dialog',d=>{p.dlg.push(d.message());p.no?d.dismiss():d.accept()});return slow(p)};
const T=(p,s)=>p.innerText(s),soon=async(f,m,ms=14000)=>{const t=Date.now();while(Date.now()-t<ms){if(await f().catch(()=>0))return ok(1,m);await new Promise(r=>setTimeout(r,150))}ok(0,m)};
try{
const clip=p=>p.evaluate(()=>navigator.clipboard.readText()),make=async p=>{await p.goto(U);await p.click('#make');await p.click('#names button:has-text("엄마")');await p.click('#kids [data-close]');return p.url()};
const A=await phone();const mine=await make(A);
// 소개와 초대
await soon(()=>A.isVisible('#invite'),'초대 안내');await A.click('#invite .share');ok(/단체방이나 게시판에는 올리지/.test(await T(A,'#sendboard')),'초대 경고');await A.screenshot({path:O+'/send.png'});await A.click('#sendsite');await soon(async()=>(await clip(A))===U,'소개는 서비스 주소만');ok(/우리 집 기록은 들어 있지/.test(await A.textContent('#toast')),'소개 문구');
await A.click('#menu');await A.click('#settings .share');await A.click('#sendboard');await soon(async()=>(await clip(A))===mine,'초대는 보드 링크');
// 휴대폰의 공유 창
const M=await phone({hasTouch:true,isMobile:true});await M.addInitScript(()=>{navigator.share=async d=>{window.shared=d}});const own=await make(M);await M.click('#menu');await M.click('#settings .share');await M.click('#sendsite');ok((await M.evaluate(()=>shared.url))===U,'공유 창에도 서비스 주소만',await M.evaluate(()=>shared.url));
// 다른 집 링크를 열어도 쓰던 보드를 잃지 않는다
M.no=true;await M.goto('about:blank');await M.goto(mine);await soon(async()=>M.url()===own,'취소하면 쓰던 보드');ok(M.dlg.length===1&&/쓰던 보드와 다른 보드/.test(M.dlg[0]),'다른 보드 확인',M.dlg);await M.goto('about:blank');await M.goto(U);await soon(async()=>M.url()===own,'다음에 열어도 쓰던 보드');
M.no=false;await M.goto('about:blank');await M.goto(mine);await soon(async()=>M.url()===mine,'확인하면 새 보드');M.dlg.length=0;await M.goto('about:blank');await M.goto(own);await soon(async()=>M.url()===own&&await M.isVisible('#board'),'한 번 연 보드끼리는 안 물음');ok(!M.dlg.length,'확인창 없음',M.dlg);
// 초대받은 게 아니면 새로 만들기
const C=await phone();await C.goto(mine);await C.waitForSelector('#joined');ok(await C.isVisible('#joined'),'초대받은 보드 안내');await C.screenshot({path:O+'/joined.png'});await C.click('#notmine');ok(await C.isVisible('#make')&&C.url()===U,'새로 만들기',C.url());ok(!(await C.evaluate(()=>Object.keys(localStorage).filter(k=>/gyodae:(b|o|last)/.test(k)).length)),'남의 보드가 안 남음');
// 앱 안 브라우저
const kua='Mozilla/5.0 (Linux; Android 15; SM-S928N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0 Mobile Safari/537.36;KAKAOTALK 2510000';
const K=await phone({userAgent:kua});const went=[];const cdp=await K.context().newCDPSession(K);await cdp.send('Network.enable');await cdp.send('Page.enable');cdp.on('Page.frameRequestedNavigation',e=>went.push(e.url));cdp.on('Page.frameScheduledNavigation',e=>went.push(e.url));
const api=[];K.on('request',r=>/api/.test(r.url())&&api.push(r.url()));await K.goto(mine);ok(await K.isVisible('#outside')&&!(await K.isVisible('#board')),'카카오톡이면 먼저 안내');ok(!api.length,'안내 중에는 보드를 안 엶');await K.screenshot({path:O+'/kakao.png'});await K.click('#openout');await soon(async()=>went.some(u=>u==='kakaotalk://web/openExternal?url='+encodeURIComponent(mine)),'열쇠까지 담아 밖에서 열기',14000);if(!went.length)console.log(went);await soon(()=>K.isVisible('#outhelp'),'안 열리면 직접 여는 법');
await K.context().close();const K2=await phone({userAgent:kua});await K2.goto(mine);await K2.evaluate(()=>navigator.clipboard.writeText('x'));await K2.click('#copyout');await soon(async()=>(await K2.textContent('#copyout'))==='복사했어요','복사 표시');ok((await clip(K2))===mine,'주소 복사');await K2.click('#stay');await soon(()=>K2.isVisible('#who'),'계속 쓰기');await K2.click('#names button');await K2.reload();await soon(()=>K2.isVisible('#board'),'다음에는 안 물음');
const N=await phone({userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 400.0'});await N.goto(U);ok(await N.isVisible('#outside')&&!(await N.isVisible('#openout'))&&await N.isVisible('#outhelp'),'다른 앱은 직접 여는 법만');
// 안내 페이지와 미리보기
const D=await phone();const r=await D.goto(U+'privacy');ok(r.status()===200&&!(await r.allHeaders())['set-cookie'],'안내 페이지, 쿠키 없음');ok((await D.evaluate(()=>document.documentElement.scrollWidth-innerWidth))===0,'넘침 없음');await D.screenshot({path:O+'/privacy.png',fullPage:true});await D.click('.back');await soon(()=>D.isVisible('#make'),'돌아가기');await D.screenshot({path:O+'/start.png'});await D.click('#start a');ok(/privacy/.test(D.url()),'첫 화면에서 안내로');
const im=await D.request.get(U+'og.png');ok(im.status()===200&&/png/.test(im.headers()['content-type']),'미리보기 이미지');
for(const p of [A,M]){await p.goto('about:blank');await p.goto(p===A?mine:own);await p.click('#menu');await p.click('#wipe');await soon(()=>p.isVisible('#make'),'지우기')}
}catch(e){ok(0,'중단: '+e.message.slice(0,500))}
ok(!errs.length,'콘솔 오류',errs);console.log('pass',pass,'fail',fail);await b.close()})()
