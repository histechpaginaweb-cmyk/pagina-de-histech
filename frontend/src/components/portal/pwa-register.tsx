"use client";

// Registers the portal service worker (scope /portal/). Renders nothing.
import * as React from "react";

export function PwaRegister() {
  React.useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/portal-sw.js", { scope: "/portal/" })
      .catch((err) => console.warn("Portal service worker registration failed", err));
  }, []);
  return null;
}
