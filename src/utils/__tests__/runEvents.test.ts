import { describe, it, expect } from 'vitest';
import {
  appendRunEvent,
  createRunEvent,
  formatRunDuration,
  levelForKind,
  summarizeEvents,
  RUN_EVENT_DEDUPE_MS,
  RUN_EVENT_LIMIT,
} from '../runEvents';

const BASE = 1_700_000_000_000;

/** Событие с управляемым временем: буфер сессионный, часы подменяем явно. */
function event(kind: Parameters<typeof createRunEvent>[0]['kind'], text: string, at: number) {
  return createRunEvent({ kind, text, at });
}

describe('runEvents', () => {
  it('дубль в окне не пишется дважды', () => {
    let events = appendRunEvent([], event('warning', 'Мир: нет цитаты', BASE));
    events = appendRunEvent(events, event('warning', 'Мир: нет цитаты', BASE + 1_000));

    expect(events).toHaveLength(1);
  });

  it('тот же текст вне окна — новое событие', () => {
    let events = appendRunEvent([], event('warning', 'Мир: нет цитаты', BASE));
    events = appendRunEvent(
      events,
      event('warning', 'Мир: нет цитаты', BASE + RUN_EVENT_DEDUPE_MS + 1)
    );

    expect(events).toHaveLength(2);
  });

  it('возвращает тот же массив на дубле — подписчики не перерисовываются', () => {
    const events = appendRunEvent([], event('pause', 'Идеи → глава 3', BASE));
    const same = appendRunEvent(events, event('pause', 'Идеи → глава 3', BASE + 500));

    expect(same).toBe(events);
  });

  it('кап буфера держит последние события', () => {
    let events = appendRunEvent([], event('stage', 'этап 0', BASE));
    for (let index = 1; index < RUN_EVENT_LIMIT + 5; index += 1) {
      events = appendRunEvent(events, event('stage', `этап ${index}`, BASE + index));
    }

    expect(events).toHaveLength(RUN_EVENT_LIMIT);
    expect(events[events.length - 1].text).toBe(`этап ${RUN_EVENT_LIMIT + 4}`);
  });

  it('важность выводится из вида, а не задаётся по месту', () => {
    expect(levelForKind('pause')).toBe('pause');
    expect(levelForKind('error')).toBe('error');
    expect(levelForKind('warning')).toBe('warning');
    expect(levelForKind('stage')).toBe('info');
  });

  it('сводка считает по видам и отдаёт последнее событие', () => {
    const events = [
      event('start', 'Прогон запущен', BASE),
      event('warning', 'обрыв главы', BASE + 10),
      event('pause', 'Идеи → глава 5', BASE + 20),
      event('warning', 'Мир: нет цитаты', BASE + 30),
      event('error', 'провайдер ответил 500', BASE + 40),
    ];

    const summary = summarizeEvents(events);

    expect(summary.total).toBe(5);
    expect(summary.warnings).toBe(2);
    expect(summary.pauses).toBe(1);
    expect(summary.errors).toBe(1);
    expect(summary.chapters).toBe(0);
    expect(summary.last?.text).toBe('провайдер ответил 500');
  });

  it('сводка пустого буфера не врёт про последнее событие', () => {
    expect(summarizeEvents([]).last).toBeNull();
  });

  it('длительность форматируется словами и не выдумывает данные', () => {
    expect(formatRunDuration(12_000)).toBe('12 с');
    expect(formatRunDuration(3 * 60_000)).toBe('3 мин');
    expect(formatRunDuration(65 * 60_000)).toBe('1 ч 05 мин');
    expect(formatRunDuration(120 * 60_000)).toBe('2 ч');
    // Нет измерения — нет подписи, а не «0 с».
    expect(formatRunDuration(null)).toBeNull();
    expect(formatRunDuration(undefined)).toBeNull();
    expect(formatRunDuration(-5)).toBeNull();
  });
});
