# @fluxy-chat/vue

Vue 3 composables for FluxyChat.

```vue
<script setup lang="ts">
import { useChat } from '@fluxy-chat/vue';
import { FluxyChatClient } from '@fluxy-chat/sdk';

const client = new FluxyChatClient({ baseUrl: import.meta.env.VITE_WORKER_URL, userId: 'u1', token });
const { messages, connected, sendMessage } = useChat({ roomId: 'room-1', client });
</script>
```

See `@fluxy-chat/react` for the React equivalent.

`useChat` exposes the same action surface as the React/Svelte/React Native bindings (shared-core plan §4 rows 1-8): `sendMessage`, `loadHistory`, `loadMore` (`Promise<boolean>`), `setTyping` (intents `composing | away | viewing_thread | idle`), `editMessage`, `sendReaction`, `sendRoomReaction`, `sendReadReceipt`, `deleteMessage`, `invokeAgent`, `stopAgentStream`, `retryMessage`, plus `pendingMessages` / `failedMessages` / `roomReactions` refs. The canonical lists are `FLUXY_USE_CHAT_PARITY_ACTIONS` / `FLUXY_USE_CHAT_PARITY_STATE_KEYS` from `@fluxy-chat/sdk`.
