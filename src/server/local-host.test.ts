import { describe, expect, it } from "vitest";
import { checkLocalHost } from "./http";
import { isLocalHostHeader, isLocalMode } from "./local-host";

/** A request with an explicit Host header (undici does not derive one from the URL). */
function requestTo(url: string): Request {
  return new Request(url, { headers: { host: new URL(url).host } });
}

describe("isLocalHostHeader", () => {
  // If this fails: the local guard rejects the machine's own addresses,
  // so the printed localhost URL stops working (with or without a port).
  it("accepts localhost, 127.0.0.1 and [::1], with optional ports and any case", () => {
    for (const host of [
      "localhost",
      "localhost:3000",
      "LOCALHOST:3000",
      "127.0.0.1",
      "127.0.0.1:8080",
      "[::1]",
      "[::1]:3000",
    ]) {
      expect(isLocalHostHeader(host), host).toBe(true);
    }
  });

  // If this fails: a rebinding/foreign name reaches the local app, letting
  // another web page drive Ideator and its sign-in CLIs from the browser.
  it("rejects foreign, look-alike and subdomain hosts", () => {
    for (const host of [
      "evil.example.com",
      "evil.example.com:3000",
      "192.168.1.5",
      "foo.localhost",
      "localhost.evil.example.com",
      "127.0.0.1.evil.example.com",
      "localhost.",
      "[::2]",
      "[127.0.0.1]",
    ]) {
      expect(isLocalHostHeader(host), host).toBe(false);
    }
  });

  // If this fails: a malformed Host (missing, unbracketed IPv6, bad port)
  // slips past parsing quirks into a local-name match.
  it("rejects missing, empty and malformed hosts", () => {
    for (const host of [null, "", "   ", "::1", "[::1", "[::1]junk", "localhost:", "localhost:abc", "localhost:3000:80", "localhost:99999"]) {
      expect(isLocalHostHeader(host), String(host)).toBe(false);
    }
  });
});

describe("local mode", () => {
  // If this fails: start.mjs cannot reliably switch the guard on, or a
  // stray value switches it on for a hosted deployment.
  it("is on only for IDEATOR_LOCAL=1", () => {
    expect(isLocalMode({ IDEATOR_LOCAL: "1" })).toBe(true);
    expect(isLocalMode({})).toBe(false);
    expect(isLocalMode({ IDEATOR_LOCAL: "true" })).toBe(false);
    expect(isLocalMode({ IDEATOR_LOCAL: "0" })).toBe(false);
  });
});

describe("checkLocalHost", () => {
  // If this fails: API routes (which run this check) accept a rebinding
  // Host in local mode and a foreign page can call them.
  it("rejects a foreign Host when local mode is on", () => {
    const prev = process.env.IDEATOR_LOCAL;
    process.env.IDEATOR_LOCAL = "1";
    try {
      expect(() => checkLocalHost(requestTo("http://evil.example.com/api/providers"))).toThrow(
        expect.objectContaining({ code: "unauthorized", status: 403 }),
      );
      expect(() => checkLocalHost(requestTo("http://localhost:3000/api/providers"))).not.toThrow();
      expect(() => checkLocalHost(requestTo("http://127.0.0.1:3000/api/providers"))).not.toThrow();
      expect(() => checkLocalHost(requestTo("http://[::1]:3000/api/providers"))).not.toThrow();
    } finally {
      if (prev === undefined) delete process.env.IDEATOR_LOCAL;
      else process.env.IDEATOR_LOCAL = prev;
    }
  });

  // If this fails: hosted deployments (local mode off) start rejecting
  // their real domain names.
  it("is inert when local mode is off", () => {
    const prev = process.env.IDEATOR_LOCAL;
    delete process.env.IDEATOR_LOCAL;
    try {
      expect(() => checkLocalHost(requestTo("http://ideator.example.com/api/providers"))).not.toThrow();
    } finally {
      if (prev !== undefined) process.env.IDEATOR_LOCAL = prev;
    }
  });
});
