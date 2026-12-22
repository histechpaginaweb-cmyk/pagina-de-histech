"use client";

// Admin-only toggle for ticket push notifications. Subscribes through the portal
// service worker and stores the subscription in the backend.
import * as React from "react";
import { Bell, BellOff, Send } from "lucide-react";
import { portalApi } from "@/lib/portal/api";
import { isIosDevice, isStandaloneDisplay } from "@/lib/portal/pwa";
import { getPushSupport, resolvePushState, type PushUiState } from "@/lib/portal/push";
import {
  disablePush,
  enablePush,
  sendTestPush,
  syncPushOnLoad,
  type PushDeps,
  type PushOutcome,
} from "@/lib/portal/push-sync";

type UiState = PushUiState | "loading" | "not-configured";

const MESSAGES: Partial<Record<UiState, string>> = {
  unsupported: "Este navegador no admite notificaciones.",
  "ios-install-required":
    "En iPhone/iPad, instale primero la app (Compartir > Agregar a pantalla de inicio) y ábrala desde allí.",
  denied: "Las notificaciones están bloqueadas. Actívelas en los ajustes del navegador.",
  "not-configured": "Notificaciones no configuradas.",
};

const deps: PushDeps = {
  serviceWorkerReady: () => navigator.serviceWorker.ready,
  api: portalApi,
};

export function NotificationsButton() {
  const [state, setState] = React.useState<UiState>("loading");
  const [error, setError] = React.useState<string | null>(null);
  const [testing, setTesting] = React.useState(false);
  const [testResult, setTestResult] = React.useState<string | null>(null);
  const mounted = React.useRef(false);

  const apply = React.useCallback((outcome: PushOutcome) => {
    if (!mounted.current) return;
    setState(outcome.status);
    setError(outcome.error ?? null);
  }, []);

  React.useEffect(() => {
    mounted.current = true;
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
    const permission = support === "supported" ? Notification.permission : "default";
    if (support === "supported" && permission === "granted") {
      // "on" only once the backend confirms it has this device.
      void syncPushOnLoad(deps).then(apply);
    } else {
      setState(resolvePushState(support, permission, false));
    }
    return () => {
      mounted.current = false;
    };
  }, [apply]);

  const reset = () => {
    setError(null);
    setTestResult(null);
    setState("loading");
  };

  const turnOn = async () => {
    reset();
    apply(await enablePush(deps, () => Notification.requestPermission()));
  };

  const turnOff = async () => {
    reset();
    apply(await disablePush(deps));
  };

  const sendTest = async () => {
    setTestResult(null);
    setTesting(true);
    const result = await sendTestPush(deps);
    if (!mounted.current) return;
    setTestResult(result);
    setTesting(false);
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
      {state === "on" && (
        <button
          type="button"
          disabled={testing}
          onClick={sendTest}
          className="mt-2 flex w-full items-center gap-2.5 rounded-xl border border-[#E5E7EB] px-3 py-2 text-sm font-medium text-[#374151] transition hover:border-brand-purple/40 hover:text-brand-purple disabled:opacity-60"
        >
          <Send className="size-4" />
          Enviar prueba
        </button>
      )}
      <p role="status" className="mt-1 text-xs text-muted-foreground">
        {state === "on" ? testResult : null}
      </p>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
