/**
 * Контракт модуля обновлений.
 *
 * Канал обновления — это **откуда** берётся новая версия, а не какой кнопкой её
 * ставят. Десктопной оболочки (exe) больше нет, поэтому каналов два:
 *  - `web` — service worker своей сборки (установленное приложение) поверх
 *    проверки релиза через GitHub API;
 *  - `github` — обычная страница релизов (архив веб-сборки, исходники);
 *    доступна всегда и ничего не устанавливает сама.
 *
 * Типы живут отдельно от реализации, чтобы стор, карточка и тесты не тянули
 * сеть за собой.
 */
export type UpdateChannel = 'web' | 'github';

/** Состояние проверки: ровно пять значений, из них UI различает все. */
export type UpdateStatus = 'idle' | 'checking' | 'current' | 'available' | 'error';

/** Что известно о доступной версии. */
export interface UpdateInfo {
  /** Версия без префикса `v` (`0.6.0`). */
  version: string;
  /** Заметки релиза: тело GitHub-релиза, как есть. */
  notes: string;
  /** Дата публикации в ISO или `null`, если источник её не сообщает. */
  publishedAt: string | null;
  /** Куда ведёт «Скачать с GitHub» для этой версии. */
  url: string;
  channel: UpdateChannel;
}

/** Причина, по которой проверка не удалась (код — для текста в карточке). */
export type UpdateErrorCode = 'network' | 'rate-limit' | 'failed';

/** Результат проверки: без исключений, только размеченное состояние. */
export type UpdateCheckResult =
  | { kind: 'current'; info: null }
  | { kind: 'available'; info: UpdateInfo }
  | { kind: 'error'; code: UpdateErrorCode };
