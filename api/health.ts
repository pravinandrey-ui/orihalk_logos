import { handleHealth, ProxyEnv } from '../server/providers';

export const config = { runtime: 'edge' };

const env: ProxyEnv = {
  DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  ALLOW_CLIENT_KEYS: process.env.ALLOW_CLIENT_KEYS,
  ALLOW_PRIVATE_ENDPOINTS: process.env.ALLOW_PRIVATE_ENDPOINTS,
};

export default function handler(): Response {
  return handleHealth(env);
}
