# 화면 검사

실제 브라우저로 두 휴대폰의 흐름을 확인합니다. 앱과 함께 배포되지 않습니다.

```sh
cd gyodae
npx wrangler d1 migrations apply gyodae --local
npx wrangler dev --port 8799 --test-scheduled     # 다른 터미널에서 켜 둔다
mkdir -p e2e/out
node e2e/phones.cjs e2e/out
```

- `playwright-core`가 필요합니다. 다른 곳에 있으면 `PLAYWRIGHT`에 경로를, 크롬이 기본 위치에 없으면 `CHROME`에 실행 파일을 넣습니다. WebKit은 `WEBKIT`입니다.
- 끝에 `pass N fail 0`이 나오면 통과입니다.
- **보드 만들기는 1분에 10개로 제한됩니다.** 한꺼번에 돌리면 `#names button`이나 `#who[open]`을 기다리다 실패합니다. 2~3개씩 나눠 돌리세요.
- `naps`는 보드를 지우지 않으므로 실제 서비스 주소에서 돌리지 않습니다.
- `webkit`의 `Refused to apply a stylesheet`는 캡처 도구가 내는 메시지입니다.

| 파일 | 확인하는 것 |
|---|---|
| `phones` `amounts` `twins` `share` | 기본 흐름, 수유량, 쌍둥이, 초대와 소개 |
| `prev` | 직전 수유 표시, 어제 기록 보기 |
| `move` | 옛 주소에서 새 주소로 넘어오기 |
| `sex` | 성별 고르기와 그림 |
| `naps` `taps` | 겹친 잠, 두 번 누름, 누르는 중 갱신 |
| `meds` `conflicts` `late` | 약 중복, 동시 수정, 늦게 온 기록 |
| `rotate` `rotate-race` | 링크 바꾸기, 동시에 바꾸기 |
| `storage` `clock` `upgrade` | 저장분 회복, 시계 차이, 205801e에서 넘어오기 |
| `shots` `webkit` `webkit-inapp` | 크기별 화면, WebKit |
