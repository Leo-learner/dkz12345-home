import type { ApiErrorEnvelope, ApiSuccessEnvelope } from '../types/contract';
import { getAccessToken, notifyAuthExpired, silentRefreshToken } from './auth';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  skipAuthRetry?: boolean;
  suppressAuthEvent?: boolean;
}

export async function parseApiError(res: Response): Promise<ApiError> {
  try {
    const payload = (await res.json()) as Partial<ApiErrorEnvelope>;
    if (payload && payload.ok === false && payload.error) {
      return new ApiError(
        res.status,
        payload.error.code || 'INTERNAL_ERROR',
        payload.error.message || `请求失败 (${res.status})`,
        payload.error.details,
      );
    }
  } catch {
    // Non-JSON error body
  }
  return new ApiError(res.status, 'INTERNAL_ERROR', `请求失败 (HTTP ${res.status})`);
}

function maybeNotifyAuthError(err: ApiError, suppress?: boolean): void {
  if (suppress) return;
  if (
    err.status === 401 ||
    err.code === 'UNAUTHORIZED' ||
    err.code === 'REAUTH_REQUIRED' ||
    err.code === 'NOT_OWNER'
  ) {
    notifyAuthExpired({ code: err.code, message: err.message, details: err.details });
  }
}

export async function apiRequest<T>(path: string, opts: ApiRequestOptions = {}): Promise<T> {
  const execute = async (allowRetry: boolean): Promise<T> => {
    const headers = new Headers();
    headers.set('Accept', 'application/json');

    const token = getAccessToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    let body: BodyInit | undefined;
    if (opts.body !== undefined) {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(opts.body);
    }

    const res = await fetch(path, {
      method: opts.method || 'GET',
      headers,
      body,
      credentials: 'include',
      signal: opts.signal,
    });

    if (res.status === 401 && allowRetry && !opts.skipAuthRetry) {
      const refreshed = await silentRefreshToken();
      if (refreshed) {
        return execute(false);
      }
    }

    if (!res.ok) {
      const err = await parseApiError(res);
      maybeNotifyAuthError(err, opts.suppressAuthEvent);
      throw err;
    }

    const envelope = (await res.json()) as ApiSuccessEnvelope<T> | ApiErrorEnvelope;
    if (!envelope || envelope.ok !== true) {
      const err = new ApiError(
        res.status,
        envelope && !envelope.ok ? envelope.error.code : 'INTERNAL_ERROR',
        envelope && !envelope.ok ? envelope.error.message : '服务端返回格式异常',
        envelope && !envelope.ok ? envelope.error.details : undefined,
      );
      maybeNotifyAuthError(err, opts.suppressAuthEvent);
      throw err;
    }

    return envelope.data;
  };

  return execute(true);
}

export async function uploadMultipartWithProgress<T>(
  path: string,
  formData: FormData,
  opts: {
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const runOnce = (allowRetry: boolean): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', path, true);
      xhr.withCredentials = true;

      const token = getAccessToken();
      if (token) {
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      }

      const onAbort = () => {
        xhr.abort();
      };
      if (opts.signal) {
        if (opts.signal.aborted) {
          reject(new DOMException('Upload aborted', 'AbortError'));
          return;
        }
        opts.signal.addEventListener('abort', onAbort, { once: true });
      }

      const cleanup = () => {
        opts.signal?.removeEventListener('abort', onAbort);
      };

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          opts.onProgress?.(Math.min(99, Math.round((event.loaded / event.total) * 100)));
        }
      };

      xhr.onerror = () => {
        cleanup();
        reject(new ApiError(0, 'NETWORK_ERROR', '网络连接失败，无法上传文件'));
      };

      xhr.onabort = () => {
        cleanup();
        reject(new DOMException('Upload aborted', 'AbortError'));
      };

      xhr.onload = async () => {
        cleanup();
        if (xhr.status === 401 && allowRetry) {
          const refreshed = await silentRefreshToken();
          if (refreshed) {
            try {
              const retried = await runOnce(false);
              resolve(retried);
            } catch (err) {
              reject(err);
            }
            return;
          }
        }

        let parsed: ApiSuccessEnvelope<T> | ApiErrorEnvelope | null = null;
        try {
          parsed = JSON.parse(xhr.responseText) as ApiSuccessEnvelope<T> | ApiErrorEnvelope;
        } catch {
          parsed = null;
        }

        if (xhr.status >= 200 && xhr.status < 300 && parsed && parsed.ok) {
          opts.onProgress?.(100);
          resolve(parsed.data);
          return;
        }

        const err =
          parsed && !parsed.ok && parsed.error
            ? new ApiError(xhr.status, parsed.error.code, parsed.error.message, parsed.error.details)
            : new ApiError(xhr.status, 'INTERNAL_ERROR', `上传失败 (HTTP ${xhr.status})`);
        maybeNotifyAuthError(err);
        reject(err);
      };

      xhr.send(formData);
    });

  return runOnce(true);
}
