/**
 * Канал обращения по умолчанию — один источник правды.
 *
 * Приложение умеет работать без ключа API, поэтому «молча в API» не ходит
 * никто: новые этапы, мастер книги, адаптация промптов и служебные агенты
 * стартуют с выбранного пользователем канала (Настройки → Интерфейс).
 *
 * Уже настроенные этапы книг не перезаписываются: их режим живёт в пайплайне и
 * решается `resolveStageChannel`, а не этой настройкой.
 */
import { useSettingsStore, type DefaultStageChannel } from '../stores/useSettingsStore';

/** Дефолт канала из настроек. Чистое чтение — без побочных эффектов. */
export function resolveDefaultStageChannel(): DefaultStageChannel {
  try {
    return useSettingsStore.getState().defaultStageChannel ?? 'external';
  } catch {
    return 'external';
  }
}
