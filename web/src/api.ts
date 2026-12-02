import type {
  CompareResult,
  ExportResult,
  HistoryList,
  HistoryRangeDeleteResult,
  HistoryWindowResponse,
  ImportHistoryResult,
  LiveRangeDeleteResult,
  LiveState,
  PortInfo,
  RawWindow,
  SessionInfo,
  SessionInfoResponse,
} from './types'

const TOKEN_PARAM = 'desktop_token'
const FALLBACK_TOKEN_PARAM = 'token'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function parseError(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as { detail?: unknown }
    if (typeof payload.detail === 'string') return payload.detail
    if (Array.isArray(payload.detail)) {
      return payload.detail
        .map((item) => {
          if (item && typeof item === 'object' && 'msg' in item) return String(item.msg)
          return String(item)
        })
        .join('；')
    }
  } catch {
    // fall through
  }
  return response.statusText || `请求失败 (${response.status})`
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  })
  if (!response.ok) {
    throw new ApiError(response.status, await parseError(response))
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

export function exchangeDesktopToken(): Promise<boolean> {
  const params = new URLSearchParams(window.location.search)
  const token = params.get(TOKEN_PARAM) ?? params.get(FALLBACK_TOKEN_PARAM)
  if (!token) return Promise.resolve(false)
  return request<{ desktop: boolean }>('/api/v1/session/desktop', {
    method: 'POST',
    body: JSON.stringify({ token }),
  })
    .then((result) => {
      params.delete(TOKEN_PARAM)
      params.delete(FALLBACK_TOKEN_PARAM)
      const query = params.toString()
      const next = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
      window.history.replaceState({}, '', next)
      return result.desktop
    })
    .catch(() => false)
}

export const api = {
  session: () => request<SessionInfoResponse>('/api/v1/session'),
  health: () => request<{ ok: boolean; version: string }>('/api/health'),
  liveState: () => request<LiveState>('/api/v1/live/state'),
  liveSamples: (params: Record<string, string | number | undefined>) =>
    request<RawWindow>(`/api/v1/live/samples?${query(params)}`),
  messages: (after = 0, limit = 300) =>
    request<{ messages: import('./types').SerialMessage[]; seq: number; count: number; max: number }>(
      `/api/v1/messages?after=${after}&limit=${limit}`,
    ),
  channelStats: () =>
    request<{ channels: import('./types').ChannelStat[]; used: number; timestamp: string }>(
      '/api/v1/live/channel-stats',
    ),
  lanStatus: () => request<import('./types').LanShareStatus>('/api/v1/settings/lan'),
  setLanShare: (enabled: boolean) =>
    request<import('./types').LanShareStatus>('/api/v1/settings/lan', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),
  ports: (refresh = false) =>
    request<{ ports: PortInfo[] }>(`/api/v1/ports?refresh=${refresh ? 'true' : 'false'}`),
  connect: (port: string, baud: number, autoReconnect: boolean) =>
    request<LiveState>('/api/v1/serial/connect', {
      method: 'POST',
      body: JSON.stringify({ port, baud, autoReconnect }),
    }),
  disconnect: () => request<LiveState>('/api/v1/serial/disconnect', { method: 'POST' }),
  startDemo: () => request<LiveState>('/api/v1/demo', { method: 'POST' }),
  stopDemo: () => request<LiveState>('/api/v1/demo/stop', { method: 'POST' }),
  clearLive: () => request<LiveState>('/api/v1/live/clear', { method: 'POST' }),
  deleteLiveRange: (start: number, end: number) =>
    request<LiveRangeDeleteResult>('/api/v1/live/delete-range', {
      method: 'POST',
      body: JSON.stringify({ start, end }),
    }),
  saveLive: (name?: string) =>
    request<{ session: SessionInfo }>('/api/v1/live/save', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  exportLive: (body: { start?: number; end?: number; name?: string }) =>
    request<ExportResult>('/api/v1/live/export', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  history: () => request<HistoryList>('/api/v1/history'),
  historySession: (id: string) =>
    request<{ session: SessionInfo }>(`/api/v1/history/${encodeURIComponent(id)}`),
  historySamples: (id: string, params: Record<string, string | number | undefined> = {}) =>
    request<HistoryWindowResponse>(
      `/api/v1/history/${encodeURIComponent(id)}/samples?${query(params)}`,
    ),
  renameHistory: (id: string, name: string) =>
    request<{ session: SessionInfo }>(`/api/v1/history/${encodeURIComponent(id)}/rename`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  deleteHistory: (id: string) =>
    request<{ deleted: boolean }>(`/api/v1/history/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  deleteHistoryRange: (id: string, start: number, end: number) =>
    request<HistoryRangeDeleteResult>(
      `/api/v1/history/${encodeURIComponent(id)}/delete-range`,
      {
        method: 'POST',
        body: JSON.stringify({ start, end }),
      },
    ),
  importHistory: (text: string, name: string) =>
    request<ImportHistoryResult>(
      `/api/v1/history/import?name=${encodeURIComponent(name)}`,
      {
        method: 'POST',
        body: text,
        headers: { 'Content-Type': 'text/csv; charset=utf-8' },
      },
    ),
  exportHistory: (id: string, name?: string) =>
    request<ExportResult>(`/api/v1/history/${encodeURIComponent(id)}/export`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  compareLive: (params: Record<string, string | number | undefined>) =>
    request<CompareResult>(`/api/v1/compare/live?${query(params)}`),
  compareHistory: (id: string, params: Record<string, string | number | undefined>) =>
    request<CompareResult>(`/api/v1/compare/history/${encodeURIComponent(id)}?${query(params)}`),
}

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value))
  }
  return search.toString()
}

export function streamUrl(): string {
  const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${scheme}//${window.location.host}/api/v1/live/stream`
}
