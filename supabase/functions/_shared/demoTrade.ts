// Pure rules for demo-only Deriv orders. No network or database access, so they can be unit tested.

export const DEMO_LIMITS = { minStake: 0.35, maxStake: 10, minSeconds: 15, maxSeconds: 300 } as const;

export type DemoOrderRequest = {
  requestId: string;
  symbol: string;
  direction: "rise" | "fall";
  stake: number;
  durationSeconds: number;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function parseOrderRequest(body: unknown): DemoOrderRequest | { error: string } {
  if (!isRecord(body)) return { error: "A JSON object is required." };
  const { requestId, symbol, direction, stake, durationSeconds } = body;
  if (typeof requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
    return { error: "Invalid request ID." };
  }
  if (typeof symbol !== "string" || !/^[A-Za-z0-9_]{2,30}$/.test(symbol)) return { error: "Invalid market symbol." };
  if (direction !== "rise" && direction !== "fall") return { error: "Direction must be rise or fall." };
  if (typeof stake !== "number" || !Number.isFinite(stake) || stake < DEMO_LIMITS.minStake || stake > DEMO_LIMITS.maxStake ||
      Math.abs(stake * 100 - Math.round(stake * 100)) > 1e-8) {
    return { error: `Stake must be between ${DEMO_LIMITS.minStake} and ${DEMO_LIMITS.maxStake}, with at most two decimals.` };
  }
  if (typeof durationSeconds !== "number" || !Number.isInteger(durationSeconds) ||
      durationSeconds < DEMO_LIMITS.minSeconds || durationSeconds > DEMO_LIMITS.maxSeconds) {
    return { error: `Duration must be ${DEMO_LIMITS.minSeconds} to ${DEMO_LIMITS.maxSeconds} seconds.` };
  }
  return { requestId, symbol, direction, stake, durationSeconds };
}

/** Fail closed: only an account Deriv itself labels as an active demo account is returned. */
export function pickDemoAccount(payload: unknown): { accountId: string; currency: string; balance: number } | null {
  if (!isRecord(payload) || !Array.isArray(payload.data)) return null;
  for (const row of payload.data) {
    if (!isRecord(row) || row.account_type !== "demo" || row.status !== "active") continue;
    if (typeof row.account_id !== "string" || !/^[A-Za-z0-9]{4,32}$/.test(row.account_id)) continue;
    if (typeof row.currency !== "string" || typeof row.balance !== "number" || !Number.isFinite(row.balance)) continue;
    return { accountId: row.account_id, currency: row.currency, balance: row.balance };
  }
  return null;
}

/** The OTP URL decides demo or real, so reject anything except Deriv's demo socket. */
export function isDemoSocketUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "wss:" && url.host === "api.derivws.com" &&
      url.pathname === "/trading/v1/options/ws/demo" && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** Returns the final profit once a contract is sold, otherwise null. */
export function settledProfit(contract: unknown): number | null {
  if (!isRecord(contract)) return null;
  if (contract.is_sold !== 1 && contract.is_sold !== true) return null;
  const profit = Number(contract.profit);
  return Number.isFinite(profit) ? profit : null;
}
