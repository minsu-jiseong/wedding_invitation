// 사진과 추가 정보는 이 파일에서 바꿀 수 있습니다. 경로는 ./assets/… 형식을 사용하세요.
window.WEDDING = Object.freeze({
  groom: { name: '손민수', father: '손경철', mother: '송미금', relation: '장남' },
  bride: { name: '전지성', father: '전유삼', mother: '문은정', relation: '장녀' },
  date: '2027-05-01T11:00:00+09:00',
  venue: {
    name: '노블발렌티 대치',
    address: '서울 강남구 영동대로 325',
    detail: 'S TOWER B1층',
    phone: '02-539-0400',
    officialUrl: 'https://noblevalentidaechi.co.kr/Location',
    // 카카오맵 장소 번호. 카카오맵 연결 버튼이 이 장소를 바로 엽니다.
    kakaoPlaceId: '863978973',
    mapImage: './assets/venue-map.jpg'
  },
  cover: {
    src: './assets/cover.jpg',
    alt: '햇빛을 머금은 초록 잎사귀',
    // 두 분의 세로 사진을 넣은 뒤 피사체에 맞춰 조절하세요. 예: '50% 35%'
    position: '50% 50%'
  },
  invitation: [
    '서로의 곁에서 가장 나다운 모습으로,',
    '평범한 하루도 특별하게 만들어 주는 사람을 만났습니다.',
    '',
    '싱그러운 봄, 저희 두 사람이',
    '같은 곳을 바라보며 함께 걸어가려 합니다.',
    '',
    '소중한 분들을 모시고 그 시작을 나누고 싶습니다.',
    '따뜻한 축복으로 자리를 빛내 주시면 감사하겠습니다.'
  ],
  // 실제 사진을 추가하면 갤러리가 자동으로 나타납니다.
  // { src: './assets/photo-01.jpg', alt: '함께 웃는 민수와 지성' }
  gallery: [],
  rsvp: { enabled: true, autoOpen: true, delay: 1800 },
  guestbook: { enabled: true },
  // 사용할 권한이 있는 음원을 assets/에 넣고 src를 입력하면 재생 버튼이 표시됩니다.
  music: { src: '' },
  notices: [
    { title: '예식 안내', content: '2027년 5월 1일 토요일 오전 11시, 노블발렌티 대치에서 예식을 올립니다. 함께해 주시는 모든 분께 감사드립니다.' },
    { title: '사진으로 추억 나누기', content: '하객 사진 등록에서 촬영하거나 앨범의 사진을 전해 주세요. 보내주신 사진과 메시지는 신랑·신부만 확인합니다.' }
  ],
  // 연락처를 입력한 사람만 연락하기 창에 표시됩니다.
  // { label: '신랑 손민수', phone: '010-0000-0000' }
  contacts: [],
  // 계좌를 입력하면 '마음 전하실 곳'이 표시됩니다.
  // { side: '신랑측', holder: '손민수', bank: '은행명', number: '계좌번호' }
  accounts: []
});
