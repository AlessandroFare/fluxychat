# @fluxy-chat/config

Type-safe **`fluxy.config.ts`** authoring for FluxyChat: room authz, middleware, and client defaults.

## Install

```bash
pnpm add -D @fluxy-chat/config
```

## Quick start

Create `fluxy.config.ts` at your worker project root:

```ts
import { defineConfig, allow, block, defineMiddleware, allowPublish } from "@fluxy-chat/config";

const moderate = defineMiddleware("publish", (ctx) => {
  if (!ctx.capabilities.publish) {
    return { action: "block", reason: "You cannot post here." };
  }
  return allowPublish();
});

export default defineConfig({
  client: {
    readOn: "visible",
    wsCache: "on",
    historyLimit: 50,
  },
  rooms: {
    "support-*": {
      anonymous: false,
      authz: (ctx) => (ctx.anonymous ? block("Sign in first.") : allow({ publish: true })),
      onPublish: [moderate.handler],
    },
    "room-*": { anonymous: true, onPublish: [moderate.handler] },
  },
});
```

Wire it in the Worker (this repo: `apps/worker/fluxy.config.js` → bundled by Wrangler).

## What you can configure

| Area | Typical hosted SDK | Fluxy field |
|------|---------------------|-------------|
| Room templates `room-*` | Channel patterns | `rooms` |
| Anonymous access | Guest connect | `rooms.*.anonymous` |
| Connect authz | Join rules | `rooms.*.authz` |
| Message middleware | Pre-send hooks | `rooms.*.onPublish` |
| Disconnect hooks | Cleanup | `rooms.*.disconnect` |
| SDK defaults | None | `client` (via `GET /config/client`) |

## Client defaults

The worker exposes merged defaults:

```
GET /config/client
→ { client: { readOn, wsCache, historyLimit, ... }, source: "fluxy.config" }
```

Use in your app to align `useChat` options with server policy.

## Hosted overlay

`toHostedOverlay(config)` drops callbacks. `PUT /admin/projects/:id/publish-config` (CLI: `pnpm fluxy:deploy`) applies deny list, guest publish, `iotAutoAgentId`, and per-room templates plus extension slots. Callbacks in `rooms.*.onPublish` still run only inside a Worker you deploy.

## Self-hosted execution

Fluxy runs your config callbacks **inside your Worker**. You own execution and secrets (Wrangler vars / secrets).
