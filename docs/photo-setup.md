# 사진 저장 공간 연결하기

GitHub Pages는 청첩장 화면을 제공하고, 사진·메시지·관리자 인증은 본인 소유의 Supabase 프로젝트에 저장합니다. 연결 전에는 사진 선택과 미리보기만 가능하며, 등록 완료로 표시하지 않습니다.

## 1. Supabase 프로젝트 생성

[Supabase Dashboard](https://supabase.com/dashboard)에서 프로젝트를 만듭니다. 프로젝트 이름, 데이터베이스 비밀번호, 지역은 직접 선택하세요. 비밀번호를 소스 코드에 넣을 필요는 없습니다.

이 청첩장 전용 프로젝트를 권장합니다. 기존 프로젝트에서는 `wedding_photos` 테이블과 `wedding-photos` 버킷의 다른 정책이 접근을 허용하지 않는지 확인해야 합니다. PostgreSQL의 허용 정책은 서로 OR로 결합될 수 있습니다.

## 2. 테이블과 저장 규칙 만들기

**SQL Editor → New query**에서 [supabase/setup.sql](../supabase/setup.sql)의 전체 내용을 붙여넣고 실행합니다.

- 비공개 `wedding-photos` 저장 버킷: 정규화된 JPEG를 최대 6MiB까지 허용.
- 사진 정보와 이름·메시지를 저장하는 `wedding_photos` 테이블.
- 관리자 허용 목록과 등록 기간을 관리하는 비공개 `wedding_private` 스키마.
- 방문객은 공개 갤러리만, 관리자는 하객 사진과 비공개 갤러리까지 읽는 접근 규칙.

버킷의 Public 옵션은 켜지 마세요. 공개 갤러리도 권한을 확인한 뒤 1시간짜리 서명 URL로 표시합니다. 이미 발급된 서명 URL은 사진을 비공개로 바꿔도 만료 시점까지 유효할 수 있습니다.

## 3. 로그인 없이 하객 사진 받기

**Authentication → Sign In / Providers**에서 **Anonymous Sign-Ins**를 켭니다. 대시보드 버전에 따라 Settings 아래에서 찾을 수 있습니다.

하객에게 가입·로그인 화면이 나타나지는 않습니다. 사진 전송을 누른 시점에 익명 세션을 발급합니다. 단순 청첩장 방문이나 사진 미리보기만으로는 계정을 만들지 않습니다.

기본 제한은 한 번에 10장 선택, 선택 전 파일은 장당 20MB 이하, 익명 계정당 30장 예약입니다. 완료하지 못한 예약과 보관한 사진도 한도에 포함합니다. 등록 기간은 **2026년 12월 13일 00시부터 2027년 6월 1일 00시 직전까지**, 한국 시간 기준입니다.

기간이나 한도를 바꾸려면 SQL Editor에서 실행합니다.

```sql
update wedding_private.upload_settings
set enabled = true,
    opens_at = '2026-12-13T00:00:00+09:00',
    closes_at = '2027-06-01T00:00:00+09:00',
    per_guest_limit = 30
where id = true;
```

새 등록을 닫으려면 `enabled = false`로 바꿉니다. 관리자 갤러리 등록은 기간 제한을 받지 않습니다.

익명 계정 한도는 실제 사람 한 명을 식별하지 않습니다. 브라우저 저장 공간을 초기화하면 다른 계정을 만들 수 있습니다. Supabase의 Auth Rate Limits, 사용량과 예산 알림도 확인하세요. 익명 가입의 IP 기준 제한 때문에 같은 예식장 Wi-Fi를 쓰는 경우를 고려해야 합니다. 현재 앱에는 CAPTCHA 토큰 입력이 연결되어 있지 않으므로 Supabase에서 CAPTCHA를 켜면 그 연결도 구현해야 등록할 수 있습니다. 모바일 데이터와 예식장 네트워크를 가정해 실제 전송을 확인하세요.

## 4. 관리자 계정 만들기

**Authentication → Users → Add user**에서 관리자 이메일과 비밀번호로 사용자를 만듭니다. 직접 만든 계정은 이메일 인증 여부도 확인하세요.

[supabase/add-admin.sql](../supabase/add-admin.sql)의 `YOUR_ADMIN_EMAIL@example.com`을 그 이메일로 바꾸고 SQL Editor에서 실행합니다. 결과에 관리자 이메일이 나타나야 합니다. 두 분이 각자 관리하려면 두 계정을 만든 뒤 각각 등록하세요.

회원 가입만으로는 관리자 권한을 얻을 수 없습니다. 공개 페이지에는 관리자 가입 버튼이 없고, 허용 목록은 서버에서 확인합니다. 관리자 로그인은 탭의 세션 저장소에 유지되며 하객 익명 세션과 분리됩니다.

## 5. 공개용 프로젝트 정보 입력

프로젝트의 **Connect** 또는 **Settings → API Keys**에서 Project URL과 **publishable** 키를 확인합니다. [photo.config.js](../photo.config.js)를 다음처럼 수정합니다.

```js
window.WEDDING_PHOTOS = Object.freeze({
  url: 'https://YOUR_PROJECT.supabase.co',
  publishableKey: 'sb_publishable_YOUR_PUBLIC_KEY',
  bucket: 'wedding-photos'
});
```

기존 `anon` 공개 키도 지원합니다. `service_role`, `sb_secret_` 키, 데이터베이스 비밀번호, 관리자 비밀번호는 넣지 마세요. 사이트는 공개용 키 외의 키를 사용하지 않도록 검사합니다. 버킷 이름은 SQL과 연결되므로 그대로 두세요.

변경한 설정을 커밋하고 GitHub Pages에 배포하면 연결됩니다. 하객 사진 자체나 관리자 비밀번호는 GitHub 저장소에 올라가지 않습니다.

## 6. 사진 관리

- 로컬: http://localhost:4173/admin.html
- GitHub Pages: https://minsu-jiseong.github.io/wedding_invitation/admin.html

**청첩장 갤러리**에서 표지 사진을 바꾸고, 사진 여러 장 추가, 분류·설명 수정, 공개·비공개, 순서를 관리합니다. **하객이 전한 사진**에서 전송자 이름·메시지·사진을 확인하고 확대하거나 개별 저장할 수 있습니다.

갤러리 사진은 처음에 비공개입니다. **청첩장에 공개**를 눌러야 방문객에게 나타납니다. 표지 사진은 맨 위 **청첩장 표지 사진**에서 **새 표지 사진 고르기**로 올리며, 올리는 즉시 표지로 바뀌고 갤러리에는 나오지 않습니다. **기본 사진으로 되돌리기**를 누르면 `assets/cover.jpg`로 돌아가고, 쓰던 사진은 보관함으로 옮겨집니다. 하객 사진을 공개하는 기능은 제공하지 않습니다.

**보관함**으로 옮기면 방문객에게 표시되지 않으며 복원할 수 있습니다. 복원해도 자동으로 공개되지 않습니다.

관리자에서 선택한 표지는 청첩장 본문에 적용됩니다. 카카오톡 등 링크 미리보기는 정적 메타데이터를 읽으므로 `assets/cover.jpg`도 바꿔 다시 배포해야 미리보기 사진에 반영됩니다.

## 사진 처리와 보관

사진은 브라우저에서 긴 변 최대 2,400px의 JPEG로 변환합니다. 위치 정보 등 원본 메타데이터가 제거되며 무손실 원본 보관 기능은 아닙니다. HEIC는 JPG로 변환해 선택하세요. 촬영 버튼과 앨범 선택 동작은 기기·브라우저에 따라 다릅니다.

파일 저장과 서버의 완료 확인이 모두 끝난 뒤에만 ‘등록 완료’가 표시됩니다. 일부 실패 시 성공한 사진을 제외하고 같은 사진 번호로 재시도합니다. 선택 화면을 나가거나 새로고침하면 대기 파일은 사라지지만, 등록 완료된 사진은 서버에 남습니다.

**보관함은 영구 삭제가 아닙니다.** 저장 공간에 포함되며 관리자가 복원할 수 있습니다. 하객이 영구 삭제를 요청하거나 보관을 마치려면 필요한 사진을 먼저 내려받은 뒤 다음 순서로 처리하세요.

1. 관리자에서 사진을 보관함으로 옮깁니다.
2. Supabase **Storage → wedding-photos**에서 해당 객체를 삭제합니다.
3. **Table Editor → wedding_photos**에서 같은 사진 번호의 행을 삭제합니다.

익명 인증 사용자를 먼저 삭제하면 관련 사진 정보도 삭제되므로 사진 보관·정리 전에는 인증 사용자를 정리하지 마세요. 완료하지 않은 예약도 남을 수 있습니다. 자동 삭제나 결제 설정은 포함하지 않았습니다.

## 참석 응답과 방명록 추가

사진 설정이 완료된 기존 프로젝트에서도 SQL Editor에서 `supabase/rsvp.sql`과 `supabase/guestbook.sql`을 각각 실행해야 합니다. 두 파일은 사진·관리자·기존 응답을 지우지 않으며, 다시 실행할 수 있습니다.

참석 응답은 방문객에게 공개되지 않고 본인과 등록된 관리자만 확인합니다. 같은 브라우저의 익명 계정은 응답을 다시 제출해 수정할 수 있습니다. 다른 브라우저·기기에서는 별도 응답이 생길 수 있습니다. 기본 접수 종료는 2027년 5월 1일 오전 11시(한국 시간)입니다.

방명록에는 공개 동의를 받은 성함과 축하 글만 표시합니다. 작성자는 같은 브라우저에서 자신의 글을 수정·삭제할 수 있으며, 관리자는 비공개 보관·복원·영구 삭제할 수 있습니다. 새 글은 계정당 최대 5개, 최소 30초 간격으로 받습니다. 기본 종료는 2027년 6월 1일입니다. 삭제해도 작성 횟수 제한은 초기화되지 않습니다.

접수 기간은 비공개 `wedding_private.rsvp_settings`와 `wedding_private.guestbook_settings`에서 변경할 수 있습니다. `wedding.config.js`의 `rsvp.enabled`, `rsvp.autoOpen`, `guestbook.enabled`로 화면 표시와 참석 팝업 자동 열기를 조정합니다. 첫 방문 팝업은 한 세션에 한 번만 자동으로 열리고, 제출 이후에는 본문의 응답 수정 버튼으로 다시 열 수 있습니다.

## 검증

```sh
npm ci
npm run check
npm run test:browser
npm run build
```

`check`는 PostgreSQL 엔진(PGlite)에서 업로드 기간·한도·RLS·관리자 권한을 검증합니다. 브라우저 테스트는 테스트 API로 선택·전송·실패 재시도·로그인·공개·표지·보관을 확인합니다. Windows에서는 설치된 Chrome을 쓰고, 다른 환경에서는 `npx playwright install chromium`으로 준비하세요. PowerShell이 `npm.ps1`을 차단하면 `npm.cmd`로 실행합니다.

자동 테스트는 실제 Supabase 운영 환경 연결을 대신하지 않습니다. 본인 프로젝트에서 실제 사진 1장 전송, 관리자 확인, 공개 갤러리 확인을 마친 뒤 하객에게 공유하세요.

공식 문서: [API 키](https://supabase.com/docs/guides/getting-started/api-keys), [익명 로그인](https://supabase.com/docs/guides/auth/auth-anonymous), [Storage 접근 제어](https://supabase.com/docs/guides/storage/security/access-control).
