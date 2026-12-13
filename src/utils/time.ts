import { pluralize } from './pluralize';

/**
 * Человекочитаемая относительная метка времени: «только что», «5 минут назад»,
 * «вчера», «3 дня назад». Для событий старше недели откатывается к дате.
 *
 * `now` инъектируется для детерминированных тестов.
 */
export function formatRelativeTime(ts: number, now: number = Date.now()): string {
  if (!Number.isFinite(ts)) return '';
  const diff = now - ts;
  if (diff <= 0) return 'только что';

  const sec = Math.floor(diff / 1000);
  if (sec < 60) return 'только что';

  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} ${pluralize(min, ['минуту', 'минуты', 'минут'])} назад`;

  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} ${pluralize(hours, ['час', 'часа', 'часов'])} назад`;

  const days = Math.floor(hours / 24);
  if (days === 1) return 'вчера';
  if (days < 7) return `${days} ${pluralize(days, ['день', 'дня', 'дней'])} назад`;

  return new Date(ts).toLocaleDateString('ru-RU');
}

/** Полная дата и время — для `title` (hover) рядом с относительной меткой. */
export function formatAbsoluteDateTime(ts: number): string {
  if (!Number.isFinite(ts)) return '';
  return new Date(ts).toLocaleString('ru-RU');
}

/** Время суток «12:40» — тихая строка автосохранения в шапке мастера. */
export function formatClockTime(ts: number): string {
  if (!Number.isFinite(ts)) return '';
  // Интерфейс русский: 24-часовой формат не должен зависеть от локали CI/ОС.
  return new Date(ts).toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Дата релиза из ISO-строки: «27 октября 2026».
 *
 * Дата хранится в `data/appReleases.ts` как `YYYY-MM-DD` (без времени и часового
 * пояса), поэтому показываем её в локальном формате устройства, а не в UTC:
 * «дата выпуска» — календарный день, а не момент.
 */
export function formatIsoDate(iso: string): string {
  const ts = Date.parse(`${iso}T00:00:00`);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).replace(/\s*г\.$/, '');
}
