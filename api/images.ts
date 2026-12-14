/**
 * Веб-сборка не может добраться до локального генератора изображений.
 *
 * Локальный FLUX и пользовательский сервер живут на машине автора, а Vercel
 * edge до них не достаёт. В desktop/dev маршрут обслуживает `server/images.ts`.
 * Здесь — честный 501 вместо «пустого» 404 и ложного «сгенерировано».
 */
export const config = { runtime: 'edge' };

export default function handler(): Response {
  return new Response(
    JSON.stringify({
      error:
        'Генерация изображений доступна в настольном приложении или локальной сборке: подключите локальный FLUX или свой OpenAI-совместимый сервер.',
      code: 'image-provider-local-only',
    }),
    { status: 501, headers: { 'Content-Type': 'application/json' } }
  );
}
