import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { calendarDays, celebrationStatus, countdownTo, createCalendarEvent, formatWeddingDate, weddingParts } from '../wedding-utils.js';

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

test('일정 파일은 한국 시간 오전 11시를 UTC로 기록하고 UTF-8 줄 길이를 지킨다', () => {
  const event = createCalendarEvent(config, '2026-12-13T00:00:00Z');
  const unfolded = event.replace(/\r\n /g, '');
  assert.match(unfolded, /DTSTART:20270501T020000Z/);
  assert.match(unfolded, /SUMMARY:손민수 · 전지성 결혼식/);
  assert.match(unfolded, /LOCATION:노블발렌티 대치\\, 서울 강남구 영동대로 325 S TOWER B1층/);
  assert.ok(event.endsWith('END:VCALENDAR\r\n'));
  assert.ok(event.split('\r\n').every(line => Buffer.byteLength(line, 'utf8') <= 75));
  assert.ok(!event.includes('DTEND:'));
});

test('일정 파일 내 구두점과 개행은 안전하게 이스케이프된다', () => {
  const custom = { ...config, venue: { ...config.venue, name: '홀, A;B\\C\n주소' } };
  const unfolded = createCalendarEvent(custom).replace(/\r\n /g, '');
  assert.ok(unfolded.includes('홀\\, A\\;B\\\\C\\n주소'));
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
