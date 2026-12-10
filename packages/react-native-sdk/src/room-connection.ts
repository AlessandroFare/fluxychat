/**
 * Compatibility shim: the connection engine lives in `@fluxy-chat/core/room-connection`.
 *
 * The RN subclass only defaults the platform adapter from `./platform`
 * (AppState visibility when an app passes its AppState); the engine is shared.
 */
import {
  FluxyRoomConnection as CoreFluxyRoomConnection,
  type FluxyRoomClient,
  type FluxyRoomConnectionOptions,
} from "@fluxy-chat/core/room-connection";
import { rnPlatform } from "./platform";

export class FluxyRoomConnection extends CoreFluxyRoomConnection {
  constructor(
    client: FluxyRoomClient,
    roomId: string,
    options: FluxyRoomConnectionOptions = {},
  ) {
    super(client, roomId, {
      ...options,
      platform: {
        ...rnPlatform,
        ...options.platform,
        crypto: { ...rnPlatform.crypto, ...options.platform?.crypto },
      },
    });
  }
}

export {
  FLUXY_WS_CLOSE_HEARTBEAT,
  type FluxyRoomClient,
  type FluxyRoomConnectionOptions,
  type FluxyRoomConnectionStatus,
  type FluxyWaitForOptions,
} from "@fluxy-chat/core/room-connection";
