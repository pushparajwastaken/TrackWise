import { ZodError } from "zod";

/** Thrown by getSession() when there is no authenticated user. */
export class UnauthorizedError extends Error {
  constructor() {
    super("Unauthorized");
    this.name = "UnauthorizedError";
  }
}

/** Thrown by readJsonBody() when the request body is not valid JSON. */
export class InvalidJsonError extends Error {
  constructor() {
    super("Invalid JSON body");
    this.name = "InvalidJsonError";
  }
}

/** req.json() that reports malformed input as a client error (400), not a 500. */
export async function readJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new InvalidJsonError();
  }
}

function errorBody(error: string, status: number, extra: Record<string, unknown> = {}) {
  return Response.json({ success: false, error, ...extra }, { status });
}

function groupIssues(err: ZodError): Record<string, string[]> {
  const issues: Record<string, string[]> = {};
  for (const issue of err.issues) {
    const key = issue.path.length ? issue.path.join(".") : "_form";
    (issues[key] ??= []).push(issue.message);
  }
  return issues;
}

/**
 * Maps any thrown value to a uniform JSON error response that never leaks
 * internals: 401 Unauthorized, 400 validation / bad JSON body (via readJsonBody),
 * otherwise a generic 500.
 * The server log for 500s carries only the context, error name and pg code —
 * never the message/detail, which can echo user data.
 */
export function toErrorResponse(err: unknown, context = "api"): Response {
  if (err instanceof UnauthorizedError) {
    return errorBody("Unauthorized", 401);
  }
  if (err instanceof ZodError) {
    return errorBody("Validation failed", 400, { issues: groupIssues(err) });
  }
  if (err instanceof InvalidJsonError) {
    return errorBody("Invalid JSON body", 400);
  }
  const name = err instanceof Error ? err.name : typeof err;
  const code =
    typeof err === "object" && err !== null && "code" in err ? String((err as { code: unknown }).code) : undefined;
  console.error(`[${context}] request failed`, { name, code });
  return errorBody("Internal Server Error", 500);
}
