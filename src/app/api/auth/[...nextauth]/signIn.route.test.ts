// Sign-in rules against a real Postgres; see bills.route.test.ts for how to run.
import type { Account, Profile, User } from "next-auth";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetTestDb } from "@/test/testDb";

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)("Google sign-in (Postgres)", () => {
  let pool: typeof import("@/lib/db").pool;
  let authOptions: typeof import("./route").authOptions;

  const EMAIL = "new.person@example.test";
  const signIn = async (profile: Record<string, unknown>, name = "New Person") =>
    authOptions.callbacks!.signIn!({
      user: { id: "google-1", name, email: EMAIL } as User,
      account: { provider: "google", type: "oauth", providerAccountId: "google-1" } as Account,
      profile: { sub: "google-1", email: EMAIL, ...profile } as Profile,
    });
  const users = async () =>
    (await pool.query("SELECT name, email, budget FROM users ORDER BY email")).rows;

  beforeAll(async () => {
    process.env.DB_CONNECTION_URI = TEST_DB;
    ({ pool } = await import("@/lib/db"));
    ({ authOptions } = await import("./route"));
    await resetTestDb(pool, []);
  });
  beforeEach(async () => {
    await pool.query("DELETE FROM users");
  });
  afterAll(async () => {
    await pool?.end();
  });

  it("creates the user on a first sign-in with a verified email", async () => {
    expect(await signIn({ email_verified: true })).toBe(true);
    expect(await users()).toEqual([{ name: "New Person", email: EMAIL, budget: "0.00" }]);
  });

  it("creates one user when first sign-ins arrive together", async () => {
    // This lock lets every request read but holds back inserts, so all of them
    // have seen "no such user" by the time the first insert goes through.
    const blocker = await pool.connect();
    await blocker.query("BEGIN; LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE");
    const attempts = Promise.all(
      Array.from({ length: 8 }, () => signIn({ email_verified: true }).catch(() => "failed")),
    );
    await vi.waitFor(async () => {
      const waiting = await blocker.query(
        "SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND relation = 'users'::regclass",
      );
      expect(waiting.rows[0].n).toBe(8);
    }, 5000);
    await blocker.query("COMMIT");
    blocker.release();

    expect(await attempts).toEqual(Array(8).fill(true));
    expect(await users()).toHaveLength(1);
  });

  it("leaves a returning user's data alone", async () => {
    await signIn({ email_verified: true });
    await pool.query("UPDATE users SET budget = 5000");
    expect(await signIn({ email_verified: true }, "Renamed")).toBe(true);
    expect(await users()).toEqual([{ name: "New Person", email: EMAIL, budget: "5000.00" }]);
  });

  it.each([{ email_verified: false }, {}])(
    "refuses an email Google has not verified: %j",
    async (profile) => {
      expect(await signIn(profile)).toBe(false);
      expect(await users()).toEqual([]);
    },
  );
});
