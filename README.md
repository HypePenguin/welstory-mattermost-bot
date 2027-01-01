# 삼성웰스토리 Mattermost 점심봇

한국 시간 기준으로 오늘의 중식을 조회해 Mattermost에 **🍽️ 오늘의 싸밥** 제목과 날짜, 요일, 코너별 카드를 한 게시물로 보냅니다. 20층과 10층에 모두 메뉴가 없는 날에는 게시를 건너뜁니다.

## 점심봇 관제 프로그램

이 PC에서는 프로젝트 폴더의 **점심봇 관제.exe**를 실행합니다. 창을 닫아도 Windows 예약 작업과 GitHub Actions는 계속 작동합니다. 실행 파일과 프로젝트 폴더를 함께 유지하세요.

바탕화면의 **점심봇 관제** 바로가기는 이 폴더의 실행 파일을 직접 엽니다. 설치 폴더에 업데이트를 적용한 뒤 관제 창을 닫고 바로가기를 다시 열면 최신 화면과 서버 코드가 적용됩니다. 실행할 때 GitHub에서 코드를 자동으로 내려받지는 않습니다. 바로가기를 복구하거나 다른 설치 위치로 연결하려면 해당 폴더에서 `node --run shortcut`을 실행하세요. 예약 작업 경로는 별도로 관리합니다.

- **다크 모드**와 **라이트 모드**는 우측 상단에서 전환합니다. 처음에는 시스템 테마를 따르고 이후에는 이 PC의 `.local/theme.txt`에 저장한 선택을 사용합니다.
- **PC 자동 수집** 옆의 **수동 수집**을 누르면 전용 가상 기기 `LunchBot_API35`를 켜고 웰스토리플러스에서 멀티캠퍼스의 20층 점심과 사진을 가져옵니다. 이미 켜져 있으면 해당 기기를 사용합니다. 상단 **에뮬레이터 실행**도 같은 기능입니다. 수집 중에는 기기 화면을 그대로 두세요. 완료되면 버튼 아래에 결과가 표시됩니다. 수동 수집은 10층 등록 자료와 예약 시간을 유지하며 MM에 게시하지 않습니다.
- 앱에 로그인이 필요하면 에뮬레이터에서 직접 로그인하고 멀티캠퍼스가 대표식당인 홈 화면으로 돌아와 **에뮬레이터 실행**을 다시 누릅니다. 팝업도 직접 닫아 주세요. 관제의 실행 상태는 기기와 앱이 열려 있는지를 나타냅니다.
- **10층 식단 올리기**에서 월요일부터 금요일까지 한 페이지에 담긴 공존 식단표를 선택합니다. 저장된 주간 식단은 20층 동기화와 별도로 관리합니다.
- **식단 MM 전송**을 누르고 식단이 등록된 날짜를 선택하세요. 미리보기에서 고른 날짜에 메뉴가 있으면 그 날짜로 열립니다. 날짜를 바꾸면 저장된 식단과 사진을 다시 불러옵니다. 날짜와 채널을 확인한 뒤 2분 이내에 전송을 확정하면 점심봇테스트용 채널에 즉시 한 번 게시합니다. 선택한 날짜와 요일을 표시하며 제목은 자동 게시와 같은 **🍽️ 오늘의 싸밥**입니다. 전송을 시도한 뒤 1분 동안 같은 창에서 다시 전송할 수 없습니다. 평일 오전 9시 자동 게시는 항상 당일 식단을 사용합니다.
- **새로고침**은 가상 기기의 실행 상태와 GitHub 상태, 식단 및 Windows 작업을 다시 읽습니다. 운영 정보는 화면을 보는 동안 1분마다 자동 갱신됩니다. 실행 성공에는 등록된 메뉴가 없어 건너뛴 경우도 포함되므로 실제 게시 여부는 실행 기록 링크의 마지막 단계에서 확인하세요.

Windows 작업 스케줄러의 `WelstoryLunchBotSync`는 평일 오전 8시 30분(한국 시간)에 사용자 계정으로 `점심봇 관제.exe --sync`를 실행합니다. PC가 꺼져 있거나 로그아웃 상태라면 로그인 후 누락된 작업을 실행합니다. 실패하면 10분 후 한 번 더 시도합니다. 오전 9시 이후에 새로 동기화한 메뉴는 당일 자동 재게시되지 않습니다.

