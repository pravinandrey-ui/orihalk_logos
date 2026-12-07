/**
 * Потолок выходных токенов для Anthropic.
 *
 * Anthropic — единственный из поддерживаемых провайдеров, у которого параметр
 * `max_tokens` обязателен. Поэтому при режиме «без лимита» (когда пользователь
 * не задал `maxTokens`) мы отправляем модель-зависимый максимум: он достаточно
 * велик, чтобы глава не обрывалась, но остаётся безопасным потолком провайдера.
 *
 * Хелпер общий для клиента (`src/utils/llmClient.ts`) и серверного прокси
 * (`server/providers.ts`), чтобы «без лимита» трактовался одинаково.
 */

export const ANTHROPIC_DEFAULT_MAX_OUTPUT = 8192;

/** Первое совпадение выигрывает — от новых семейств к старым. */
const ANTHROPIC_MAX_OUTPUT_RULES: Array<{ match: RegExp; max: number }> = [
  // Claude 4.x
  { match: /claude-(opus|sonnet)-4/, max: 32000 },
  // Claude 3.7 Sonnet — длинные ответы
  { match: /claude-3[-.]7[-.]sonnet/, max: 64000 },
  // Claude 3.5
  { match: /claude-3[-.]5[-.](sonnet|haiku)/, max: 8192 },
  // Claude 3 (opus/sonnet/haiku)
  { match: /claude-3[-.](opus|sonnet|haiku)/, max: 4096 },
];

export function anthropicDefaultMaxOutput(model?: string): number {
  const target = (model || '').toLowerCase();
  for (const rule of ANTHROPIC_MAX_OUTPUT_RULES) {
    if (rule.match.test(target)) return rule.max;
  }
  return ANTHROPIC_DEFAULT_MAX_OUTPUT;
}
