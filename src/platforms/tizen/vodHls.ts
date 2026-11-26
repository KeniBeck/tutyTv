import { stopAvPlay } from "./avPlay";

interface PortalRequest {
  url: string;
  headers: Record<string, string>;
}

interface VodSession {
  mediaCode: string;
  license: string;
  container: string;
  expired: number;
  idxgRequest(): PortalRequest;
  mediaRequest(range: string): PortalRequest;
}

interface VodPlayback {
  session: VodSession;
  mediaCode: string;
  license: string;
  container: string;
  duration?: number;
  title?: string;
  audio?: string;
  subtitles?: unknown[];
  selectedTrack?: unknown;
  availableTracks?: unknown[];
}

interface VodSegment {
  start: number;
  end: number;
  length: number;
  duration: number;
}

interface PortalBridge {
  request(
    method: string,
    params: Record<string, unknown>,
    done: (error: string | null, response: unknown) => void
  ): boolean | void;
}

interface HlsAudioTrack {
  name?: string;
  lang?: string;
  language?: string;
  label?: string;
}

interface HlsLoaderStats {
  aborted: boolean;
  loaded: number;
  total: number;
  retry: number;
  chunkCount: number;
  bwEstimate: number;
  loading: { start: number; first: number; end: number };
  parsing: { start: number; end: number };
  buffering: { start: number; first: number; end: number };
}

interface HlsLoaderContext {
  url: string;
  type?: string;
}

interface HlsLoaderCallbacks {
  onSuccess(
    response: { url: string; data: string | ArrayBuffer; code: number },
    stats: HlsLoaderStats,
    context: HlsLoaderContext,
    networkDetails: null
  ): void;
  onError(
    error: { code: number; text: string },
    context: HlsLoaderContext,
    networkDetails: null,
    stats: HlsLoaderStats
  ): void;
}

interface HlsLoader {
  destroy(): void;
  abort(): void;
  load(context: HlsLoaderContext, config: unknown, callbacks: HlsLoaderCallbacks): void;
}

interface HlsInstance {
  audioTracks: HlsAudioTrack[];
  audioTrack: number;
  on(event: string, callback: (...args: unknown[]) => void): void;
  attachMedia(media: HTMLMediaElement): void;
  loadSource(url: string): void;
  startLoad(): void;
  recoverMediaError(): void;
  destroy(): void;
}

interface HlsOptions {
  loader?: new (config: unknown) => HlsLoader;
  enableWorker?: boolean;
  startPosition?: number;
  backBufferLength?: number;
  maxBufferLength?: number;
  maxMaxBufferLength?: number;
  lowLatencyMode?: boolean;
  autoStartLoad?: boolean;
}

interface HlsConstructor {
  isSupported(): boolean;
  new (options: HlsOptions): HlsInstance;
  Events: Record<string, string>;
  ErrorTypes: Record<string, string>;
}

interface CactusVodRequest {
  url: string;
  headers: Record<string, string>;
}

interface CactusVodSession {
  mediaRequest(range: string): CactusVodRequest;
}

interface CactusVodSegment {
  start: number;
  end: number;
  duration: number;
}

interface CactusVodPlayer {
  segments: CactusVodSegment[];
  session: CactusVodSession;
  subtitles?: unknown[];
}

interface CactusVodStartInfo {
  title?: string;
  resume?: number;
  audioLanguage?: string;
  audioIndex?: number;
}

interface CactusAudioAdapter {
  tracks: HlsAudioTrack[];
  selected: number;
  select(index: number): Promise<boolean> | boolean;
}

interface CactusVideoElement extends HTMLMediaElement {
  _cactusAudio?: CactusAudioAdapter;
}

interface CactusHevc {
  start(
    player: CactusVodPlayer,
    info: CactusVodStartInfo,
    legacyStart: () => void
  ): Promise<boolean> | boolean;
  stop(): void;
  isActive(): boolean;
}

interface VodWindow {
  Hls?: HlsConstructor;
  CactusFmp4?: unknown;
  CactusHEVC?: CactusHevc;
  CactusLastPlayError?: string;
  TutyPortalBridge?: PortalBridge;
  webapis?: unknown;
}

