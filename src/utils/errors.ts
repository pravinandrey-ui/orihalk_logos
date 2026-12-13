/** Единая точка извлечения человекочитаемого сообщения из неизвестной ошибки. */
export function getErrorMessage(error: unknown, fallback = ""): string {
  if (error instanceof Error) return error.message || fallback;
  if (typeof error === "string") return error || fallback;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message || fallback;
  }
  return fallback;
}
