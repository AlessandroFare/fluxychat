# @fluxy-chat/react-native-sdk

React Native SDK for FluxyChat - realtime chat infrastructure for SaaS.

## Installation

```bash
npm install @fluxy-chat/react-native-sdk
# or
yarn add @fluxy-chat/react-native-sdk
```

## Quick Start

```tsx
import { FluxyChatClient, useChat } from '@fluxy-chat/react-native-sdk';

const client = new FluxyChatClient({
  baseUrl: 'https://your-worker.workers.dev',
  userId: 'alice',
  token: 'your-jwt-token',
});

function ChatScreen({ roomId }) {
  const { messages, sendMessage, connectionStatus } = useChat({ roomId, client });

  return (
    <View>
      <Text>Status: {connectionStatus}</Text>
      <FlatList
        data={messages}
        renderItem={({ item }) => <Text>{item.content}</Text>}
      />
      <Button title="Send" onPress={() => sendMessage('Hello!')} />
    </View>
  );
}
```

Or omit `client` and wrap the screen in `FluxyRealtimeProvider` (`workerUrl` plus `publishableKey` or `authTokenProvider`).

## API

### FluxyChatClient

`FluxyChatClient` is the shared client kernel from `@fluxy-chat/core` (the same class `@fluxy-chat/sdk` exports):

```tsx
const client = new FluxyChatClient({
  baseUrl: 'https://api.example.com',
  userId: 'alice',
  token: 'jwt_token',
});
```

> **Deprecated in 1.x (removed in 2.0):** the legacy `ApiClient`, `WebSocketClient`, `LegacyFluxyChatClient`, and the string-id `Message` type. Use `FluxyChatClient` and the numeric-id `FluxyChatMessage`.

### Hooks

#### useChat

`useChat({ roomId, client? })` runs the shared core room session and returns the same result shape as the web bindings, including the parity actions `invokeAgent`, `stopAgentStream`, `sendRoomReaction`, and `retryMessage`:

```tsx
const {
  messages,         // FluxyChatMessage[]
  hasMore,          // boolean
  isLoadingMore,    // boolean
  historyLoaded,    // boolean
  loadHistory,      // () => Promise<void>
  loadMore,         // () => Promise<boolean>
  connectionStatus, // FluxyUseChatConnectionStatus
  connectionState,  // FluxyConnectionState
  pendingMessages,  // FluxyChatMessage[] (deliveryStatus === "pending")
  failedMessages,   // FluxyChatMessage[] (deliveryStatus === "failed")
  roomReactions,    // Array<{ name: string; userId: string }>
  sendMessage,      // (content, replyTo?, attachments?, options?, existingClientMessageId?) => void
  setTyping,        // (isTyping, intent?, partialText?, parentId?) => void — intent: "composing" | "away" | "viewing_thread" | "idle"
  invokeAgent,      // (content, { agentId?, replyTo? }?) => Promise<unknown>
  stopAgentStream,  // (targetUserId?) => void
  retryMessage,     // (clientMessageId: string) => void
  sendRoomReaction, // (name: string) => void
} = useChat({ roomId: 'room_123', client });
```

Typing indicators come from this hook (`typingUsers`, `setTyping`); there is no separate `useTyping` hook in this package.

#### useRooms

```tsx
const {
  rooms,   // FluxyChatRoom[]
  loading, // boolean
  error,   // string | null
  reload,  // () => Promise<void>
} = useRooms(client);
```

## Features

- REST API client for rooms, messages, members
- WebSocket with auto-reconnect and exponential backoff
- Typing indicators and presence
- Read receipts
- Message reactions
- AI agent invocation
- Device push registration (`usePushRegistration`, Expo / FCM / APNs)
- Message search
- Room export

## License

MIT
