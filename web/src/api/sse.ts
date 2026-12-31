import type {
  SseCardData,
  SseConfirmationRequiredData,
  SseContextCompactedData,
  SseDeltaData,
  SseDoneData,
  SseErrorData,
  SseMessageStartData,
  SseToolResultData,
  SseToolStartData,
} from '../types/contract';
import { getAccessToken, notifyAuthExpired, silentRefreshToken } from './auth';
import { parseApiError } from './client';

export interface SseEventHandlers {
  onMessageStart?: (data: SseMessageStartData) => void;
  onContextCompacted?: (data: SseContextCompactedData) => void;
  onReasoningDelta?: (data: SseDeltaData) => void;
  onTextDelta?: (data: SseDeltaData) => void;
  onToolStart?: (data: SseToolStartData) => void;
  onToolResult?: (data: SseToolResultData) => void;
  onConfirmationRequired?: (data: SseConfirmationRequiredData) => void;
  onCard?: (data: SseCardData) => void;
  onError?: (data: SseErrorData) => void;
  onDone?: (data: SseDoneData) => void;
}

function dispatchSseEvent(eventName: string, rawData: string, handlers: SseEventHandlers): void {
  if (!rawData) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawData);
  } catch {
    return;
  }

  switch (eventName) {
    case 'message_start':
      handlers.onMessageStart?.(parsed as SseMessageStartData);
      break;
    case 'context_compacted':
      handlers.onContextCompacted?.(parsed as SseContextCompactedData);
      break;
    case 'reasoning_delta':
      handlers.onReasoningDelta?.(parsed as SseDeltaData);
      break;
    case 'text_delta':
      handlers.onTextDelta?.(parsed as SseDeltaData);
      break;
    case 'tool_start':
      handlers.onToolStart?.(parsed as SseToolStartData);
      break;
    case 'tool_result':
      handlers.onToolResult?.(parsed as SseToolResultData);
      break;
    case 'confirmation_required':
      handlers.onConfirmationRequired?.(parsed as SseConfirmationRequiredData);
      break;
    case 'card':
      handlers.onCard?.(parsed as SseCardData);
      break;
    case 'error': {
      const errData = parsed as SseErrorData;
      if (
        errData.code === 'UNAUTHORIZED' ||
        errData.code === 'REAUTH_REQUIRED' ||
        errData.code === 'NOT_OWNER'
      ) {
        notifyAuthExpired({
          code: errData.code,
          message: errData.message,
          details: errData.details,
        });
      }
      handlers.onError?.(errData);
      break;
    }
    case 'done':
      handlers.onDone?.(parsed as SseDoneData);
      break;
    default:
      break;
  }
}

export async function streamSsePost(
  path: string,
  body: Record<string, unknown>,
  handlers: SseEventHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const openStream = async (allowRetry: boolean): Promise<Response> => {
    const headers = new Headers();
    headers.set('Content-Type', 'application/json');
    headers.set('Accept', 'text/event-stream');
    const token = getAccessToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const res = await fetch(path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      credentials: 'include',
      signal,
    });

    if (res.status === 401 && allowRetry) {
      const refreshed = await silentRefreshToken();
      if (refreshed) {
        return openStream(false);
      }
    }

    if (!res.ok) {
      const err = await parseApiError(res);
      if (
        err.status === 401 ||
        err.code === 'UNAUTHORIZED' ||
        err.code === 'REAUTH_REQUIRED' ||
        err.code === 'NOT_OWNER'
      ) {
        notifyAuthExpired({ code: err.code, message: err.message, details: err.details });
      }
      throw err;
    }

    return res;
  };

  const res = await openStream(true);
  if (!res.body) {
    throw new Error('浏览器不支持流式响应读取');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const flushBlock = (block: string) => {
    const trimmed = block.trim();
    if (!trimmed) return;
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of block.split(/\r?\n/)) {
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length > 0) {
      dispatchSseEvent(eventName, dataLines.join('\n'), handlers);
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }
      buffer += decoder.decode(value, { stream: true });

      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() ?? '';
      for (const block of parts) {
        flushBlock(block);
      }
    }
    if (buffer.trim()) {
      flushBlock(buffer);
    }
  } finally {
    reader.releaseLock();
  }
}
