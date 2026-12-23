// 제때용품 화면 검사: node tests/yongpum.cjs  (실주소는 BASE=https://mrfabulous00.github.io/ 로 지정)
const {chromium}=require(process.env.PLAYWRIGHT||'playwright'),http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..');let bad=0,n=0;
const ok=(t,c,x='')=>{n++;if(!c)bad++;console.log(c?'ok  ':'FAIL',t,c?'':x)};
const day=k=>new Date(Date.UTC(2026,11,23)+k*864e5).toISOString().slice(0,10);
(async()=>{
  const srv=http.createServer((q,s)=>{let f=path.join(root,decodeURI(q.url.split('?')[0]));if(f.endsWith('/'))f+='index.html';fs.readFile(f,(e,d)=>{s.writeHead(e?404:200,{'content-type':f.endsWith('.html')?'text/html':'image/png'});s.end(d)})}).listen(0);
  const U=(process.env.BASE||`http://localhost:${srv.address().port}/`)+'yongpum/';
  const b=await chromium.launch({executablePath:process.env.CHROME||undefined});
  const open=async(o={})=>{const c=await b.newContext({viewport:{width:o.w||390,height:844},timezoneId:o.tz||'Asia/Seoul',colorScheme:o.dark?'dark':'light'});const p=await c.newPage();p.errs=[];p.on('pageerror',e=>p.errs.push(String(e)));p.on('request',r=>{if(new URL(r.url()).origin!==new URL(U).origin)p.errs.push('외부 요청 '+r.url())});
    await p.clock.setFixedTime(new Date(o.at||'2026-12-23T03:00:00Z'));if(o.seed)await c.addInitScript(s=>{for(const k in s)if(!localStorage.getItem(k))localStorage.setItem(k,s[k])},o.seed);await p.goto(U);
    if(o.birth){await p.fill('#birth',o.birth);if(o.due)await p.fill('#due',o.due);if(o.n)await p.selectOption('#n',o.n);await p.click('#ok')}return p};
  const ids=(p,k)=>p.$$eval(`#${k} [data-it]`,a=>a.map(x=>x.dataset.it)),txt=(p,s)=>p.locator(s).innerText();
  let p=await open();
  ok('처음에는 예시로 보인다',(await txt(p,'#msg')).includes('예시'));
  await p.click('#prep [data-v=have]');ok('예시에서는 체크하지 않고 생일을 묻는다',(await txt(p,'#toast')).includes('생일')&&!(await p.evaluate(()=>localStorage.length)));

  p=await open({birth:day(0)});ok('태어난 날은 0일',(await txt(p,'#age')).includes('0일'));
  ok('카시트가 맨 앞',(await ids(p,'prep'))[0]==='seat');
  p=await open({birth:'2026-08-31',at:'2027-02-28T03:00:00Z'});ok('8월 31일생은 2월 28일에 6개월',(await txt(p,'#age')).includes('6개월'));
  for(const tz of ['America/Los_Angeles','Pacific/Auckland']){p=await open({birth:'2026-11-20',tz});ok('시간대 '+tz,/1개월\s*[23]일/.test(await txt(p,'#age')),await txt(p,'#age'))}

  p=await open({birth:day(40)});ok('출산 전 남은 날',(await txt(p,'#age')).includes('40일'));ok('출산 전에는 태어나기 전 준비로 안내',(await txt(p,'[data-it=seat] .when')).includes('태어나기 전'));

  p=await open({birth:day(-85)});
  ok('2개월 말 속싸개는 정리할 것',(await ids(p,'tidy')).includes('swaddle'));ok('속싸개 멈춤 신호가 펼치지 않아도 보인다',(await txt(p,'[data-it=swaddle] .stop')).includes('뒤집으려는'));
  const before=await ids(p,'prep');await p.click('#all');ok('모두 있어요',(await ids(p,'using')).includes('seat')&&!(await ids(p,'prep')).includes('seat'));
  await p.click('#toast button');ok('모두 있어요 되돌리기',JSON.stringify(await ids(p,'prep'))===JSON.stringify(before));
  await p.click('[data-it=seat] [data-v=have]');await p.reload();ok('새로고침해도 남는다',(await ids(p,'using')).includes('seat')&&await p.locator('#form').isHidden());
  await p.click('[data-it=seat] summary');await p.click('[data-it=seat] [data-v=gone]');ok('정리하면 끝난 것으로',(await ids(p,'done')).includes('seat'));
  await p.click('[data-d=done]>summary');await p.click('[data-it=seat] summary');await p.click('[data-it=seat] [data-v=""]');ok('끝난 것에서 되돌리기',(await ids(p,'prep')).includes('seat'));
  await p.click('[data-it=swaddle] [data-v=keep]');ok('더 쓸래요',(await ids(p,'using')).includes('swaddle'));
  await p.click('[data-it=mat] [data-v=skip]');ok('안 쓸래요',(await ids(p,'done')).includes('mat'));
  const q=await p.context().newPage();await q.clock.setFixedTime(new Date('2026-12-23T03:00:00Z'));await q.goto(U);await q.click('[data-it=bed] [data-v=have]');await p.waitForTimeout(200);
  await p.click('[data-it=tub] [data-v=have]');const s=await p.evaluate(()=>JSON.parse(localStorage['yongpum-v1']).st);ok('두 탭의 체크가 모두 남는다',s.bed==='have'&&s.tub==='have');
  await p.click('#edit');await p.selectOption('#n','2');await p.click('#ok');ok('날짜를 고쳐도 체크는 남는다',(await ids(p,'using')).includes('bed'));
  p.once('dialog',d=>d.accept());await p.click('#wipe');ok('기록 지우기',await p.evaluate(()=>!localStorage['yongpum-v1'])&&(await txt(p,'#msg')).includes('예시'));

  p=await open({birth:day(-85),n:'2'});ok('쌍둥이는 두 명 그림과 2개',await p.locator('#baby svg').count()===2&&(await txt(p,'[data-it=seat] .how')).includes('2개'));
  p=await open({birth:day(-120),due:day(-50)});ok('일찍 태어나면 예정일로 센다',(await txt(p,'#msg')).includes('70일 일찍')&&(await ids(p,'prep')).includes('swaddle')&&!(await ids(p,'tidy')).includes('swaddle'),await ids(p,'tidy'));
  p=await open({birth:day(-120),due:day(200)});ok('너무 다른 예정일은 쓰지 않는다',(await txt(p,'#msg')).includes('너무 달라'));
  p=await open({birth:day(5)});await p.clock.setFixedTime(new Date('2027-01-05T03:00:00Z'));await p.reload();ok('예정일이 지나면 생일을 묻는다',(await txt(p,'#msg')).includes('실제 생일'));
  await p.click('#edit');await p.fill('#birth','2027-01-02');await p.fill('#due','');await p.click('#ok');ok('실제 생일로 바꾸면 안내가 사라진다',await p.locator('#msg').isHidden());

  for(const v of ['2015-01-01','2030-01-01']){p=await open();await p.fill('#birth',v);await p.click('#ok');ok('범위 밖 날짜 '+v,(await txt(p,'#msg')).includes('확인해')&&!(await p.evaluate(()=>localStorage['yongpum-v1'])))}
  p=await open({birth:day(-1500)});ok('네 돌도 열린다',!p.errs.length&&(await txt(p,'#age')).includes('개월'));
  p=await open({seed:{'baby-deadline-v1':JSON.stringify({birth:day(-30),due:'',sample:false})}});await p.click('#take');ok('제때육아 생일 가져오기',/30일|1개월/.test(await txt(p,'#age')));
  for(const bad of ['{','null','{"birth":"x"}','{"birth":"2026-10-01","st":{"seat":"<b>","__proto__":1,"zz":"have"},"n":9}','{"birth":"2026-10-01","st":[]}']){p=await open({seed:{'yongpum-v1':bad}});ok('깨진 저장값 '+bad.slice(0,30),!p.errs.length&&(await ids(p,'prep')).length>0,p.errs)}

  for(const w of [320,360,390,768,1024,1440]){p=await open({w,birth:day(-200),n:'3'});await p.$$eval('details',a=>a.forEach(x=>x.open=true));
    const r=await p.evaluate(()=>({o:document.documentElement.scrollWidth-innerWidth,s:[...document.querySelectorAll('button,summary')].filter(x=>x.offsetParent&&x.getBoundingClientRect().height<43.5).length}));ok(`폭 ${w}: 넘침 없음, 누를 곳 44px`,r.o<=0&&!r.s,JSON.stringify(r))}
  ok('오류와 외부 요청 없음',!p.errs.length,p.errs);
  // 하루씩 옮겨 가며, 모든 용품이 한 곳에만 보이고 순서가 거꾸로 가지 않는지 본다
  p=await open({birth:day(0)});let prev={},wrong=[];const R={next:0,prep:1,tidy:2,done:3};
  for(let k=-300;k<1300;k+=5){await p.clock.setFixedTime(new Date(Date.UTC(2026,11,23,3)+k*864e5));if(!await p.evaluate(()=>{dispatchEvent(new Event('pageshow'));return !document.getElementById('main').hidden}))continue;
    const m=await p.evaluate(()=>['prep','tidy','using','next','done'].flatMap(k=>[...document.querySelectorAll('#'+k+' [data-it]')].map(x=>[x.dataset.it,k])));if(m.length!==27||new Set(m.map(x=>x[0])).size!==27)wrong.push(k+':'+m.length);
    for(const [i,w] of m){if(prev[i]!=null&&R[w]<prev[i])wrong.push(k+i+w);prev[i]=R[w]}}
  ok('출산 전부터 3년 반까지 27가지가 순서대로 옮겨 간다',!wrong.length,wrong.slice(0,5));
  console.log(`${n-bad}/${n} 통과`);await b.close();srv.close();process.exit(bad?1:0)
})().catch(e=>{console.error(e);process.exit(1)});