interface VodRuntime {
  video: HTMLMediaElement;
  hls: HlsInstance | null;
  playback: VodPlayback;
  segments: VodSegment[];
  playlist: string;
  session: VodSession;
  renewing: Promise<VodSession> | null;
  active: boolean;
  engine: "hls" | "hevc";
  audioLanguage: string;
  onPlaying: () => void;
  onVideoError: () => void;
}

export interface StartVodHlsOptions {
  video: HTMLMediaElement;
  contentId: string;
  seriesContentId?: string;
  trackIndex?: number;
  resume?: number;
  audioLanguage?: string;
  onReady?(): void;
  onError?(message: string): void;
  onFallback?(message: string): void;
}

const PLAYLIST_ORIGIN = "https://tuty-vod.local";
const FOUR_MB = 4 * 1024 * 1024;
const VOD_ENGINE_ENABLED = true;
let runtime: VodRuntime | null = null;
let generation = 0;

function getWindow(): VodWindow | null {
  return typeof window === "undefined" ? null : window as unknown as VodWindow;
}

function getPortal(): PortalBridge | null {
  const target = getWindow();
  const bridge = target && target.TutyPortalBridge;
  return bridge && typeof bridge.request === "function" ? bridge : null;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message || String(error);
  }
  return String(error || "Error de VOD");
}

function performanceNow(): number {
  const target = getWindow();
  if (target && typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

function portalRequest<T>(method: string, params: Record<string, unknown>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const portal = getPortal();
    if (!portal) {
      reject(new Error("Portal Tizen no disponible"));
      return;
    }
    let finished = false;
    const accepted = portal.request(method, params, (error, response) => {
      if (finished) {
        return;
      }
      finished = true;
      if (error) {
        reject(new Error(error));
      } else {
        resolve(response as T);
      }
    });
    if (accepted === false && !finished) {
      finished = true;
      reject(new Error(`El portal rechazó ${method}`));
    }
  });
}

function isTizen(): boolean {
  const target = getWindow();
  if (!target) {
    return false;
  }
  return /Tizen|SMART-TV/i.test(typeof navigator === "undefined" ? "" : navigator.userAgent)
    || Boolean(target.webapis);
}

export function isVodHlsAvailable(): boolean {
  const target = getWindow();
  if (!VOD_ENGINE_ENABLED || !target || !getPortal()) {
    return false;
  }
  const hasHevc = Boolean(target.CactusHEVC && target.CactusFmp4 && typeof target.CactusHEVC.start === "function");
  const hasHls = Boolean(
    target.Hls
    && typeof target.Hls.isSupported === "function"
    && target.Hls.isSupported()
  );
  return isTizen() && (hasHevc || hasHls);
}

function readU64(view: DataView, position: number): number {
  return view.getUint32(position, false) * 4294967296 + view.getUint32(position + 4, false);
}

