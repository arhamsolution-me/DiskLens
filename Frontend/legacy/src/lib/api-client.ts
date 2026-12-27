import type {
  ApiErrorDetail,
  CancelJobResponse,
  CreateJobRequest,
  CreateJobResponse,
  CreateTrashRequest,
  CreateTrashResponse,
  GetJobResultsParams,
  GetJobResultsResponse,
  HealthResponse,
  ListAgentsResponse,
  ListJobsParams,
  ListJobsResponse,
  ListTrashParams,
  ListTrashResponse,
  PairingCode,
} from '../types/api';
import { UNAUTHORIZED_EVENT } from './auth-events';
import { getAccessToken } from './supabase';

export type QueryValue = string | number | boolean | null | undefined;
export type ApiResponseType = 'json' | 'text' | 'blob';

export interface ApiRequestOptions extends Omit<RequestInit, 'body' | 'headers' | 'method'> {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  query?: Record<string, QueryValue>;
  /** Attach the Supabase access token as a Bearer header. Defaults to true. */
  auth?: boolean;
  /** How to decode a successful response. Defaults to "json". */
  responseType?: ApiResponseType;
}

export interface AgentBinaryDownload {
  blob: Blob;
  filename: string;
}

export interface ApiClientOptions {
  baseUrl?: string;
  getAccessToken?: () => Promise<string | null>;
  onUnauthorized?: (error: ApiError) => void;
  fetchImpl?: typeof fetch;
}

export interface ApiClient {
  readonly baseUrl: string;
  request<T>(path: string, options?: ApiRequestOptions): Promise<T>;
  health(): Promise<HealthResponse>;
  agents: {
    list(): Promise<ListAgentsResponse>;
    /** Fetches the protected Windows agent executable with the user's JWT. */
    downloadBinary(): Promise<AgentBinaryDownload>;
  };
  pairingCodes: {
    create(): Promise<PairingCode>;
  };
  jobs: {
    create(input: CreateJobRequest): Promise<CreateJobResponse>;
    list(params?: ListJobsParams): Promise<ListJobsResponse>;
    cancel(jobId: string): Promise<CancelJobResponse>;
  };
  results: {
    get(jobId: string, params?: GetJobResultsParams): Promise<GetJobResultsResponse>;
  };
  trash: {
    create(input: CreateTrashRequest): Promise<CreateTrashResponse>;
    list(params?: ListTrashParams): Promise<ListTrashResponse>;
  };
}

/** Error thrown for non-2xx responses, with the Backend's error envelope mapped. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ApiErrorDetail[] | undefined;

  constructor(status: number, code: string, message: string, details?: ApiErrorDetail[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

const STATUS_FALLBACK_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
  503: 'SERVICE_UNAVAILABLE',
};

function defaultBaseUrl(): string {
  return (import.meta.env.VITE_API_BASE_URL ?? '').trim();
}

async function defaultTokenReader(): Promise<string | null> {
  try {
    return await getAccessToken();
  } catch {
    return null;
  }
}

function defaultUnauthorizedHandler(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
}

function appendQuery(url: string, query?: Record<string, QueryValue>): string {
  if (!query) return url;

  const pairs: string[] = [];
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  }

  if (pairs.length === 0) return url;
  return `${url}${url.includes('?') ? '&' : '?'}${pairs.join('&')}`;
}

/**
 * Joins VITE_API_BASE_URL with an API path. An empty base means same-origin
 * requests ("/api/..."). A base ending in "/api" is accepted as well.
 */
export function buildRequestUrl(
  baseUrl: string,
  path: string,
  query?: Record<string, QueryValue>,
): string {
  if (/^https?:\/\//i.test(path)) {
    return appendQuery(path, query);
  }

  const base = baseUrl.trim().replace(/\/+$/, '');
  let target = path.startsWith('/') ? path : `/${path}`;

  if (base && base.endsWith('/api') && (target === '/api' || target.startsWith('/api/'))) {
    target = target.slice(4) || '/';
  }

  const url = base ? `${base}${target === '/' ? '' : target}` : target;
  return appendQuery(url || '/', query);
}

