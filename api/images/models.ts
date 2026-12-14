/**
 * Список моделей генератора доступен только там, где доступен сам генератор:
 * в desktop/dev. Веб-сборка не может достать локальный FLUX, поэтому отвечаем
 * честным 501, а не пустым 404.
 */
export const config = { runtime: 'edge' };

export default function handler(): Response {
  return new Response(
    JSON.stringify({
      error:
        'Список моделей генератора доступен в настольном приложении или локальной сборке: веб-версия не видит локальный сервер изображений.',
      code: 'image-provider-local-only',
    }),
    { status: 501, headers: { 'Content-Type': 'application/json' } }
  );
}
