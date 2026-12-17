import { describe, expect, it } from "vitest";
import { checkEnv } from "./env";

const COMPLETE = {
  DB_CONNECTION_URI: "postgres://user:hunter2@host/db",
  GOOGLECLIENT_ID: "id",
  GOOGLECLIENT_SECRET: "secret-value",
  NEXTAUTH_SECRET: "another-secret",
  NEXTAUTH_URL: "http://localhost:3000",
};

const messageFor = (env: Record<string, string | undefined>) => {
  try {
    checkEnv(env);
  } catch (error) {
    return (error as Error).message;
  }
  return null;
};

describe("checkEnv", () => {
  it("accepts a complete configuration", () => {
    expect(messageFor(COMPLETE)).toBeNull();
  });

  it("names every missing or blank setting at once", () => {
    expect(
      messageFor({ ...COMPLETE, GOOGLECLIENT_ID: undefined, NEXTAUTH_SECRET: "  " }),
    ).toContain("GOOGLECLIENT_ID, NEXTAUTH_SECRET");
  });

  it("never puts a configured value in the message", () => {
    const message = messageFor({ ...COMPLETE, GOOGLECLIENT_ID: "" });
    expect(message).toContain("GOOGLECLIENT_ID");
    expect(message).not.toMatch(/hunter2|secret-value|another-secret/);
  });

  it("does not need NEXTAUTH_URL on Vercel, which provides the address itself", () => {
    const env = { ...COMPLETE, NEXTAUTH_URL: undefined };
    expect(messageFor(env)).toContain("NEXTAUTH_URL");
    expect(messageFor({ ...env, VERCEL: "1" })).toBeNull();
  });
});
