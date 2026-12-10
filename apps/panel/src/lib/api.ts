/**
 * A failed API call. `code` and `params` identify the API's message (packages/shared/messages),
 * so it can be shown in the viewer's language: `useI18n().error(err)`. `status` is 0 when the
 * panel did not answer at all.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly params?: Record<string, string | number>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Calls the panel API; throws an ApiError on failure. */
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit =
    body === undefined
      ? { method }
      : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };

  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError('The panel is not responding.', 0);
  }

  if (res.ok) return (await res.json()) as T;
  throw await errorFrom(res.status, () => res.json());
}

/** Builds the error for a failed response; `readBody` returns its parsed JSON body. */
export async function errorFrom(status: number, readBody: () => unknown): Promise<ApiError> {
  try {
    // {statusCode, message, code?, params?}; Nest's own errors have no code and may list messages.
    const data = (await readBody()) as {
      message?: string | string[];
      code?: string;
      params?: Record<string, string | number>;
    };
    const message = Array.isArray(data.message) ? data.message.join(' ') : (data.message ?? '');
    return new ApiError(message, status, data.code, data.params);
  } catch {
    // Not JSON: the status is all there is.
    return new ApiError('', status);
  }
}

export const get = <T>(path: string) => request<T>('GET', path);
export const post = <T = void>(path: string, body?: unknown) => request<T>('POST', path, body);
export const put = <T = void>(path: string, body: unknown) => request<T>('PUT', path, body);
export const patch = <T = void>(path: string, body: unknown) => request<T>('PATCH', path, body);
/** The answer's body is returned too, for the calls that send one back. */
export const del = <T = void>(path: string) => request<T>('DELETE', path);
