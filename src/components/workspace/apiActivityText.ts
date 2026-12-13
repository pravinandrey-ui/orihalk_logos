import type { LLMProvider } from '../../types/api';
import type { ApiPhase } from '../../stores/useApiStatsStore';

/**
 * Пояснение к бейджу фазы в плашке активности (`ApiActivityOverlay`).
 *
 * Зачем отдельный модуль: раньше строка статуса читала `activeRequest.stage`,
 * который писали по месту («Ожидание ответа от LOCAL…»), и застывала на
 * последнем записанном значении — в карточке рядом с бейджем «Ожидание» стоял
 * ещё один текст про ожидание, причём от прошлого состояния. Теперь пояснение
 * считается из фазы, а правило «фаза называется на карточке один раз»
 * проверяется unit-тестом, а не глазами.
 */

interface ActivityDetailInput {
  phase: ApiPhase;
  /** Провайдер вызова: в фазе ожидания он и есть ответ на «кто считает». */
  provider: LLMProvider;
  /** Сколько символов ответа уже пришло — для фазы «Получение». */
  responseChars: number;
}

/**
 * Текст под бейджем. У всех фаз, кроме `awaiting` и `parsing`, бейджа-дубля нет:
 * слова «ожидание» и «получение» в пояснении не повторяются.
 */
export function activityDetailText({
  phase,
  provider,
  responseChars,
}: ActivityDetailInput): string {
  switch (phase) {
    case 'prepare':
      return 'промпт собирается…';
    case 'request':
      return 'запрос отправлен…';
    case 'awaiting':
      // Провайдер, а не слово «ожидание»: бейдж уже сказал «Ожидание».
      return `${provider.toUpperCase()} считает…`;
    case 'receiving':
      return `поток · ${responseChars.toLocaleString()} симв.`;
    case 'parsing':
      return 'разбор структурированного ответа…';
    case 'done':
      return 'готово';
    case 'error':
      return 'ошибка';
    case 'aborted':
      return 'отменено';
  }
}