function parseIdxg(buffer: ArrayBuffer): VodSegment[] {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const header = String.fromCharCode(
    bytes[4] || 0,
    bytes[5] || 0,
    bytes[6] || 0,
    bytes[7] || 0
  );
  if (bytes.length < 32 || header !== "idxg") {
    throw new Error("El índice IDXG no tiene un encabezado válido.");
  }
  const base = 13 + (bytes[12] || 0);
  if (base >= bytes.length - 12) {
    throw new Error("Índice IDXG incompleto.");
  }
  const headerTotal = readU64(view, base);
  const total = Number.isSafeInteger(headerTotal) && headerTotal > 0 ? headerTotal : 0;

  function point(position: number): { off: number; ts: number } {
    return { off: readU64(view, position), ts: view.getUint32(position + 8, false) };
  }

  function scan(position: number, max: number): number {
    let lastOff = -1;
    let lastTs = -1;
    let count = 0;
    for (let offset = position; offset + 12 <= bytes.length && count < max; offset += 12) {
      const entry = point(offset);
      if (
        !Number.isSafeInteger(entry.off)
        || entry.off < lastOff
        || entry.ts < lastTs
        || (total > 0 && entry.off > total + 8388608)
      ) {
        break;
      }
      lastOff = entry.off;
      lastTs = entry.ts;
      count += 1;
    }
    return count;
  }

  let best = -1;
  let longest = 0;
  for (let offset = base; offset < base + 256 && offset + 12 <= bytes.length; offset += 1) {
    const count = scan(offset, 32);
    if (count > longest) {
      longest = count;
      best = offset;
    }
  }
  if (best < 0 || longest < 2) {
    throw new Error("No se pudo leer la tabla de segmentos IDXG.");
  }
  const count = scan(best, Math.min(100000, Math.floor((bytes.length - best) / 12)));
  const entries: Array<{ off: number; ts: number }> = [];
  for (let index = 0; index < count; index += 1) {
    entries.push(point(best + index * 12));
  }

  const chunks: VodSegment[] = [];
  let previousMs = 0;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (!entry) {
      continue;
    }
    const next = entries[index + 1];
    let end = next ? next.off : total;
    const duration = Math.max(0.05, (entry.ts - previousMs) / 1000);
    previousMs = entry.ts;
    if (!end || end <= entry.off) {
      const previous = entries[index - 1];
      const span = previous ? (entry.off - previous.off) * 2 : FOUR_MB;
      end = entry.off + Math.max(FOUR_MB, span);
    }
    if (end > entry.off) {
      chunks.push({ start: entry.off, end: end - 1, length: end - entry.off, duration });
    }
  }

  const grouped: VodSegment[] = [];
  let pending: VodSegment | null = null;
  for (const chunk of chunks) {
    if (!pending) {
      pending = { start: chunk.start, end: chunk.end, length: chunk.length, duration: 0 };
    }
    pending.end = chunk.end;
    pending.length = pending.end - pending.start;
    pending.duration += chunk.duration;
    if (pending.duration >= 6) {
      grouped.push(pending);
      pending = null;
    }
  }
  if (pending) {
    if (grouped.length && pending.duration < 3) {
      const last = grouped[grouped.length - 1];
      if (last) {
        last.end = pending.end;
        last.length = last.end - last.start;
        last.duration += pending.duration;
      }
    } else {
      grouped.push(pending);
    }
  }
  if (!grouped.length) {
    throw new Error("El índice IDXG no contiene segmentos.");
  }
  return grouped;
}

function buildPlaylist(segments: VodSegment[]): string {
  const maxDuration = Math.max(1, ...segments.map((segment) => Math.ceil(segment.duration)));
  const lines = [
    "#EXTM3U",
    "#EXT-X-VERSION:3",
    `#EXT-X-TARGETDURATION:${maxDuration}`,
    "#EXT-X-MEDIA-SEQUENCE:0",
    "#EXT-X-PLAYLIST-TYPE:VOD"
  ];
  segments.forEach((segment, index) => {
    lines.push(`#EXTINF:${segment.duration.toFixed(3)},`);
    lines.push(`${PLAYLIST_ORIGIN}/segment/${index}.ts`);
  });
  lines.push("#EXT-X-ENDLIST");
  return `${lines.join("\n")}\n`;
}

function createStats(): HlsLoaderStats {
  const now = performanceNow();
  return {
    aborted: false,
    loaded: 0,
    total: 0,
    retry: 0,
    chunkCount: 0,
    bwEstimate: 0,
    loading: { start: now, first: 0, end: 0 },
    parsing: { start: now, end: 0 },
    buffering: { start: now, first: 0, end: 0 }
  };
}

function renewSession(current: VodRuntime): Promise<VodSession> {
  if (current.renewing) {
    return current.renewing;
  }
  current.renewing = portalRequest<VodSession>("vodRenewSession", { session: current.session })
    .then((session) => {
      current.session = session;
      current.renewing = null;
      return session;
    })
    .catch((error) => {
      current.renewing = null;
      throw error;
    });
  return current.renewing;
}

async function fetchSegment(current: VodRuntime, segment: VodSegment, attempt: number): Promise<ArrayBuffer> {
  if (current.session.expired > 0 && Date.now() / 1000 >= current.session.expired - 150) {
    renewSession(current).catch(() => undefined);
  }
  const request = current.session.mediaRequest(`bytes=${segment.start}-${segment.end}`);
  let response: Response;
  try {
    response = await fetch(request.url, {
      headers: request.headers,
      redirect: "follow",
      cache: "no-store"
    });
  } catch (error) {
    if (attempt < 3) {
      await renewSession(current).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 250));
      return fetchSegment(current, segment, attempt + 1);
    }
    throw error instanceof TypeError ? new Error("El CDN impide consultar fragmentos desde Tizen.") : error;
  }
  if ((response.status === 401 || response.status === 403) && attempt < 3) {
    await renewSession(current);
    return fetchSegment(current, segment, attempt + 1);
  }
  if (response.status !== 206) {
    throw new Error(`CDN HTTP ${response.status}; se requiere Range HTTP 206.`);
  }
  return response.arrayBuffer();
}

