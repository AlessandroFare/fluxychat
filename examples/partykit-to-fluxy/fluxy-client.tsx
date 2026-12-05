/**
 * AFTER — the same room as a FluxyChat tenant room.
 *
 * Mapping from party-server.ts:
 *   PartySocket / usePartySocket({ host, party, room })
 *     -> FluxyRealtimeProvider + useChat({ roomId })
 *   room.broadcast(...)            -> the SDK fan-out (you stop managing sockets)
 *   room.storage message counter   -> D1 history (messages persist + replay)
 *   custom JSON protocol           -> messages (+ metadata) and feed messages
 *   (you add auth yourself)        -> publishable pk_ for public rooms,
 *                                     member JWT minted server-side for private ones
 */
import { FluxyRealtimeProvider, useChat } from "@fluxy-chat/react";

function ChatRoom() {
  const { messages, sendMessage, connectionState } = useChat({
    // Tenant-scope the id the way your PartyKit URL did: /parties/chat/:roomId
    roomId: "chat:general",
  });

  return (
    <div>
      <p>Connection: {connectionState}</p>
      <ol>
        {messages.map((message) => (
          <li key={message.id}>
            <strong>{message.userId}</strong>: {message.content}
          </li>
        ))}
      </ol>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const input = event.currentTarget.elements.namedItem(
            "body",
          ) as HTMLInputElement;
          void sendMessage(input.value);
          event.currentTarget.reset();
        }}
      >
        <input name="body" placeholder="Message" />
        <button type="submit">Send</button>
      </form>
    </div>
  );
}

export function App() {
  return (
    <FluxyRealtimeProvider
      workerUrl={process.env.NEXT_PUBLIC_FLUXYCHAT_WORKER_URL!}
      // Public room: browser-safe publishable key.
      // Private room: replace with authTokenProvider returning a member JWT
      // minted by your backend (see the guide).
      publishableKey="pk_..."
    >
      <ChatRoom />
    </FluxyRealtimeProvider>
  );
}
