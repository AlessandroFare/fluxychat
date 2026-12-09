# @fluxy-chat/core

Framework-agnostic primitives shared by `@fluxy-chat/sdk` (web) and
`@fluxy-chat/react-native-sdk`: errors, connection state, message history and
delivery helpers, templates, room REST helpers, E2E envelopes, streaming edit
batching, the outbox processor and the platform port.

No React, no DOM required. Platform capabilities (storage, base64, text codec,
WebSocket, crypto, visibility) are injected through `FluxyPlatform`
(`@fluxy-chat/core/platform`); `browserPlatform` is the feature-detected default.
