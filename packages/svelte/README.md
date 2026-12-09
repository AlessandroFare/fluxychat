# @fluxy-chat/svelte

Svelte 5 bindings for FluxyChat.

```svelte
<script lang="ts">
  import { useChat } from '@fluxy-chat/svelte';
  const chat = useChat({ roomId: 'room-1', client });
</script>

{#each $chat as state}
  <!-- use state.messages -->
{/each}
```

Prefer destructuring via a small wrapper component. See the docs site.

The returned store exposes the same action surface as the React/Vue/React Native bindings (shared-core plan §4 rows 1-8), both on the subscribed state (`$chat.invokeAgent(…)`) and as top-level delegates: `sendMessage`, `loadHistory`, `loadMore` (`Promise<boolean>`), `setTyping` (intents `composing | away | viewing_thread | idle`), `editMessage`, `sendReaction`, `sendRoomReaction`, `sendReadReceipt`, `deleteMessage`, `invokeAgent`, `stopAgentStream`, `retryMessage`, plus live `roomReactions` / `pendingMessages` / `failedMessages` getters. The canonical lists are `FLUXY_USE_CHAT_PARITY_ACTIONS` / `FLUXY_USE_CHAT_PARITY_STATE_KEYS` from `@fluxy-chat/sdk`.
