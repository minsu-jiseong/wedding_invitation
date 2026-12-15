import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { crc32, photoFileName, messagesCsv, safeName, ZipWriter, zipPhotos } from '../photo-zip.js';

// ZIP 안의 파일을 중앙 목록에서 읽어 이름과 내용을 돌려줍니다(테스트용 간단한 읽기).
function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (view.getUint32(end, true) !== 0x06054b50) end--;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = [];
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(at, true), 0x02014b50);
    const flags = view.getUint16(at + 8, true);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const offset = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    assert.equal(view.getUint32(offset, true), 0x04034b50);
    const localName = view.getUint16(offset + 26, true);
    const data = bytes.subarray(offset + 30 + localName, offset + 30 + localName + size);
    assert.equal(crc32(data), crc, `${name} CRC`);
    files.push({ name, data, flags });
    at += 46 + nameLength;
  }
  return files;
}

test('crc32는 표준 값과 같다', () => {
  const data = new TextEncoder().encode('축하해요 hello');
  assert.equal(crc32(data), zlib.crc32(data));
});

test('ZIP에 한글 이름 파일을 담고 다시 읽을 수 있다', async () => {
  const zip = new ZipWriter();
  zip.add('001_홍길동.jpg', new Uint8Array([1, 2, 3]), '2027-05-01T05:30:00Z');
  zip.add('001_홍길동.jpg', new Uint8Array([4, 5]), '2027-05-01T05:30:00Z');
  zip.addText('messages.csv', 'a,b');
  const files = readZip(new Uint8Array(await zip.finish().arrayBuffer()));
  assert.deepEqual(files.map(file => file.name), ['001_홍길동.jpg', '001_홍길동 (2).jpg', 'messages.csv']);
  assert.ok(files.every(file => file.flags & 0x0800));
  assert.deepEqual([...files[1].data], [4, 5]);
});

test('파일 이름은 순서, 한국 시간, 올린 사람으로 만든다', () => {
  assert.equal(photoFileName({ created_at: '2027-05-01T05:30:00Z', uploader_name: '김/하객:*' }, 7), '007_2027-05-01_14-30_김 하객.jpg');
  assert.equal(photoFileName({ created_at: '2027-05-01T05:30:00Z', uploader_name: '' }, 12), '012_2027-05-01_14-30_이름없음.jpg');
  assert.equal(safeName('..숨김'), '숨김');
});

test('메시지 목록은 엑셀용 CSV로 만든다', () => {
  const csv = messagesCsv([{ file: '001.jpg', photo: { uploader_name: '지인', created_at: '2027-05-01T05:30:00Z', message: '축하해요, "행복"하세요\n둘째 줄' } }]);
  assert.ok(csv.startsWith('﻿"파일","올린 사람","올린 시간(한국)","메시지"\r\n'));
  assert.ok(csv.includes('"001.jpg","지인","2027-05-01 14:30","축하해요, ""행복""하세요\n둘째 줄"'));
});

test('크기가 넘으면 여러 ZIP으로 나누고, 실패한 사진은 건너뛰고 목록에 적는다', async () => {
  const photos = [3, 1, 2, 4].map(n => ({ id: `id${n}`, created_at: `2027-05-01T0${n}:00:00Z`, uploader_name: `손님${n}`, message: `메시지${n}` }));
  const tries = {};
  const parts = [];
  const progress = [];
  const result = await zipPhotos(photos, {
    maxBytes: 400,
    now: '2027-05-01T00:00:00Z',
    async fetchBlob(photo) {
      tries[photo.id] = (tries[photo.id] || 0) + 1;
      if (photo.id === 'id3') throw new Error('network');
      if (photo.id === 'id2' && tries.id2 === 1) throw new Error('once');
      return new Blob([new Uint8Array(100).fill(Number(photo.id.slice(2)))]);
    },
    async onPart(blob, number, isLast) { parts.push({ number, isLast, files: readZip(new Uint8Array(await blob.arrayBuffer())) }); },
    onProgress(done, total) { progress.push(`${done}/${total}`); }
  });
  assert.equal(result.saved, 3);
  assert.deepEqual(result.failed.map(photo => photo.id), ['id3']);
  assert.equal(tries.id3, 2);
  assert.equal(tries.id2, 2);
  assert.deepEqual(progress, ['1/4', '2/4', '3/4', '4/4']);
  assert.deepEqual(parts.map(part => [part.number, part.isLast, part.files.map(file => file.name)]), [
    [1, false, ['001_2027-05-01_10-00_손님1.jpg', '002_2027-05-01_11-00_손님2.jpg', 'messages.csv']],
    [2, true, ['004_2027-05-01_13-00_손님4.jpg', 'messages.csv']]
  ]);
  assert.ok(new TextDecoder().decode(parts[0].files[2].data).includes('"받지 못함","손님3"'));
  const csv = new TextDecoder().decode(parts[1].files[1].data);
  assert.ok(csv.includes('"004_2027-05-01_13-00_손님4.jpg","손님4","2027-05-01 13:00","메시지4"'));
});

test('로그인이 끊기면 바로 멈춘다', async () => {
  const error = Object.assign(new Error('auth'), { stopAll: true });
  await assert.rejects(zipPhotos([{ id: 'a', created_at: '2027-05-01T00:00:00Z' }], { fetchBlob: async () => { throw error; }, onPart: async () => {} }), /auth/);
});
