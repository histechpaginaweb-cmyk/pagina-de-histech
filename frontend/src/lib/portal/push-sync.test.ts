import { afterEach, describe, expect, it, vi } from "vitest";
import { PortalApiError } from "./api";
import { urlBase64ToUint8Array } from "./pwa";
import {
  describePushError,
  disablePush,
  enablePush,
  isSameServerKey,
  PushSetupError,
  sendTestPush,
  syncPushOnLoad,
  type PushDeps,
  type PushSubscriptionLike,
} from "./push-sync";

const KEY = "BPublicKeyAAAA";
const OTHER_KEY = "BOlderKeyBBBBB";
const bytes = (key: string) => urlBase64ToUint8Array(key).buffer;

function fakeSubscription(endpoint: string, key: string | null, log: string[]): PushSubscriptionLike {
  return {
    endpoint,
    options: { applicationServerKey: key === null ? null : bytes(key) },
    toJSON: () => ({ endpoint, keys: { p256dh: "p", auth: "a" } }),
    unsubscribe: async () => {
      log.push(`unsubscribe ${endpoint}`);
      return true;
    },
  };
}

type Setup = {
  existing?: string | null | false;
  publicKey?: string | null;
  fail?: Partial<Record<"get" | "post" | "del" | "subscribe" | "test", unknown>>;
  testResponse?: unknown;
};

function setup({ existing = false, publicKey = KEY, fail = {}, testResponse }: Setup = {}) {
  const log: string[] = [];
  let current = existing === false ? null : fakeSubscription("https://push.test/old", existing, log);
  const deps: PushDeps = {
    serviceWorkerReady: async () => ({
      pushManager: {
        getSubscription: async () => current,
        subscribe: async () => {
          log.push("subscribe");
          if (fail.subscribe) throw fail.subscribe;
          current = fakeSubscription("https://push.test/new", KEY, log);
          return current;
        },
      },
    }),
    api: {
      get: async <T>(path: string) => {
        log.push(`GET ${path}`);
        if (fail.get) throw fail.get;
        return { publicKey } as T;
      },
      post: async <T>(path: string, body?: unknown) => {
        log.push(`POST ${path} ${(body as { endpoint: string }).endpoint}`);
        if (path === "/push/test") {
          if (fail.test) throw fail.test;
          return testResponse as T;
        }
        if (fail.post) throw fail.post;
        return { ok: true } as T;
      },
      del: async <T>(path: string, body?: unknown) => {
        log.push(`DELETE ${path} ${(body as { endpoint: string }).endpoint}`);
        if (fail.del) throw fail.del;
        return { ok: true } as T;
      },
    },
  };
  return { deps, log };
}

afterEach(() => vi.useRealTimers());

describe("isSameServerKey", () => {
  it("compares the subscription key bytes with the server key", () => {
    expect(isSameServerKey(bytes(KEY), KEY)).toBe(true);
    expect(isSameServerKey(bytes(OTHER_KEY), KEY)).toBe(false);
    expect(isSameServerKey(new ArrayBuffer(1), KEY)).toBe(false);
  });
  it("treats an unreported key as unknown and keeps it", () => {
    expect(isSameServerKey(null, KEY)).toBe(true);
    expect(isSameServerKey(undefined, KEY)).toBe(true);
  });
});

describe("syncPushOnLoad", () => {
  it("is off without a subscription and never creates one", async () => {
    const { deps, log } = setup();
    expect(await syncPushOnLoad(deps)).toEqual({ status: "off" });
    expect(log).toEqual([]);
  });
  it("is on only after the backend saved the subscription", async () => {
    const { deps, log } = setup({ existing: KEY });
    expect(await syncPushOnLoad(deps)).toEqual({ status: "on" });
    expect(log).toEqual(["GET /push/public-key", "POST /push/subscription https://push.test/old"]);
  });
  it("is off with the reason when saving fails", async () => {
    const { deps } = setup({ existing: KEY, fail: { post: new PortalApiError(500, "x") } });
    const outcome = await syncPushOnLoad(deps);
    expect(outcome.status).toBe("off");
    expect(outcome.error).toContain("500");
  });
  it("reports a server without push keys", async () => {
    const { deps, log } = setup({ existing: KEY, publicKey: null });
    expect(await syncPushOnLoad(deps)).toEqual({ status: "not-configured" });
    expect(log).toEqual(["GET /push/public-key"]);
  });
  it("renews a subscription made with another key", async () => {
    const { deps, log } = setup({ existing: OTHER_KEY });
    expect(await syncPushOnLoad(deps)).toEqual({ status: "on" });
    expect(log).toEqual([
      "GET /push/public-key",
      "unsubscribe https://push.test/old",
      "DELETE /push/subscription https://push.test/old",
      "subscribe",
      "POST /push/subscription https://push.test/new",
    ]);
  });
  it("renews even when deleting the old endpoint fails", async () => {
    const { deps } = setup({ existing: OTHER_KEY, fail: { del: new TypeError("offline") } });
    expect(await syncPushOnLoad(deps)).toEqual({ status: "on" });
  });
  it("keeps a subscription whose key the browser does not report", async () => {
    const { deps, log } = setup({ existing: null });
    expect(await syncPushOnLoad(deps)).toEqual({ status: "on" });
    expect(log).not.toContain("subscribe");
  });
  it("stops waiting for a service worker that never becomes ready", async () => {
    vi.useFakeTimers();
    const { deps } = setup({ existing: KEY });
    const pending = syncPushOnLoad({ ...deps, serviceWorkerReady: () => new Promise(() => {}) });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await pending).toEqual({ status: "off", error: describePushError(new PushSetupError("sw-timeout")) });
  });
});

