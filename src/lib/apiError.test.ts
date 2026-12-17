import { test } from "vitest";
import assert from "node:assert/strict";
import { z } from "zod";
import {
  InvalidJsonError,
  UnauthorizedError,
  readJsonBody,
  toErrorResponse,
} from "./apiError.ts";

/** Runs fn with console.error captured, returning the captured calls. */
function captureConsoleError(fn: () => void): unknown[][] {
  const original = console.error;
  const calls: unknown[][] = [];
  console.error = (...args: unknown[]) => {
    calls.push(args);
  };
  try {
    fn();
  } finally {
    console.error = original;
  }
  return calls;
}

test("UnauthorizedError maps to 401", async () => {
  const res = toErrorResponse(new UnauthorizedError());
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { success: false, error: "Unauthorized" });
});

test("a plain Error whose message is 'Unauthorized' is NOT treated as auth (500)", () => {
  let status = 0;
  captureConsoleError(() => {
    status = toErrorResponse(new Error("Unauthorized")).status;
  });
  assert.equal(status, 500);
});

test("ZodError maps to 400 with field issues", async () => {
  const schema = z.object({ amount: z.number().positive("Amount must be positive") });
  const parsed = schema.safeParse({ amount: -1 });
  assert.equal(parsed.success, false);
  const res = toErrorResponse(parsed.error);
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), {
    success: false,
    error: "Validation failed",
    issues: { amount: ["Amount must be positive"] },
  });
});

test("root-level zod issues are grouped under _form", async () => {
  const parsed = z.object({ a: z.string() }).safeParse("not an object");
  assert.equal(parsed.success, false);
  const body = await toErrorResponse(parsed.error).json();
  assert.ok(Array.isArray(body.issues._form));
});

test("readJsonBody: malformed request body maps to 400", async () => {
  const req = new Request("http://x.test", { method: "POST", body: "{bad" });
  let err: unknown;
  try {
    await readJsonBody(req);
  } catch (e) {
    err = e;
  }
  assert.ok(err instanceof InvalidJsonError);
  const res = toErrorResponse(err);
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { success: false, error: "Invalid JSON body" });
});

test("readJsonBody returns the parsed body", async () => {
  const req = new Request("http://x.test", { method: "POST", body: '{"a":1}' });
  assert.deepEqual(await readJsonBody(req), { a: 1 });
});

test("a SyntaxError from elsewhere is a server error (500), not a client 400", () => {
  let status = 0;
  captureConsoleError(() => {
    status = toErrorResponse(new SyntaxError("Unexpected token")).status;
  });
  assert.equal(status, 500);
});

test("unknown errors map to a generic 500 and never leak the message", async () => {
  let res: Response | undefined;
  captureConsoleError(() => {
    const pgLike = Object.assign(new Error('invalid input syntax for type uuid: "secret@x.com"'), {
      code: "22P02",
    });
    res = toErrorResponse(pgLike, "POST /api/expenses");
  });
  assert.ok(res);
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { success: false, error: "Internal Server Error" });
});

test("server log for database errors omits message/detail (may contain user data)", () => {
  const calls = captureConsoleError(() => {
    const pgLike = Object.assign(new Error('value "secret@x.com" is bad'), {
      code: "23505",
      detail: "Key (email)=(secret@x.com) already exists.",
    });
    toErrorResponse(pgLike, "POST /api/expenses");
  });
  assert.equal(calls.length, 1);
  const logged = JSON.stringify(calls[0]);
  assert.ok(!logged.includes("secret@x.com"), `log leaked user data: ${logged}`);
  assert.ok(logged.includes("23505"));
  assert.ok(logged.includes("POST /api/expenses"));
});

test("non-Error throwables map to 500", () => {
  let status = 0;
  captureConsoleError(() => {
    status = toErrorResponse("boom").status;
  });
  assert.equal(status, 500);
});
