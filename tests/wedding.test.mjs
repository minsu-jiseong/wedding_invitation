import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { calendarDays, celebrationStatus, countdownTo, formatWeddingDate, weddingParts } from '../wedding-utils.js';

const context = { window: {} };
vm.runInNewContext(await readFile(new URL('../wedding.config.js', import.meta.url), 'utf8'), context);
const config = context.window.WEDDING;

test('예식 정보와 한국 시간은 요청 내용과 일치한다', () => {
  assert.equal(config.groom.name, '손민수');
  assert.equal(config.groom.father, '손경철');
  assert.equal(config.groom.mother, '송미금');
  assert.equal(config.groom.relation, '장남');
  assert.equal(config.bride.name, '전지성');
  assert.equal(config.bride.father, '전유삼');
  assert.equal(config.bride.mother, '문은정');
  assert.equal(config.bride.relation, '장녀');
  assert.deepEqual(weddingParts(config.date), { month: 5, day: 1, year: 2027, hour: 11, minute: 0 });
  assert.equal(formatWeddingDate(config.date), '2027년 5월 1일 토요일 오전 11시');
  assert.equal(new Date(config.date).toISOString(), '2027-05-01T02:00:00.000Z');
});

test('달력에서 5월 1일은 토요일이며 31일까지 한 번씩 표시된다', () => {
  const days = calendarDays(2027, 5);
  assert.equal(days.length, 42);
  assert.deepEqual(days.slice(0, 7), [null, null, null, null, null, null, 1]);
  assert.deepEqual(days.filter(Boolean), Array.from({ length: 31 }, (_, i) => i + 1));
});

test('카운트다운은 경계 시각에 정확하며 예식 이후 음수가 되지 않는다', () => {
  const before = new Date(config.date).getTime() - (2 * 86400 + 3 * 3600 + 4 * 60 + 5) * 1000;
  assert.deepEqual(countdownTo(config.date, before), { days: 2, hours: 3, minutes: 4, seconds: 5, elapsed: false });
  assert.deepEqual(countdownTo(config.date, new Date(config.date).getTime() + 1000), { days: 0, hours: 0, minutes: 0, seconds: 0, elapsed: true });
});

test('예식 당일과 이후 안내는 브라우저 시간대에 관계없이 한국 날짜를 따른다', () => {
  assert.equal(celebrationStatus(config.date, new Date('2027-04-30T14:59:59Z').getTime()), 'upcoming');
  assert.equal(celebrationStatus(config.date, new Date('2027-04-30T15:00:00Z').getTime()), 'today');
  assert.equal(celebrationStatus(config.date, new Date('2027-05-01T14:59:59Z').getTime()), 'today');
  assert.equal(celebrationStatus(config.date, new Date('2027-05-01T15:00:00Z').getTime()), 'past');
});

test('페이지의 기본 정보와 공유 메타데이터도 실제 예식 정보를 담는다', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /2027년 5월 1일 토요일 오전 11시/);
  for (const person of [config.groom, config.bride]) {
    assert.ok(html.includes(person.name));
    assert.ok(html.includes(person.father));
    assert.ok(html.includes(person.mother));
  }
  assert.match(html, /https:\/\/minsu-jiseong.github.io\/wedding_invitation\/assets\/cover.jpg/);
  assert.ok(!html.includes('user-scalable=no'));
  assert.ok(!html.includes('maximum-scale=1'));
});

test('footer keeps only the copy-link button', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="copy-link"[^>]*>.*청첩장 주소 복사하기/);
  assert.doesNotMatch(html, /id="share-button"/);
});

test('notices are parking first, then meal', () => {
  assert.deepEqual([...config.notices].map(notice => notice.title), ['주차', '식사']);
  assert.match(config.notices[0].content, /2시간/);
  assert.doesNotMatch(config.notices[1].content, /\d+시/);
});

test('청첩장의 사진 업로드 버튼은 별도 업로드 페이지를 연다', async () => {
  const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const upload = await readFile(new URL('../upload.html', import.meta.url), 'utf8');
  assert.match(index, /href="\.\/upload\.html"/);
  assert.doesNotMatch(index, /id="guest-photo-form"/);
  for (const id of ['guest-photo-form', 'guest-photo-files', 'guest-photo-camera', 'guest-photo-browse', 'guest-photo-take', 'guest-consent']) assert.match(upload, new RegExp(`id="${id}"`));
  assert.match(upload, /noindex/);
  assert.doesNotMatch(upload, /salondeletter/i);
});
