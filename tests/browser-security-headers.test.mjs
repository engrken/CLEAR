import { test } from "node:test";
import assert from "node:assert/strict";
import nextConfig from "../next.config.ts";

test("global browser security headers cover every route", async () => {
  const rules = await nextConfig.headers();
  const global = rules.find(rule => rule.source === "/:path*");
  assert.ok(global, "global header rule must be present");
  const headers = Object.fromEntries(global.headers.map(header => [header.key, header.value]));

  assert.equal(headers["Content-Security-Policy"], "base-uri 'self'; object-src 'none'; frame-ancestors 'none'");
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.equal(headers["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.equal(headers["X-Frame-Options"], "DENY");
  assert.equal(nextConfig.poweredByHeader, false);
});

test("sensitive mobile and clearance routes retain no-store and no-referrer", async () => {
  const rules = await nextConfig.headers();
  for (const route of ["/auth/mobile-handoff", "/clearance/verify"]) {
    const rule = rules.find(item => item.source === route);
    assert.ok(rule, route + " header rule must remain present");
    const headers = Object.fromEntries(rule.headers.map(header => [header.key, header.value]));
    assert.equal(headers["Cache-Control"], "private, no-store, max-age=0");
    assert.equal(headers["Referrer-Policy"], "no-referrer");
    assert.equal(headers["X-Robots-Tag"], "noindex, nofollow, noarchive");
  }
});
