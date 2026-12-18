import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

// Runs the real public/portal-sw.js in a sandbox with a fake service worker scope.
function loadSw() {
  const source = readFileSync(
    fileURLToPath(new URL("../../../public/portal-sw.js", import.meta.url)),
    "utf8",
  );
  const handlers: Record<string, (e: any) => void> = {};
  const shown: Array<{ title: string; options: any }> = [];
  const opened: string[] = [];
  const self: any = {
    location: { origin: "https://histech.example" },
    addEventListener: (type: string, fn: (e: any) => void) => {
      handlers[type] = fn;
    },
    skipWaiting: vi.fn(),
    clients: {
      claim: vi.fn(),
      matchAll: vi.fn(async () => []),
      openWindow: vi.fn(async (u: string) => {
        opened.push(u);
      }),
    },
    registration: {
      showNotification: vi.fn(async (title: string, options: any) => {
        shown.push({ title, options });
      }),
    },
  };
  vm.runInNewContext(source, { self, URL, JSON, Promise });
  return { self, handlers, shown, opened };
}

describe("portal-sw.js", () => {
  it("registers install, activate, fetch, push and notificationclick handlers", () => {
    const { handlers } = loadSw();
    for (const t of ["install", "activate", "fetch", "push", "notificationclick"]) {
      expect(typeof handlers[t]).toBe("function");
    }
  });

  it("shows a notification from the push payload", async () => {
    const { handlers, shown } = loadSw();
    let p: Promise<unknown> = Promise.resolve();
    handlers.push({
      data: { text: () => JSON.stringify({ title: "Nuevo ticket", body: "Cuerpo", url: "/portal/admin/tickets/9", tag: "t9" }) },
      waitUntil: (x: Promise<unknown>) => (p = x),
    });
    await p;
    expect(shown[0].title).toBe("Nuevo ticket");
    expect(shown[0].options.body).toBe("Cuerpo");
    expect(shown[0].options.tag).toBe("t9");
    expect(shown[0].options.data.url).toBe("https://histech.example/portal/admin/tickets/9");
  });

  it("still notifies when the payload is malformed", async () => {
    const { handlers, shown } = loadSw();
    let p: Promise<unknown> = Promise.resolve();
    handlers.push({ data: { text: () => "garbage" }, waitUntil: (x: Promise<unknown>) => (p = x) });
    await p;
    expect(shown[0].title).toBe("HisTech Portal");
  });

  it("opens a window on click when no client is open, same-origin only", async () => {
    const { handlers, opened } = loadSw();
    let p: Promise<unknown> = Promise.resolve();
    const close = vi.fn();
    handlers.notificationclick({
      notification: { close, data: { url: "https://evil.example/x" } },
      waitUntil: (x: Promise<unknown>) => (p = x),
    });
    await p;
    expect(close).toHaveBeenCalled();
    expect(opened).toEqual(["https://histech.example/portal"]);
  });

  it("focuses and navigates an existing client", async () => {
    const { self, handlers, opened } = loadSw();
    const client = {
      url: "https://histech.example/portal/dashboard",
      focus: vi.fn(async () => client),
      navigate: vi.fn(async () => client),
    };
    self.clients.matchAll = vi.fn(async () => [client]);
    let p: Promise<unknown> = Promise.resolve();
    handlers.notificationclick({
      notification: { close: vi.fn(), data: { url: "/portal/admin/tickets/3" } },
      waitUntil: (x: Promise<unknown>) => (p = x),
    });
    await p;
    expect(client.focus).toHaveBeenCalled();
    expect(client.navigate).toHaveBeenCalledWith("https://histech.example/portal/admin/tickets/3");
    expect(opened).toEqual([]);
  });
});
