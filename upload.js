import { browserStorage, PhotoApi } from './photo-api.js';
import { initGuestPhotos } from './guest-photos.js';

initGuestPhotos(window.WEDDING_PHOTOS);

// 위쪽 사진은 청첩장과 같은 표지(없으면 첫 갤러리 사진)를 작은 사진으로 보여 줍니다. 주소는 청첩장과 같은 기억을 씁니다.
async function showPhoto() {
  try {
    const photos = await new PhotoApi(window.WEDDING_PHOTOS, { urlCache: browserStorage('guest') }).publicPhotos();
    const photo = photos.find(item => item.is_cover) || photos[0];
    if (!photo) return;
    const image = document.querySelector('#upload-photo-image');
    image.src = photo.thumb || photo.src;
    image.addEventListener('load', () => { document.querySelector('#upload-photo').hidden = false; }, { once: true });
  } catch { /* 사진이 없어도 올리기는 그대로 됩니다. */ }
}
showPhoto();
