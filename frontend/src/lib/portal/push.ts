// Pure state logic for the admin "Activar notificaciones" button. Browser values
// are passed in by the component so this stays testable without a DOM.

export type PushSupport = "supported" | "ios-install-required" | "unsupported";
export type PushUiState = PushSupport | "denied" | "on" | "off";

export function getPushSupport(env: {
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  ios: boolean;
  standalone: boolean;
}): PushSupport {
  if (env.hasServiceWorker && env.hasPushManager && env.hasNotification) return "supported";
  // iOS only exposes Web Push inside an installed PWA.
  if (env.ios && !env.standalone) return "ios-install-required";
  return "unsupported";
}

export function resolvePushState(
  support: PushSupport,
  permission: NotificationPermission,
  hasSubscription: boolean,
): PushUiState {
  if (support !== "supported") return support;
  if (permission === "denied") return "denied";
  return permission === "granted" && hasSubscription ? "on" : "off";
}

export type SubscriptionBody = { endpoint: string; keys: { p256dh: string; auth: string } };

/** Validates PushSubscription.toJSON() output before sending it to the backend. */
export function toSubscriptionBody(json: unknown): SubscriptionBody | null {
  if (!json || typeof json !== "object") return null;
  const j = json as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof j.endpoint !== "string" || !j.endpoint) return null;
  const p256dh = j.keys?.p256dh;
  const auth = j.keys?.auth;
  if (typeof p256dh !== "string" || !p256dh || typeof auth !== "string" || !auth) return null;
  return { endpoint: j.endpoint, keys: { p256dh, auth } };
}