describe("enablePush", () => {
  it("asks for permission synchronously, before anything else", async () => {
    const { deps, log } = setup();
    const pending = enablePush(deps, async () => {
      log.push("permission");
      return "granted";
    });
    expect(log).toEqual(["permission"]);
    expect(await pending).toEqual({ status: "on" });
    expect(log).toEqual([
      "permission",
      "GET /push/public-key",
      "subscribe",
      "POST /push/subscription https://push.test/new",
    ]);
  });
  it("stops when permission is not granted", async () => {
    const { deps, log } = setup();
    expect(await enablePush(deps, async () => "denied")).toEqual({ status: "denied" });
    expect(await enablePush(deps, async () => "default")).toEqual({ status: "off" });
    expect(log).toEqual([]);
  });
  it("reports a browser that cannot subscribe", async () => {
    const { deps } = setup({ fail: { subscribe: new Error("AbortError") } });
    expect(await enablePush(deps, async () => "granted")).toEqual({
      status: "off",
      error: describePushError(new PushSetupError("browser")),
    });
  });
});

describe("disablePush", () => {
  it("unsubscribes and removes the endpoint", async () => {
    const { deps, log } = setup({ existing: KEY });
    expect(await disablePush(deps)).toEqual({ status: "off" });
    expect(log).toEqual(["unsubscribe https://push.test/old", "DELETE /push/subscription https://push.test/old"]);
  });
  it("is off with the reason when the backend delete fails", async () => {
    const { deps } = setup({ existing: KEY, fail: { del: new PortalApiError(401, "x") } });
    expect(await disablePush(deps)).toEqual({
      status: "off",
      error: describePushError(new PortalApiError(401, "x")),
    });
  });
});

describe("describePushError", () => {
  it("gives a specific message per failure", () => {
    const messages = [
      new PortalApiError(401, "x"),
      new PortalApiError(403, "x"),
      new PortalApiError(404, "x"),
      new PortalApiError(503, "x"),
      new PushSetupError("sw-timeout"),
      new PushSetupError("browser"),
      new SyntaxError("bad json"),
    ].map(describePushError);
    expect(new Set(messages).size).toBe(messages.length);
    expect(messages[0]).toMatch(/sesión/i);
    expect(messages[1]).toMatch(/permiso/i);
    expect(messages[2]).toMatch(/actualizado/i);
    expect(messages[3]).toContain("503");
    expect(describePushError(new TypeError("offline"))).toBe(messages[6]);
  });
});

describe("sendTestPush", () => {
  const response = (over: object) => ({ configured: true, devices: 1, sent: 1, failed: 0, removed: 0, statusCode: null, ...over });
  const run = (testResponse: unknown) => sendTestPush(setup({ existing: KEY, testResponse }).deps);

  it("posts the current endpoint and explains a sent notification", async () => {
    const { deps, log } = setup({ existing: KEY, testResponse: response({}) });
    expect(await sendTestPush(deps)).toMatch(/enviada.*ajustes/i);
    expect(log).toEqual(["POST /push/test https://push.test/old"]);
  });
  it("explains an unregistered device, a disabled server and a rejection", async () => {
    expect(await run(response({ devices: 0, sent: 0 }))).toMatch(/no está registrado/i);
    expect(await run(response({ configured: false, devices: 0, sent: 0 }))).toMatch(/no están configuradas/i);
    expect(await run(response({ sent: 0, failed: 1, statusCode: 403 }))).toMatch(/rechaz.*403/i);
  });
  it("treats a missing browser subscription as unregistered", async () => {
    const { deps, log } = setup();
    expect(await sendTestPush(deps)).toMatch(/no está registrado/i);
    expect(log).toEqual([]);
  });
  it("maps request failures", async () => {
    const { deps } = setup({ existing: KEY, fail: { test: new PortalApiError(404, "x") } });
    expect(await sendTestPush(deps)).toBe(describePushError(new PortalApiError(404, "x")));
  });
});
