export type ThemeMode = 'dark' | 'light'

export interface ChannelInfo {
  index: number
  name: string
}

export interface Stats {
  used: number
  capacity: number
  channels: number
  total: number
  dropped: number
  parse_errors: number
  overflow_channels: number
  first_index: number
  next_index: number
  revision: number
  epoch: number
}

export interface Limits {
  maxSamples: number
  maxChannels: number
  maxHistorySessions: number
  maxExportRows: number
  maxApiSamples: number
  snapshotSamples: number
  defaultViewSamples: number
  baudRates: number[]
}

export interface LiveState {
  appVersion: string
  status: 'disconnected' | 'connecting' | 'connected' | 'waiting' | 'demo'
  detail: string
  port: string
  baud: number
  autoReconnect: boolean
  connected: boolean
  demo: boolean
  stats: Stats
  channels: ChannelInfo[]
  channelNames: string[]
  lastValues: Array<number | null>
  revision: number
  dataRevision: number
  stateRevision: number
  historyRevision: number
  messageSeq: number
  messageCount: number
  messageMax: number
  serverTime: string
  limits: Limits
}

export interface SerialMessage {
  id: number
  text: string
  time: string
}

export interface LanShareStatus {
  enabled: boolean
  running: boolean
  port: number
  url: string | null
  host: string
  readOnly: boolean
  error: string | null
}

export interface ChannelStat {
  index: number
  name: string
  current: number | null
  min: number | null
  max: number | null
  mean: number | null
  count: number
}

export interface RawSeries {
  name: string
  values: Array<number | null>
}

export interface RawWindow {
  x: number[]
  series: RawSeries[]
  start: number
  end: number
  firstIndex: number
  nextIndex: number
  revision: number
  channels: ChannelInfo[]
}

export interface WindowSeries {
  name: string
  values: Float32Array
}

export interface ChartData {
  x: number[]
  series: WindowSeries[]
}

export interface Viewport {
  start: number
  end: number
}

export interface RangeSelection {
  start: number | null
  end: number | null
}

export type Baseline = 'A' | 'B' | 'SYM'
export type ErrorMode = 'value' | 'percent'

export interface CompareResult {
  samples: number
  validSamples: number
  skippedZero: number
  aLabel: string
  bLabel: string
  currentA: number | null
  currentB: number | null
  currentDiff: number | null
  currentRate: number | null
  meanAbsRate: number | null
  maxAbsRate: number | null
  meanAbsDiff: number | null
  maxAbsDiff: number | null
  rate: Array<number | null>
  x?: number[]
}

export interface SessionInfo {
  id: string
  name: string
  createdAt: string
  samples: number
  channels: number
  channelNames: string[]
  sizeBytes: number
  sizeLabel: string
  port: string
  baud: number
}

export interface HistoryList {
  sessions: SessionInfo[]
  count: number
  max: number
  totalBytes: number
  errors: string[]
  revision: number
}

export interface SessionInfoResponse {
  app: string
  appVersion: string
  apiVersion: string
  mode: 'desktop' | 'web'
  desktop: boolean
  readOnly: boolean
  dataDir: string
  startedAt: string
  capabilities: {
    serialControl: boolean
    clear: boolean
    save: boolean
    export: boolean
    historyEdit: boolean
    historyImport: boolean
    historyView: boolean
    liveStream: boolean
    range: boolean
    rangeDelete: boolean
    compare: boolean
    historySplit: boolean
    lanShare: boolean
  }
  limits: {
    maxSamples: number
    maxHistorySessions: number
    maxExportRows: number
  }
}

export interface PortInfo {
  device: string
  label: string
  description: string
  hwid: string
}

export interface ExportResult {
  path: string
  filename: string
  rows: number
  start: number
  end: number
  downloadUrl: string
}

export interface LiveRangeDeleteResult {
  deleted: number
  state: LiveState
}

export interface HistoryRangeDeleteResult {
  deleted: number
  session: SessionInfo
  samples: number
}

export interface ImportHistoryResult {
  session: SessionInfo
  rows: number
  truncated: number
}

export interface HistoryWindowResponse extends RawWindow {
  session?: SessionInfo
}

export type ToastKind = 'info' | 'success' | 'warning' | 'danger'

export interface ToastMessage {
  id: number
  kind: ToastKind
  title: string
  detail?: string
  action?: { label: string; run: () => void }
}

export interface AppPreferences {
  theme: ThemeMode
  viewSamples: number
  showLegend: boolean
  smoothLines: boolean
}

export interface DesktopBridge {
  isDesktop: boolean
  platform: string
  minimize: () => void
  toggleMaximize: () => void
  close: () => void
  showItemInFolder: (path: string) => Promise<void>
  openExternal: (url: string) => Promise<void>
  onMaximized: (callback: (maximized: boolean) => void) => () => void
}
