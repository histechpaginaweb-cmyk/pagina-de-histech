/* HisTech client portal service worker (scope: /portal/).
 * Installability + web push only. It never caches API or authenticated pages:
 * the fetch handler is a plain network pass-through. Keep the payload parsing
 * in sync with src/lib/portal/pwa.ts (covered by portal-sw.test.ts). */

var DEFAULT_TITLE = "HisTech Portal";
var DEFAULT_URL = "/portal";

function sameOriginUrl(url) {
  var origin = self.location.origin;
  var fallback = new URL(DEFAULT_URL, origin).href;
  if (typeof url !== "string" || !url) return fallback;
  try {
    var resolved = new URL(url, origin);
    return resolved.origin === origin ? resolved.href : fallback;
  } catch (e) {
    return fallback;
  }
}

function parsePayload(raw) {
  var out = { title: DEFAULT_TITLE, body: "", url: DEFAULT_URL, tag: "" };
  if (!raw) return out;
  var data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return out;
  }
  if (!data || typeof data !== "object") return out;
  ["title", "body", "url", "tag"].forEach(function (k) {
    if (typeof data[k] === "string" && data[k]) out[k] = data[k];
  });
  return out;
}

self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
});

// Pass-through: required for installability, intentionally no caching.
self.addEventListener("fetch", function () {});

self.addEventListener("push", function (event) {
  var raw;
  try {
    raw = event.data ? event.data.text() : "";
  } catch (e) {
    raw = "";
  }
  var p = parsePayload(raw);
  var options = {
    body: p.body,
    icon: "/portal-icons/icon-192.png?v=2",
    badge: "/portal-icons/badge-96.png",
    data: { url: sameOriginUrl(p.url) },
  };
  if (p.tag) options.tag = p.tag;
  event.waitUntil(self.registration.showNotification(p.title, options));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var target = sameOriginUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c.url.indexOf(self.location.origin) === 0 && "focus" in c) {
          return c.focus().then(function (focused) {
            return "navigate" in focused ? focused.navigate(target) : focused;
          });
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
