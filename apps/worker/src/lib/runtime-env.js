/**
 * Dev/test is an explicit opt-in: NODE_ENV must be `development` or `test`.
 * An unset NODE_ENV is a deployed environment, so a missing security secret
 * fails closed instead of silently disabling the check.
 */
export function isExplicitDevEnv(env) {
  const nodeEnv = String(env?.NODE_ENV || "").trim().toLowerCase();
  return nodeEnv === "development" || nodeEnv === "test";
}
