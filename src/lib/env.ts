const REQUIRED = [
  "DB_CONNECTION_URI",
  "GOOGLECLIENT_ID",
  "GOOGLECLIENT_SECRET",
  "NEXTAUTH_SECRET",
  "NEXTAUTH_URL",
];

/** Throws one error naming every missing setting. Never includes any values. */
export function checkEnv(env: Record<string, string | undefined>) {
  const missing = REQUIRED.filter(
    // On Vercel, next-auth takes the address from the deployment.
    (name) => !env[name]?.trim() && !(name === "NEXTAUTH_URL" && env.VERCEL),
  );
  if (missing.length > 0) {
    throw new Error(
      `Missing settings: ${missing.join(", ")}. Add them to .env.local, or to the hosting provider's environment variables.`,
    );
  }
}
