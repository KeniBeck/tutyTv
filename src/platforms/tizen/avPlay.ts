import type { SourceVideo } from "../../ui/screens/player/playerSource";

interface AvPlayListener {
  onbufferingstart?: () => void;
  onbufferingprogress?: (percent: number) => void;
  onbufferingcomplete?: () => void;
  oncurrentplaytime?: (position: number) => void;
  onstreamcompleted?: () => void;
  onerror?: (error: unknown) => void;
  onevent?: (event: unknown) => void;
  onsubtitlechange?: (position: number, text: string, type: number) => void;
  ondrmevent?: (event: unknown) => void;
}

interface AvPlayTrackInfo {
  type?: string;
  index?: number;
  extra_info?: {
    language?: string;
    track_lang?: string;
    lang?: string;
    [key: string]: unknown;
  };
}

interface AvPlayApi {
  open(url: string): void;
  close(): void;
  prepareAsync?(
    onSuccess: () => void,
    onError: (error: unknown) => void
  ): void;
  play(): void;
  pause(): void;
  stop(): void;
  seekTo(
    position: number,
    onSuccess?: () => void,
    onError?: (error: unknown) => void
  ): void;
  getCurrentTime(): number;
  getDuration(): number;
  getState(): string;
  setDisplayRect(x: number, y: number, width: number, height: number): void;
  setDisplayMethod?(method: string): void;
  setListener(listener: AvPlayListener): void;
  setBufferingParam?(...args: unknown[]): void;
  getTotalTrackInfo?(): AvPlayTrackInfo[];
  getCurrentStreamInfo?(): AvPlayTrackInfo[];
  setSelectTrack?(trackType: string, trackIndex: number): void;
}

export interface AvPlayStartOptions {
  startPosition?: number;
  audioIndex?: number;
  audioLanguage?: string;
  duration?: number;
}

interface TizenWebApis {
  avplay?: AvPlayApi;
}

interface ActiveAvPlay {
  video: HTMLVideoElement;
  object: HTMLObjectElement;
  stage: HTMLElement;
  av: AvPlayApi;
  keys: string[];
  timer: ReturnType<typeof setInterval> | null;
  seekTimer: ReturnType<typeof setTimeout> | null;
  seekedTimer: ReturnType<typeof setTimeout> | null;
  seekTimeout: ReturnType<typeof setTimeout> | null;
  audioTimer: ReturnType<typeof setTimeout> | null;
  error: boolean;
  seekTarget: number | null;
  seekTargetAt: number;
  seekBefore: number;
  seekWasPlaying: boolean;
  busy: boolean;
  queuedSeek: number | null;
  lastSeekAt: number;
  durationHint: number;
  startPosition: number;
  audioIndex: number | null;
  audioLanguage: string;
}

let active: ActiveAvPlay | null = null;

function getAvPlay(): AvPlayApi | null {
  if (typeof window === "undefined") {
    return null;
  }
  const userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent || "";
  const tizenWindow = window as unknown as { tizen?: unknown; webapis?: TizenWebApis };
  const isTizen = /tizen|samsung|smart-tv/i.test(userAgent) || Boolean(tizenWindow.tizen);
  if (!isTizen) {
    return null;
  }
  const av = tizenWindow.webapis && tizenWindow.webapis.avplay;
  return av && typeof av.open === "function" ? av : null;
}

export function isAvPlayAvailable(): boolean {
  return Boolean(getAvPlay());
}

export function isAvPlayActive(): boolean {
  return active !== null;
}

function dispatch(video: HTMLVideoElement, name: string): void {
  try {
    video.dispatchEvent(new Event(name));
  } catch {
    // Ignore event dispatch failures during teardown.
  }
}

function ensureStyle(): void {
  if (document.getElementById("tuty-avplay-style")) {
    return;
  }
  const style = document.createElement("style");
  style.id = "tuty-avplay-style";
  style.textContent =
    "#player-stage.tuty-avplay > video{display:none!important;}" +
    "#player-stage > object.tuty-avplayer{position:absolute;inset:0;width:100%;height:100%;z-index:0;background:#000;pointer-events:none;}";
  document.head.appendChild(style);
}

