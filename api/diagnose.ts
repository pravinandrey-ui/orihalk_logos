import { handleDiagnose, ProxyEnv } from '../server/providers';

export const config = { runtime: 'edge' };

// Статические ссылки на process.env нужны, чтобы Vercel подставил переменные в Edge-рантайме.
const env: ProxyEnv = {
  DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  PROXY_AUTH_TOKEN: process.env.PROXY_AUTH_TOKEN,
  ALLOW_SERVER_KEYS: process.env.ALLOW_SERVER_KEYS,
  ALLOW_CLIENT_KEYS: process.env.ALLOW_CLIENT_KEYS,
  ALLOW_PRIVATE_ENDPOINTS: process.env.ALLOW_PRIVATE_ENDPOINTS,
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  LLM_PROXY_URL: process.env.LLM_PROXY_URL,
  HTTPS_PROXY: process.env.HTTPS_PROXY,
  HTTP_PROXY: process.env.HTTP_PROXY,
  ALL_PROXY: process.env.ALL_PROXY,
};

export default function handler(req: Request): Promise<Response> {
  return handleDiagnose(req, env);
}
