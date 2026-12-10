/** Calls the panel API; throws with the API's message on failure. */
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit =
    body === undefined
      ? { method }
      : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };

  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new Error('Панель не відповідає.');
  }

  if (res.ok) return (await res.json()) as T;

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

export const get = <T>(path: string) => request<T>('GET', path);
export const post = (path: string, body?: unknown) => request<unknown>('POST', path, body).then(() => undefined);
export const put = (path: string, body: unknown) => request<unknown>('PUT', path, body).then(() => undefined);
export const del = (path: string) => request<unknown>('DELETE', path).then(() => undefined);

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
