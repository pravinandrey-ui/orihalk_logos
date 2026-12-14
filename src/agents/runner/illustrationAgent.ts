/**
 * Мета-агент «Художник иллюстрации»: заказ кадра для главы или сущности.
 *
 * API-путь и внешний чат используют один user-промпт и одну схему ответа.
 * Картинку не рисует: возвращает `prompt`/`negativePrompt`/`styleNotes`, а
 * генератор вызывает `utils/imageStudio`.
 */
import type { Book } from '../../types/book';
import type { ImageSubject } from '../../utils/imageStudio';
import { IllustrationArtistSchema } from '../schemas';
import { cleanJsonString } from './call';
import { callWithFallback } from './call';
import { getEffectiveAgentConfig, resolveAgentSystemPrompt } from './config';
import { agentCallRoute, type CallRoute } from '../../utils/stageModelRouting';
import { errorMessage } from '../../utils/jsonValue';
import type { TokenHandler } from './context';

export interface IllustrationSuggestion {
  prompt: string;
  negativePrompt: string;
  styleNotes: string;
  ai: boolean;
}

export function buildIllustrationArtistUserPrompt(book: Book, subject: ImageSubject): string {
  const facts = [
    `Книга: «${book.title}»`,
    `Жанр: ${book.genre || 'не задан'}`,
    `Синопсис: ${book.synopsis || 'не задан'}`,
  ];
  if (book.styleConfig?.customToneInstructions?.trim()) {
    facts.push(`Тон: ${book.styleConfig.customToneInstructions.trim().slice(0, 240)}`);
  }
  if (book.styleConfig?.styleAvoid?.length) {
    facts.push(`Избегать в серии: ${book.styleConfig.styleAvoid.join('; ')}`);
  }
  const names = [
    ...book.entities.characters.slice(0, 8).map(item => `герой ${item.name}`),
    ...book.entities.locations.slice(0, 6).map(item => `место ${item.name}`),
    ...book.entities.items.slice(0, 6).map(item => `предмет ${item.name}`),
  ];
  return `${facts.join('\n')}

[СУБЪЕКТ]
Тип: ${subject.kind}
Имя: ${subject.name}
Кратко: ${subject.brief || 'без описания'}

[МИР]
${names.length ? names.join('; ') : 'Библия пока пуста'}

[ЗАДАЧА]
Собери заказ на иллюстрацию по правилам из системного промпта и верни JSON.`;
}

export async function runIllustrationArtist(
  book: Book,
  subject: ImageSubject,
  onToken?: TokenHandler,
  route?: CallRoute | null
): Promise<IllustrationSuggestion | null> {
  const agent = getEffectiveAgentConfig('illustrationArtist', book);
  try {
    const raw = await callWithFallback(
      resolveAgentSystemPrompt(agent, book),
      buildIllustrationArtistUserPrompt(book, subject),
      agent.temperature,
      true,
      agent.name,
      onToken,
      agent.maxTokens,
      route ?? agentCallRoute(agent.id, book),
      book.id
    );
    const parsed = IllustrationArtistSchema.parse(JSON.parse(cleanJsonString(raw)));
    const prompt = parsed.prompt.trim();
    if (!prompt) return null;
    return {
      prompt,
      negativePrompt: parsed.negativePrompt.trim(),
      styleNotes: parsed.styleNotes.trim(),
      ai: true,
    };
  } catch (error: unknown) {
    if (errorMessage(error, '').toLowerCase().includes('abort')) throw error;
    return null;
  }
}
