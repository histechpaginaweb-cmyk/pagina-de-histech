import { describe, expect, it } from "vitest";
import {
  isIosDevice,
  isStandaloneDisplay,
  parsePushPayload,
  safeSameOriginUrl,
  urlBase64ToUint8Array,
} from "./pwa";

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IPAD_DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
const MAC_UA = IPAD_DESKTOP_UA;

describe("isIosDevice", () => {
  it("detects iPhone", () => {
    expect(isIosDevice(IPHONE_UA, 5)).toBe(true);
  });
  it("detects iPadOS that reports a Mac user agent via touch points", () => {
    expect(isIosDevice(IPAD_DESKTOP_UA, 5)).toBe(true);
  });
  it("does not flag a real Mac or Android", () => {
    expect(isIosDevice(MAC_UA, 0)).toBe(false);
    expect(isIosDevice(ANDROID_UA, 5)).toBe(false);
  });
});

describe("isStandaloneDisplay", () => {
  it("is true for display-mode standalone", () => {
    expect(isStandaloneDisplay({ mediaStandalone: true })).toBe(true);
  });
  it("is true for iOS navigator.standalone", () => {
    expect(isStandaloneDisplay({ mediaStandalone: false, navigatorStandalone: true })).toBe(true);
  });
  it("is false in a normal browser tab", () => {
    expect(isStandaloneDisplay({ mediaStandalone: false })).toBe(false);
    expect(isStandaloneDisplay({})).toBe(false);
  });
});

describe("urlBase64ToUint8Array", () => {
  it("decodes url-safe base64 without padding", () => {
    // bytes 0xfb 0xff 0xfe -> "-__-" in base64url
    expect(Array.from(urlBase64ToUint8Array("-__-"))).toEqual([0xfb, 0xff, 0xfe]);
  });
  it("adds missing padding", () => {
    expect(Array.from(urlBase64ToUint8Array("aGk"))).toEqual([104, 105]);
  });
});

describe("safeSameOriginUrl", () => {
  const origin = "https://histech.example";
  it("keeps same-origin relative paths", () => {
    expect(safeSameOriginUrl("/portal/admin/tickets/1", origin)).toBe(
      "https://histech.example/portal/admin/tickets/1",
    );
  });
  it("keeps absolute same-origin urls", () => {
    expect(safeSameOriginUrl("https://histech.example/portal", origin)).toBe(
      "https://histech.example/portal",
    );
  });
  it("falls back to /portal for foreign or invalid urls", () => {
    expect(safeSameOriginUrl("https://evil.example/x", origin)).toBe("https://histech.example/portal");
    expect(safeSameOriginUrl("javascript:alert(1)", origin)).toBe("https://histech.example/portal");
    expect(safeSameOriginUrl(undefined, origin)).toBe("https://histech.example/portal");
  });
});

describe("parsePushPayload", () => {
  it("parses a full payload", () => {
    expect(
      parsePushPayload(JSON.stringify({ title: "T", body: "B", url: "/portal/x", tag: "ticket-1" })),
    ).toEqual({ title: "T", body: "B", url: "/portal/x", tag: "ticket-1" });
  });
  it("falls back to defaults on invalid JSON", () => {
    const p = parsePushPayload("not json");
    expect(p.title).toBe("HisTech Portal");
    expect(p.url).toBe("/portal");
  });
  it("falls back to defaults on empty or non-object data", () => {
    expect(parsePushPayload(undefined).title).toBe("HisTech Portal");
    expect(parsePushPayload("42").title).toBe("HisTech Portal");
  });
  it("ignores non-string fields", () => {
    const p = parsePushPayload(JSON.stringify({ title: 5, body: null, url: {}, tag: [] }));
    expect(p.title).toBe("HisTech Portal");
    expect(p.body).toBe("");
    expect(p.url).toBe("/portal");
  });
});