function stateOf(av: AvPlayApi): string {
  try {
    return av.getState();
  } catch {
    return "NONE";
  }
}

function currentSeconds(av: AvPlayApi): number {
  try {
    return Math.max(0, Number(av.getCurrentTime()) / 1000);
  } catch {
    return 0;
  }
}

function durationSeconds(av: AvPlayApi): number {
  try {
    return Math.max(0, Number(av.getDuration()) / 1000);
  } catch {
    return 0;
  }
}

function effectiveDuration(av: AvPlayApi, hint: number): number {
  const native = durationSeconds(av);
  if (native > 1) {
    return native;
  }
  return Math.max(0, Number(hint) || 0);
}

function seekableTarget(av: AvPlayApi, value: number, hint: number = 0): number | null {
  const total = effectiveDuration(av, hint);
  if (!(total > 1)) {
    return null;
  }
  const min = 1;
  const max = Math.max(min, total - 1);
  const requested = Number(value) || 0;
  const target = Math.max(min, Math.min(max, requested));
  return Number.isFinite(target) && target > 0 ? target : null;
}

function clearSeekTimers(current: ActiveAvPlay): void {
  if (current.seekTimer) {
    clearTimeout(current.seekTimer);
    current.seekTimer = null;
  }
  if (current.seekedTimer) {
    clearTimeout(current.seekedTimer);
    current.seekedTimer = null;
  }
  if (current.seekTimeout) {
    clearTimeout(current.seekTimeout);
    current.seekTimeout = null;
  }
}

function applyAudioTrack(current: ActiveAvPlay): void {
  if (active !== current) {
    return;
  }
  const av = current.av;
  if (typeof av.setSelectTrack !== "function") {
    return;
  }
  const state = stateOf(av);
  if (state !== "PLAYING" && state !== "PAUSED") {
    if (current.audioTimer) {
      clearTimeout(current.audioTimer);
    }
    current.audioTimer = setTimeout(function retryAudioTrack(): void {
      applyAudioTrack(current);
    }, 500);
    return;
  }
  let index = current.audioIndex;
  try {
    const tracks = typeof av.getTotalTrackInfo === "function" ? av.getTotalTrackInfo() : [];
    const audioTracks = tracks.filter(function isAudio(track) {
      return String((track && track.type) || "").toUpperCase() === "AUDIO";
    });
    if (audioTracks.length === 1 && typeof audioTracks[0]?.index === "number") {
      index = audioTracks[0]!.index as number;
    } else if (current.audioLanguage && audioTracks.length > 1) {
      const wanted = current.audioLanguage.toLowerCase().slice(0, 2);
      const match = audioTracks.find(function matchesLanguage(track) {
        const info = (track && track.extra_info) || {};
        const language = String(info.language || info.track_lang || info.lang || "").toLowerCase();
        return language.slice(0, 2) === wanted;
      });
      if (match && typeof match.index === "number") {
        index = match.index;
      }
    }
  } catch {
    // Keep the requested index when track information is unavailable.
  }
  if (index == null || index < 0) {
    return;
  }
  try {
    av.setSelectTrack("AUDIO", index);
  } catch {
    if (current.audioTimer) {
      clearTimeout(current.audioTimer);
    }
    current.audioTimer = setTimeout(function retryAudioTrack(): void {
      applyAudioTrack(current);
    }, 600);
  }
}

function finishSeek(current: ActiveAvPlay, failed: boolean = false): void {
  if (active !== current) {
    return;
  }
  const actual = currentSeconds(current.av);
  if (current.seekTarget !== null && (failed || Math.abs(actual - current.seekTarget) > 2)) {
    current.seekTarget = null;
  }
  clearSeekTimers(current);
  current.busy = false;
  dispatch(current.video, "timeupdate");
  dispatch(current.video, "seeked");
  if (current.seekWasPlaying && stateOf(current.av) !== "PLAYING") {
    try {
      current.av.play();
      dispatch(current.video, "play");
      dispatch(current.video, "playing");
    } catch {
      // Ignore resume failures after seeking.
    }
  }
  const queued = current.queuedSeek;
  current.queuedSeek = null;
  if (queued !== null) {
    current.seekTimer = setTimeout(function applyQueuedSeek(): void {
      if (active === current) {
        performSeek(current, queued as number);
      }
    }, 0);
  }
}

