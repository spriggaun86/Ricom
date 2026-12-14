import { assert, assertEquals, assertNotEquals, assertRejects } from "jsr:@std/assert@1";
import { encryptDerivToken, hashDerivOAuthState, safeDerivAccounts } from "./derivVault.ts";

function fromBase64(value: string): ArrayBuffer {
  const bytes = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

Deno.test("Deriv access tokens are encrypted with fresh IVs", async () => {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const first = await encryptDerivToken("sample-secret-token", "user-1", key);
  const second = await encryptDerivToken("sample-secret-token", "user-1", key);
  assertNotEquals(first.iv, second.iv);
  assertNotEquals(first.ciphertext, "sample-secret-token");

  const keyBuffer = new ArrayBuffer(key.byteLength);
  new Uint8Array(keyBuffer).set(key);
  const imported = await crypto.subtle.importKey("raw", keyBuffer, "AES-GCM", false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: fromBase64(first.iv),
      additionalData: new TextEncoder().encode("ricom:deriv-token:v1:user-1"),
      tagLength: 128,
    },
    imported,
    fromBase64(first.ciphertext),
  );
  assertEquals(new TextDecoder().decode(plaintext), "sample-secret-token");
  await assertRejects(() => crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: fromBase64(first.iv),
      additionalData: new TextEncoder().encode("ricom:deriv-token:v1:another-user"),
      tagLength: 128,
    },
    imported,
    fromBase64(first.ciphertext),
  ));
});

Deno.test("Deriv account metadata is allowlisted and malformed rows are dropped", () => {
  const accounts = safeDerivAccounts({
    data: {
      accounts: [
        { account_id: "CR123", loginid: "CR123", currency: "USD", account_type: "demo", balance: 10000, token: "must-not-escape" },
        { account_id: "VR456", currency: "USD", balance: Number.NaN, secret: "hidden" },
        { loginid: "missing-id" },
      ],
    },
  });
  assertEquals(accounts.length, 2);
  assertEquals(accounts[0], {
    account_id: "CR123",
    loginid: "CR123",
    currency: "USD",
    account_type: "demo",
    balance: 10000,
  });
  assertEquals(accounts[1].balance, null);
  assert(!("token" in accounts[0]));
  assertEquals(safeDerivAccounts(null), []);
});

Deno.test("OAuth state is stored as a stable SHA-256 digest, not plaintext", async () => {
  const first = await hashDerivOAuthState("a".repeat(64));
  const second = await hashDerivOAuthState("a".repeat(64));
  const different = await hashDerivOAuthState("b".repeat(64));
  assertEquals(first.length, 64);
  assertEquals(first, second);
  assertNotEquals(first, different);
  assertNotEquals(first, "a".repeat(64));
});
