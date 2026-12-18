"use client";

// Admin-only toggle for ticket push notifications. Subscribes through the portal
// service worker and stores the subscription in the backend.
import * as React from "react";
import { Bell, BellOff } from "lucide-react";
import { portalApi } from "@/lib/portal/api";
import { isIosDevice, isStandaloneDisplay, urlBase64ToUint8Array } from "@/lib/portal/pwa";
import { getPushSupport, resolvePushState, toSubscriptionBody, type PushUiState } from "@/lib/portal/push";

type UiState = PushUiState | "loading" | "not-configured";

const MESSAGES: Partial<Record<UiState, string>> = {
  unsupported: "Este navegador no admite notificaciones.",
  "ios-install-required":
    "En iPhone/iPad, instale primero la app (Compartir > Agregar a pantalla de inicio) y ábrala desde allí.",
  denied: "Las notificaciones están bloqueadas. Actívelas en los ajustes del navegador.",
  "not-configured": "Notificaciones no configuradas.",
};

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

export function NotificationsButton() {
  const [state, setState] = React.useState<UiState>("loading");
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      const support = getPushSupport({
        hasServiceWorker: "serviceWorker" in navigator,
        hasPushManager: "PushManager" in window,
        hasNotification: "Notification" in window,
        ios: isIosDevice(navigator.userAgent, navigator.maxTouchPoints),
        standalone: isStandaloneDisplay({
          mediaStandalone: window.matchMedia("(display-mode: standalone)").matches,
          navigatorStandalone: (navigator as Navigator & { standalone?: boolean }).standalone,
        }),
      });
      let hasSub = false;
      if (support === "supported") {
        try {
          hasSub = Boolean(await currentSubscription());
        } catch {
          hasSub = false;
        }
      }
      const permission = support === "supported" ? Notification.permission : "default";
      if (!cancelled) setState(resolvePushState(support, permission, hasSub));
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const turnOn = async () => {
    setError(null);
    setState("loading");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const { publicKey } = await portalApi.get<{ publicKey: string | null }>("/push/public-key");
      if (!publicKey) {
        setState("not-configured");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        }));
      const body = toSubscriptionBody(sub.toJSON());
      if (!body) throw new Error("invalid subscription");
      await portalApi.post("/push/subscription", body);
      setState("on");
    } catch {
      setError("No se pudieron activar las notificaciones. Intente de nuevo.");
      setState("off");
    }
  };

  const turnOff = async () => {
    setError(null);
    setState("loading");
    try {
      const sub = await currentSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await portalApi.del("/push/subscription", { endpoint });
      }
      setState("off");
    } catch {
      setError("No se pudieron desactivar las notificaciones. Intente de nuevo.");
      setState("on");
    }
  };

  const message = MESSAGES[state];
  const interactive = state === "on" || state === "off" || state === "loading";

  return (
    <div className="mt-3">
      {interactive ? (
        <button
          type="button"
          disabled={state === "loading"}
          onClick={state === "on" ? turnOff : turnOn}
          className="flex w-full items-center gap-2.5 rounded-xl border border-[#E5E7EB] px-3 py-2 text-sm font-medium text-[#374151] transition hover:border-brand-purple/40 hover:text-brand-purple disabled:opacity-60"
        >
          {state === "on" ? <BellOff className="size-4" /> : <Bell className="size-4" />}
          {state === "on" ? "Desactivar notificaciones" : "Activar notificaciones"}
        </button>
      ) : (
        <p className="rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">{message}</p>
      )}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
