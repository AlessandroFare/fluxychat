import { dispatchInboundWsFrame as dispatchFrame } from "@fluxy-chat/protocol";
import type { UnknownWsFrame } from "@fluxy-chat/protocol";

/**
 * Handlers for inbound WS frames. `TEvent`/`TMessage` default to the minimal
 * shapes the connection engine needs; the SDKs pass their own event union.
 */
export interface FluxyInboundHandlers<
  TEvent = { type: string },
  TMessage = Record<string, unknown>,
> {
  onPong: () => void;
  onReplay: (messages: TMessage[]) => void;
  onHistoryMarker: () => void;
  onWorkerError: (message?: string) => void;
  onDeliver: (event: TEvent) => void;
  onUnknownFrame?: (frame: UnknownWsFrame) => void;
}

/** Typed wrapper around @fluxy-chat/protocol dispatch. */
export function dispatchInboundWsFrame<
  TEvent = { type: string },
  TMessage = Record<string, unknown>,
>(raw: string, handlers: FluxyInboundHandlers<TEvent, TMessage>): void {
  dispatchFrame(raw, {
    onPong: handlers.onPong,
    onReplay: (messages: unknown[]) => handlers.onReplay(messages as TMessage[]),
    onHistoryMarker: handlers.onHistoryMarker,
    onWorkerError: handlers.onWorkerError,
    onEvent: (event: Record<string, unknown>) => handlers.onDeliver(event as TEvent),
    onUnknownFrame: handlers.onUnknownFrame,
  });
}
