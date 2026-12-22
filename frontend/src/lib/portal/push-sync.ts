// Keeps the browser push subscription and the backend in agreement. Browser and
// HTTP access are injected so this stays testable without a DOM.
import { PortalApiError } from "./api";
import { urlBase64ToUint8Array } from "./pwa";
import { toSubscriptionBody } from "./push";

export const SERVICE_WORKER_TIMEOUT_MS = 10_000;

export type PushSubscriptionLike = {
  endpoint: string;
  options?: { applicationServerKey?: ArrayBuffer | null };
  toJSON(): unknown;
  unsubscribe(): Promise<boolean>;
};

export type PushRegistrationLike = {
  pushManager: {
    getSubscription(): Promise<PushSubscriptionLike | null>;
    subscribe(options: {
      userVisibleOnly: boolean;
      applicationServerKey: Uint8Array<ArrayBuffer>;
    }): Promise<PushSubscriptionLike>;
  };
};

export type PushDeps = {
  serviceWorkerReady: () => Promise<PushRegistrationLike>;
  api: {
    get: <T>(path: string) => Promise<T>;
    post: <T>(path: string, body?: unknown) => Promise<T>;
    del: <T>(path: string, body?: unknown) => Promise<T>;
  };
};

export type PushOutcome = { status: "on" | "off" | "denied" | "not-configured"; error?: string };

export class PushSetupError extends Error {
  constructor(readonly reason: "sw-timeout" | "browser") {
    super(reason);
  }
}

export function describePushError(error: unknown): string {
  if (error instanceof PushSetupError) {
    return error.reason === "sw-timeout"
      ? "La aplicación aún no está lista. Cierre y vuelva a abrir el portal."
      : "El navegador no pudo suscribir este dispositivo. Revise los permisos de notificaciones.";
  }
  if (error instanceof PortalApiError) {
    if (error.status === 401) return "Su sesión expiró. Inicie sesión de nuevo.";
    if (error.status === 403) return "No tiene permiso para recibir estas notificaciones.";
    if (error.status === 404) return "El servidor aún no está actualizado. Intente más tarde.";
    if (error.status >= 500) return `Error del servidor (${error.status}). Intente más tarde.`;
  }
  return "No se pudo completar la operación. Revise su conexión e intente de nuevo.";
}

/** A browser that does not report the key (null) is assumed to be up to date. */
export function isSameServerKey(current: ArrayBuffer | null | undefined, publicKey: string): boolean {
  if (!current) return true;
  const a = new Uint8Array(current);
  const b = urlBase64ToUint8Array(publicKey);
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

// `serviceWorker.ready` never rejects, so it needs its own deadline.
function readyRegistration(deps: PushDeps): Promise<PushRegistrationLike> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new PushSetupError("sw-timeout")), SERVICE_WORKER_TIMEOUT_MS);
    deps
      .serviceWorkerReady()
      .then(resolve, () => reject(new PushSetupError("browser")))
      .finally(() => clearTimeout(timer));
  });
}

async function inBrowser<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch {
    throw new PushSetupError("browser");
  }
}

async function currentSubscription(deps: PushDeps) {
  const reg = await readyRegistration(deps);
  return { reg, sub: await inBrowser(() => reg.pushManager.getSubscription()) };
}

/** Saves this device in the backend, replacing a subscription made with an older key. */
async function register(deps: PushDeps, create: boolean): Promise<PushOutcome> {
  const { reg, sub: existing } = await currentSubscription(deps);
  if (!existing && !create) return { status: "off" };

  const { publicKey } = await deps.api.get<{ publicKey: string | null }>("/push/public-key");
  if (!publicKey) return { status: "not-configured" };

  let sub = existing;
  if (sub && !isSameServerKey(sub.options?.applicationServerKey, publicKey)) {
    const old = sub;
    await inBrowser(() => old.unsubscribe());
    // Best effort: the backend also drops dead endpoints on the next send.
    await deps.api.del("/push/subscription", { endpoint: old.endpoint }).catch(() => {});
    sub = null;
  }
  sub ??= await inBrowser(() =>
    reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    }),
  );

  const body = toSubscriptionBody(sub.toJSON());
  if (!body) throw new PushSetupError("browser");
  await deps.api.post("/push/subscription", body);
  return { status: "on" };
}

const failed = (error: unknown): PushOutcome => ({ status: "off", error: describePushError(error) });

/** For page load with permission already granted: never creates a first subscription. */
export function syncPushOnLoad(deps: PushDeps): Promise<PushOutcome> {
  return register(deps, false).catch(failed);
}

/** For the click handler: the permission request must stay the first await (iOS). */
export async function enablePush(
  deps: PushDeps,
  requestPermission: () => Promise<NotificationPermission>,
): Promise<PushOutcome> {
  try {
    const permission = await requestPermission();
    if (permission !== "granted") return { status: permission === "denied" ? "denied" : "off" };
    return await register(deps, true);
  } catch (error) {
    return failed(error);
  }
}

export async function disablePush(deps: PushDeps): Promise<PushOutcome> {
  let endpoint: string | undefined;
  try {
    const { sub } = await currentSubscription(deps);
    if (sub) {
      await inBrowser(() => sub.unsubscribe());
      endpoint = sub.endpoint;
      await deps.api.del("/push/subscription", { endpoint });
    }
    return { status: "off" };
  } catch (error) {
    // Still "on" unless the browser already dropped the subscription.
    return { status: endpoint ? "off" : "on", error: describePushError(error) };
  }
}

type TestResult = {
  configured: boolean;
  devices: number;
  sent: number;
  statusCode: number | null;
};

const NOT_REGISTERED =
  "Este dispositivo no está registrado. Desactive las notificaciones y actívelas de nuevo.";

/** Asks the backend to push to this device and returns the outcome for the user. */
export async function sendTestPush(deps: PushDeps): Promise<string> {
  try {
    const { sub } = await currentSubscription(deps);
    if (!sub) return NOT_REGISTERED;
    const result = await deps.api.post<TestResult>("/push/test", { endpoint: sub.endpoint });
    if (!result.configured) return "Las notificaciones no están configuradas en el servidor.";
    if (result.sent > 0) {
      return "Notificación de prueba enviada. Si no aparece, revise los ajustes de notificaciones del teléfono.";
    }
    if (!result.devices) return NOT_REGISTERED;
    return `El servicio de notificaciones rechazó el envío (código ${result.statusCode ?? "desconocido"}).`;
  } catch (error) {
    return describePushError(error);
  }
}