class VodLoader implements HlsLoader {
  private readonly config: unknown;
  private aborted = false;
  private controller: AbortController | null = null;
  private stats = createStats();

  constructor(config: unknown) {
    this.config = config;
  }

  destroy(): void {
    this.abort();
  }

  abort(): void {
    this.aborted = true;
    this.stats.aborted = true;
    if (this.controller) {
      this.controller.abort();
    }
  }

  load(context: HlsLoaderContext, config: unknown, callbacks: HlsLoaderCallbacks): void {
    void this.config;
    void config;
    const current = runtime;
    this.stats = createStats();
    this.aborted = false;
    const isManifest = context.type === "manifest"
      || context.type === "level"
      || context.url.indexOf(`${PLAYLIST_ORIGIN}/playlist.m3u8`) === 0;
    if (isManifest) {
      if (!current || this.aborted) {
        callbacks.onError({ code: 0, text: "Reproductor VOD no disponible" }, context, null, this.stats);
        return;
      }
      const data = current.playlist;
      const end = performanceNow();
      this.stats.loading.first = end;
      this.stats.loading.end = end;
      this.stats.loaded = data.length;
      this.stats.total = data.length;
      this.stats.chunkCount = 1;
      callbacks.onSuccess({ url: context.url, data, code: 200 }, this.stats, context, null);
      return;
    }

    const match = /\/segment\/(\d+)\.ts/.exec(context.url);
    const number = match && match[1] ? Number(match[1]) : -1;
    const segment = current && number >= 0 ? current.segments[number] : undefined;
    if (!current || !segment) {
      callbacks.onError({ code: 0, text: "Fragmento de video desconocido" }, context, null, this.stats);
      return;
    }
    if (typeof AbortController !== "undefined") {
      this.controller = new AbortController();
    }
    fetchSegment(current, segment, 0)
      .then((data) => {
        if (this.aborted) {
          return;
        }
        const end = performanceNow();
        this.stats.loading.first = end;
        this.stats.loading.end = end;
        this.stats.loaded = data.byteLength;
        this.stats.total = data.byteLength;
        this.stats.chunkCount = 1;
        callbacks.onSuccess({ url: context.url, data, code: 206 }, this.stats, context, null);
      })
      .catch((error: unknown) => {
        if (!this.aborted) {
          callbacks.onError({ code: 0, text: errorMessage(error) }, context, null, this.stats);
        }
      });
  }
}

