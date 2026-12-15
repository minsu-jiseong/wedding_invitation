// 하객 사진을 브라우저에서 ZIP으로 묶습니다. 사진은 이미 JPEG로 압축되어 있어 다시 압축하지 않고 그대로 담습니다(store 방식).
// 바깥 라이브러리 없이 ZIP 형식을 직접 씁니다. 한 묶음은 수백 MB 이하로 나누므로 ZIP64는 쓰지 않습니다.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes, crc = 0) {
  let c = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

const encoder = new TextEncoder();
const TIME_ZONE = 'Asia/Seoul';

// 한국 시간 기준으로 날짜 조각을 꺼냅니다.
export function seoulParts(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(date).filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return { year: +parts.year, month: +parts.month, day: +parts.day, hour: +parts.hour, minute: +parts.minute, second: +parts.second };
}

const pad = (value, size = 2) => String(value).padStart(size, '0');

export function seoulStamp(value) {
  const p = seoulParts(value);
  return p ? `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}` : '';
}

function dosDateTime(value) {
  const p = seoulParts(value) || seoulParts(Date.now());
  const year = Math.min(Math.max(p.year, 1980), 2107);
  return { time: (p.hour << 11) | (p.minute << 5) | Math.floor(p.second / 2), date: ((year - 1980) << 9) | (p.month << 5) | p.day };
}

// 파일 이름에 쓸 수 없는 글자를 지우고 너무 길면 자릅니다.
export function safeName(value, fallback = '이름없음') {
  const cleaned = String(value || '').normalize('NFC').replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  return [...(cleaned || fallback)].slice(0, 30).join('');
}

// 예: 001_2026-12-13_19-30_홍길동.jpg (올린 순서 · 한국 시간 · 올린 사람)
export function photoFileName(photo, number) {
  const p = seoulParts(photo.created_at);
  const when = p ? `${p.year}-${pad(p.month)}-${pad(p.day)}_${pad(p.hour)}-${pad(p.minute)}` : '날짜없음';
  return `${pad(number, 3)}_${when}_${safeName(photo.uploader_name)}.jpg`;
}

const csvCell = value => `"${String(value ?? '').replace(/"/g, '""')}"`;

// 엑셀에서 한글이 깨지지 않도록 맨 앞에 BOM을 붙입니다.
export function messagesCsv(entries) {
  const lines = [['파일', '올린 사람', '올린 시간(한국)', '메시지'].map(csvCell).join(',')];
  for (const entry of entries) lines.push([entry.file, entry.photo.uploader_name || '이름 없이 전한 사진', seoulStamp(entry.photo.created_at), entry.photo.message || ''].map(csvCell).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}

export class ZipWriter {
  constructor() {
    this.parts = [];
    this.central = [];
    this.offset = 0;
    this.count = 0;
    this.names = new Set();
  }

  get size() { return this.offset; }

  uniqueName(name) {
    if (!this.names.has(name)) { this.names.add(name); return name; }
    const dot = name.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    for (let n = 2; ; n++) {
      const candidate = `${stem} (${n})${ext}`;
      if (!this.names.has(candidate)) { this.names.add(candidate); return candidate; }
    }
  }

  // data는 Uint8Array입니다. 같은 내용을 담은 Blob이 있으면 함께 주세요(메모리에 두 벌 두지 않으려고 Blob을 담습니다).
  add(name, data, modified = Date.now(), blob = null) {
    const unique = this.uniqueName(name);
    const nameBytes = encoder.encode(unique);
    const crc = crc32(data);
    const size = data.length;
    if (this.offset + size > 0xfff00000) throw new RangeError('ZIP file too large');
    const { time, date } = dosDateTime(modified);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // 파일 이름이 UTF-8입니다.
    local.setUint16(8, 0, true); // 압축하지 않고 그대로 담습니다.
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    this.parts.push(new Uint8Array(local.buffer), nameBytes, blob || data);
    this.central.push({ nameBytes, crc, size, time, date, offset: this.offset });
    this.offset += 30 + nameBytes.length + size;
    this.count++;
    return unique;
  }

  addText(name, text, modified = Date.now()) {
    return this.add(name, encoder.encode(text), modified);
  }

  finish() {
    const records = [];
    let centralSize = 0;
    for (const entry of this.central) {
      const record = new DataView(new ArrayBuffer(46));
      record.setUint32(0, 0x02014b50, true);
      record.setUint16(4, 20, true);
      record.setUint16(6, 20, true);
      record.setUint16(8, 0x0800, true);
      record.setUint16(10, 0, true);
      record.setUint16(12, entry.time, true);
      record.setUint16(14, entry.date, true);
      record.setUint32(16, entry.crc, true);
      record.setUint32(20, entry.size, true);
      record.setUint32(24, entry.size, true);
      record.setUint16(28, entry.nameBytes.length, true);
      record.setUint32(42, entry.offset, true);
      records.push(new Uint8Array(record.buffer), entry.nameBytes);
      centralSize += 46 + entry.nameBytes.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, this.central.length, true);
    end.setUint16(10, this.central.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, this.offset, true);
    return new Blob([...this.parts, ...records, new Uint8Array(end.buffer)], { type: 'application/zip' });
  }
}

// 올린 순서(오래된 것부터)로 줄 세웁니다.
export function sortByUpload(photos) {
  return [...photos].sort((a, b) => (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0) || String(a.id).localeCompare(String(b.id)));
}

// 한 ZIP은 200MB 안팎에서 끊어 휴대폰 메모리가 넘치지 않게 합니다. 넘으면 다음 묶음으로 나눕니다.
export const ZIP_PART_BYTES = 200 * 1024 * 1024;

// photos를 올린 순서(오래된 것부터)로 번호를 붙여 ZIP에 담습니다.
// fetchBlob(photo): 사진 파일(Blob)을 돌려줍니다. 실패하면 한 번 더 시도하고, 그래도 안 되면 건너뛰고 목록에 '받지 못함'으로 적습니다.
//   오류에 stopAll이 true이면(로그인 만료 등) 바로 멈춥니다.
// onPart(zipBlob, partNumber, isLast): 묶음이 하나 완성될 때마다 불립니다. 기다렸다가(예: 다음 묶음 버튼) 이어 갑니다.
// onProgress(done, total)
export async function zipPhotos(photos, { fetchBlob, onPart, onProgress = () => {}, maxBytes = ZIP_PART_BYTES, now = Date.now() } = {}) {
  const ordered = sortByUpload(photos);
  let writer = new ZipWriter();
  let entries = [];
  let part = 0;
  let saved = 0;
  const failed = [];
  const flush = async isLast => {
    writer.addText('messages.csv', messagesCsv(entries), now);
    part++;
    const blob = writer.finish();
    writer = new ZipWriter();
    entries = [];
    await onPart(blob, part, isLast);
  };
  for (const [index, photo] of ordered.entries()) {
    const file = photoFileName(photo, index + 1);
    let blob = null;
    for (let attempt = 0; attempt < 2 && !blob; attempt++) {
      try { blob = await fetchBlob(photo); }
      catch (error) { if (error?.stopAll) throw error; }
    }
    if (blob) {
      if (writer.count && writer.size + blob.size > maxBytes) await flush(false);
      const name = writer.add(file, new Uint8Array(await blob.arrayBuffer()), photo.created_at, blob);
      entries.push({ file: name, photo });
      saved++;
    } else {
      failed.push(photo);
      entries.push({ file: '받지 못함', photo });
    }
    onProgress(index + 1, ordered.length);
  }
  if (!saved) return { saved, failed, parts: part };
  await flush(true);
  return { saved, failed, parts: part };
}
