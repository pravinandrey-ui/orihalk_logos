/**
 * Сборка upstream-запросов.
 *
 * Тело и заголовки запроса к провайдеру: чат-комплишены (OpenAI-совместимые, Anthropic, Gemini) и список моделей. Провайдерские ветки — здесь, чтобы правка одного провайдера не трогала разбор ответа.
 */

import { BRAND } from '../../src/utils/brand';
import { anthropicDefaultMaxOutput } from '../../src/utils/anthropicMaxOutput';
import type { BuildOptions, Provider, ProxyLLMRequest, UpstreamRequest } from './types';
import { normalizeEndpoint, serverIsReasoner } from './registry';
import { upstreamAnthropicMessages, upstreamAnthropicSystem, upstreamChatMessages, upstreamGeminiText } from './messages';

export function buildUpstreamRequest(
  provider: Provider,
  req: ProxyLLMRequest,
  apiKey: string,
  stream: boolean,
  options?: BuildOptions
): UpstreamRequest {
  const model = (req.model || '').trim();
  const systemPrompt = req.systemPrompt || '';
  const userPrompt = req.userPrompt || '';
  const temperature = req.temperature ?? 0.7;
  // Без явного лимита max_tokens не отправляем («без лимита»).
  const maxTokens = req.maxTokens;
  const reasoner = serverIsReasoner(provider, model || 'deepseek-chat');
  const jsonMode = !!req.jsonMode && !reasoner;
  const customBase = normalizeEndpoint(req.customEndpoint, options);

  switch (provider) {
    case 'openai':
    case 'deepseek':
    case 'openrouter': {
      const defaultUrls: Record<Provider, string> = {
        openai: 'https://api.openai.com/v1/chat/completions',
        deepseek: 'https://api.deepseek.com/v1/chat/completions',
        openrouter: 'https://openrouter.ai/api/v1/chat/completions',
        anthropic: '',
        gemini: '',
      };
      const fallbackModels: Record<Provider, string> = {
        openai: 'gpt-4o-mini',
        deepseek: 'deepseek-chat',
        openrouter: 'meta-llama/llama-3.3-70b-instruct:free',
        anthropic: '',
        gemini: '',
      };

      // `:free`-суффикс — часть идентификатора модели, а не надстройка прокси:
      // выбор варианта живёт в настройках клиента, здесь модель уходит как выбрана.
      const effectiveModel = model || fallbackModels[provider];

      const body: Record<string, unknown> = {
        model: effectiveModel,
        messages: upstreamChatMessages(req, systemPrompt, userPrompt),
        stream,
      };
      // «Без лимита» — параметр не отправляем, провайдер применит свой максимум.
      if (maxTokens != null) body.max_tokens = maxTokens;
      if (!reasoner) body.temperature = temperature;
      if (jsonMode) body.response_format = { type: 'json_object' };

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      };
      if (provider === 'openrouter') {
        headers['HTTP-Referer'] = BRAND.attribution.referer;
        headers['X-Title'] = BRAND.attribution.title;
      }

      return { url: customBase || defaultUrls[provider], headers, body: JSON.stringify(body) };
    }

    case 'anthropic': {
      const body: Record<string, unknown> = {
        model: model || 'claude-3-5-sonnet-20241022',
        system: upstreamAnthropicSystem(req, systemPrompt),
        messages: upstreamAnthropicMessages(req, userPrompt),
        // Anthropic требует max_tokens: без явного лимита берём модель-максимум.
        max_tokens: maxTokens ?? anthropicDefaultMaxOutput(model),
        stream,
      };
      if (!reasoner) body.temperature = temperature;

      return {
        url: customBase || 'https://api.anthropic.com/v1/messages',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify(body),
      };
    }

    case 'gemini': {
      const cleanModel = (model || 'gemini-1.5-flash').replace(/^models\//, '');
      const generationConfig: Record<string, unknown> = {};
      if (maxTokens != null) generationConfig.maxOutputTokens = maxTokens;
      if (!reasoner) generationConfig.temperature = temperature;
      if (jsonMode) generationConfig.responseMimeType = 'application/json';

      const body = {
        contents: [{ parts: [{ text: upstreamGeminiText(req, systemPrompt, userPrompt) }] }],
        generationConfig,
      };

      if (customBase) {
        const sep = customBase.includes('?') ? '&' : '?';
        return {
          url: `${customBase}${sep}key=${encodeURIComponent(apiKey)}`,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        };
      }

      const method = stream ? 'streamGenerateContent' : 'generateContent';
      const params = stream
        ? `?alt=sse&key=${encodeURIComponent(apiKey)}`
        : `?key=${encodeURIComponent(apiKey)}`;
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:${method}${params}`,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      };
    }
  }
}

/* ------------------------------------------------------------------ */
/* Разбор ответов                                                      */
/* ------------------------------------------------------------------ */

export function buildModelsRequest(
  provider: Provider,
  apiKey: string,
  customEndpoint: string | undefined,
  options?: BuildOptions
): { url: string; headers: Record<string, string> } {
  const base = normalizeEndpoint(customEndpoint, options);
  switch (provider) {
    case 'openrouter':
      return {
        url: base || 'https://openrouter.ai/api/v1/models',
        headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      };
    case 'openai':
      return {
        url: base || 'https://api.openai.com/v1/models',
        headers: { Authorization: `Bearer ${apiKey}` },
      };
    case 'deepseek':
      return {
        url: base || 'https://api.deepseek.com/models',
        headers: { Authorization: `Bearer ${apiKey}` },
      };
    case 'anthropic':
      return {
        url: base || 'https://api.anthropic.com/v1/models',
        headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      };
    case 'gemini': {
      const url = base
        ? `${base}${base.includes('?') ? '&' : '?'}key=${encodeURIComponent(apiKey)}`
        : `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`;
      return { url, headers: {} };
    }
  }
}

/* ------------------------------------------------------------------ */
/* HTTP-обработчики (используются Vercel-функциями и Vite middleware)   */
/* ------------------------------------------------------------------ */
