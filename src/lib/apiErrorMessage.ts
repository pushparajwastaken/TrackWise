type IssueMap = Record<string, unknown>;

function formatIssues(issues: IssueMap): string | undefined {
  const parts: string[] = [];
  for (const [field, messages] of Object.entries(issues)) {
    if (!Array.isArray(messages)) continue;
    const first = messages.find((m): m is string => typeof m === "string");
    if (!first) continue;
    parts.push(field === "_form" ? first : `${field}: ${first}`);
  }
  return parts.length ? parts.join("; ") : undefined;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Extracts a human-readable message from an API (axios) error; always returns a string. */
export function getApiErrorMessage(err: unknown, fallback = "Something went wrong"): string {
  const data = isObject(err) && isObject(err.response) ? err.response.data : undefined;
  if (isObject(data)) {
    if (isObject(data.issues)) {
      const msg = formatIssues(data.issues);
      if (msg) return msg;
    }
    if (isObject(data.errors) && isObject(data.errors.fieldErrors)) {
      const msg = formatIssues(data.errors.fieldErrors);
      if (msg) return msg;
    }
    if (typeof data.error === "string" && data.error) return data.error;
    if (typeof data.message === "string" && data.message) return data.message;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}
