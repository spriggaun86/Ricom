export type PaperSide = 'long' | 'short'
export type PaperPosition = { id:string; side:PaperSide; symbol:string; marketName:string; amount:number; units:number; entry:number; stopLoss:number; takeProfit:number; openedAt:string }
export type ClosedPaperTrade = PaperPosition & { exit:number; pnl:number; closedAt:string }
export type PaperWallet = { cash:number; positions:PaperPosition[]; history:ClosedPaperTrade[]; realized:number }
export const PAPER_START=10000
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const finite=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)
const positive=(v:unknown)=>finite(v)&&Number(v)>0
const validSymbol=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9._-]{1,32}$/.test(v)
const validDate=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))
function normalizePosition(value:unknown,closed?:false):PaperPosition|null
function normalizePosition(value:unknown,closed:true):ClosedPaperTrade|null
function normalizePosition(value:unknown,closed=false):PaperPosition|ClosedPaperTrade|null{
 if(!record(value)||typeof value.id!=='string'||value.id.length<1||value.id.length>100)return null
 const side=value.side
 if(side!=='long'&&side!=='short')return null
 const symbol=validSymbol(value.symbol)?value.symbol:''
 if(!symbol||!positive(value.amount)||Number(value.amount)>PAPER_START||!positive(value.entry)||!positive(value.units)||Number(value.units)>1e12)return null
 const entry=Number(value.entry),amount=Number(value.amount),units=Number(value.units)
 if(Math.abs(units*entry-amount)>Math.max(.02,amount*.002))return null
 const stopLoss=positive(value.stopLoss)?Number(value.stopLoss):entry*(side==='long'?.98:1.02)
 const takeProfit=positive(value.takeProfit)?Number(value.takeProfit):entry*(side==='long'?1.04:.96)
 if(side==='long'?(stopLoss>=entry||takeProfit<=entry):(stopLoss<=entry||takeProfit>=entry))return null
 const openedAt=validDate(value.openedAt)?value.openedAt:''
 if(!openedAt)return null
 const position:PaperPosition={id:String(value.id),side,symbol,marketName:typeof value.marketName==='string'?value.marketName.slice(0,100):'Saved market',amount,units,entry,stopLoss,takeProfit,openedAt}
 if(!closed)return position
 if(!positive(value.exit)||!finite(value.pnl)||!validDate(value.closedAt))return null
 const expected=Math.max(-amount,(side==='long'?Number(value.exit)-entry:entry-Number(value.exit))*units)
 if(Math.abs(expected-Number(value.pnl))>Math.max(.02,Math.abs(expected)*.002))return null
 return {...position,exit:Number(value.exit),pnl:Number(value.pnl),closedAt:String(value.closedAt)}
}
export function sanitizePaperWallet(value:unknown):PaperWallet{
 const empty=():PaperWallet=>({cash:PAPER_START,positions:[],history:[],realized:0})
 if(!record(value))return empty()
 const realized=finite(value.realized)?Number(value.realized):0
 if(Math.abs(realized)>1e7)return empty()
 const ids=new Set<string>(),positions:PaperPosition[]=[]
 for(const item of (Array.isArray(value.positions)?value.positions.slice(0,100):[])){const p=normalizePosition(item);if(p&&!ids.has(p.id)){ids.add(p.id);positions.push(p)}}
 const history:ClosedPaperTrade[]=[]
 for(const item of (Array.isArray(value.history)?value.history.slice(0,100):[])){const t=normalizePosition(item,true);if(t&&!ids.has(t.id)){ids.add(t.id);history.push(t)}}
 const reserved=positions.reduce((sum,p)=>sum+p.amount,0),cash=PAPER_START+realized-reserved
 if(!finite(value.cash)||Number(value.cash)<0||Math.abs(Number(value.cash)-cash)>.05||cash<0||cash>1e7||reserved>PAPER_START+Math.max(realized,0))return empty()
 return {cash,positions,history,realized}
}
export function paperPositionPnl(position:PaperPosition,price:number):number{
 if(!Number.isFinite(price)||price<=0)return 0
 const raw=(position.side==='long'?price-position.entry:position.entry-price)*position.units
 return Number.isFinite(raw)?Math.max(-position.amount,raw):0
}
export function closePaperPosition(wallet:PaperWallet,id:string,exitPrice:number,closedAt:string):PaperWallet{
 const position=wallet.positions.find(p=>p.id===id)
 if(!position||!Number.isFinite(exitPrice)||exitPrice<=0||!validDate(closedAt))return wallet
 const pnl=paperPositionPnl(position,exitPrice),cash=wallet.cash+position.amount+pnl
 if(!Number.isFinite(cash)||cash<0)return wallet
 const closed:ClosedPaperTrade={...position,exit:exitPrice,pnl,closedAt}
 return {...wallet,cash,positions:wallet.positions.filter(p=>p.id!==id),history:[closed,...wallet.history].slice(0,100),realized:wallet.realized+pnl}
}

export const PAPER_LIMITS={maxStake:10,maxOpenPositions:1,sessionLossLimit:25} as const
export type OpenRejection='position_limit'|'loss_limit'|'stake_limit'|'invalid_amount'|'insufficient_cash'|'invalid_position'|'duplicate_id'
export type OpenResult={ok:true;wallet:PaperWallet}|{ok:false;reason:OpenRejection}
// The single place where a paper order is accepted. Every risk rule is enforced here against the wallet it is
// given, so callers can re-run it inside a state updater and a stale UI snapshot can never bypass a limit.
// openPnl is the current unrealized P/L of existing positions; a non-finite value fails closed.
export function openPaperPosition(wallet:PaperWallet,position:PaperPosition,openPnl:number,limits=PAPER_LIMITS):OpenResult{
 if(wallet.positions.length>=limits.maxOpenPositions)return{ok:false,reason:'position_limit'}
 if(!Number.isFinite(openPnl)||wallet.realized+openPnl<=-limits.sessionLossLimit)return{ok:false,reason:'loss_limit'}
 if(!finite(position.amount)||position.amount<=0)return{ok:false,reason:'invalid_amount'}
 if(position.amount>limits.maxStake)return{ok:false,reason:'stake_limit'}
 if(position.amount>wallet.cash)return{ok:false,reason:'insufficient_cash'}
 if(normalizePosition(position)===null)return{ok:false,reason:'invalid_position'}
 if(wallet.positions.some(p=>p.id===position.id)||wallet.history.some(t=>t.id===position.id))return{ok:false,reason:'duplicate_id'}
 return{ok:true,wallet:{...wallet,cash:wallet.cash-position.amount,positions:[position,...wallet.positions]}}
}
