export type PlayerRole = 'BAT' | 'BOWL' | 'AR' | 'WK'

export const PLAYER_SETS = [
  'Marquee Set 1',
  'Marquee Set 2',
  'Set 1',
  'Set 2',
  'Set 3',
  'Set 4',
  'BA1',
  'AL1',
  'WK1',
  'FA1',
  'SP1',
  'UBA1',
  'UAL1',
  'UWK1',
] as const

export type PlayerSet = (typeof PLAYER_SETS)[number]

export type PlayerStatus = 'upcoming' | 'live' | 'sold' | 'unsold'

export interface Player {
  id: string
  name: string
  role: PlayerRole
  set: PlayerSet
  country: string
  isOverseas: boolean
  basePrice: number
  imageUrl: string
  status: PlayerStatus
  soldTo: string | null
  soldPrice: number | null
}

export interface Team {
  id: string
  iplTeamId?: string
  ownerName: string
  teamName: string
  purseRemaining: number
  squadPlayerIds: string[]
  playingXI: string[]
  customXiOrder?: boolean
  captainId?: string | null
  viceCaptainId?: string | null
  wishlistIds: string[]
  tradesUsed: number
  readyForTrade: boolean
  doneTrading: boolean
  readyForEval: boolean
  isEliminated: boolean
  lastBidTimestamp: number
}

export type TradeOfferStatus = 'pending' | 'accepted' | 'rejected'

export interface TradeOffer {
  id: string
  fromTeamId: string
  toTeamId: string
  offeredPlayerId: string
  requestedPlayerId: string
  cashAdjustmentLakhs: number
  status: TradeOfferStatus
  createdAt: number
}

export type ReactionEmoji = '🔥' | '😂' | '🤡' | '💸'

export interface ReactionEvent {
  id: string
  emoji: ReactionEmoji
  teamName: string
  createdAt: number
}

export interface ChatMessage {
  id: string
  senderName: string
  teamShortName: string
  teamColor: string
  text: string
  createdAt: number
}

export type RoomStatus =
  | 'lobby'
  | 'live'
  | 'paused'
  | 'trade_window'
  | 'playing_xi_selection'
  | 'evaluation'

export interface SoldLogEntry {
  playerId: string
  playerName: string
  teamId: string | null
  teamName: string | null
  price: number
  status: 'sold' | 'unsold'
  timestamp: number
  bidsByTeam?: Record<string, number>
}

export interface RoomState {
  roomCode: string
  hostId: string
  status: RoomStatus
  isAccelerated: boolean
  acceleratedTriedIds: string[]
  currentPlayerId: string | null
  currentBid: number
  highestBidderId: string | null
  currentPlayerBids?: Record<string, number>
  playerRevealAt: number | null
  timerEndsAt: number | null
  tradeWindowEndsAt: number | null
  activeTradeOffers: Record<string, TradeOffer>
  soldLog: SoldLogEntry[]
}

export type ScenarioKey = 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'S6' | 'S7'

export interface ScenarioPoints {
  S1: number
  S2: number
  S3: number
  S4: number
  S5: number
  S6: number
  S7: number
}

export interface ScenarioCategoryRating {
  scenarioKey: ScenarioKey
  scenarioName: string
  rank: number
  points: number
  reasoning: string
}

export interface OverseasCheckSummary {
  overseasPlayers: string[]
  overseasCount: number
  isLegal: boolean
  flagReason?: string
}

export interface TeamEvaluationResult {
  teamId: string
  teamName: string
  ownerName: string
  rank: number | null
  eliminated: boolean
  eliminationReason?: string
  totalPoints: number
  maxPoints: number
  scenarioPoints: ScenarioPoints
  best: string
  worst: string
  overseasCheck: OverseasCheckSummary
  categoryRatings: ScenarioCategoryRating[]
  xiCount: number
  squadCount: number
  overseasInXI: number
  purseRemaining: number
}

export interface ChampionSummary {
  teamId: string
  teamName: string
  verdict: string
  whyWinnerWon: string
  runnersUpShortfall: string
}

export interface RoomEvaluationState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  results: TeamEvaluationResult[]
  championSummary?: ChampionSummary
  errorMessage?: string
  generatedAt: number
}
