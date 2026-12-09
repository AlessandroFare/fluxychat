# @fluxy-chat/auth

## 0.1.2 (2026-12-09)

### Changed

- Added prepublishOnly manifest verification; included in the publish pipeline and manifest guard.

## 0.1.1 (2026-10-11)

### Changed

- Token route helpers share `createFluxyTokenRoute` so Clerk / Auth.js / Better Auth / Lucia / Supabase / OIDC mint the same member JWT shape.