function runSeek(current: ActiveAvPlay, target: number): void {
  if (active !== current) {
    return;
  }
  const milliseconds = Math.floor(target * 1000);
  const state = stateOf(current.av);
  let finished = false;
  const settle = function settleSeek(failed: boolean = false): void {
    if (finished || active !== current) {
      return;
    }
    finished = true;
    finishSeek(current, failed);
  };
  current.seekTimeout = setTimeout(function seekTimedOut(): void {
    settle(true);
  }, 15000);
  console.log("[TUTYTV][TIZEN] av.seekTo", {
    target,
    milliseconds,
    state,
    before: current.seekBefore
  });
  try {
    current.av.seekTo(
      milliseconds,
      function seekSucceeded(): void {
        settle(false);
      },
      function seekFailed(error: unknown): void {
        console.log("[TUTYTV][TIZEN] av.seekTo failed", { error: String(error) });
        settle(true);
      }
    );
  } catch (error) {
    console.log("[TUTYTV][TIZEN] av.seekTo failed", { error: String(error) });
    settle(true);
  }
}

function performSeek(current: ActiveAvPlay, value: number): boolean {
  if (active !== current) {
    return false;
  }
  const target = seekableTarget(current.av, value, current.durationHint);
  if (target === null) {
    clearSeekTimers(current);
    current.busy = false;
    dispatch(current.video, "timeupdate");
    dispatch(current.video, "seeked");
    return false;
  }
  if (current.busy || Date.now() - current.lastSeekAt < 250) {
    current.queuedSeek = target;
    if (!current.busy) {
      current.seekTimer = setTimeout(function applyQueuedSeek(): void {
        const next = current.queuedSeek;
        current.queuedSeek = null;
        if (next !== null && active === current) {
          performSeek(current, next);
        }
      }, Math.max(1, 250 - (Date.now() - current.lastSeekAt)));
    }
    return true;
  }
  clearSeekTimers(current);
  current.busy = true;
  current.lastSeekAt = Date.now();
  current.seekTarget = target;
  current.seekTargetAt = Date.now();
  current.seekBefore = currentSeconds(current.av);
  current.seekWasPlaying = stateOf(current.av) === "PLAYING";
  dispatch(current.video, "seeking");
  runSeek(current, target);
  return true;
}

function define(video: HTMLVideoElement, keys: string[], name: string, descriptor: PropertyDescriptor): void {
  try {
    Object.defineProperty(video, name, Object.assign({ configurable: true }, descriptor));
    keys.push(name);
  } catch (error) {
    console.log("[TUTYTV][TIZEN] define failed", { name, error: String(error) });
    throw error;
  }
}

export function stopAvPlay(): void {
  const current = active;
  if (!current) {
    return;
  }
  active = null;
  if (current.timer) {
    clearInterval(current.timer);
  }
  if (current.seekTimer) {
    clearTimeout(current.seekTimer);
  }
  if (current.seekedTimer) {
    clearTimeout(current.seekedTimer);
  }
  if (current.seekTimeout) {
    clearTimeout(current.seekTimeout);
  }
  current.queuedSeek = null;
  if (current.audioTimer) {
    clearTimeout(current.audioTimer);
  }
  try {
    const state = stateOf(current.av);
    if (state === "PLAYING" || state === "PAUSED" || state === "READY") {
      current.av.stop();
    }
  } catch {
    // Ignore AVPlay stop failures.
  }
  try {
    current.av.close();
  } catch {
    // Ignore AVPlay close failures.
  }
  current.stage.classList.remove("tuty-avplay");
  if (current.object.parentNode) {
    current.object.parentNode.removeChild(current.object);
  }
  current.video.style.display = "";
  for (const key of current.keys) {
    try {
      delete (current.video as unknown as Record<string, unknown>)[key];
    } catch {
      // Ignore failed restores.
    }
  }
}

