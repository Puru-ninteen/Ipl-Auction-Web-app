import type { Player, RoomState, Team } from '../types/auction'

export const STARTING_PURSE = 12000
export const MIN_SQUAD_SIZE = 19
export const MAX_SQUAD_SIZE = 25
export const MAX_OVERSEAS_PLAYERS = 8
export const MAX_INDIAN_BID = 2500
export const MAX_OVERSEAS_BID = 2000
export const MAX_TRADES_PER_TEAM = 2
export const TRADE_WINDOW_MS = 180000
export const MIN_DISQUALIFY_PURSE = 30
export const BID_COOLDOWN_MS = 450
export const REVEAL_GATE_MS = 1200
export const TIMER_DURATION_MS = 5000
export const ACCELERATED_TIMER_DURATION_MS = 3000

export function getBidIncrement(currentBidInLakhs: number): number {
  if (currentBidInLakhs < 100) {
    return 5
  }
  if (currentBidInLakhs < 200) {
    return 10
  }
  if (currentBidInLakhs < 500) {
    return 15
  }
  return 20
}

export function getNextBidIncrement(currentBidInLakhs: number): number {
  return getBidIncrement(currentBidInLakhs)
}

export function getNextBidAmount(
  currentBidInLakhs: number,
  basePriceInLakhs: number,
  hasBids: boolean,
): number {
  if (!hasBids) {
    return basePriceInLakhs
  }
  return currentBidInLakhs + getBidIncrement(currentBidInLakhs)
}

export function getOverseasCount(
  squadPlayerIds: string[],
  playersById?: Record<string, Player>,
): number {
  if (!playersById) {
    return 0
  }
  let count = 0
  for (const id of squadPlayerIds) {
    if (playersById[id]?.isOverseas) {
      count += 1
    }
  }
  return count
}

export interface BidValidationResult {
  allowed: boolean
  reason?: string
}

export function canPlaceBid(
  team: Team,
  player: Player | null | undefined,
  currentBid: number,
  nextBid: number,
  room: RoomState,
  now: number = Date.now(),
  playersById?: Record<string, Player>,
): BidValidationResult {
  if (room.status !== 'live') {
    return { allowed: false, reason: 'Auction is not live' }
  }
  if (!player) {
    return { allowed: false, reason: 'No active player on stage' }
  }
  if (room.playerRevealAt !== null && now < room.playerRevealAt) {
    return { allowed: false, reason: 'Player reveal in progress...' }
  }
  if (team.isEliminated) {
    return { allowed: false, reason: 'Your team has been eliminated' }
  }
  if (team.readyForTrade) {
    return { allowed: false, reason: 'Waiting for Trade Window (bidding locked)' }
  }
  if (team.squadPlayerIds.length >= MAX_SQUAD_SIZE) {
    return { allowed: false, reason: 'Max squad size (25) reached' }
  }
  if (
    player.isOverseas &&
    playersById &&
    getOverseasCount(team.squadPlayerIds, playersById) >= MAX_OVERSEAS_PLAYERS
  ) {
    return { allowed: false, reason: 'OS Limit Reached (8/8)' }
  }
  if (room.highestBidderId === team.id) {
    return { allowed: false, reason: 'You already hold the highest bid' }
  }
  if (nextBid < currentBid) {
    return { allowed: false, reason: 'Bid must exceed current bid' }
  }
  if (player.isOverseas && nextBid > MAX_OVERSEAS_BID) {
    return { allowed: false, reason: 'Max bid for Overseas player is ₹20 Cr' }
  }
  if (!player.isOverseas && nextBid > MAX_INDIAN_BID) {
    return { allowed: false, reason: 'Max bid for Indian player is ₹25 Cr' }
  }
  if (nextBid > team.purseRemaining) {
    return { allowed: false, reason: 'Insufficient purse remaining' }
  }
  if (
    team.lastBidTimestamp > 0 &&
    now >= team.lastBidTimestamp &&
    now - team.lastBidTimestamp < BID_COOLDOWN_MS
  ) {
    return { allowed: false, reason: 'Rapid bid cooldown active' }
  }
  return { allowed: true }
}

export function checkElimination(team: Team): boolean {
  return (
    team.squadPlayerIds.length < MIN_SQUAD_SIZE &&
    team.purseRemaining < MIN_DISQUALIFY_PURSE
  )
}

export function canProposeTrade(
  fromTeam: Team,
  toTeam: Team,
  offeredPlayer?: Player | null,
  requestedPlayer?: Player | null,
  playersById?: Record<string, Player>,
): boolean {
  if (fromTeam.id === toTeam.id) {
    return false
  }
  if (fromTeam.isEliminated || toTeam.isEliminated) {
    return false
  }
  if (
    fromTeam.tradesUsed >= MAX_TRADES_PER_TEAM ||
    toTeam.tradesUsed >= MAX_TRADES_PER_TEAM
  ) {
    return false
  }
  if (playersById && offeredPlayer && requestedPlayer) {
    const fromOs = getOverseasCount(fromTeam.squadPlayerIds, playersById)
    const toOs = getOverseasCount(toTeam.squadPlayerIds, playersById)
    const fromOsAfter =
      fromOs - (offeredPlayer.isOverseas ? 1 : 0) + (requestedPlayer.isOverseas ? 1 : 0)
    const toOsAfter =
      toOs - (requestedPlayer.isOverseas ? 1 : 0) + (offeredPlayer.isOverseas ? 1 : 0)
    if (fromOsAfter > MAX_OVERSEAS_PLAYERS || toOsAfter > MAX_OVERSEAS_PLAYERS) {
      return false
    }
  }
  return true
}

function getRoleOrder(role: Player['role']): number {
  if (role === 'WK') {
    return 1
  }
  if (role === 'BAT') {
    return 2
  }
  if (role === 'AR') {
    return 3
  }
  return 4
}

export function sortPlayingXIByPosition(
  playerIds: string[],
  playersById: Record<string, Player>,
): string[] {
  return [...playerIds]
    .filter((id) => Boolean(playersById[id]))
    .sort((aId, bId) => {
      const a = playersById[aId]
      const b = playersById[bId]
      const roleDiff = getRoleOrder(a.role) - getRoleOrder(b.role)
      if (roleDiff !== 0) {
        return roleDiff
      }
      return a.name.localeCompare(b.name)
    })
}