function isBodyInitLike(value: unknown): value is BodyInit {
  if (typeof value === 'string') return true;
  if (typeof FormData !== 'undefined' && value instanceof FormData) return true;
  if (typeof Blob !== 'undefined' && value instanceof Blob) return true;
  if (typeof URLSearchParams !== 'undefined' && value instanceof URLSearchParams) return true;
  if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) return true;
  if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(value)) return true;
  return false;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

interface ParsedErrorEnvelope {
  code: string;
  message: string;
  details?: ApiErrorDetail[];
}

function parseErrorDetails(value: unknown): ApiErrorDetail[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const details: ApiErrorDetail[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.path === 'string' && typeof record.message === 'string') {
      details.push({ path: record.path, message: record.message });
    }
  }
  return details.length > 0 ? details : undefined;
}

function parseErrorPayload(payload: unknown, status: number, statusText: string): ParsedErrorEnvelope {
  const fallbackCode = STATUS_FALLBACK_CODES[status] ?? 'REQUEST_FAILED';
  const fallbackMessage = statusText || `Request failed with status ${status}`;

  if (payload && typeof payload === 'object') {
    const envelope = payload as { message?: unknown; error?: unknown };
    const rawError = envelope.error;

    if (typeof rawError === 'string' && rawError.trim()) {
      return { code: fallbackCode, message: rawError };
    }

    if (rawError && typeof rawError === 'object') {
      const body = rawError as { code?: unknown; message?: unknown; details?: unknown };
      const code =
        typeof body.code === 'string' && body.code.trim() ? body.code : fallbackCode;
      const message =
        typeof body.message === 'string' && body.message.trim()
          ? body.message
          : fallbackMessage;
      const details = parseErrorDetails(body.details);
      return details ? { code, message, details } : { code, message };
    }

    if (typeof envelope.message === 'string' && envelope.message.trim()) {
      return { code: fallbackCode, message: envelope.message };
    }
  }

  return { code: fallbackCode, message: fallbackMessage };
}

async function readErrorEnvelope(response: Response): Promise<ParsedErrorEnvelope> {
  let raw = '';
  try {
    raw = await response.text();
  } catch {
    raw = '';
  }

  if (raw.trim()) {
    try {
      return parseErrorPayload(JSON.parse(raw), response.status, response.statusText);
    } catch {
      // Non-JSON error pages (proxy 502, Vercel HTML) fall through to status copy.
    }
  }

  return parseErrorPayload(null, response.status, response.statusText);
}

function extractFilename(contentDisposition: string | null): string {
  if (!contentDisposition) return 'disklens-agent.exe';
  const match = /filename\*?=(?:UTF-8''|")?([^";]+)"?/i.exec(contentDisposition);
  if (!match?.[1]) return 'disklens-agent.exe';

  const raw = match[1].trim();
  try {
    return decodeURIComponent(raw) || 'disklens-agent.exe';
  } catch {
    return raw || 'disklens-agent.exe';
  }
}

