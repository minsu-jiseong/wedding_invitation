import { browserStorage, PhotoApi } from './photo-api.js';
import { initGuestPhotos } from './guest-photos.js';

initGuestPhotos(window.WEDDING_PHOTOS);

const cover = document.querySelector('#upload-photo');
for (const type of ['contextmenu', 'dragstart']) {
  cover.addEventListener(type, event => event.preventDefault());
}

// 위쪽 사진은 청첩장과 같은 표지(없으면 첫 갤러리 사진)를 작은 사진으로 보여 줍니다. 주소는 청첩장과 같은 기억을 씁니다.
async function showPhoto() {
  try {
    const api = new PhotoApi(window.WEDDING_PHOTOS, { urlCache: browserStorage('guest') });
    const photos = await api.publicPhotoRows();
    const photo = photos.find(item => item.is_cover) || photos[0];
    if (!photo) return;
    const image = document.querySelector('#upload-photo-image');
    const preview = document.querySelector('meta[name="cover-thumbnail"]');
    if (preview?.content === photo.id) {
      image.onerror = async () => {
        image.onerror = null;
        try {
          const [fallback] = await api.signPublicPhotos([photo]);
          if (fallback?.src) image.src = fallback.thumb || fallback.src;
        } catch { /* 사진이 없어도 전송할 수 있습니다. */ }
      };
      image.src = './assets/cover-sm.webp?v=' + photo.id;
    } else {
      const [display] = await api.displayPhotos([photo]);
      if (!display) return;
      image.src = display.thumb || display.src;
    }
    image.addEventListener('load', () => { document.querySelector('#upload-photo').hidden = false; }, { once: true });
  } catch { /* 사진이 없어도 올리기는 그대로 됩니다. */ }
}
showPhoto();
