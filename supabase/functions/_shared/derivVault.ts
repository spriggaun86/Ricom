const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

export async function encryptDerivToken(token: string, userId: string, rawKey: Uint8Array) {
  const keyBuffer = new ArrayBuffer(rawKey.byteLength);
  new Uint8Array(keyBuffer).set(rawKey);
  const key = await crypto.subtle.importKey("raw", keyBuffer, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = new TextEncoder().encode("ricom:deriv-token:v1:" + userId);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData, tagLength: 128 },
    key,
    new TextEncoder().encode(token),
  );
  return { ciphertext: base64(new Uint8Array(encrypted)), iv: base64(iv) };
}

export function safeDerivAccounts(payload: unknown): Record<string, unknown>[] {
  if (!isRecord(payload)) return [];
  const root = isRecord(payload.data) ? payload.data : payload;
  const rows = Array.isArray(root.accounts) ? root.accounts : Array.isArray(payload.data) ? payload.data : [];
  return rows.slice(0, 30).flatMap((row) => {
    if (!isRecord(row)) return [];
    const id = typeof row.account_id === "string" ? row.account_id
      : typeof row.id === "string" ? row.id : null;
    if (!id || id.length > 128) return [];
    const loginid = typeof row.loginid === "string" ? row.loginid.slice(0, 64) : null;
    const currency = typeof row.currency === "string" ? row.currency.slice(0, 12) : null;
    const accountType = typeof row.account_type === "string" ? row.account_type.slice(0, 32) : null;
    const balance = typeof row.balance === "number" && Number.isFinite(row.balance) ? row.balance : null;
    return [{ account_id: id, loginid, currency, account_type: accountType, balance }];
  });
}

export async function hashDerivOAuthState(state: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(state));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function decryptDerivToken(ciphertext: string, ivValue: string, userId: string, rawKey: Uint8Array): Promise<string> {
  const decode = (value: string) => {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  };
  const keyBuffer = new ArrayBuffer(rawKey.byteLength);
  new Uint8Array(keyBuffer).set(rawKey);
  const key = await crypto.subtle.importKey("raw", keyBuffer, "AES-GCM", false, ["decrypt"]);
  const additionalData = new TextEncoder().encode("ricom:deriv-token:v1:" + userId);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decode(ivValue), additionalData, tagLength: 128 },
    key,
    decode(ciphertext),
  );
  return new TextDecoder().decode(plain);
}
