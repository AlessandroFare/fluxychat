/**
 * Compatibility shim: the connection engine lives in `@fluxy-chat/core/room-connection`.
 *
 * `FluxyChatRoomConnection` keeps its web public name and is the same class as
 * the core `FluxyRoomConnection`, typed with the SDK event union and client, so
 * `instanceof` stays coherent across both names.
 */
import { FluxyRoomConnection } from "@fluxy-chat/core/room-connection";
import type { FluxyChatClient, FluxyChatEvent } from "./index";

export class FluxyChatRoomConnection extends FluxyRoomConnection<
  FluxyChatEvent,
  FluxyChatClient
> {}

export {
  FLUXY_WS_CLOSE_HEARTBEAT,
  fingerprintRoomOptions,
  type FluxyRoomConnectionOptions,
  type FluxyRoomConnectionStatus,
  type FluxyWaitForOptions,
} from "@fluxy-chat/core/room-connection";
