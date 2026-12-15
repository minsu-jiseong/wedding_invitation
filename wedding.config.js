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
  rsvp: { enabled: true, autoOpen: true, delay: 1000 }, // 표지 필기체 글씨가 사라지고 이만큼(ms) 뒤에 팝업이 뜹니다
  guestbook: { enabled: true },
  // 사용할 권한이 있는 음원을 assets/에 넣고 src를 입력하면 재생 버튼이 표시됩니다.
  music: { src: './assets/music.mp3' }, // Pixabay 'Romantic Wedding Piano'(Pixabay Content License, 출처 표기 불필요), 앞뒤 무음만 다듬은 약 2분 25초 곡
  notices: [
    { title: '주차', content: '하객분들께 2시간 무료 주차가 제공됩니다.\n건물 주차장을 이용해 주세요.' },
    { title: '식사', content: '연회장에서 뷔페로 식사가 준비되어 있습니다.\n예식 30분 전부터 식사가 가능합니다.' }
  ],
  // 연락처를 입력한 사람만 연락하기 창에 표시됩니다.
  // { label: '신랑 손민수', phone: '010-0000-0000' }
  contacts: [],
  // 마음 전하실 곳: 각 줄의 bank에 은행 이름, number에 계좌번호를 넣으면 그 줄이 보입니다. 비어 있으면 보이지 않습니다.
  // 예) bank: '국민은행', number: '123-456-7890' (하이픈은 있어도 없어도 됩니다)
  accounts: [
    { side: '신랑 측', role: '신랑', holder: '손민수', bank: '', number: '' },
    { side: '신랑 측', role: '신랑 아버지', holder: '손경철', bank: '', number: '' },
    { side: '신랑 측', role: '신랑 어머니', holder: '송미금', bank: '', number: '' },
    { side: '신부 측', role: '신부', holder: '전지성', bank: '', number: '' },
    { side: '신부 측', role: '신부 아버지', holder: '전유삼', bank: '', number: '' },
    { side: '신부 측', role: '신부 어머니', holder: '문은정', bank: '', number: '' }
  ]
});
