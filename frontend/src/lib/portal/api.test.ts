import { afterEach, describe, expect, it, vi } from "vitest";
import { PortalApiError, portalApi } from "./api";

function respond(status: number, body: string) {
  vi.stubGlobal("fetch", async () => new Response(body, { status }));
}

afterEach(() => vi.unstubAllGlobals());

describe("portalFetch non-JSON bodies", () => {
  it("keeps the status of an HTML error page", async () => {
    respond(404, "<!DOCTYPE html><pre>Cannot POST /api/portal/push/test</pre>");
    const error = await portalApi.post("/push/test", {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PortalApiError);
    expect((error as PortalApiError).status).toBe(404);
  });
  it("still throws SyntaxError for a non-JSON success body", async () => {
    respond(200, "<html></html>");
    await expect(portalApi.get("/x")).rejects.toBeInstanceOf(SyntaxError);
  });
});