### 20층 자동 수집 환경

Windows의 Android SDK 위치는 `ANDROID_HOME`, `ANDROID_SDK_ROOT`, 기본 `%LOCALAPPDATA%\Android\Sdk` 순으로 확인합니다. Android Emulator와 Platform Tools, Google Play 지원 Android 15 가상 기기 `LunchBot_API35`, 공식 웰스토리플러스 앱과 로그인 상태가 필요합니다. 아래의 `node --run setup:ocr`로 준비한 Python과 Pillow를 함께 사용합니다.

공식 앱의 표시 텍스트와 선택 표시만 읽습니다. 전체 화면과 화면 구조는 메모리에서만 처리합니다. 메뉴 상세의 사진 영역만 JPEG로 변환해 이 공개 저장소의 [menu-photos 브랜치](https://github.com/HypePenguin/welstory-mattermost-bot/tree/menu-photos)에 저장합니다. 이 사진은 누구나 볼 수 있고 커밋 이력에 남습니다. 앱의 화면 구성이나 색상이 바뀌거나 날짜, 식당, 점심, 코너가 확인되지 않으면 새 자료를 게시용 저장소에 쓰지 않습니다. 예약 실행 전에 PC에서 Windows 사용자 세션이 열려 있어야 합니다. GitHub 게시에는 에뮬레이터가 필요하지 않습니다.

### 10층 식단 이미지 등록

1. **10층 식단 올리기**를 눌러 8MB 이하 JPG·PNG 파일을 선택합니다. 왼쪽에 월~금 날짜, 오른쪽에 도시락·브런치·샐러드 세 열이 있는 세로형 공존 식단표 전용입니다. 여백이 추가된 캡처, 기울어진 사진, 다른 양식은 인식이 부정확할 수 있습니다.
2. **원본 이미지 보기**로 시작일의 연도와 월요일, 각 칸을 대조합니다. 주황색은 인식 신뢰도가 낮은 칸입니다. 다른 칸과 누락된 줄도 확인하고 메뉴를 한 줄씩 고칩니다. 브런치는 기존 MM 카드의 샌드위치 항목에 들어갑니다.
3. **확인 후 저장**을 누르면 같은 주 5일을 교체하고 다른 주의 남은 일정은 유지합니다. 빈 날짜는 메뉴 없음으로 확정되며 전부 빈 주는 저장할 수 없습니다. 저장 자체는 MM으로 보내지 않습니다. 정정할 때는 같은 주 이미지를 다시 선택해 수정합니다.

원본은 PC 메모리에서 처리하며 서버에 이미지 파일로 보관하지 않습니다. 날짜와 메뉴는 기존 공개 저장소의 Actions 변수 `LUNCH_FLOOR10_CACHE`와 이 PC의 `.local/floor10.json`에 저장됩니다. 같은 줄에서 고친 단어는 이 PC의 `.local/ocr-words.json`에 보관해 다음 인식 때 보정합니다.

다른 PC에서는 Windows x64, Python 3.14, Node.js 24를 준비하고 프로젝트에서 `node --run setup:ocr`을 한 번 실행합니다. [PaddleOCR 한국어 인식 모델](https://huggingface.co/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx/tree/5c6f574b8e2230adf4287b33e736d71b9fabd28e)과 문자 목록을 내려받아 SHA-256을 검증합니다. OCR 엔진은 예약 게시 환경에 설치할 필요가 없습니다.

### 개발 환경에서 관제 프로그램 실행

아래 로컬 설치를 마친 뒤 GitHub CLI에서 해당 공개 저장소를 사용할 수 있도록 인증합니다. `gh`가 PATH에 있으면 `node scripts/dashboard.ts`로도 열 수 있습니다. 다른 경로를 쓰려면 환경 변수 `LUNCH_GH`에 지정합니다. 저장소 소유자와 ID는 `scripts/local.ts`와 `scripts/sync.ts`에 지정돼 있습니다.

Windows 실행 파일을 다시 빌드할 때는 `.local/bin/`에 Node.js 24의 `node.exe`와 GitHub CLI의 `gh.exe`를 준비하고 프로젝트 폴더에서 PowerShell로 아래 명령을 실행합니다. 실행 파일, 설정, 인증 기록, 테마 파일은 Git에서 제외합니다.

```powershell
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /codepage:65001 '/out:점심봇 관제.exe' /reference:System.Windows.Forms.dll scripts\Launcher.cs
```

## 로컬 실행

Node.js 24에서 샘플 카드의 내용을 바로 확인할 수 있습니다.

```sh
node src/index.ts --sample
```

기존 PC 조회 도구 개발에 필요한 패키지는 Node.js 24, npm, Git이 있는 환경에서 아래 명령으로 설치합니다. GitHub Packages 인증 없이 공개 GitHub 저장소와 npm 레지스트리에서 설치할 수 있습니다.

```sh
npm run setup
npm run typecheck
```

`setup`은 [welplan2 커밋 0c52f5c](https://github.com/pmh-only/welplan2/tree/0c52f5c479b14775d55bf92e31c99ca1880f07b8)의 모델과 웰스토리 클라이언트를 `.welplan2/`에 가져옵니다. 원본의 pnpm 의존성 표기를 npm 워크스페이스에서 인식하는 버전으로 바꾼 뒤 `package-lock.json` 기준으로 설치하고 빌드합니다. `.welplan2/`는 재설치 시 갱신되는 생성 폴더입니다. PC 조회 도구는 `scripts/fetch-welplan.mjs`에서 지정한 커밋을 사용합니다.

관제와 예약 수집에는 로컬 `.env`의 `WELSTORY_RESTAURANT_ID=REST000133`과 수동 전송용 `MATTERMOST_WEBHOOK_URL`을 사용합니다. `WELSTORY_ID`와 `WELSTORY_PW`는 기존 PC 직접 조회 명령에만 사용됩니다. 웰스토리 앱에서 대상 식당을 즐겨찾기에 추가한 뒤 `npm run restaurants`로 식당 ID를 확인할 수 있습니다.

| 이름 | 값 |
| --- | --- |
| `WELSTORY_ID` | 웰스토리플러스 계정 아이디 |
| `WELSTORY_PW` | 웰스토리플러스 계정 비밀번호 |
| `WELSTORY_RESTAURANT_ID` | 대상 식당 ID |
| `MATTERMOST_WEBHOOK_URL` | 게시할 채널의 Incoming Webhook 주소 |

`npm run preview`는 실제 중식과 사진 주소를 터미널에 표시합니다. `npm run send`는 설정한 웹훅으로 게시합니다. 설치가 끝난 환경에서는 `node --run preview`와 `node --run send`도 사용할 수 있습니다.

## 카드 구성

20층 멀티캠퍼스의 `BB` 코스는 🍚 A:한식으로, `CC` 코스는 🍴 B:일품으로 표시합니다. 앱에서 코너별 첫 음식을 대표 메뉴로 사용하고 나머지는 반찬으로 표시합니다. 날짜와 코너를 확인하고 상세 제목과 사진 이름이 일치할 때만 음식 사진을 추출합니다. 코너별 사진은 고정된 GitHub 원본 URL로 관제와 MM 카드에 표시합니다. 사진이 없거나 업로드가 실패하면 같은 날짜·코너·대표 메뉴의 기존 주소를 유지하고, 사용할 사진이 없으면 텍스트만 보냅니다. MM 봇 토큰은 필요하지 않습니다.

10층 공존식단은 멀티캠퍼스의 직접 등록 자료를 사용합니다. 메뉴가 없으면 20층은 그대로 보내고 10층은 *오늘 메뉴 정보 없음*으로 표시합니다.

관제 상단의 **10층 공존식단**에는 오늘부터 실제 메뉴가 확인된 마지막 날짜와 등록 일수가 표시됩니다. 날짜에 마우스를 올리면 등록된 날짜 전체를 볼 수 있습니다. 20층 자료만 있는 날짜와 미등록일은 집계에서 제외합니다. 직접 등록 자료는 관제에서 GitHub 상태를 갱신할 때 다시 읽습니다.

## 식단 수집과 자동 게시

GitHub Actions에서 **평일 오전 9시(한국 시간)**에 게시합니다. GitHub 호스팅 실행기의 웰스토리 로그인 요청이 HTTP 403으로 거절되어, 20층은 PC에서 미리 동기화한 식단을 사용합니다.

1. PC의 `node scripts/sync.ts`가 공식 앱에서 오늘부터 9일간 평일의 점심을 읽습니다. 예약 작업도 같은 코드를 사용합니다. GitHub CLI가 PATH에 없으면 실행 파일 경로를 첫 인수로 지정합니다.
2. 식당과 날짜를 검증하고 공개 저장소의 Actions 변수 `LUNCH_MENU_CACHE`를 읽어 변경이 있을 때만 한 번에 갱신합니다. GitHub CLI에 해당 저장소의 콘텐츠 및 변수 읽기·쓰기 권한이 필요합니다. 기존 코너가 사라지면 저장을 중단하므로 앱에서 실제 변경 여부를 확인하세요.
3. GitHub Actions가 한국 시간 기준 오늘의 식당 ID와 날짜를 대조하고, 저장된 10층 식단과 함께 카드 메시지 한 건을 웹훅에 보냅니다. 양쪽 식단이 모두 비어 있으면 게시를 건너뛰고, 20층 동기화 자료에서 날짜가 누락되었거나 식당이 다르면 오류로 종료합니다.

게시 시각에 PC가 꺼져 있어도 동기화한 날짜는 전송할 수 있습니다. 20층 식단의 변경 사항은 다음 동기화부터 반영됩니다. GitHub 실행 대기열에 따라 실제 게시 시각이 늦어질 수 있습니다.

## GitHub Actions에서 테스트

1. Mattermost에서 `점심봇테스트용` 채널에 고정된 Incoming Webhook을 만듭니다. 서버에서 웹훅 표시 이름 재정의를 허용하면 `오늘의 점심봇`으로 표시됩니다. [Mattermost Incoming Webhook](https://docs.mattermost.com/developers/integrate/webhooks/incoming)
2. 공개 GitHub 저장소에 이 프로젝트를 추가합니다. 커밋과 Actions 실행 기록은 공개되므로 계정 정보와 웹훅을 코드, 로그, Variables에 넣지 마세요. Actions Secrets에 테스트용 `MATTERMOST_WEBHOOK_URL`을 등록합니다. Actions Variables에 `WELSTORY_RESTAURANT_ID=REST000133`을 등록하고, 처음 설치할 때만 `LUNCH_MENU_CACHE`를 `{"restaurantId":"REST000133","days":{}}`로 초기화한 후 PC에서 수집합니다. Mattermost가 사내망에서 운영된다면 러너가 웹훅 주소에 연결할 수 있어야 합니다.
3. 기본 브랜치의 **Actions → Mattermost Lunch Bot → Run workflow**에서 `preview`로 메뉴를 확인한 뒤 `send`로 테스트 채널에 게시합니다. `sample` 모드는 계정과 웹훅 없이 실행됩니다.
4. 평일 오전 9시(KST)에 테스트 채널로 자동 게시하려면 Actions Variables에 `LUNCH_SCHEDULE_ENABLED=true`를 등록합니다. 자동 게시를 일시 중지하려면 `false`로 바꿉니다. [GitHub Actions 예약 및 수동 실행](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)

## 운영 전환

테스트가 끝나면 운영 담당자가 관리하는 계정으로 `점심메뉴` 채널에 고정된 새 Incoming Webhook을 발급합니다. 해당 계정에는 웹훅 생성 권한과 채널 게시 권한이 필요합니다. 이 코드는 채널을 지정하지 않으며, 서버가 사용자 이름 재정의를 허용하면 전송 시 지정한 `오늘의 점심봇`이 표시됩니다. 기존 봇의 스케줄을 중지하고, GitHub Secrets와 로컬 `.env`의 `MATTERMOST_WEBHOOK_URL`을 함께 교체합니다. 대시보드의 채널명은 고정된 안내 문구이므로 `dashboard/index.html`의 채널명도 함께 변경합니다.
