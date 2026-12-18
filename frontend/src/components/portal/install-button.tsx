"use client";

// "Instalar app" button for the portal header. Uses beforeinstallprompt where the
// browser supports it (Android/desktop Chromium) and shows a manual hint on iOS
// Safari. Hidden once the app is installed or running standalone.
import * as React from "react";
import { Download, Share, X } from "lucide-react";
import { isIosDevice, isStandaloneDisplay } from "@/lib/portal/pwa";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function InstallButton() {
  const [deferred, setDeferred] = React.useState<InstallPromptEvent | null>(null);
  const [ios, setIos] = React.useState(false);
  const [installed, setInstalled] = React.useState(true); // hidden until detected on the client
  const [hintOpen, setHintOpen] = React.useState(false);

  React.useEffect(() => {
    const standalone = isStandaloneDisplay({
      mediaStandalone: window.matchMedia("(display-mode: standalone)").matches,
      navigatorStandalone: (navigator as Navigator & { standalone?: boolean }).standalone,
    });
    setInstalled(standalone);
    setIos(isIosDevice(navigator.userAgent, navigator.maxTouchPoints));

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferred(null);
      setHintOpen(false);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed || (!deferred && !ios)) return null;

  const onClick = async () => {
    if (deferred) {
      await deferred.prompt();
      await deferred.userChoice.catch(() => undefined);
      setDeferred(null);
    } else {
      setHintOpen((v) => !v);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-2 rounded-lg border border-brand-purple/30 px-3 py-1.5 text-sm font-medium text-brand-purple transition hover:bg-brand-purple/[0.08]"
      >
        <Download className="size-4" />
        Instalar app
      </button>
      {hintOpen && (
        <div
          role="dialog"
          className="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-[#E5E7EB] bg-white p-3 text-sm shadow-lg"
        >
          <button
            type="button"
            aria-label="Cerrar"
            onClick={() => setHintOpen(false)}
            className="absolute right-2 top-2 text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" />
          </button>
          <p className="pr-5">
            Toque <Share className="mx-0.5 inline size-4 align-text-bottom" /> Compartir y luego
            &quot;Agregar a pantalla de inicio&quot;.
          </p>
        </div>
      )}
    </div>
  );
}
