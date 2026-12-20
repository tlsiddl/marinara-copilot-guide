# 마리나라에서 GitHub Copilot 연결하기 — 대화 캐시 판

GitHub Copilot을 [Marinara Engine](https://github.com/Pasta-Devs/Marinara-Engine)에 연결하는 프록시입니다. 이 가지(`copilot-cache-1h`)는 기본 판에 **클로드 대화 캐시**를 더해서, 긴 대화를 이어 갈 때 크레딧이 덜 들게 했습니다. 개인 서버에서 혼자 쓰는 구성이고, **GitHub가 만들거나 보증하는 프로그램이 아닙니다.**

> **먼저 읽어 주세요.** Copilot은 코딩을 돕는 서비스입니다. 이렇게 다른 프로그램에 연결해 대화용으로 쓰는 것을 GitHub가 허용한다고 확인한 적이 없습니다. 이 판은 공식 SDK로 로그인하고 이름도 속이지 않지만, 보내는 대화의 모양은 SDK 기본값과 다르게 바꿉니다. **계정이 제한될 수 있고, 쓸지는 각자 판단해야 합니다.** [GitHub 약관](https://docs.github.com/en/site-policy)을 직접 확인하세요.

## 무엇이 좋아지나요

| | 기본 판(`main`) | 이 가지 |
| --- | --- | --- |
| 클로드 대화 캐시 | 매번 대화를 거의 통째로 새로 계산 | 앞 대화는 캐시에서 읽고 새 글만 계산 |
| 캐시가 남는 시간 | 5분 | 1시간 |
| 대화를 보내는 모양 | 모두 한 덩어리 글로 | 내 글과 모델 답을 진짜 역할 그대로 |
| 추론 강도(Reasoning Effort) | 전달 안 됨 | 전달됨 · 모델이 주는 생각 글도 보임 |
| Copilot의 코딩용 지시문 | 붙음 | 뺌 (**안전 규칙은 그대로 남김**) |
| 쓰지 않는 GitHub MCP 접속 | 요청마다 시도 | 끔 |
| 제미나이 · GPT | 한 덩어리 글로 | 메시지마다 나눠 보냄 (앞부분 캐시가 이어질 수 있음) |
| 캐시 쓰기 토큰 수 | 안 알려 줌 | `cache_write_tokens`로 알려 줌 |
| 크레딧 사용량 조회 | 없음 | `/v1/quota` (5분마다 새로 받음) |
| 대화가 담긴 세션 파일 | 디스크에 계속 남음 | 메모리에만 잠깐 두고 지움 |

### 이미 알려진 방법과 무엇이 다른가요

커뮤니티에는 Copilot의 앤스로픽식 주소(`/v1/messages`)로 **직접** 보내면서 1시간 캐시 표시를 붙이는 방법이 이미 알려져 있습니다(예: [Hermes 플러그인 이슈 #56](https://github.com/NousResearch/hermes-labs-plugins/issues/56)). 대화를 원래 모양 그대로 보내므로 캐시가 잘 붙습니다. 다만 공식 SDK를 거치지 않아서, 요청에 **VS Code용 이름표(머리표)를 직접 붙여** 보냅니다.

이 가지는 그렇게 하지 않습니다. **공식 Copilot SDK로 로그인하고, SDK 자기 이름 그대로** 보냅니다. 대신 SDK가 보내기 직전에 대화를 진짜 역할 모양으로 다시 싸고, 같은 1시간 캐시 표시를 붙입니다.

| | 알려진 직접 방식 | 이 가지 |
| --- | --- | --- |
| 이름표 | VS Code용 이름표를 붙임 | 공식 SDK 그대로 |
| 로그인 | 프로그램이 직접 로그인하고 토큰을 다룸 | SDK 로그인 그대로 |
| 1시간 캐시 · 대화 캐시 | 됨 | 됨 |
| SDK가 붙이는 안전 규칙 글 | 없음 (SDK를 거치지 않음) | 있음 (그대로 둠) |
| 크레딧 | 토큰 단가는 같음 | 토큰 단가는 같음 · 안전 규칙 글만큼 조금 더 듦 |

크레딧 차이는 작을 것으로 보고(나란히 재어 보지는 않았습니다), 다른 프로그램의 이름표를 쓰지 않는 쪽을 골랐습니다. 어느 쪽이든 GitHub가 허용한다고 확인된 방법은 아닙니다.

### 크레딧은 얼마나 드나요 (어림)

클로드 오푸스 5.5 · 대화 6만 토큰 · 답 2,500토큰(생각 포함)일 때 **한 번 답을 받는 값의 어림**입니다. 재어 본 값이 아니라 100만 토큰당 입력 400 · 캐시 읽기 20 · 5분 쓰기 500 · 1시간 쓰기 800 · 출력 2,000크레딧(2026년 12월)으로 계산했습니다. 값은 GitHub가 바꿀 수 있습니다.

| | 기본 판 | 이 가지 |
| --- | --- | --- |
| 첫 답 (캐시를 처음 만듦) | 약 35 | **약 52** |
| 1시간 안에 이어서 | 약 30 | **약 9** |
| 1시간 안에 같은 자리 다시 받기(리롤) | 약 30 | **약 7** |
| 1시간 넘게 쉬었다가 | 약 35 | **약 52** |

- **첫 답은 기본 판보다 비쌉니다.** 1시간 캐시는 쓰는 값이 5분 캐시의 **1.6배**이기 때문입니다. 한두 번만 이어 가도 그 차이는 메워집니다.
- 방마다 한 답씩만 받고 오래 쉬는 편이라면 오히려 손해일 수 있습니다. 그때는 [1시간 캐시를 끄세요](#끄고-켜기).
- 답이 길거나 추론 강도가 높으면 출력 값이 커집니다. 출력 값은 캐시로 줄지 않습니다.

### 캐시가 잘 안 이어지는 경우

캐시는 **앞부분이 글자 하나까지 같을 때만** 이어집니다.

- 프리셋 앞쪽에 시각 · 주사위처럼 **매번 바뀌는 글**이 있으면 그 뒤가 전부 새로 계산됩니다. 그런 글은 되도록 맨 끝으로 옮기세요.
- 대화가 마리나라의 컨텍스트 한도를 넘으면 앞 글이 매번 잘려 나가 캐시가 깨집니다. 한도를 넉넉히 잡으세요.
- 켜지고 꺼지는 로어북 항목이 앞쪽에 들어가도 마찬가지입니다.
- 예전 글이나 프리셋을 고치면 다음 답 한 번은 새로 계산합니다.

## 예전 판에서 올리기

이미 `main` 판을 쓰고 있다면 이 순서대로 하세요. `.env`와 GitHub 로그인은 그대로 남습니다. 새로 설치한다면 [설치](#먼저-왜-프록시가-필요한가요)부터 보세요.

**1) 고친 파일이 있는지 봅니다.** 프록시를 설치한 폴더에서 실행하세요. ` M`으로 시작하는 줄이 나오면 직접 고친 파일이 있다는 뜻입니다. 먼저 따로 복사해 두고, `git stash`로 치운 뒤 진행하세요. (추론 강도 패치를 적용했던 경우도 여기에 해당합니다. 이 가지에 이미 들어 있습니다.)

```sh
cd marinara-copilot
git status --short
```

**2) (권장) 예전 판이 디스크에 남긴 대화 파일을 지웁니다.** 예전 판은 주고받은 대화를 로그인 볼륨 안에 계속 남겼습니다. 새 판은 쓰지 않는 파일입니다. 로그인 정보는 지우지 않습니다. 지우면 되돌릴 수 없으니, **꼭 3번보다 먼저** 하세요.

```sh
docker compose stop
docker compose run --rm --no-deps --entrypoint sh copilot-bridge -c 'rm -rf /home/copilot/.copilot/session-state/* /home/copilot/.copilot/session-store.db*'
```

**3) 이 가지로 바꾸고 다시 빌드합니다.**

```sh
git fetch origin
git checkout copilot-cache-1h
docker compose up -d --build
docker compose ps
```

**4) 마리나라의 Copilot 주소를 바꿉니다.** Connections → Copilot 계정의 **⋯** → **Edit account**에서 주소를 아래로 바꾸세요. 점이 없는 예전 주소(`copilot-bridge`)는 마리나라가 로컬 모델로 여겨 추론 강도를 빼고 보낼 수 있습니다. 예전 주소도 연결은 됩니다.

```
http://copilot-bridge.lan:3001/v1
```

방마다 **다음 첫 답은 한 번 비쌉니다.** 새 캐시를 만들기 때문입니다.

## 잘 되는지 확인하기

클로드로 답을 **두 번 이어서** 받은 뒤 로그를 봅니다. 숫자만 남고 대화 내용은 남지 않습니다.

```sh
docker compose logs --tail 50 copilot-bridge | grep "turn in="
```

```
turn in=60200 read=0     write=58700 out=2400 nano=52360000000 expires=… direct
turn in=62900 read=58700 write=2700  out=2500 nano=8934000000  expires=… direct
```

(위 숫자는 예시입니다.)

- `read`: 캐시에서 읽은 토큰. **두 번째 줄부터 크면 잘 되는 것**입니다.
- `write`: 캐시에 새로 쓴 토큰. 첫 답에서만 크고 그다음부터 작아야 합니다.
- `nano`: GitHub가 알려 준 실제 값. 10억이 1크레딧입니다.
- 맨 끝의 `direct`: 대화를 진짜 역할로 보냈다는 표시입니다.

1시간 캐시가 켜져 있는지는 이렇게 봅니다.

```sh
docker compose exec copilot-bridge node -e "fetch('http://127.0.0.1:3001/cache-state').then(r=>r.text()).then(console.log)"
```

`"ttl":"1h"`와 `"direct":{"on":true`가 보이면 켜진 것입니다. 추론 강도는 로그의 `reasoning … requested=high applied=high` 줄로 확인합니다.

이번 달에 쓴 크레딧은 이렇게 봅니다. (쓴 크레딧 / 받은 크레딧)

```sh
docker compose exec copilot-bridge node -e "fetch('http://127.0.0.1:3001/v1/quota',{headers:{authorization:'Bearer '+process.env.COPILOT_PROXY_API_KEY}}).then(r=>r.json()).then(j=>{const q=j.premium_interactions;console.log(q?q.usedRequests+' / '+q.entitlementRequests:j.error.message)})"
```

## 끄고 켜기

세 가지 모두 처음부터 켜져 있습니다. 끄려면 `.env`에 아래 줄을 더하고 `docker compose up -d`를 실행하세요.

| `.env`에 적을 줄 | 바뀌는 것 |
| --- | --- |
| `COPILOT_PROXY_DIRECT=0` | 진짜 역할로 보내지 않고 **예비 방식**으로 캐시를 씁니다. 1시간 캐시는 그대로입니다. |
| `COPILOT_PROXY_HOUR=0` | 5분 캐시로 돌아갑니다. 진짜 역할로 보내기도 함께 꺼집니다. |
| `COPILOT_PROXY_BASE=0` | 대화 캐시를 모두 끕니다. |

### GitHub가 거절하면

프록시가 스스로 예전 방식으로 돌아갑니다. 다시 켜려면 프록시를 다시 시작하세요(`docker compose restart copilot-bridge`).

- **1시간 캐시를 거절하면(400 · 422):** 같은 요청을 5분 캐시로 다시 보내고, 그 뒤로도 5분을 씁니다.
- **진짜 역할 모양을 거절하면(400 · 422):** 같은 요청을 SDK 원래 모양으로 다시 보내고, 그 뒤로는 예비 방식을 씁니다. 예비 방식은 바뀌지 않는 앞 대화를 먼저 보내 캐시를 만들고 새 글만 이어 보내는 방법입니다.
- **권한 오류(401 · 403):** 다시 보내지 않습니다. 그 답은 오류로 보이고, 다음부터 예비 방식과 5분 캐시를 씁니다. **이 오류나 GitHub 경고를 보면 쓰기를 멈추고 계정 상태부터 확인하세요.**

까닭은 위의 `cache-state`에 `"why"`로 남습니다.

## 기본 판으로 되돌리기

```sh
git checkout main
docker compose up -d --build
```

마리나라 주소도 `http://copilot-bridge:3001/v1`로 되돌리세요(기본 판에는 `.lan` 이름이 없습니다). `.env`에 더한 `COPILOT_PROXY_…` 줄은 남아 있어도 괜찮습니다(`COPILOT_PROXY_API_KEY`는 지우지 마세요). 로그인이 풀렸다면 [3. GitHub 인증](#3-github-인증)만 다시 하세요. `git stash`로 치워 둔 것이 있으면 `git stash pop`으로 꺼냅니다.

## 대화 글은 어디에 남나요

- SDK가 잠깐 쓰는 세션 파일은 **메모리에만** 두고 답이 끝나면 지웁니다. 예비 방식일 때는 이어 쓰려고 마지막으로 쓴 뒤 **최대 70분** 둡니다. 파일은 프록시 사용자만 읽을 수 있습니다(권한 600).
- 프록시도 캐시를 이어 가려고 최근 방 6개의 앞 대화를 **최대 70분** 메모리에 둡니다. 다시 시작하면 모두 사라집니다.
- 대화는 답을 만들기 위해 GitHub로 보내집니다. GitHub의 보관 방식은 GitHub 정책을 따릅니다.
- Docker 없이 직접 실행하면(Windows · Termux) 세션 파일이 잠깐 디스크에 놓입니다.

## 더 아끼고 싶다면

따로 만든 보조 프로그램(셸)이 있으면 쉬는 동안 캐시를 데워 두는 **예열**, 오래된 대화를 단계로 줄이는 **계단식 컨텍스트**, 답마다 값을 보여 주는 **영수증**까지 쓸 수 있습니다. 이 저장소와 일반 마리나라에는 들어 있지 않고, 없어도 위의 캐시는 그대로 동작합니다.

## 확인한 것과 못 한 것

- **실제 Copilot 계정:** 클로드 오푸스 5.5로 짧은 지어낸 대화를 세 번 보내 확인했습니다. 7분을 쉰 뒤에도 앞부분을 캐시에서 읽었고 거절은 없었습니다. 같은 코드의 개인용 판으로 본 것이고, 다른 클로드 모델은 확인하지 않았습니다.
- **가짜 GitHub 서버:** 이 가지 그대로 설치 · 올리기 · 되돌리기 · 이어 쓰기 · 리롤 · 사진 · 거절(400)과 권한 오류(403) 때의 동작을 확인했습니다.
- **못 한 것:** 1시간을 꽉 채운 뒤의 동작, 긴 대화에서 실제로 아낀 값, 위 예시보다 큰 사진 여러 장, Windows 직접 실행과 Termux에서의 새 캐시.

---

# 설치 (처음이라면)

> 이 프로젝트는 [rezrov/copilot-proxy](https://github.com/rezrov/copilot-proxy)(MIT)를 바탕으로 API 키 검증, 텍스트 요청 전용 제한, 스트리밍 ID 수정과 Docker 설정을 더한 것입니다. **추론 강도 전달, 생각 글 표시, 코딩용 지시문 빼기는 [mintch0c01117/marinara-copilot-reasoning](https://github.com/mintch0c01117/marinara-copilot-reasoning)(MIT)의 패치를 가져와 썼습니다.** 원 저작권 표시는 `LICENSE`에 있습니다.

## 먼저: 왜 프록시가 필요한가요?

마리나라의 OpenAI 호환 연결은 **HTTP 주소와 API 키를 받는 서버**를 찾습니다. GitHub Copilot 구독은 GitHub 계정으로 로그인하는 서비스라서, 구독 화면에서 마리나라에 바로 넣을 OpenAI 호환 주소와 키가 생기는 방식이 아닙니다. 이 프로젝트는 그 사이에서 요청 형식을 연결합니다.

`마리나라 → 이 저장소의 프록시 → GitHub Copilot SDK/CLI → Copilot 모델`

프록시가 Copilot 구독을 일반 API 결제로 바꿔 주는 것은 아닙니다. Copilot SDK의 에이전트 실행 방식과 시스템 지시가 적용되며 일반 모델 API와 결과·사용량이 다를 수 있습니다. 지원 모델·이용 가능 범위·가격은 GitHub가 바꿀 수 있습니다. 이 프로젝트는 비공식 호환 프로젝트입니다.

### 헷갈리기 쉬운 세 가지

1. **GitHub 로그인:** 기기 인증 화면에서 본인이 GitHub 계정에 로그인합니다. CLI가 요청하는 권한과 토큰 저장 방식을 확인하세요.
2. **프록시 API 키:** 설치 중 직접 생성하는 비밀 문자열입니다. 마리나라가 내 프록시에 접속할 때만 쓰고, GitHub 비밀번호나 GitHub 토큰과는 다릅니다.
3. **Copilot 크레딧:** 모델을 쓸 때 GitHub 계정에서 소모되는 사용 한도입니다. 마리나라 요금과 별개이며 [GitHub 사용량 화면](https://github.com/settings/billing)에서 확인합니다.

**비밀번호, GitHub 토큰, 프록시 API 키를 스크린샷·채팅·이슈에 올리지 마세요.** 문제 해결에 다른 AI의 도움을 받을 때도 민감한 내용을 지운 오류만 전달하세요.

### 내 환경은 무엇인가요?

- 마리나라가 **Vultr 같은 Linux 서버의 Docker**에 있다면 프록시도 같은 서버 Docker에 설치하는 것이 가장 단순합니다. 아래 Linux 단계를 사용하세요. 노트북의 운영체제와는 무관합니다.
- 마리나라가 **Windows PC에서 Docker로** 돌아간다면 Windows 가이드의 Docker 항목을 사용하세요.
- 마리나라가 **Windows PC에서 직접** 돌아간다면 Windows 가이드의 직접 실행 항목을 사용하세요. 다른 서버에서 돌아가는 마리나라에는 적용되지 않습니다.
- 마리나라와 프록시를 **같은 안드로이드 기기의 Termux**에서 돌리고 싶다면 Termux 가이드를 보세요. 이 경로는 실험적이며 아직 실기기에서 검증되지 않았습니다.

### 설치 전에 준비할 것

- 접속할 GitHub 계정과 Copilot 플랜. 유료 결제는 이 가이드가 대신 진행하지 않습니다.
- 마리나라가 정상 실행되는 환경과 해당 컴퓨터/서버의 터미널 접근 권한.
- Docker 경로: Docker Engine, Compose, Git, openssl. 윈도우 직접 실행 경로: Node.js 22 이상, Git, PowerShell 6 이상.
- 설치 중 GitHub 기기 인증을 직접 승인할 수 있는 브라우저. 서버 SSH 비밀번호나 GitHub 비밀번호를 AI에게 보내지 마세요.
- 기존 마리나라 데이터와 설정을 보존할 것. 이 설치는 기존 마리나라 컨테이너나 볼륨을 삭제하지 않습니다. 내부 주소 허용을 따로 바꾼다면 그 설정을 먼저 백업하세요.

## 운영체제별 안내

- **Linux + Docker:** 이 문서의 아래 단계를 따릅니다.
- **Windows:** [Docker 또는 Windows 직접 실행 가이드](docs/windows.md)
- **Termux / Android:** [실험적 PRoot Ubuntu 가이드](docs/termux.md) — 실기기 미검증, Android 네이티브 CLI 지원 제약 있음

## 시작하기 전

- Linux 서버, Docker와 Docker Compose, 실행 중인 Marinara Engine이 필요합니다. 아래 예시는 서버 터미널 명령입니다.
- GitHub Copilot 계정이 필요합니다. **모델은 계정 플랜과 GitHub의 현재 제공 목록에 따라 다릅니다.**
- 프록시는 Copilot SDK의 에이전트 세션을 사용하므로, 모든 OpenAI API 기능·프롬프트·토큰 계산이나 RP 품질이 원래 API와 같다고 보장할 수 없습니다. 이미지 입력과 긴 대화는 별도로 검증해야 합니다.
- 구독과 모델 이용에는 GitHub의 약관과 사용량 정책이 적용됩니다. 설치 전 본인의 용도가 허용되는지 확인하세요. 요청은 포함 크레딧을 소모하며, 계정의 추가 사용 설정에 따라 요금이 발생할 수 있습니다. [GitHub 사용량 안내](https://docs.github.com/en/copilot/concepts/billing-and-usage/individuals/billing)
- 공개 포트는 만들지 않습니다. 같은 Docker 네트워크에 있는 컨테이너는 프록시에 접근을 시도할 수 있으므로 키를 비밀로 유지하세요. 마리나라와 같은 네트워크에 신뢰할 수 없는 컨테이너가 있다면 격리하세요.
- 이 구성은 텍스트 요청 위주입니다. 외부 도구 호출을 거절하고, SDK 내장 도구를 허용 목록에서 제외하며 권한 요청을 거부합니다. 프록시 컨테이너는 비루트 사용자로 실행하고 권한 상승과 Linux capabilities를 제한합니다. 그래도 이 설정은 완전한 보안 감사를 대체하지 않습니다.

## 1. 마리나라 네트워크 확인

서버에서 터미널을 열고 저장소를 내려받습니다. 다음 명령을 한 줄씩 실행하세요.

```sh
git clone -b copilot-cache-1h https://github.com/tlsiddl/marinara-copilot-guide.git marinara-copilot
cd marinara-copilot
```

실행 중인 마리나라 컨테이너 이름을 확인합니다.

```sh
docker ps --format 'table {{.Names}}\t{{.Image}}'
```

아래의 `<마리나라-컨테이너>`를 실제 이름으로 바꾸고 실행합니다. 여러 네트워크가 표시되면 마리나라가 사용하는 사용자 정의 Docker 네트워크를 선택하세요.

```sh
docker inspect <마리나라-컨테이너> --format '{{range $name, $network := .NetworkSettings.Networks}}{{$name}}{{"\n"}}{{end}}'
```

## 2. 프록시 설정과 빌드

아래 `<마리나라-네트워크>`를 위에서 확인한 이름으로 바꾸세요. 이 파일에는 접속 비밀번호가 들어가므로 다른 사람에게 보내거나 GitHub에 올리지 마세요.

```sh
if [ -e .env ]; then
  echo '.env가 이미 있습니다. 덮어쓰지 않았습니다. 기존 내용을 안전하게 확인하세요.'
else
  umask 077
  printf 'MARINARA_NETWORK=%s\n' '<마리나라-네트워크>' > .env
  printf 'COPILOT_PROXY_API_KEY=' >> .env
  openssl rand -hex 32 >> .env
  chmod 600 .env
fi
docker compose build
```

`openssl`이 없다면 시스템 패키지 관리자로 설치하거나 별도 보안 난수 생성 수단을 사용하세요. `.env`는 Git 추적과 Docker 빌드 컨텍스트에서 제외됩니다.

## 3. GitHub 인증

새 볼륨에는 컨테이너 사용자가 접근할 수 있도록 초기 권한이 설정됩니다. 아래 명령으로 인증을 시작합니다.

```sh
docker compose run --rm --no-deps --entrypoint /app/node_modules/.bin/copilot copilot-bridge login
```

화면의 GitHub 기기 인증 주소와 코드를 사용해 **직접** 로그인하고, 요청되는 GitHub 권한을 읽고 승인하세요. 컨테이너에 시스템 키체인이 없으면 CLI가 토큰을 **일반 텍스트 파일**로 저장할지 물을 수 있습니다. 동의하는 경우에만 진행하세요. 토큰은 Docker 볼륨에 보관되며, 서버 관리자나 Docker 권한이 있는 사용자는 접근할 수 있습니다. 이 토큰과 코드를 공개하지 마세요. CLI가 요청하는 저장소 권한 범위도 인증 화면에서 확인하세요.

## 4. 실행과 모델 확인

```sh
docker compose up -d
docker compose ps
docker compose logs --tail 30 copilot-bridge
docker compose run --rm --no-deps --entrypoint node copilot-bridge index.js --list
```

모델 목록은 해당 계정에서 SDK가 현재 조회한 값입니다. 목록에 없는 모델 이름을 임의로 입력해도 사용할 수 있다는 뜻은 아닙니다. 프록시를 실행할 때 기본 모델은 `auto`입니다. 플랜 변경 직후 목록이 오래된 경우 `docker compose restart copilot-bridge` 후 다시 조회하세요.

## 5. 마리나라에서 연결

1. Connections에서 **OpenAI-compatible address** 계정을 추가합니다.
2. 서버 주소로 `http://copilot-bridge.lan:3001/v1`을 입력합니다. `.lan`을 빼면 추론 강도가 전달되지 않을 수 있습니다. 이 주소는 마리나라 **컨테이너 내부**에서 사용하는 주소입니다.
3. API 키에는 `.env`의 `COPILOT_PROXY_API_KEY=` 뒤에 있는 값만 넣습니다. `.env` 파일 전체나 GitHub 로그인 토큰이 아닙니다. 필요한 경우 본인만 볼 수 있는 터미널에서 `cat .env`로 확인하세요. 이 화면을 스크린샷·채팅·방송에 공유하지 마세요.
4. 조회된 모델 중 사용할 모델을 추가하고, 짧은 요청과 스트리밍을 시험합니다. 기존 기본 모델을 바꾸는 것은 선택 사항입니다.
5. **마리나라의 Prompt Caching 설정은 건드릴 필요가 없습니다.** 그 스위치는 Anthropic · OpenRouter 연결에만 쓰이고, 이 프록시의 캐시는 프록시가 알아서 붙입니다. 추론 강도는 **Reasoning Effort**에서 고르고 옆의 전송 스위치를 켜세요.
6. 답을 두 번 이어서 받은 뒤 [잘 되는지 확인하기](#잘-되는지-확인하기)를 해 보세요.

마리나라가 사설 주소를 거부한다면 먼저 오류를 확인하세요. 일부 버전은 마리나라의 데이터 `.env`에 `PROVIDER_LOCAL_URLS_ENABLED=true` 설정을 요구합니다. 이 설정은 **이 프록시뿐 아니라 다른 사설·로컬 주소로의 제공자 접근도 허용**합니다. 보안 영향을 이해하고 승인한 뒤에만 설정하세요. 설치 형태에 따라 활성 `.env` 위치와 적용 방식은 다를 수 있으므로 문서와 현재 실행 환경을 먼저 확인하고 기존 설정을 백업하세요. 이 저장소는 마리나라 설정을 자동으로 바꾸지 않습니다.

## 유지보수와 문제 해결

```sh
docker compose logs --tail 50 copilot-bridge
docker compose restart copilot-bridge
docker compose stop
docker compose up -d
```

- **모델 목록·요청 401:** `.env`에 있는 프록시 API 키만 마리나라에 입력했는지 확인합니다. GitHub 토큰과는 다릅니다.
- **사설 주소 차단:** 위의 내부 주소 허용 설명을 확인합니다.
- **로그인 또는 모델 접근 실패:** 기기 인증 상태, 플랜, 모델 제공 여부를 확인합니다. 기기 인증을 다시 하려면 3번 명령을 사용합니다.
- **컨테이너가 재시작을 반복:** 로그를 확인합니다. 지원되지 않는 기본 모델이나 인증 실패일 수 있습니다.
- **API 키 분실·노출:** `.env`의 키를 새 보안 난수로 교체한 뒤 `docker compose up -d`로 컨테이너를 재생성하고 마리나라에도 새 키를 입력하세요. GitHub 인증 토큰은 별도입니다.

컨테이너와 이 프로젝트의 네트워크 연결만 제거하려면 `docker compose down`을 실행합니다. **인증 볼륨은 기본적으로 남습니다.** GitHub 기기 인증을 철회하려면 GitHub 설정의 승인된 OAuth 앱에서도 권한을 검토하세요. 인증 볼륨을 지우면 다시 로그인해야 하므로 이름과 내용을 확인한 뒤 명시적으로 제거하세요. 마리나라 볼륨이나 다른 프로젝트의 데이터는 삭제하지 마세요.

## 개발 및 검증

`npm ci` 후 `npm test`로 인증, 도구 요청 차단, 캐시 표시와 거절 때의 동작을 점검할 수 있습니다. 이 테스트는 GitHub 로그인이나 모델 요청을 하지 않습니다. 실제 모델 응답, 스트리밍, 긴 문맥, 이미지, 특정 사용 목적에 대한 정책 적합성까지 보장하지 않습니다.
