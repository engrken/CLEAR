import test from "node:test";
import assert from "node:assert/strict";
import {
  InvalidRequestBodyError,
  isSameOriginRequest,
  readJsonBodyLimited,
  readRequestBodyBytesLimited,
  RequestBodyTooLargeError,
} from "../../lib/request-body.ts";

const url = "https://clear.example.test/api/auth/send-otp";

test("bounded reader accepts valid JSON within the byte limit", async () => {
  const request = new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "admin@example.edu" }),
  });
  assert.deepEqual(await readJsonBodyLimited(request, 2048), {
    email: "admin@example.edu",
  });
});

test("bounded reader rejects oversized streamed JSON bodies", async () => {
  const request = new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: "x".repeat(2100) }),
  });
  await assert.rejects(
    readJsonBodyLimited(request, 2048),
    RequestBodyTooLargeError,
  );
});

test("bounded reader rejects invalid JSON and empty bodies", async () => {
  const invalid = new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{invalid",
  });
  await assert.rejects(readJsonBodyLimited(invalid, 2048), InvalidRequestBodyError);

  const empty = new Request(url, { method: "POST" });
  await assert.rejects(readJsonBodyLimited(empty, 2048), InvalidRequestBodyError);
});

test("raw request reader accepts bounded multipart bytes without decoding them", async () => {
  const payload = new Uint8Array([0, 1, 2, 255, 10]);
  const request = new Request(url, { method: "POST", body: payload });
  assert.deepEqual(
    Array.from(await readRequestBodyBytesLimited(request, 16)),
    Array.from(payload),
  );
});

test("raw request reader rejects oversized multipart request bodies", async () => {
  const request = new Request(url, {
    method: "POST",
    body: new Uint8Array(1025),
  });
  await assert.rejects(
    readRequestBodyBytesLimited(request, 1024),
    RequestBodyTooLargeError,
  );
});

test("restore origin guard accepts only the request's exact origin", () => {
  assert.equal(isSameOriginRequest(new Request(url, {
    method: "POST",
    headers: { origin: "https://clear.example.test" },
  })), true);
  assert.equal(isSameOriginRequest(new Request(url, {
    method: "POST",
    headers: { origin: "https://evil.clear.example.test" },
  })), false);
  assert.equal(isSameOriginRequest(new Request(url, { method: "POST" })), false);
});

test("restore route enforces origin and streams the full multipart cap before parsing", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync(new URL("../../app/api/restore/route.ts", import.meta.url), "utf8");
  assert.match(route, /if \(!isSameOriginRequest\(req\)\)/);
  assert.match(route, /readRequestBodyBytesLimited\(req, MAX_REQUEST_BYTES\)/);
  assert.match(route, /boundedRequest\.formData\(\)/);
  assert.doesNotMatch(route, /const form = await req\.formData\(\)/);
});


test("2 KB JSON limits count UTF-8 bytes rather than JavaScript characters", async () => {
  const body = JSON.stringify({ data: "é".repeat(1100) });
  assert.ok(body.length < 2048, "fixture must be below the character limit");
  assert.ok(new TextEncoder().encode(body).byteLength > 2048, "fixture must exceed the byte limit");
  const request = new Request(url, { method: "POST", body });
  await assert.rejects(readJsonBodyLimited(request, 2048), RequestBodyTooLargeError);
});

test("every Global Admin OTP HTTP entry point applies a streaming byte cap", async () => {
  const { readFileSync } = await import("node:fs");
  const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

  const dedicated = source("../../app/api/auth/send-otp/route.ts");
  const entityAdmin = source("../../app/api/entity-admin/login/route.ts");
  const mobileHttp = source("../../lib/mobile/http.ts");
  const mobileOtp = source("../../app/api/mobile/global/auth/request-code/route.ts");
  const departmentOtp = source("../../app/api/department/[department]/auth/request-code/route.ts");

  assert.match(dedicated, /readJsonBodyLimited\\(request, MAX_REQUEST_BYTES\\)/);
  assert.match(entityAdmin, /readJsonBodyLimited\\(req, MAX_REQUEST_BYTES\\)/);
  assert.match(entityAdmin, /RequestBodyTooLargeError/);
  assert.doesNotMatch(entityAdmin, /req\\.json\\(\\)/);
  assert.match(mobileHttp, /maxBytes = MAX_JSON_BYTES/);
  assert.match(mobileHttp, /readUtf8BodyLimited\\(req, maxBytes\\)/);
  assert.match(mobileOtp, /readJson<\\{\\s*email:\\s*string\\s*\\}>\\(req,\\s*2048\\)/);
  assert.match(departmentOtp, /readJsonBodyLimited\\(request, MAX_REQUEST_BYTES\\)/);
  assert.match(departmentOtp, /RequestBodyTooLargeError/);
  assert.doesNotMatch(departmentOtp, /request\\.text\\(\\)/);
});
