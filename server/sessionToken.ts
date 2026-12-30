import { createHash, randomBytes } from "crypto";

export function createSessionToken() {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function sessionTokenLookupValues(token: string) {
  const hashed = hashSessionToken(token);
  return hashed === token ? [hashed] : [hashed, token];
}
