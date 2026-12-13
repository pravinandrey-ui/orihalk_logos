import { describe, expect, it, beforeEach } from 'vitest';
import { useManualChannelStore } from '../useManualChannelStore';

/**
 * Сегмент `Пайплайн | API | Чат` — состояние сессии, а не данные книги.
 *
 * Дефолт — `pipeline` («как настроено у книги»), сброс возвращает именно его.
 * Ни `localStorage`, ни реестра ключей хранения у стора нет: в книгу и на диск
 * ручной выбор не пишется (ARCHITECTURE §6).
 */
describe('useManualChannelStore', () => {
  beforeEach(() => {
    useManualChannelStore.getState().reset();
  });

  it('по умолчанию — «Пайплайн»', () => {
    expect(useManualChannelStore.getState().channel).toBe('pipeline');
  });

  it('запоминает явный выбор и сбрасывается при смене книги', () => {
    useManualChannelStore.getState().setChannel('external');
    expect(useManualChannelStore.getState().channel).toBe('external');

    useManualChannelStore.getState().setChannel('api');
    expect(useManualChannelStore.getState().channel).toBe('api');

    // Смена книги: привычка «работаю через чат» к чужой книге не едет.
    useManualChannelStore.getState().reset();
    expect(useManualChannelStore.getState().channel).toBe('pipeline');
  });
});
