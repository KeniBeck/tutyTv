import type { AppState } from "./state";

export interface LazyPosterNode {
  style: { display?: string };
  src?: string;
  onerror?: (() => void) | null;
  classList?: { contains(name: string): boolean };
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  getBoundingClientRect?(): { bottom: number; top: number; right: number; left: number };
}

export interface LazyPosterHost {
  state: AppState;
  closest(node: LazyPosterNode, selector: string): LazyPosterNode | null;
  queryPosters(): ArrayLike<LazyPosterNode>;
  getViewport(): { width: number; height: number };
}

const PRELOAD_MARGIN_X = 640;
const PRELOAD_MARGIN_Y = 640;
const POSTER_FALLBACKS = [
  "assets/catalog/big-buck-bunny.jpg",
  "assets/catalog/sintel.jpg",
  "assets/catalog/elephants-dream.jpg",
  "assets/catalog/tears-of-steel.jpg",
  "assets/catalog/matchbox.jpg",
  "assets/catalog/masterplan.jpg",
  "assets/catalog/spiderman.jpg",
  "assets/catalog/hechizo.jpg",
  "assets/catalog/animales.jpg",
  "assets/catalog/cartas.jpg",
  "assets/catalog/fall2.jpg",
  "assets/catalog/amor.jpg",
  "assets/catalog/marsupilami.jpg",
  "assets/catalog/sacrifice.jpg",
  "assets/catalog/tenzing.jpg",
  "assets/catalog/the-general.jpg",
  "assets/catalog/carrie.jpg",
  "assets/catalog/his-girl-friday.jpg"
];

let host: LazyPosterHost | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

export function attachLazyPosters(next: LazyPosterHost): boolean {
  host = next;
  return true;
}

export function hasLazyPostersRuntime(): boolean {
  return host !== null;
}

export function resetLazyPostersRuntime(): void {
  host = null;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

export function scheduleLazyPosters(): boolean {
  if (!host) {
    return false;
  }
  if (timer) {
    clearTimeout(timer);
  }
  timer = setTimeout(function loadPostersLater() {
    timer = null;
    loadVisiblePosters();
  }, 80);
  return true;
}

function fallbackPoster(image: LazyPosterNode): string {
  const source = image.getAttribute("data-poster-src") || image.src || "";
  let hash = 0;
  for (let index = 0; index < source.length; index += 1) {
    hash = (hash * 31 + source.charCodeAt(index)) | 0;
  }
  const offset = Math.abs(hash) % POSTER_FALLBACKS.length;
  return POSTER_FALLBACKS[offset] || POSTER_FALLBACKS[0]!;
}

export function loadVisiblePosters(): boolean {
  if (!host) {
    return false;
  }
  const posters = host.queryPosters();
  const viewport = host.getViewport();
  for (let index = 0; index < posters.length; index += 1) {
    const image = posters[index];
    if (!image) {
      continue;
    }
    const container = host.closest(image, ".poster, .bento, .hero, .side-card, .card");
    const rect = container && container.getBoundingClientRect
      ? container.getBoundingClientRect()
      : null;
    if (
      isPosterVisible(image)
      && rect
      && rect.bottom > -PRELOAD_MARGIN_Y
      && rect.top < viewport.height + PRELOAD_MARGIN_Y
      && rect.right > -PRELOAD_MARGIN_X
      && rect.left < viewport.width + PRELOAD_MARGIN_X
    ) {
      if (!image.getAttribute("src")) {
        image.style.display = "";
        image.onerror = function useFallbackPoster(): void {
          if (image.getAttribute("data-poster-fallback") === "1") {
            return;
          }
          image.setAttribute("data-poster-fallback", "1");
          image.src = fallbackPoster(image);
        };
        image.src = image.getAttribute("data-poster-src") || fallbackPoster(image);
      }
    }
  }
  return true;
}

export function isPosterVisible(image: LazyPosterNode): boolean {
  if (!host) {
    return false;
  }
  if (host.state.screen === "home") {
    const page = host.closest(image, ".home-page");
    return Boolean(page && page.classList && page.classList.contains("is-current"));
  }
  if (host.state.screen === "search") {
    const results = host.closest(image, ".search-results");
    return Boolean(results && results.classList && results.classList.contains("is-active"));
  }
  if (host.state.screen === "detail") {
    const detail = host.closest(image, "#screen-detail");
    return Boolean(detail && detail.classList && detail.classList.contains("is-active"));
  }
  return false;
}
