# 육아 서비스 모음

| 폴더 | 서비스 | 주소 | 배포 |
|---|---|---|---|
| `jettae` | 제때육아: 육아 행정 마감 달력 | https://mrfabulous00.github.io/jettae/ | `main`에 올리면 GitHub Pages로 자동 배포 |
| `yongpum` | 제때용품: 아기용품 시기표 | https://mrfabulous00.github.io/yongpum/ | `main`에 올리면 GitHub Pages로 자동 배포 |
| `gyodae` | 부부 교대 보드: 마지막 수유, 기저귀, 잠, 약 | https://board.gyodae.workers.dev | `main`에 올리면 GitHub Actions가 검사한 뒤 Cloudflare로 자동 배포 |

이 저장소의 이름을 바꾸면 제때육아와 제때용품 주소가 끊깁니다.

## yongpum

용품 시기와 안내는 `yongpum/index.html`의 `ITEMS`에 있습니다. 고친 뒤 `node tests/yongpum.cjs`로 검사합니다(Playwright 필요).

## gyodae

```sh
cd gyodae
npm ci
npm run dev        # http://localhost:8787
```

검사는 서버를 띄운 뒤 다른 터미널에서 실행합니다. 보드 만들기는 1분에 10개로 제한되어 있어, 연달아 돌리면 실패할 수 있습니다.

```sh
BASE=http://localhost:8787 npm test                  # Git Bash
$env:BASE='http://localhost:8787'; npm test           # PowerShell
```

배포는 `main`에 올리면 자동으로 됩니다. 저장소 Secrets의 `CLOUDFLARE_API_TOKEN`을 씁니다. `migrations`를 바꿨다면 올리기 전에 첫 줄을 직접 실행합니다. 손으로 배포할 때:

```sh
npx wrangler d1 migrations apply gyodae --remote   # migrations를 바꿨을 때만
npx wrangler deploy                 # 새 주소부터
npx wrangler deploy --name gyodae   # 옛 주소(gyodae.gyodae.workers.dev). 새 주소로 넘긴다
```

Windows에서 폴더 경로가 길면 로컬 저장소가 `internal error`로 실패합니다. 짧은 경로로 옮기거나 두 명령에 `--persist-to <짧은 경로>`를 붙입니다.
