import { localChatEndpoint, resolveLocalBase } from './localLlm';
import type { LatencyMeasurement } from './modelTimeout';

/** Собственный лимит замера: он не должен висеть дольше настройки экрана. */
const PROBE_TIMEOUT_MS = 120_000;

/** Сколько токенов просим у модели: этого хватает на замер скорости. */
const PROBE_MAX_TOKENS = 8;

export interface LocalLatencyProbeResult extends LatencyMeasurement {
  /** Короткий ответ модели — показывается в результате замера. */
  text: string;
}

/** Грубая оценка токенов ответа: кириллица плотнее латиницы. */
function estimateTokens(text: string): number {
  const cyrillic = (text.match(/[а-яё]/gi) || []).length;
  const other = Math.max(0, text.length - cyrillic);
  return Math.max(1, Math.round(cyrillic / 2.5 + other / 4));
}

interface ChatChunk {
  choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
}

/**
 * Замер скорости локальной модели: крошечный chat-запрос к тому же эндпоинту,
 * что и рабочие вызовы. Оффлайн-сервер просто вернёт ошибку — таймаут останется
 * дефолтным, настройки не запрутся.
 *
 * Время до первого кадра считается по SSE-стриму; если сервер ответил целиком
 * (или не отдал `text/event-stream`), первым кадром считается весь ответ.
 */
export async function probeLocalModel(params: {
  baseUrl?: string;
  model: string;
}): Promise<LocalLatencyProbeResult> {
  const model = params.model.trim();
  if (!model) throw new Error('Сначала выберите локальную модель');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  const started = performance.now();

  try {
    const response = await fetch(localChatEndpoint(resolveLocalBase(params)), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Ответь одним словом: готов' }],
        max_tokens: PROBE_MAX_TOKENS,
        temperature: 0,
        stream: true,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`HTTP ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`);
    }

    let firstTokenMs: number | null = null;
    let text = '';
    const contentType = response.headers.get('content-type') ?? '';

    if (response.body && contentType.includes('event-stream')) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          let chunk: ChatChunk;
          try {
            chunk = JSON.parse(payload) as ChatChunk;
          } catch {
            // Неразобранный кадр не повод ронять замер: скорость уже измеряется.
            continue;
          }
          const piece = chunk.choices?.[0]?.delta?.content ?? '';
          if (!piece) continue;
          if (firstTokenMs === null) firstTokenMs = performance.now() - started;
          text += piece;
        }
      }
    } else {
      const data = (await response.json()) as ChatChunk;
      text = data.choices?.[0]?.message?.content ?? '';
    }

    const totalMs = performance.now() - started;
    const generationMs = Math.max(totalMs - (firstTokenMs ?? totalMs / 2), 1);
    const tokens = estimateTokens(text || 'готов');
    return {
      text: text.trim(),
      firstTokenMs,
      totalMs,
      approxTokensPerSec: tokens / (generationMs / 1000),
    };
  } finally {
    clearTimeout(timer);
  }
}
