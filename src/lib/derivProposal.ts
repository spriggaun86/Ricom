export type DerivProposalRequest = {
  proposal: 1
  amount: number
  basis: 'stake'
  contract_type: 'CALL' | 'PUT'
  currency: string
  duration: number
  duration_unit: 's'
  underlying_symbol: string
  req_id: 2
}

export type DerivProposalQuote = {
  askPrice: number
  payout: number
  netPayoutRate: number
  currency: string
  expiryEpoch: number | null
}

export function buildDerivProposalRequest(
  symbol: string,
  direction: 'rise' | 'fall',
  stake: number,
  currency: string,
  durationSeconds: number,
): DerivProposalRequest | { error: string } {
  if (!/^[A-Za-z0-9_]{2,30}$/.test(symbol)) return { error: 'Choose a valid Deriv market symbol.' }
  if (!Number.isFinite(stake) || stake <= 0 || stake > 1000000) return { error: 'Stake must be positive and no greater than 1,000,000.' }
  if (!/^[A-Za-z0-9]{2,20}$/.test(currency)) return { error: 'Enter the currency used by your Deriv account.' }
  if (!Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > 99999999) return { error: 'Choose a valid contract duration in seconds.' }
  return {
    proposal: 1,
    amount: stake,
    basis: 'stake',
    contract_type: direction === 'rise' ? 'CALL' : 'PUT',
    currency: currency.toUpperCase(),
    duration: durationSeconds,
    duration_unit: 's',
    underlying_symbol: symbol,
    req_id: 2,
  }
}

/** Parse a public Deriv proposal. The returned net rate is (total payout - stake price) / stake price. */
export function parseDerivProposal(payload: unknown): DerivProposalQuote | { error: string } {
  if (!payload || typeof payload !== 'object') return { error: 'Deriv returned an invalid proposal response.' }
  const root = payload as Record<string, unknown>
  if (root.error && typeof root.error === 'object') {
    const message = (root.error as Record<string, unknown>).message
    return { error: typeof message === 'string' ? message : 'Deriv could not quote this contract.' }
  }
  if (Array.isArray(root.errors) && root.errors.length) {
    const first = root.errors[0]
    const message = first && typeof first === 'object' ? (first as Record<string, unknown>).message : null
    return { error: typeof message === 'string' ? message : 'Deriv rejected the contract quote request.' }
  }
  if (root.msg_type !== 'proposal' || !root.proposal || typeof root.proposal !== 'object') return { error: 'Deriv did not return a contract price proposal.' }
  const proposal = root.proposal as Record<string, unknown>
  const askPrice = Number(proposal.ask_price)
  const payout = Number(proposal.payout)
  const expiry = Number(proposal.date_expiry)
  if (!Number.isFinite(askPrice) || askPrice <= 0 || !Number.isFinite(payout) || payout < askPrice) {
    return { error: 'Deriv returned invalid stake or payout values.' }
  }
  return {
    askPrice,
    payout,
    netPayoutRate: (payout - askPrice) / askPrice,
    currency: typeof proposal.currency === 'string' ? proposal.currency : '',
    expiryEpoch: Number.isInteger(expiry) && expiry > 0 ? expiry : null,
  }
}