function preferredAudioIndex(tracks: HlsAudioTrack[], language: string): number {
  const desired = String(language || "")
    .split(/[,/]/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (!desired.length) {
    return -1;
  }
  for (const preference of desired) {
    for (let index = 0; index < tracks.length; index += 1) {
      const track = tracks[index];
      if (!track) {
        continue;
      }
      const label = `${track.lang || ""} ${track.language || ""} ${track.name || ""} ${track.label || ""}`.toLowerCase();
      const base = preference.slice(0, 2);
      if (label.indexOf(preference) === 0 || label.indexOf(preference) !== -1 || (base && label.indexOf(base) === 0)) {
        return index;
      }
    }
  }
  return -1;
}

function beginHevcPlayback(
  engine: CactusHevc,
  playback: VodPlayback,
  segments: VodSegment[],
  options: StartVodHlsOptions
): boolean {
  const current: VodRuntime = {
    video: options.video,
    hls: null,
    playback,
    segments,
    playlist: "",
    session: playback.session,
    renewing: null,
    active: true,
    engine: "hevc",
    audioLanguage: String(options.audioLanguage || ""),
    onPlaying: () => options.onReady?.(),
    onVideoError: () => undefined
  };
  runtime = current;
  let fallbackCalled = false;
  const fallback = (): void => {
    if (fallbackCalled) {
      return;
    }
    fallbackCalled = true;
    beginHlsPlayback(playback, segments, options);
  };
  const player: CactusVodPlayer = {
    segments: segments.map((segment) => ({
      start: segment.start,
      end: Number.isFinite(segment.end) ? segment.end : segment.start + segment.length,
      duration: segment.duration
    })),
    session: {
      mediaRequest: (range: string) => playback.session.mediaRequest(range)
    },
    subtitles: Array.isArray(playback.subtitles) ? playback.subtitles : []
  };
  const info: CactusVodStartInfo = {
    title: playback.title || "Película",
    resume: Math.max(0, Number(options.resume) || 0),
    audioLanguage: String(options.audioLanguage || ""),
    audioIndex: Math.max(0, Number(options.trackIndex) || 0)
  };
  try {
    Promise.resolve(engine.start(player, info, fallback)).then(
      () => {
        if (runtime === current && !fallbackCalled) {
          options.onReady?.();
        }
      },
      (error: unknown) => {
        if (runtime !== current || fallbackCalled) {
          return;
        }
        current.active = false;
        runtime = null;
        options.onFallback?.(`Motor HEVC: ${errorMessage(error)}`);
      }
    );
  } catch {
    fallback();
  }
  return true;
}

function beginPlayback(playback: VodPlayback, segments: VodSegment[], options: StartVodHlsOptions): void {
  const target = getWindow();
  if (target) {
    target.CactusLastPlayError = "";
  }
  const engine = target && target.CactusHEVC;
  if (engine && typeof engine.start === "function" && target && target.CactusFmp4) {
    if (beginHevcPlayback(engine, playback, segments, options)) {
      return;
    }
  }
  beginHlsPlayback(playback, segments, options);
}

function beginHlsPlayback(playback: VodPlayback, segments: VodSegment[], options: StartVodHlsOptions): void {
  const target = getWindow();
  const Hls = target && target.Hls;
  if (!Hls) {
    options.onFallback?.("Hls.js no disponible");
    return;
  }
  const playlist = buildPlaylist(segments);
  const hls = new Hls({
    loader: VodLoader,
    enableWorker: false,
    startPosition: Math.max(0, Number(options.resume) || 0) || -1,
    backBufferLength: 24,
    maxBufferLength: 16,
    maxMaxBufferLength: 24,
    lowLatencyMode: false,
    autoStartLoad: true
  });
  const current: VodRuntime = {
    video: options.video,
    hls,
    playback,
    segments,
    playlist,
    session: playback.session,
    renewing: null,
    active: true,
    engine: "hls",
    audioLanguage: String(options.audioLanguage || ""),
    onPlaying: () => options.onReady?.(),
    onVideoError: () => {
      const code = options.video.error && options.video.error.code ? ` (código ${options.video.error.code})` : "";
      const hevc = target && target.CactusLastPlayError ? ` [${target.CactusLastPlayError}]` : "";
      options.onFallback?.(`Hls.js: el decodificador de la TV rechazó el video${code}${hevc}`);
    }
  };
  runtime = current;
  const events = Hls.Events || {};
  const audioEvent = events.AUDIO_TRACKS_UPDATED || "audioTracksUpdated";
  const errorEvent = events.ERROR || "error";
  const mediaAttachedEvent = events.MEDIA_ATTACHED || "mediaAttached";
  const manifestParsedEvent = events.MANIFEST_PARSED || "manifestParsed";
  const networkError = Hls.ErrorTypes ? Hls.ErrorTypes.NETWORK_ERROR : "networkError";
  const mediaError = Hls.ErrorTypes ? Hls.ErrorTypes.MEDIA_ERROR : "mediaError";

  hls.on(audioEvent, () => {
    const index = preferredAudioIndex(hls.audioTracks || [], current.audioLanguage);
    if (index >= 0) {
      hls.audioTrack = index;
    }
  });

  hls.on(errorEvent, (...args: unknown[]) => {
    const data = args[1] as { fatal?: boolean; type?: string; details?: string; error?: { message?: string } } | undefined;
    if (!data) {
      return;
    }
    const message = data.error && data.error.message ? data.error.message : data.details || "Error HLS";
    if (!data.fatal) {
      return;
    }
    if (data.type === networkError) {
      try {
        hls.startLoad();
      } catch {
        options.onFallback?.(message);
      }
      return;
    }
    if (data.type === mediaError) {
      try {
        hls.recoverMediaError();
      } catch {
        options.onFallback?.(message);
      }
      return;
    }
    options.onFallback?.(message);
  });

  hls.on(mediaAttachedEvent, () => {
    hls.loadSource(`${PLAYLIST_ORIGIN}/playlist.m3u8`);
  });

  hls.on(manifestParsedEvent, () => {
    const resume = Math.max(0, Number(options.resume) || 0);
    if (resume > 2) {
      try {
        options.video.currentTime = resume;
      } catch {
        options.onError?.("No se pudo aplicar la posición guardada");
      }
    }
    try {
      const playbackResult = options.video.play();
      if (playbackResult && typeof playbackResult.catch === "function") {
        playbackResult.catch(() => undefined);
      }
    } catch {
      options.onError?.("No se pudo iniciar la reproducción");
    }
  });

  options.video.addEventListener("playing", current.onPlaying);
  options.video.addEventListener("error", current.onVideoError);
  hls.attachMedia(options.video);
}

export function startVodHls(options: StartVodHlsOptions): boolean {
  const target = getWindow();
  if (!target || !isVodHlsAvailable()) {
    return false;
  }
  stopVodHls();
  stopAvPlay();
  const requestId = ++generation;
  const params: Record<string, unknown> = {
    contentId: options.contentId,
    trackIndex: Math.max(0, Number(options.trackIndex) || 0)
  };
  if (options.seriesContentId) {
    params.seriesContentId = options.seriesContentId;
  }

  portalRequest<VodPlayback>("vodPrepare", params)
    .then(async (playback) => {
      if (requestId !== generation || !playback || !playback.session) {
        return;
      }
      const indexRequest = playback.session.idxgRequest();
      const response = await fetch(indexRequest.url, {
        headers: indexRequest.headers,
        redirect: "follow",
        cache: "no-store"
      });
      if (!response.ok && response.status !== 206) {
        throw new Error(`El servidor multimedia rechazó el índice (HTTP ${response.status}).`);
      }
      const segments = parseIdxg(await response.arrayBuffer());
      if (requestId !== generation) {
        return;
      }
      beginPlayback(playback, segments, options);
    })
    .catch((error: unknown) => {
      if (requestId === generation) {
        options.onFallback?.(errorMessage(error));
      }
    });
  return true;
}

export function stopVodHls(): void {
  generation += 1;
  const target = getWindow();
  try {
    target?.CactusHEVC?.stop();
  } catch {
    void 0;
  }
  const current = runtime;
  if (!current) {
    return;
  }
  runtime = null;
  current.active = false;
  try {
    current.video.pause();
    current.video.removeAttribute("src");
    current.video.load();
  } catch {
    return;
  }
  try {
    current.hls?.destroy();
  } catch {
    return;
  }
}

export function isVodHlsActive(): boolean {
  return Boolean(runtime && runtime.active);
}

export function seekVodHls(video: HTMLMediaElement, position: number): boolean {
  const current = runtime;
  if (!current || !current.active || current.video !== video) {
    return false;
  }
  const duration = Number(current.video.duration) > 0
    ? Number(current.video.duration)
    : Number(current.playback.duration) || 0;
  const target = Math.max(0, Math.min(duration > 0 ? duration - 1 : Number.MAX_SAFE_INTEGER, Number(position) || 0));
  try {
    current.video.currentTime = target;
    return true;
  } catch {
    return false;
  }
}

export function setVodHlsAudioTrack(index: number, code?: string): boolean {
  const current = runtime;
  if (!current || !current.active) {
    return false;
  }
  const cactus = (current.video as CactusVideoElement)._cactusAudio;
  if (cactus) {
    const tracks = cactus.tracks || [];
    let target = Number(index) || 0;
    if (code) {
      const preferred = preferredAudioIndex(tracks, code);
      if (preferred >= 0) {
        target = preferred;
      }
    }
    if (target < 0 || target >= tracks.length) {
      return false;
    }
    try {
      Promise.resolve(cactus.select(target)).catch(() => undefined);
      return true;
    } catch {
      return false;
    }
  }
  if (!current.hls) {
    return false;
  }
  const tracks = current.hls.audioTracks || [];
  let target = Number(index) || 0;
  if (code) {
    const preferred = preferredAudioIndex(tracks, code);
    if (preferred >= 0) {
      target = preferred;
    }
  }
  if (target < 0 || target >= tracks.length) {
    return false;
  }
  try {
    current.hls.audioTrack = target;
    return true;
  } catch {
    return false;
  }
}
