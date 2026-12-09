/**
 * Compatibility shim: the room store lives in `@fluxy-chat/core/room-store`
 * (zustand/vanilla via core). The old hand-rolled RN store is gone; its
 * `setState(partial | fn)` call sites must use zustand semantics — a second
 * argument would be `replace`, so patches go through the updater form.
 */
export * from "@fluxy-chat/core/room-store";
