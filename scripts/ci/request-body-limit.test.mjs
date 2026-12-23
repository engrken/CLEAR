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
