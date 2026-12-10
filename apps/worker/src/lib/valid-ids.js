// Plain ids, plus one optional `prefix:suffix` namespace segment (the demo
// guest identity is `demo-guest:<deviceId>`); total length stays ≤128.
const VALID_ID_REGEX = /^(?=.{1,128}$)[a-zA-Z0-9_-]+(:[a-zA-Z0-9_-]+)?$/;

export function isValidId(id) {
  return typeof id === "string" && VALID_ID_REGEX.test(id);
}
