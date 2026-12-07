interface EmptyAgentOutputContext {
  /** Человекочитаемое имя агента, например «Мастер ревизии (Reviser)». */
  agentLabel: string;
  /** Провайдер, к которому ушёл запрос (например, deepseek). */
  provider?: string;
  /** Модель, на которой выполнялся запрос. */
  model?: string;
}

/**
 * Эвристика: относится ли модель к «размышляющим» (reasoning). У таких моделей
 * стриминг отдаёт reasoning_content, а content может остаться пустым — основная
 * причина «пустого редактора».
 */
export function isReasoningModel(model?: string): boolean {
  if (!model) return false;
  const m = model.toLowerCase();
  if (m.includes('reasoner')) return true;
  if (m.includes('deepseek-r1') || m.includes('-r1') || m.endsWith('r1')) return true;
  // o1 / o3 / o4 у OpenAI (с префиксом или слэшем/дефисом перед ними).
  return /(^|[/\s-])o[1-4](-|\.|\b)/.test(m) || /^(o[1-4])$/.test(m);
}

/**
 * Диагностическое сообщение для случая, когда агент вернул пустой текст:
 * называет агента, провайдера и модель, объясняет вероятную причину и даёт
 * понятный следующий шаг. Автоповторов нет — пользователь запускает сам.
 */
export function describeEmptyAgentOutput({
  agentLabel,
  provider,
  model,
}: EmptyAgentOutputContext): string {
  const providerLabel = provider ? provider.toUpperCase() : '';
  const target = providerLabel && model
    ? ` (${providerLabel} · ${model})`
    : providerLabel
    ? ` (${providerLabel})`
    : '';

  const reasoning = isReasoningModel(model);

  const cause = reasoning
    ? `Скорее всего, модель «размышления» израсходовала лимит вывода на скрытый reasoning и не оставила художественного текста в ответе.`
    : `Вероятная причина: провайдер отфильтровал ответ пустым либо был превышен лимит вывода (max tokens).`;

  const advice = reasoning
    ? `Выберите обычную чат-модель без режима рассуждений — например, deepseek-chat — и запустите агента снова.`
    : `Увеличьте максимальную длину ответа (max tokens) в настройках провайдера или повторите запуск. Автоматических повторов нет — запускайте агента вручную.`;

  return `Агент «${agentLabel}»${target} вернул пустой текст. ${cause} ${advice}`;
}
