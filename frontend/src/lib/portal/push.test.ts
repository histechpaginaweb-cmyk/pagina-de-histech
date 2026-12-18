import { describe, expect, it } from "vitest";
import { getPushSupport, resolvePushState, toSubscriptionBody } from "./push";

const full = { hasServiceWorker: true, hasPushManager: true, hasNotification: true };

describe("getPushSupport", () => {
  it("is supported when every API exists", () => {
    expect(getPushSupport({ ...full, ios: false, standalone: false })).toBe("supported");
  });
  it("asks iOS Safari tabs to install the app first", () => {
    // iOS exposes no PushManager outside an installed PWA.
    expect(
      getPushSupport({ hasServiceWorker: true, hasPushManager: false, hasNotification: false, ios: true, standalone: false }),
    ).toBe("ios-install-required");
  });
  it("is supported on an installed iOS app", () => {
    expect(getPushSupport({ ...full, ios: true, standalone: true })).toBe("supported");
  });
  it("is unsupported when APIs are missing on other platforms", () => {
    expect(getPushSupport({ ...full, hasPushManager: false, ios: false, standalone: false })).toBe("unsupported");
    expect(getPushSupport({ ...full, hasServiceWorker: false, ios: false, standalone: false })).toBe("unsupported");
  });
});

describe("resolvePushState", () => {
  it("passes through unsupported kinds", () => {
    expect(resolvePushState("unsupported", "default", false)).toBe("unsupported");
    expect(resolvePushState("ios-install-required", "default", false)).toBe("ios-install-required");
  });
  it("reports denied before anything else", () => {
    expect(resolvePushState("supported", "denied", true)).toBe("denied");
  });
  it("is on only with granted permission and a subscription", () => {
    expect(resolvePushState("supported", "granted", true)).toBe("on");
    expect(resolvePushState("supported", "granted", false)).toBe("off");
    expect(resolvePushState("supported", "default", true)).toBe("off");
  });
});

describe("toSubscriptionBody", () => {
  it("accepts a complete subscription JSON", () => {
    const json = { endpoint: "https://push.example/1", expirationTime: null, keys: { p256dh: "a", auth: "b" } };
    expect(toSubscriptionBody(json)).toEqual({ endpoint: "https://push.example/1", keys: { p256dh: "a", auth: "b" } });
  });
  it("rejects incomplete subscriptions", () => {
    expect(toSubscriptionBody({ endpoint: "https://x" })).toBeNull();
    expect(toSubscriptionBody({ endpoint: "https://x", keys: { p256dh: "a" } })).toBeNull();
    expect(toSubscriptionBody(null)).toBeNull();
  });
});
