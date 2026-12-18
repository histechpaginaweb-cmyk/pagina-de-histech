// Pure helpers for the portal PWA (install button, push subscription, payloads).
// No DOM access here: callers pass in the values they read from the browser so
// the logic stays unit-testable in a node environment.

export const DEFAULT_PUSH_TITLE = "HisTech Portal";
export const DEFAULT_PUSH_URL = "/portal";

export type PushPayload = { title: string; body: string; url: string; tag: string };

/** iPhone/iPad/iPod, including iPadOS 13+ which reports a Macintosh user agent. */
export function isIosDevice(userAgent: string, maxTouchPoints = 0): boolean {
  if (/iPad|iPhone|iPod/.test(userAgent)) return true;
  return /Macintosh/.test(userAgent) && maxTouchPoints > 1;
}

export function isStandaloneDisplay(input: {
  mediaStandalone?: boolean;
  navigatorStandalone?: boolean;
}): boolean {
  return Boolean(input.mediaStandalone || input.navigatorStandalone);
}

/** Decodes a base64url VAPID public key into the bytes PushManager expects. */
export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Resolves `url` against `origin`; anything off-origin or invalid becomes /portal. */
export function safeSameOriginUrl(url: unknown, origin: string): string {
  const fallback = new URL(DEFAULT_PUSH_URL, origin).href;
  if (typeof url !== "string" || !url) return fallback;
  try {
    const resolved = new URL(url, origin);
    return resolved.origin === new URL(origin).origin ? resolved.href : fallback;
  } catch {
    return fallback;
  }
}

/** Parses a push event's text body; never throws. */
export function parsePushPayload(raw: string | undefined | null): PushPayload {
  const base: PushPayload = { title: DEFAULT_PUSH_TITLE, body: "", url: DEFAULT_PUSH_URL, tag: "" };
  if (!raw) return base;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return base;
  }
  if (!data || typeof data !== "object") return base;
  const d = data as Record<string, unknown>;
  const str = (v: unknown, fb: string) => (typeof v === "string" && v ? v : fb);
  return {
    title: str(d.title, base.title),
    body: str(d.body, base.body),
    url: str(d.url, base.url),
    tag: str(d.tag, base.tag),
  };
}
