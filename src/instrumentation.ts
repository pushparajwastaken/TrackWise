import { checkEnv } from "./lib/env";

// Next.js runs this once when a server starts (not during a build), so a
// missing setting is reported there instead of as a confusing failure later.
export function register() {
  checkEnv(process.env);
}
