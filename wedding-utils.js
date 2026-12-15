export const TIME_ZONE = 'Asia/Seoul';

export function weddingParts(date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', hourCycle: 'h23'
  }).formatToParts(new Date(date));
  return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
}

export function formatWeddingDate(date) {
  const { year, month, day, hour, minute } = weddingParts(date);
  const weekday = new Intl.DateTimeFormat('ko-KR', { timeZone: TIME_ZONE, weekday: 'long' }).format(new Date(date));
  return `${year}년 ${month}월 ${day}일 ${weekday} ${hour < 12 ? '오전' : '오후'} ${hour % 12 || 12}시${minute ? ` ${minute}분` : ''}`;
}

export function calendarDays(year, month) {
  const firstDay = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: Math.ceil((firstDay + daysInMonth) / 7) * 7 }, (_, i) => {
    const day = i - firstDay + 1;
    return day > 0 && day <= daysInMonth ? day : null;
  });
}

export function countdownTo(date, now = Date.now()) {
  const remaining = Math.max(0, new Date(date).getTime() - now);
  const seconds = Math.floor(remaining / 1000);
  return {
    days: Math.floor(seconds / 86400),
    hours: Math.floor(seconds / 3600) % 24,
    minutes: Math.floor(seconds / 60) % 60,
    seconds: seconds % 60,
    elapsed: remaining === 0
  };
}

export function celebrationStatus(date, now = Date.now()) {
  const wedding = weddingParts(date);
  const today = weddingParts(now);
  const weddingDay = Date.UTC(wedding.year, wedding.month - 1, wedding.day);
  const currentDay = Date.UTC(today.year, today.month - 1, today.day);
  return currentDay === weddingDay ? 'today' : currentDay < weddingDay ? 'upcoming' : 'past';
}