export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const baseUrl = (options.baseUrl ?? defaultBaseUrl()).trim();
  const tokenReader = options.getAccessToken ?? defaultTokenReader;
  const unauthorizedHandler = options.onUnauthorized ?? defaultUnauthorizedHandler;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);

  async function send(path: string, requestOptions: ApiRequestOptions = {}): Promise<Response> {
    const {
      body,
      headers: headerInit,
      query,
      auth = true,
      responseType = 'json',
      method = body === undefined ? 'GET' : 'POST',
      ...init
    } = requestOptions;

    const url = buildRequestUrl(baseUrl, path, query);
    const headers = new Headers(headerInit);
    if (!headers.has('Accept')) {
      headers.set('Accept', responseType === 'blob' ? '*/*' : 'application/json');
    }

    let requestBody: BodyInit | undefined;
    if (body !== undefined && body !== null) {
      if (isBodyInitLike(body)) {
        requestBody = body;
      } else {
        requestBody = JSON.stringify(body);
        if (!headers.has('Content-Type')) {
          headers.set('Content-Type', 'application/json');
        }
      }
    }

    if (auth) {
      const token = await tokenReader();
      if (token && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    }

    let response: Response;
    try {
      response = await fetchImpl(url, {
        ...init,
        method,
        headers,
        body: requestBody,
      });
    } catch (error) {
      if (isAbortError(error)) throw error;
      throw new ApiError(
        0,
        'NETWORK_ERROR',
        'Cannot reach the DiskLens API. Check your connection and try again.',
      );
    }

    if (!response.ok) {
      const envelope = await readErrorEnvelope(response);
      const apiError = new ApiError(
        response.status,
        envelope.code,
        envelope.message,
        envelope.details,
      );

      if (response.status === 401) {
        try {
          unauthorizedHandler(apiError);
        } catch {
          // A failing listener must never hide the original API error.
        }
      }

      throw apiError;
    }

    return response;
  }

  async function request<T>(path: string, requestOptions: ApiRequestOptions = {}): Promise<T> {
    const response = await send(path, requestOptions);
    const responseType = requestOptions.responseType ?? 'json';

    if (response.status === 204 || response.status === 205) {
      return undefined as T;
    }

    if (responseType === 'blob') {
      return (await response.blob()) as T;
    }

    if (responseType === 'text') {
      return (await response.text()) as T;
    }

    const raw = await response.text();
    if (!raw.trim()) {
      return undefined as T;
    }

    try {
      return JSON.parse(raw) as T;
    } catch {
      throw new ApiError(
        response.status,
        'INVALID_RESPONSE',
        'The server returned an unreadable response. Try again.',
      );
    }
  }

  return {
    baseUrl,

    request,
    health: () => request<HealthResponse>('/api/health', { auth: false }),

    agents: {
      list: () => request<ListAgentsResponse>('/api/agents'),
      downloadBinary: async () => {
        const response = await send('/api/agents/download', {
          responseType: 'blob',
          headers: { Accept: 'application/octet-stream, application/x-msdownload' },
        });
        return {
          blob: await response.blob(),
          filename: extractFilename(response.headers.get('Content-Disposition')),
        };
      },
    },

    pairingCodes: {
      create: () => request<PairingCode>('/api/pairing-codes', { method: 'POST' }),
    },

    jobs: {
      create: (input) =>
        request<CreateJobResponse>('/api/jobs', {
          method: 'POST',
          body: input,
        }),
      list: (params = {}) =>
        request<ListJobsResponse>('/api/jobs', {
          query: {
            page: params.page,
            limit: params.limit,
            status: params.status,
          },
        }),
      cancel: (jobId) =>
        request<CancelJobResponse>(`/api/jobs/${encodeURIComponent(jobId)}`, {
          method: 'DELETE',
        }),
    },

    results: {
      get: (jobId, params = {}) =>
        request<GetJobResultsResponse>(
          `/api/jobs/${encodeURIComponent(jobId)}/results`,
          {
            query: {
              page: params.page,
              limit: params.limit,
              duplicatesOnly: params.duplicatesOnly,
            },
          },
        ),
    },

    trash: {
      create: (input) =>
        request<CreateTrashResponse>('/api/duplicates/trash', {
          method: 'POST',
          body: input,
        }),
      list: (params = {}) =>
        request<ListTrashResponse>('/api/duplicates/trash', {
          query: {
            jobId: params.jobId,
            limit: params.limit,
          },
        }),
    },
  };
}

/** Shared client used by the app. Attaches the Supabase JWT to every call. */
export const api = createApiClient();
