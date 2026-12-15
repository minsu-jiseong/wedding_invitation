# 모바일 청첩장

예식 날짜 · 예식장

신랑 아버지 · 신랑 어머니의 장남 신랑 / 신부 아버지 · 신부 어머니의 장녀 신부

투아워게스트 [Gracias](https://toourguest.com/cards/gracias)의 사진 중심 표지와 세로로 이어지는 구성을 참고해 새로 만든 청첩장입니다. 화면은 GitHub Pages에서 작동하며, 하객 사진 등록과 관리자 갤러리는 본인 소유의 Supabase 프로젝트에 연결합니다. 기본 청첩장은 저장 공간 연결 전에도 볼 수 있습니다.

## 하객 사진 등록과 갤러리 관리

하객은 사진 촬영 또는 앨범에서 여러 장을 선택해 이름·메시지와 함께 전송할 수 있습니다. 하객 사진은 관리자만 확인합니다. `admin.html`에서 표지 사진과 두 분의 갤러리 등록·분류·설명·공개 여부·순서·보관함을 관리하고, 하객 사진을 이름·메시지 목록과 함께 ZIP으로 한꺼번에 받을 수 있습니다.

참석 의사 팝업과 공개 방명록도 제공합니다. 관리자 화면의 **참석 응답**에서 동행 인원을 포함한 통계·신랑측/신부측·이름 검색을, **방명록**에서 글 공개 여부와 삭제를 관리합니다. 기존 프로젝트에는 `supabase/rsvp.sql`과 `supabase/guestbook.sql`을 각각 한 번 실행해야 합니다. 같은 브라우저의 참석 응답 재제출은 기존 응답을 수정합니다.

스크롤 효과는 `motion.js`, 청첩장의 공통 화면은 `invitation.css`에 정의되어 있습니다. 기기의 ‘동작 줄이기’ 설정에서는 이동 효과를 생략합니다. 지도는 실제 위치 지도와 공식 약도·네이버·카카오·구글·티맵 연결을 제공합니다. 티맵 앱 연결은 설치된 휴대폰에서 동작합니다.

`wedding.config.js`의 `notices`에서 안내사항, `music.src`에서 사용할 권한이 있는 배경음악을 지정할 수 있습니다. 음원이 없으면 음악 버튼은 표시되지 않습니다. 지금 음악(`assets/music.mp3`, 약 2분 25초, 2.3MB)은 Pixabay의 'Romantic Wedding Piano'입니다. Pixabay Content License에 따라 사이트에 쓸 수 있고 출처 표기는 필요 없습니다. 앞뒤 무음만 잘라 내고 128kbps로 다시 저장했으며, 끝나면 처음부터 반복됩니다. 예전 사티 피아노 버전은 `scripts/make-music-piano.py`(Salamander Grand Piano, CC BY 3.0, 쓰면 출처 표기 필요)로 다시 만들 수 있습니다. 페이지를 열면 음악 재생을 시도하고, 브라우저가 소리 자동재생을 막으면 손님이 화면을 처음 터치하는 순간 재생됩니다. 스피커 버튼으로 끄고 켤 수 있습니다.

사진 저장은 `photo.config.js`에 지정한 Supabase 프로젝트를 사용합니다. 프로젝트의 테이블·관리자·익명 로그인을 포함한 설정은 [사진 저장 공간 연결 안내](docs/photo-setup.md)를 참고하세요. 연결하지 않은 환경에서는 사진 미리보기만 가능하며 업로드 성공을 표시하지 않습니다. 갤러리 칸에는 업로드 때 함께 만든 작은 사진(긴 변 600px)을 쓰고, 사진을 눌렀을 때만 원본을 받아 Supabase 전송량을 줄입니다. 기존 프로젝트는 `supabase/thumbnails.sql`을 한 번 실행하고 관리자 화면의 **작은 사진 만들기**를 눌러 주세요. 관리자 화면의 사진 **완전 삭제**는 `supabase/photo-delete.sql`을 한 번 실행하면 쓸 수 있습니다. 사진 순서를 원하는 자리로 한 번에 옮기는 기능은 `supabase/photo-move.sql`을 한 번 실행하면 빨라집니다(실행 전에는 한 칸씩 옮겨서 느림). 관리자 화면의 **계좌** 탭은 `supabase/accounts.sql`을 한 번 실행하면 쓸 수 있습니다. 권한을 한 번 더 조이는 `supabase/security-hardening.sql`도 한 번 실행해 주세요. 하객은 별도 페이지(`upload.html`)에서 사진을 올립니다.

## 미리 보기

Node.js 20 이상에서 실행합니다. 의존성 설치는 필요 없습니다.

```sh
npm run dev
```

http://localhost:4173 에서 확인합니다. 프로젝트 하위 경로는 http://localhost:4173/wedding_invitation/ 에서 확인할 수 있습니다.

Windows PowerShell에서 `npm.ps1` 실행이 제한되면 `npm.cmd run dev`처럼 실행하세요.

## GitHub Pages 공개

1. 변경된 파일을 `main` 브랜치에 커밋하고 GitHub에 푸시합니다.
2. 저장소의 **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 선택합니다.
3. **Actions** 탭에서 `Deploy wedding invitation to GitHub Pages` 실행을 확인합니다. 필요하면 **Run workflow**를 누릅니다.
4. 공개 주소: https://minsu-jiseong.github.io/wedding_invitation/

워크플로는 테스트 도구 설치와 날짜·사진 권한 검증, 정적 빌드 후 `dist/`만 배포합니다. 로컬 참고 자료, 테스트, SQL 설정 파일, `.git`은 배포되지 않습니다. 저장소 이름이나 계정이 바뀌면 `index.html`의 `og:url`, `og:image`, canonical 주소도 함께 수정하세요. 브랜치 이름이 `main`이 아니라면 `.github/workflows/pages.yml`의 대상 브랜치도 변경하세요.

Actions 대신 브랜치 배포를 쓰려면 **Deploy from a branch → main → /(root)**를 선택해도 됩니다.

## 내용과 사진 수정

`wedding.config.js`에 예식 정보와 선택 기능을 모아 두었습니다.

표지의 “We’re getting Married!”는 [살롱드레터 샘플](https://salondeletter.com/w/sample1_2)의 글자 윤곽과 펜 경로를 담은 `assets/cover-lettering.svg`를 사용합니다. 글씨 색은 `invitation.css`의 `.cover-lettering svg path`, 재생 시간은 같은 파일의 `lettering-write` 애니메이션에서 조정합니다. 기존 Ms Madi 버전의 `scripts/make-lettering.py`는 이 SVG에 영향을 주지 않습니다.

- `cover`: 표지 사진의 크롭 위치. 표지 사진은 관리자 페이지에서 고르며 Supabase 저장소에서 불러옵니다. 고른 사진이 없으면 표지는 아이보리 배경만 보입니다. `assets/cover.jpg`는 표지가 없을 때 카카오톡 등 링크 미리보기에만 쓰입니다.
- `invitation`: 초대 문구. 빈 문자열로 문단을 나눕니다.
- `gallery`: 실제 사진을 추가하면 갤러리와 사진 확대가 자동으로 표시됩니다.
- `contacts`: 연락처를 추가하면 전화·문자 버튼이 있는 연락하기 창이 표시됩니다.
- `accounts`: 계좌를 추가하면 신랑측·신부측 계좌와 복사 기능이 표시됩니다.

```js
gallery: [
  { src: './assets/photo-01.jpg', alt: '함께 웃는 신랑과 신부' },
  { src: './assets/photo-02.jpg', alt: '두 사람의 봄날' }
],
contacts: [
  { label: '신랑 홍길동', phone: '실제 연락처' },
  { label: '신부 김영희', phone: '실제 연락처' }
],
accounts: [
  { side: '신랑측', holder: '홍길동', bank: '은행명', number: '실제 계좌번호' }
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
- 교통 안내 및 청첩장용 약도: 예식장 공식 홈페이지의 오시는 길 안내를 참고했습니다. 셔틀·버스 운행은 예식 전 공식 안내를 다시 확인하세요.
- 참고 페이지의 사진, 음원, 개인 정보, 소스 코드는 사용하지 않았습니다.
