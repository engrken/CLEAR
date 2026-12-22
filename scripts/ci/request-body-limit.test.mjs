import test from "node:test";
import assert from "node:assert/strict";
import {
  InvalidRequestBodyError,
  readJsonBodyLimited,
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

test("bounded reader rejects oversized streamed bodies", async () => {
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