export function setAvPlayAudioTrack(index: number, language?: string): boolean {
  const current = active;
  if (!current) {
    return false;
  }
  current.audioIndex = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : null;
  current.audioLanguage = language ? String(language) : current.audioLanguage;
  applyAudioTrack(current);
  return true;
}

export function seekAvPlay(seconds: number): boolean {
  const current = active;
  if (!current) {
    return false;
  }
  console.log("[TUTYTV][TIZEN] seekAvPlay", {
    requested: seconds,
    state: stateOf(current.av),
    before: currentSeconds(current.av),
    duration: durationSeconds(current.av),
    hint: current.durationHint
  });
  return performSeek(current, Number(seconds) || 0);
}

export function startAvPlay(
  video: SourceVideo,
  url: string,
  options?: AvPlayStartOptions
): boolean {
  const av = getAvPlay();
  console.log("[TUTYTV][TIZEN] startAvPlay", {
    available: Boolean(av),
    url: String(url || "").slice(0, 120),
    startPosition: options && options.startPosition,
    audioIndex: options && options.audioIndex,
    audioLanguage: options && options.audioLanguage
  });
  if (!av || !url) {
    return false;
  }
  const element = video as unknown as HTMLVideoElement;
  const stage =
    (element.parentElement as HTMLElement | null) ||
    document.getElementById("player-stage");
  if (!stage) {
    return false;
  }

  stopAvPlay();
  ensureStyle();

  const object = document.createElement("object");
  object.id = "tuty-avplayer";
  object.className = "tuty-avplayer";
  object.setAttribute("type", "application/avplayer");
  stage.insertBefore(object, stage.firstChild);
  stage.classList.add("tuty-avplay");
  element.style.display = "none";

  const startPosition = Math.max(0, Number(options && options.startPosition) || 0);
  const durationHint = Math.max(0, Number(options && options.duration) || 0);
  const current: ActiveAvPlay = {
    video: element,
    object,
    stage,
    av,
    keys: [],
    timer: null,
    seekTimer: null,
    seekedTimer: null,
    seekTimeout: null,
    audioTimer: null,
    error: false,
    seekTarget: null,
    seekTargetAt: 0,
    seekBefore: 0,
    seekWasPlaying: false,
    busy: false,
    queuedSeek: null,
    lastSeekAt: 0,
    durationHint,
    startPosition,
    audioIndex:
      options && typeof options.audioIndex === "number" && options.audioIndex >= 0
        ? Math.floor(options.audioIndex)
        : null,
    audioLanguage: options && options.audioLanguage ? String(options.audioLanguage) : ""
  };
  active = current;

  const originalRemoveAttribute = element.removeAttribute.bind(element);
  define(element, current.keys, "removeAttribute", {
    value: function removeAttribute(name: string): void {
      if (String(name).toLowerCase() === "src") {
        stopAvPlay();
      }
      originalRemoveAttribute(name);
    }
  });
  define(element, current.keys, "currentTime", {
    get: function getCurrentTime(): number {
      if (active !== current) {
        return 0;
      }
      const raw = currentSeconds(current.av);
      if (current.seekTarget !== null) {
        const stale = Date.now() - current.seekTargetAt > 16000;
        const reached = Math.abs(raw - current.seekTarget) <= 2;
        if (stale || reached) {
          current.seekTarget = null;
        } else {
          return current.seekTarget;
        }
      }
      return raw;
    },
    set: function setCurrentTime(value: number): void {
      if (active !== current) {
        return;
      }
      performSeek(current, Number(value) || 0);
    }
  });
  define(element, current.keys, "duration", {
    get: function getDuration(): number {
      return active === current ? durationSeconds(current.av) || current.durationHint : 0;
    }
  });
  define(element, current.keys, "paused", {
    get: function getPaused(): boolean {
      return active !== current || stateOf(current.av) !== "PLAYING";
    }
  });
  define(element, current.keys, "readyState", {
    get: function getReadyState(): number {
      return active === current ? 4 : 0;
    }
  });
  define(element, current.keys, "error", {
    get: function getError(): { code: number } | null {
      return active === current && current.error ? { code: 1 } : null;
    }
  });
  define(element, current.keys, "buffered", {
    get: function getBuffered(): { length: number; start(): number; end(): number } {
      return { length: 0, start: () => 0, end: () => 0 };
    }
  });
  define(element, current.keys, "play", {
    value: function play(): Promise<void> {
      if (active !== current) {
        return Promise.resolve();
      }
      try {
        current.av.play();
        dispatch(current.video, "play");
        dispatch(current.video, "playing");
      } catch {
        current.error = true;
        dispatch(current.video, "error");
      }
      return Promise.resolve();
    }
  });
  define(element, current.keys, "pause", {
    value: function pause(): void {
      if (active !== current) {
        return;
      }
      try {
        current.av.pause();
        dispatch(current.video, "pause");
      } catch {
        // Ignore pause failures.
      }
    }
  });
  define(element, current.keys, "load", {
    value: function load(): void {
      // AVPlay is managed by prepareAsync/play.
    }
  });

  try {
    av.open(url);
    try {
      av.setDisplayMethod?.("PLAYER_DISPLAY_MODE_LETTER_BOX");
    } catch {
      // Display mode is optional on older Tizen versions.
    }
    try {
      av.setDisplayRect(0, 0, 1920, 1080);
    } catch {
      // Keep the default display rect if the TV rejects it.
    }
    av.setListener({
      onbufferingstart: function onBufferingStart(): void {
        if (active !== current) {
          return;
        }
        dispatch(current.video, "waiting");
      },
      onbufferingcomplete: function onBufferingComplete(): void {
        if (active !== current) {
          return;
        }
        dispatch(current.video, "canplay");
      },
      oncurrentplaytime: function onCurrentPlayTime(): void {
        if (active !== current) {
          return;
        }
        dispatch(current.video, "timeupdate");
      },
      onstreamcompleted: function onStreamCompleted(): void {
        if (active !== current) {
          return;
        }
        dispatch(current.video, "ended");
      },
      onerror: function onError(): void {
        if (active !== current) {
          return;
        }
        current.error = true;
        dispatch(current.video, "error");
      }
    });
    const started = function started(): void {
      if (active !== current) {
        return;
      }
      console.log("[TUTYTV][TIZEN] started", {
        state: stateOf(current.av),
        current: currentSeconds(current.av),
        duration: durationSeconds(current.av),
        hint: current.durationHint,
        startPosition: current.startPosition
      });
      dispatch(current.video, "loadedmetadata");
      dispatch(current.video, "durationchange");
      dispatch(current.video, "loadeddata");
      dispatch(current.video, "canplay");
      try {
        current.av.play();
        dispatch(current.video, "play");
        dispatch(current.video, "playing");
      } catch {
        current.error = true;
        dispatch(current.video, "error");
      }
      if (current.startPosition > 2) {
        current.seekTimer = setTimeout(function applyStartSeek(): void {
          if (active !== current) {
            return;
          }
          const target = seekableTarget(current.av, current.startPosition, current.durationHint);
          if (target !== null) {
            performSeek(current, target);
          }
        }, 800);
      }
      current.audioTimer = setTimeout(function selectAudio(): void {
        applyAudioTrack(current);
      }, 500);
      current.timer = setInterval(function tick(): void {
        if (active === current) {
          dispatch(current.video, "timeupdate");
        }
      }, 1000);
    };
    if (typeof av.prepareAsync === "function") {
      av.prepareAsync(started, function failed(): void {
        current.error = true;
        dispatch(current.video, "error");
      });
    } else {
      started();
    }
    return true;
  } catch (error) {
    console.log("[TUTYTV][TIZEN] startAvPlay failed", { error: String(error) });
    stopAvPlay();
    return false;
  }
}
