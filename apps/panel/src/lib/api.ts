/** POSTs to the panel API and throws with the API's message on failure. */
export async function post(path: string, body?: unknown): Promise<void> {
  const init: RequestInit =
    body === undefined
      ? { method: 'POST' }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };

  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new Error('Панель не відповідає.');
  }
  if (res.ok) return;

  let message = `Помилка ${res.status}`;
  try {
    // Nest errors: {message: string | string[], error, statusCode}; validation gives an array.
    const data = (await res.json()) as { message?: string | string[] };
    if (Array.isArray(data.message)) message = data.message.join(' ');
    else if (data.message) message = data.message;
  } catch {
    // Not JSON: keep the status code.
  }
  throw new Error(message);
}
