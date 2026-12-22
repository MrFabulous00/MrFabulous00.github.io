const {webkit}=require(process.env.PLAYWRIGHT??'playwright-core');const U='http://localhost:8799/',O=(process.argv[2]??'e2e/out');
let pass=0,fail=0;const ok=(c,m,x)=>{c?pass++:(fail++,console.log('FAIL',m,x??''))};
(async()=>{const b=await webkit.launch(process.env.WEBKIT?{executablePath:process.env.WEBKIT}:{});const errs=[];
const phone=async(o={})=>{const c=await b.newContext({viewport:{width:390,height:844},locale:'ko-KR',timezoneId:'Asia/Seoul',...o});const p=await c.newPage();p.setDefaultTimeout(6000);p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&!/ERR_INTERNET|404|Failed to load/.test(m.text())&&errs.push(m.text()));p.dlg=[];p.on('dialog',d=>{p.dlg.push(d.message());p.no?d.dismiss():d.accept()});return p};
const T=(p,s)=>p.innerText(s),soon=async(f,m,ms=14000)=>{const t=Date.now();while(Date.now()-t<ms){if(await f().catch(()=>0))return ok(1,m);await new Promise(r=>setTimeout(r,150))}ok(0,m)};
try{
const A=await phone();await A.goto(U);await A.click('#make');await A.waitForSelector('#who[open]');await A.click('#names button:has-text("엄마")');await A.click('#kids [data-close]');const link=A.url();
await A.click('[data-add=feed]');await A.click('.pick button:text-is("분유")');await A.click('.pick button:text-is("120")');await A.click('.pick button:text-is("10분 전")');await A.screenshot({path:O+'/wk-edit.png'});ok((await T(A,'#feed .ago')).startsWith('10분'),'시각 고치기',await T(A,'#feed .ago'));
await A.click('[data-add=sleep]');await A.click('[data-add=pee]');
const B=await phone();await B.goto(link);await B.click('#names button:has-text("아빠")');await soon(async()=>/분유 120ml/.test(await T(B,'#feed .meta'))&&(await T(B,'#sleep .name'))==='자는 중','상대방 반영');
await B.click('[data-add=med]');await B.fill('#medname','비타민D');await B.click('#meds .main');await soon(async()=>/비타민D/.test(await T(A,'#med .meta')),'약 반영');await B.reload();await soon(async()=>/비타민D/.test(await T(B,'#med .meta')),'새로고침 유지');await B.screenshot({path:O+'/wk.png'});
}catch(e){ok(0,'중단: '+e.message.slice(0,500))}
ok(!errs.length,'콘솔 오류',errs);console.log('pass',pass,'fail',fail);await b.close()})()
