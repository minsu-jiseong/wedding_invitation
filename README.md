# 민수와 지성의 모바일 청첩장

2027년 5월 1일 토요일 오전 11시 · 노블발렌티 대치

손경철 · 송미금의 장남 손민수 / 전유삼 · 문은정의 장녀 전지성

투아워게스트 [Gracias](https://toourguest.com/cards/gracias)의 사진 중심 표지와 세로로 이어지는 구성을 참고해 새로 만든 청첩장입니다. 화면은 GitHub Pages에서 작동하며, 하객 사진 등록과 관리자 갤러리는 본인 소유의 Supabase 프로젝트에 연결합니다. 기본 청첩장은 저장 공간 연결 전에도 볼 수 있습니다.

## 하객 사진 등록과 갤러리 관리

하객은 사진 촬영 또는 앨범에서 여러 장을 선택해 이름·메시지와 함께 전송할 수 있습니다. 하객 사진은 관리자만 확인합니다. `admin.html`에서 두 분의 갤러리 등록·분류·설명·공개 여부·표지·순서·보관함을 관리할 수 있습니다.

사진 저장은 `photo.config.js`에 지정한 Supabase 프로젝트를 사용합니다. 프로젝트의 테이블·관리자·익명 로그인을 포함한 설정은 [사진 저장 공간 연결 안내](docs/photo-setup.md)를 참고하세요. 연결하지 않은 환경에서는 사진 미리보기만 가능하며 업로드 성공을 표시하지 않습니다.

## 미리 보기

Node.js 20 이상에서 실행합니다. 의존성 설치는 필요 없습니다.

```sh
npm run dev
```

http://localhost:4173 에서 확인합니다. 프로젝트 하위 경로는 http://localhost:4173/wedding_invitation_ms/ 에서 확인할 수 있습니다.

Windows PowerShell에서 `npm.ps1` 실행이 제한되면 `npm.cmd run dev`처럼 실행하세요.

## GitHub Pages 공개

1. 변경된 파일을 `main` 브랜치에 커밋하고 GitHub에 푸시합니다.
2. 저장소의 **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 선택합니다.
3. **Actions** 탭에서 `Deploy wedding invitation to GitHub Pages` 실행을 확인합니다. 필요하면 **Run workflow**를 누릅니다.
4. 공개 주소: https://msson-js.github.io/wedding_invitation_ms/

워크플로는 테스트 도구 설치와 날짜·사진 권한 검증, 정적 빌드 후 `dist/`만 배포합니다. 로컬 참고 자료, 테스트, SQL 설정 파일, `.git`은 배포되지 않습니다. 저장소 이름이나 계정이 바뀌면 `index.html`의 `og:url`, `og:image`, canonical 주소도 함께 수정하세요. 브랜치 이름이 `main`이 아니라면 `.github/workflows/pages.yml`의 대상 브랜치도 변경하세요.

Actions 대신 브랜치 배포를 쓰려면 **Deploy from a branch → main → /(root)**를 선택해도 됩니다.

## 내용과 사진 수정

`wedding.config.js`에 예식 정보와 선택 기능을 모아 두었습니다.

- `cover`: 표지 사진 경로, 설명, 크롭 위치. 현재 초록 잎 사진은 임시 이미지입니다. `assets/cover.jpg`를 두 분의 사진으로 교체하면 기본 공유 미리보기에도 반영됩니다. `src`를 다른 파일명으로 바꾸면 `index.html`의 이미지 preload와 `og:image`도 수정하세요.
- `invitation`: 초대 문구. 빈 문자열로 문단을 나눕니다.
- `gallery`: 실제 사진을 추가하면 갤러리와 사진 확대가 자동으로 표시됩니다.
- `contacts`: 연락처를 추가하면 전화·문자 버튼이 있는 연락하기 창이 표시됩니다.
- `accounts`: 계좌를 추가하면 신랑측·신부측 계좌와 복사 기능이 표시됩니다.

```js
gallery: [
  { src: './assets/photo-01.jpg', alt: '함께 웃는 민수와 지성' },
  { src: './assets/photo-02.jpg', alt: '두 사람의 봄날' }
],
contacts: [
  { label: '신랑 손민수', phone: '실제 연락처' },
  { label: '신부 전지성', phone: '실제 연락처' }
],
accounts: [
  { side: '신랑측', holder: '손민수', bank: '은행명', number: '실제 계좌번호' }
]
```

연락처·계좌는 입력한 정보가 없으면 표시되지 않습니다. 갤러리에는 사진 준비 안내가 표시되며 로컬 설정 또는 관리자 화면에서 추가한 공개 사진이 나타납니다. 위 예시의 임시 문자열 대신 실제 값을 넣어 주세요. 공개된 정적 파일에 넣는 정보는 방문자가 열람할 수 있습니다.

이름·예식일·장소를 변경하는 경우 자바스크립트가 꺼진 환경과 검색/공유 미리보기에도 반영되도록 `index.html`의 기본 텍스트와 메타 태그도 함께 수정하세요. 일정 파일과 달력, 카운트다운은 설정 파일을 기준으로 자동 생성하며, 한국 시간을 사용합니다. 예식 종료 시간이 제공되지 않아 일정 파일에는 시작 시간만 기록합니다.

## 포함된 기능

- 모바일 우선 화면, 데스크톱 여백 구성, 키보드 접근, 동작 줄이기 설정 지원
- 한국 시간 기준 달력·카운트다운과 `.ics` 일정 저장
- 예식장 공식 약도 확대, 네이버 지도·카카오맵, 주소 복사
- 기기 기본 공유 메뉴와 링크 복사, 복사가 불가능할 때 직접 선택하는 창
- 선택형 사진 갤러리·연락처·계좌
- 하객 사진 촬영·선택·등록과 일부 실패 시 재전송
- 관리자 사진 갤러리·분류·표지·공개 여부·순서·보관함과 하객 사진 확인

참석 여부나 방명록을 공용으로 수집하는 기능은 별도 저장소가 필요하므로 포함되어 있지 않습니다. 기본 공유 메뉴에서 제공되는 앱은 기기 환경에 따라 다릅니다. 카카오 SDK를 이용한 전용 공유는 설정하지 않았습니다. 글꼴은 Google Fonts에서 불러오며 연결되지 않으면 기기의 기본 글꼴로 표시됩니다.

## 검증과 빌드

```sh
npm ci
npm run check
npm run test:browser
npm run build
```

테스트에는 개발용 도구를 사용하며, 배포되는 청첩장은 외부 자바스크립트 패키지 없이 작동합니다. 브라우저 테스트의 준비 방법과 실제 Supabase 연결 전 점검은 [사진 설정 안내](docs/photo-setup.md)를 참고하세요.

## 이미지·안내 출처

- 임시 표지: [초록 식물 사진 · Unsplash](https://unsplash.com/photos/ef046c08a56e), 이미지 URL: https://images.unsplash.com/photo-1497250681960-ef046c08a56e
- 교통 안내 및 청첩장용 약도: [노블발렌티 대치 공식 오시는 길](https://noblevalentidaechi.co.kr/Location), 2026-12-13 확인. 셔틀·버스 운행은 예식 전 공식 안내를 다시 확인하세요.
- 참고 페이지의 사진, 음원, 개인 정보, 소스 코드는 사용하지 않았습니다.
