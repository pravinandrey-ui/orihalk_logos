/**
 * Разбор SSE-потока Qwen Chat.
 *
 * Qwen отвечает потоком `data: {...}` (как OpenAI Chat Completions), но
 * обёртка может отличаться: текст встречается в `choices[0].delta.content`,
 * `choices[0].message.content`, `data.content` или `content`. Разбор вынесен
 * из main-процесса, чтобы проверяться unit-тестами без Electron.
 */

export interface ParsedQwenChunk {
  text: string;
  done: boolean;
  /** Неполное последнее событие: его нужно склеить со следующим куском. */
  rest: string;
}

function contentToText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (content && typeof content === 'object' && typeof (content as { text?: unknown }).text === 'string') {
    return (content as { text: string }).text;
  }
  if (!Array.isArray(content)) return '';
  return content
    .map(part => {
      if (typeof part === 'string') return part;
      if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
        return (part as { text: string }).text;
      }
      return '';
    })
    .join('');
}

function choiceText(payload: Record<string, unknown>): string {
  const choices = payload.choices;
  if (!Array.isArray(choices) || choices.length === 0) return '';
  const choice = choices[0];
  if (!choice || typeof choice !== 'object') return '';
  const value = choice as Record<string, unknown>;
  const delta = value.delta && typeof value.delta === 'object' ? (value.delta as Record<string, unknown>) : {};
  // Qwen помечает рассуждение phase:"think" (и другие служебные фазы). В ответ
  // берём только answer / пустую фазу: иначе мысли попадут в текст главы.
  const phase = typeof delta.phase === 'string' ? delta.phase.toLowerCase() : '';
  if (phase && phase !== 'answer') return '';
  // В потоке Qwen текст приходит только в delta.content; message.content в
  // финальном чанке мог бы продублировать уже принятый ответ.
  return contentToText(delta.content);
}

/** Текст одного JSON-события Qwen; reasoning и служебные поля игнорируются. */
export function extractQwenDelta(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const root = payload as Record<string, unknown>;

  const direct = choiceText(root);
  if (direct) return direct;

  const data = root.data;
  if (data && typeof data === 'object') {
    const nested = data as Record<string, unknown>;
    const fromChoices = choiceText(nested);
    if (fromChoices) return fromChoices;
    const fromContent = contentToText(nested.content);
    if (fromContent) return fromContent;
  }

  return contentToText(root.content);
}

/**
 * Разбирает буфер SSE и возвращает готовый текст, признак `[DONE]` и хвост,
 * который ещё не завершился пустой строкой.
 */
export function parseQwenSseBuffer(buffer: string): ParsedQwenChunk {
  const events = buffer.split(/\r?\n\r?\n/);
  const rest = events.pop() ?? '';
  let text = '';
  let done = false;

  for (const event of events) {
    const data = event
      .split(/\r?\n/)
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trimStart())
      .join('\n')
      .trim();
    if (!data) continue;
    if (data === '[DONE]') {
      done = true;
      continue;
    }
    try {
      text += extractQwenDelta(JSON.parse(data));
    } catch {
      // Неполный/служебный JSON: не роняем весь поток из-за одного события.
    }
  }

  return { text, done, rest };
}
