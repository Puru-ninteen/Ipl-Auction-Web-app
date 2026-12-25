import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Bookmark,
  Bot,
  CheckCircle2,
  Clock,
  Crown,
  Eye,
  FastForward,
  Flame,
  Gavel,
  Globe,
  HandCoins,
  Layers,
  Loader2,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Timer,
  Users,
} from 'lucide-react'
import { getIPLTeamMeta } from '../data/iplTeams'
import {
  type ChatMessage,
  type Player,
  type PlayerRole,
  type ReactionEmoji,
  type ReactionEvent,
  type RoomState,
  type Team,
} from '../types/auction'
import {
  ACCELERATED_TIMER_DURATION_MS,
  BID_COOLDOWN_MS,
  MAX_OVERSEAS_PLAYERS,
  MAX_SQUAD_SIZE,
  MIN_SQUAD_SIZE,
  REVEAL_GATE_MS,
  TIMER_DURATION_MS,
  canPlaceBid,
  getBidIncrement,
  getNextBidAmount,
  getOverseasCount,
} from '../utils/auctionRules'
import { formatCountdown, formatPrice } from '../utils/formatters'
import {
  playBidPlaced,
  playCountdownTick,
  playNewPlayer,
  playSoldGavel,
  playUnsold,
} from '../utils/soundEffects'
import { AuctionTicker } from './AuctionTicker'
import { InviteBar } from './InviteBar'
import { RoomChat } from './RoomChat'
import { TeamLogo } from './TeamLogo'

interface AuctionStageProps {
  room: RoomState
  playersById: Record<string, Player>
  currentTeam: Team | null
  teamsById: Record<string, Team>
  activeReactions: ReactionEvent[]
  messages: ChatMessage[]
  isBidding: boolean
  isHost: boolean
  getServerNow: () => number
  error: string | null
  onPlaceBid: () => void
  onToggleAccelerated: () => void
  onFinalizeCurrent: () => void
  onAutoSimulate: () => void
  onMarkReadyForTrade: () => void
  onSendReaction: (emoji: ReactionEmoji) => void
  onSendMessage: (text: string) => void
  onOpenDrawer: () => void
  onOpenSetsWishlist: () => void
  onSelectTeam: (teamId: string) => void
}

const REACTION_EMOJIS: ReactionEmoji[] = ['🔥', '😂', '🤡', '💸']
const EMPTY_PLAYERS_MAP: Record<string, Player> = {}
const EMPTY_TEAMS_MAP: Record<string, Team> = {}

const ROLE_AVATAR_BG: Record<PlayerRole, string> = {
  BAT: 'bg-blue-700 border-blue-400/50',
  BOWL: 'bg-rose-700 border-rose-400/50',
  AR: 'bg-emerald-700 border-emerald-400/50',
  WK: 'bg-amber-700 border-amber-400/50',
}

const ROLE_LABELS: Record<PlayerRole, string> = {
  BAT: 'Batter',
  BOWL: 'Bowler',
  AR: 'All-Rounder',
  WK: 'Wicketkeeper',
}

interface AuctionTimerProps {
  status: RoomState['status']
  isAccelerated: boolean
  playerRevealAt: number | null
  timerEndsAt: number | null
  getServerNow: () => number
}

const AuctionTimer = memo(function AuctionTimer({
  status,
  isAccelerated,
  playerRevealAt,
  timerEndsAt,
  getServerNow,
}: AuctionTimerProps) {
  const barRef = useRef<HTMLDivElement | null>(null)
  const labelRef = useRef<HTMLSpanElement | null>(null)
  const iconWrapRef = useRef<HTMLSpanElement | null>(null)
  const lastLabelRef = useRef<string>('')
  const lastToneRef = useRef<'reveal' | 'urgent' | 'normal' | null>(null)
  const lastTickSecRef = useRef<number | null>(null)

  useEffect(() => {
    const activeDuration = isAccelerated
      ? ACCELERATED_TIMER_DURATION_MS
      : TIMER_DURATION_MS

    let rafId = 0

    const applyToneClasses = (tone: 'reveal' | 'urgent' | 'normal') => {
      if (lastToneRef.current === tone) {
        return
      }
      lastToneRef.current = tone
      if (barRef.current) {
        barRef.current.className = `h-full transition-colors duration-300 ${
          tone === 'reveal'
            ? 'bg-violet-400'
            : tone === 'urgent'
              ? 'bg-rose-500'
              : 'bg-amber-400'
        }`
      }
      if (iconWrapRef.current) {
        iconWrapRef.current.className = `inline-flex items-center ${
          tone === 'reveal'
            ? 'text-violet-400'
            : tone === 'urgent'
              ? 'text-rose-400'
              : 'text-amber-400'
        }`
      }
      if (labelRef.current) {
        labelRef.current.className = `font-mono text-xs sm:text-sm font-bold transition-colors duration-300 ${
          tone === 'reveal'
            ? 'text-violet-300'
            : tone === 'urgent'
              ? 'text-rose-400'
              : 'text-white'
        }`
      }
    }

    const updateFrame = () => {
      const now = getServerNow()
      const revealing =
        status === 'live' && playerRevealAt !== null && now < playerRevealAt

      const remaining =
        status === 'live' && timerEndsAt
          ? revealing
            ? Math.max(0, playerRevealAt - now)
            : Math.max(0, timerEndsAt - now)
          : status === 'paused'
            ? activeDuration
            : 0

      if (status === 'live' && !revealing && remaining > 0 && remaining <= 3000) {
        const secs = Math.ceil(remaining / 1000)
        if (secs >= 1 && secs <= 3 && secs !== lastTickSecRef.current) {
          lastTickSecRef.current = secs
          playCountdownTick(secs)
        }
      } else {
        lastTickSecRef.current = null
      }

      const pct = revealing
        ? Math.min(100, Math.max(0, (remaining / REVEAL_GATE_MS) * 100))
        : Math.min(100, Math.max(0, (remaining / activeDuration) * 100))

      if (barRef.current) {
        barRef.current.style.width = `${pct.toFixed(2)}%`
      }

      const nextLabel =
        status === 'paused'
          ? 'PAUSED'
          : revealing
            ? `REVEAL ${formatCountdown(remaining)}`
            : formatCountdown(remaining)

      if (labelRef.current && nextLabel !== lastLabelRef.current) {
        lastLabelRef.current = nextLabel
        labelRef.current.textContent = nextLabel
      }

      const nextTone: 'reveal' | 'urgent' | 'normal' = revealing
        ? 'reveal'
        : isAccelerated || (status === 'live' && remaining <= 3000)
          ? 'urgent'
          : 'normal'

      applyToneClasses(nextTone)

      if (status === 'live') {
        rafId = window.requestAnimationFrame(updateFrame)
      }
    }

    lastLabelRef.current = ''
    lastToneRef.current = null
    updateFrame()

    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId)
      }
    }
  }, [status, isAccelerated, playerRevealAt, timerEndsAt, getServerNow])

  return (
    <div className="space-y-1.5 mb-4">
      <div className="flex items-center justify-end gap-1.5">
        <span ref={iconWrapRef} className="inline-flex items-center text-amber-400">
          <Timer className="w-3.5 h-3.5" />
        </span>
        <span ref={labelRef} className="font-mono text-xs sm:text-sm font-bold text-white" />
      </div>

      <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
        <div ref={barRef} className="h-full bg-amber-400 transition-colors duration-300" />
      </div>
    </div>
  )
})

function PlayerAvatar({ player }: { player: Player }) {
  const [imgFailed, setImgFailed] = useState(false)
  const initials = (player.name ?? 'PL')
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  return (
    <div
      className={`relative w-20 h-20 rounded-xl border-2 mb-3 overflow-hidden flex items-center justify-center shrink-0 ${ROLE_AVATAR_BG[player.role] ?? 'bg-slate-700 border-slate-500/50'}`}
    >
      <span className="text-xl font-black text-white select-none">{initials}</span>
      {!imgFailed && (
        <img
          src={player.imageUrl}
          alt={player.name}
          loading="eager"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="absolute inset-0 w-full h-full object-cover"
        />
      )}
    </div>
  )
}

export function AuctionStage({
  room,
  playersById = {},
  currentTeam,
  teamsById = {},
  activeReactions = [],
  messages = [],
  isBidding,
  isHost,
  getServerNow,
  error,
  onPlaceBid,
  onToggleAccelerated,
  onFinalizeCurrent,
  onAutoSimulate,
  onMarkReadyForTrade,
  onSendReaction,
  onSendMessage,
  onOpenDrawer,
  onOpenSetsWishlist,
  onSelectTeam,
}: AuctionStageProps) {
  const [gateTimeNow, setGateTimeNow] = useState<number>(() => getServerNow())

  const safePlayersById = playersById ?? EMPTY_PLAYERS_MAP
  const safeTeamsById = teamsById ?? EMPTY_TEAMS_MAP
  const safeReactions = activeReactions ?? []
  const safeSoldLog = room.soldLog ?? []
  const soldLogLength = safeSoldLog.length
  const latestSoldEntry = safeSoldLog[0] ?? null
  const wishlistCount = currentTeam?.wishlistIds?.length ?? 0

  const prevPlayerIdRef = useRef<string | null>(null)
  const prevBidRef = useRef<{
    playerId: string | null
    bid: number
    bidderId: string | null
  }>({
    playerId: room.currentPlayerId,
    bid: room.currentBid,
    bidderId: room.highestBidderId,
  })
  const prevSoldCountRef = useRef<number>(soldLogLength)

  useEffect(() => {
    const nextId = room.currentPlayerId
    if (!nextId) {
      prevPlayerIdRef.current = null
      return
    }
    const isInitialMount = prevPlayerIdRef.current === null
    if (isInitialMount) {
      prevPlayerIdRef.current = nextId
      if (room.playerRevealAt !== null && getServerNow() < room.playerRevealAt) {
        playNewPlayer()
      }
      return
    }
    if (prevPlayerIdRef.current !== nextId) {
      prevPlayerIdRef.current = nextId
      playNewPlayer()
    }
  }, [room.currentPlayerId, room.playerRevealAt, getServerNow])

  useEffect(() => {
    const prev = prevBidRef.current
    if (
      prev.playerId === room.currentPlayerId &&
      room.highestBidderId !== null &&
      (prev.bid !== room.currentBid || prev.bidderId !== room.highestBidderId)
    ) {
      const outbidSelf = Boolean(
        currentTeam?.id &&
          prev.bidderId === currentTeam.id &&
          room.highestBidderId !== currentTeam.id,
      )
      playBidPlaced(outbidSelf)
    }
    prevBidRef.current = {
      playerId: room.currentPlayerId,
      bid: room.currentBid,
      bidderId: room.highestBidderId,
    }
  }, [room.currentPlayerId, room.currentBid, room.highestBidderId, currentTeam?.id])

  useEffect(() => {
    if (soldLogLength > prevSoldCountRef.current && latestSoldEntry) {
      if (latestSoldEntry.status === 'sold') {
        playSoldGavel()
      } else if (latestSoldEntry.status === 'unsold') {
        playUnsold()
      }
    }
    prevSoldCountRef.current = soldLogLength
  }, [soldLogLength, latestSoldEntry])

  const currentPlayer = useMemo(
    () =>
      room.currentPlayerId ? safePlayersById[room.currentPlayerId] ?? null : null,
    [room.currentPlayerId, safePlayersById],
  )

  useEffect(() => {
    const serverNow = getServerNow()
    const timers: number[] = []

    timers.push(
      window.setTimeout(() => {
        setGateTimeNow(getServerNow())
      }, 0),
    )

    if (room.playerRevealAt !== null && room.playerRevealAt > serverNow) {
      const revealWait = room.playerRevealAt - serverNow
      timers.push(
        window.setTimeout(() => {
          setGateTimeNow(getServerNow())
        }, revealWait + 20),
      )
    }

    if (currentTeam && currentTeam.lastBidTimestamp > 0) {
      const cooldownEnd = currentTeam.lastBidTimestamp + BID_COOLDOWN_MS
      if (cooldownEnd > serverNow && cooldownEnd - serverNow <= BID_COOLDOWN_MS + 1000) {
        timers.push(
          window.setTimeout(() => {
            setGateTimeNow(getServerNow())
          }, cooldownEnd - serverNow + 20),
        )
      }
    }

    return () => {
      for (const t of timers) {
        window.clearTimeout(t)
      }
    }
  }, [
    room.currentPlayerId,
    room.playerRevealAt,
    currentTeam?.lastBidTimestamp,
    currentTeam,
    getServerNow,
  ])

  const isRevealing =
    room.status === 'live' &&
    room.playerRevealAt !== null &&
    gateTimeNow < room.playerRevealAt

  const highestBidder = room.highestBidderId
    ? safeTeamsById[room.highestBidderId] ?? null
    : null
  const highestBidderMeta = highestBidder
    ? getIPLTeamMeta(highestBidder.iplTeamId, highestBidder.teamName)
    : null
  const currentTeamMeta = currentTeam
    ? getIPLTeamMeta(currentTeam.iplTeamId, currentTeam.teamName)
    : null

  const currentSquadIds = currentTeam?.squadPlayerIds ?? []
  const currentOsCount = currentTeam
    ? getOverseasCount(currentSquadIds, safePlayersById)
    : 0
  const isOsLimitBlocked = Boolean(
    currentPlayer?.isOverseas && currentOsCount >= MAX_OVERSEAS_PLAYERS,
  )

  const hasBids = room.highestBidderId !== null
  const nextBid = currentPlayer
    ? getNextBidAmount(room.currentBid, currentPlayer.basePrice, hasBids)
    : 0

  const increment =
    currentPlayer && hasBids ? getBidIncrement(room.currentBid) : 0

  const bidCheck =
    currentTeam && currentPlayer
      ? canPlaceBid(
          currentTeam,
          currentPlayer,
          room.currentBid,
          nextBid,
          room,
          gateTimeNow,
          safePlayersById,
        )
      : {
          allowed: false,
          reason: !currentTeam
            ? 'Spectator mode · Watching live auction'
            : 'Waiting for active player',
        }

  const activeTeams = Object.values(safeTeamsById).filter((t) => t && !t.isEliminated)
  const readyCount = activeTeams.filter((t) => t.readyForTrade).length
  const canMarkTradeReady =
    Boolean(currentTeam) &&
    !currentTeam?.isEliminated &&
    !currentTeam?.readyForTrade &&
    currentSquadIds.length >= MIN_SQUAD_SIZE

  const previousHammerEntry = safeSoldLog[0] ?? null

  const isOnWishlist = Boolean(
    currentPlayer && currentTeam?.wishlistIds?.includes(currentPlayer.id),
  )

  useEffect(() => {
    if (!isOnWishlist || !room.currentPlayerId) {
      return
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([40, 30, 40])
    }
  }, [isOnWishlist, room.currentPlayerId])

  const allTeamsList = useMemo(
    () => Object.values(safeTeamsById).filter((t): t is Team => Boolean(t)),
    [safeTeamsById],
  )

  const bidButtonLabel = isBidding
    ? 'Placing Bid...'
    : isOsLimitBlocked
      ? `OS Limit Reached (${MAX_OVERSEAS_PLAYERS}/${MAX_OVERSEAS_PLAYERS})`
      : highestBidder
        ? `Bid ${formatPrice(nextBid)} (+${formatPrice(increment)})`
        : `Open Bid ${formatPrice(nextBid)}`

  return (
    <div className="space-y-3 min-w-0">
      <InviteBar roomCode={room.roomCode} compact />

      {currentTeam ? (
        <div
          style={
            currentTeamMeta
              ? {
                  borderLeftColor: currentTeamMeta.primaryColor,
                  borderLeftWidth: '3px',
                }
              : undefined
          }
          className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <TeamLogo
              team={currentTeamMeta}
              teamName={currentTeam.teamName}
              size="sm"
              className="w-6 h-6"
            />
            <p className="text-xs font-extrabold text-white truncate">
              {currentTeamMeta ? currentTeamMeta.shortName : currentTeam.teamName}
              <span className="hidden sm:inline font-medium text-slate-400">
                {' '}
                · {currentTeam.teamName}
              </span>
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 sm:gap-5 text-right text-[11px] flex-1 sm:flex-initial">
            <div>
              <p className="text-[9px] uppercase tracking-wider text-slate-500">Purse</p>
              <p className="font-extrabold text-emerald-400 whitespace-nowrap">
                {formatPrice(currentTeam.purseRemaining)}
              </p>
            </div>
            <div>
              <p className="text-[9px] uppercase tracking-wider text-slate-500">Squad</p>
              <p
                className={`font-extrabold whitespace-nowrap ${
                  currentSquadIds.length >= MIN_SQUAD_SIZE
                    ? 'text-white'
                    : 'text-amber-300'
                }`}
              >
                {currentSquadIds.length}/{MAX_SQUAD_SIZE}
              </p>
            </div>
            <div>
              <p className="text-[9px] uppercase tracking-wider text-slate-500">OS</p>
              <p
                className={`font-extrabold whitespace-nowrap ${
                  currentOsCount >= MAX_OVERSEAS_PLAYERS
                    ? 'text-rose-400'
                    : 'text-sky-300'
                }`}
              >
                {currentOsCount}/{MAX_OVERSEAS_PLAYERS}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-sky-300">
            <Eye className="w-3.5 h-3.5" />
            Spectator Mode · {allTeamsList.length} Franchises Active
          </span>
          <span className="text-[11px] text-slate-400">
            Tap any team below to inspect
          </span>
        </div>
      )}

      <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-slate-900 p-3.5 sm:p-5">
        <div className="pointer-events-none absolute inset-x-0 bottom-16 z-30 flex justify-end px-3 sm:px-5">
          <div className="relative h-28 w-52 sm:w-60">
            {safeReactions.map((rx, index) => {
              const offsetRight = (index % 4) * 24
              return (
                <div
                  key={rx.id}
                  style={{ right: `${offsetRight}px` }}
                  className="animate-float-reaction absolute bottom-0 flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs"
                >
                  <span className="text-sm leading-none">{rx.emoji}</span>
                  <span className="max-w-[100px] truncate font-semibold text-slate-200">
                    {rx.teamName}
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        {currentPlayer ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/15 border border-violet-500/40 px-2.5 py-1 text-[11px] font-bold text-violet-300">
                <Layers className="w-3 h-3" />
                {currentPlayer.set}
              </span>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={onOpenSetsWishlist}
                  className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/25 min-h-[34px] px-3 py-1 text-[11px] font-extrabold text-amber-300 transition cursor-pointer touch-manipulation"
                >
                  <Bookmark className="w-3 h-3" />
                  Sets & Wishlist ({wishlistCount})
                </button>

                {isHost && (
                  <button
                    type="button"
                    onClick={onToggleAccelerated}
                    className={`inline-flex items-center gap-1 rounded-full min-h-[34px] px-3 py-1 text-[11px] font-bold transition cursor-pointer touch-manipulation ${
                      room.isAccelerated
                        ? 'bg-rose-500 text-white'
                        : 'border border-slate-700 bg-slate-950 text-slate-300 hover:border-rose-500/40 hover:text-rose-300'
                    }`}
                  >
                    <Flame className="w-3 h-3" />
                    Accelerated {room.isAccelerated ? 'ON (3s)' : 'OFF'}
                  </button>
                )}
              </div>
            </div>

            <AuctionTimer
              key={room.currentPlayerId ?? 'none'}
              status={room.status}
              isAccelerated={room.isAccelerated}
              playerRevealAt={room.playerRevealAt}
              timerEndsAt={room.timerEndsAt}
              getServerNow={getServerNow}
            />

            <div key={currentPlayer.id} className="relative">
              {isRevealing && (
                <div className="absolute inset-0 z-20 rounded-xl border border-violet-500/40 bg-slate-950/95 flex flex-col items-center justify-center p-5 text-center overflow-hidden">
                  {previousHammerEntry && (
                    <div
                      className={`mb-4 rounded-full border px-3.5 py-1 text-xs font-bold ${
                        previousHammerEntry.status === 'sold'
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {previousHammerEntry.status === 'sold'
                        ? `SOLD · ${previousHammerEntry.playerName} → ${previousHammerEntry.teamName} (${formatPrice(previousHammerEntry.price)})`
                        : `UNSOLD · ${previousHammerEntry.playerName}`}
                    </div>
                  )}

                  <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-500/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-amber-300 mb-2">
                    <Sparkles className="w-3 h-3" />
                    UP NEXT
                  </div>

                  <p className="text-base font-extrabold text-white">
                    {currentPlayer.set} · {currentPlayer.role}
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    Base Price {formatPrice(currentPlayer.basePrice)}
                  </p>
                </div>
              )}

              <div className="grid md:grid-cols-12 gap-4 items-center">
                <div
                  className={`md:col-span-5 flex flex-col items-center text-center rounded-xl border p-4 transition-colors ${
                    isOnWishlist
                      ? 'border-amber-400 bg-amber-500/10'
                      : 'border-slate-800 bg-slate-950'
                  }`}
                >
                  <PlayerAvatar player={currentPlayer} />
                  {isOnWishlist && (
                    <div className="mb-1.5 inline-flex items-center gap-1 rounded-full border border-amber-400/70 bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-amber-300">
                      ★ ON YOUR WISHLIST
                    </div>
                  )}
                  <h2 className="text-xl sm:text-2xl font-extrabold text-white mb-1">
                    {currentPlayer.name}
                  </h2>
                  <div className="flex flex-wrap items-center justify-center gap-1.5 mb-3">
                    <span className="rounded-md bg-sky-500/20 border border-sky-500/40 px-2 py-0.5 text-[11px] font-bold text-sky-300">
                      {currentPlayer.role} · {ROLE_LABELS[currentPlayer.role]}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-200">
                      {currentPlayer.isOverseas && (
                        <Globe className="w-3 h-3 text-amber-400" />
                      )}
                      {currentPlayer.country}
                    </span>
                  </div>

                  <div className="w-full space-y-1.5">
                    <div className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 flex items-center justify-between text-xs">
                      <span className="text-slate-400">Base Price</span>
                      <span className="font-bold text-white">
                        {formatPrice(currentPlayer.basePrice)}
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 flex items-center justify-between text-xs">
                      <span className="text-slate-400">Player Type</span>
                      <span
                        className={`font-bold ${
                          currentPlayer.isOverseas ? 'text-amber-300' : 'text-sky-300'
                        }`}
                      >
                        {currentPlayer.isOverseas ? 'Overseas (OS)' : 'Indian (IND)'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="md:col-span-7 space-y-3">
                  <div
                    style={
                      highestBidderMeta
                        ? {
                            borderColor: highestBidderMeta.primaryColor,
                          }
                        : undefined
                    }
                    className="rounded-xl border border-slate-800 bg-slate-950 p-4 transition-colors"
                  >
                    <div className="grid grid-cols-2 gap-3 items-center mb-4">
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          {highestBidder ? 'Current Highest Bid' : 'Opening Base Bid'}
                        </p>
                        <p className="text-2xl sm:text-3xl font-black text-emerald-400 mt-0.5">
                          {formatPrice(room.currentBid)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Leading Franchise
                        </p>
                        <div className="flex items-center justify-end gap-1.5 mt-1">
                          {highestBidder && (
                            <TeamLogo
                              team={highestBidderMeta}
                              teamName={highestBidder.teamName}
                              size="sm"
                              className="w-6 h-6"
                            />
                          )}
                          <p className="text-sm sm:text-base font-bold text-white truncate">
                            {highestBidder ? highestBidder.teamName : 'No Bids Yet'}
                          </p>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!bidCheck.allowed || isRevealing || isBidding}
                      onClick={onPlaceBid}
                      style={
                        bidCheck.allowed && !isRevealing && !isBidding && currentTeamMeta
                          ? {
                              backgroundColor: currentTeamMeta.primaryColor,
                              color: currentTeamMeta.textOnPrimary,
                            }
                          : undefined
                      }
                      className={`w-full min-h-[48px] rounded-lg py-3 px-4 font-extrabold text-sm flex items-center justify-center gap-2 transition touch-manipulation ${
                        bidCheck.allowed && !isRevealing && !isBidding
                          ? 'hover:brightness-110 active:scale-[0.99] cursor-pointer'
                          : isOsLimitBlocked
                            ? 'bg-rose-950/60 border border-rose-500/50 text-rose-300 cursor-not-allowed'
                            : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {currentTeam && (
                        <TeamLogo
                          team={currentTeamMeta}
                          teamName={currentTeam.teamName}
                          size="sm"
                        />
                      )}
                      <Gavel className="w-4 h-4 shrink-0" />
                      <span>{bidButtonLabel}</span>
                    </button>

                    {!bidCheck.allowed && bidCheck.reason && (
                      <p
                        className={`mt-2.5 flex items-center justify-center gap-1.5 text-xs font-semibold ${
                          isOsLimitBlocked ? 'text-rose-400' : 'text-amber-300/90'
                        }`}
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        {bidCheck.reason}
                      </p>
                    )}

                    {error && (
                      <div className="mt-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-center text-xs font-semibold text-rose-300">
                        {error}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 grid grid-cols-3 gap-2 text-center">
                    <button
                      type="button"
                      disabled={!currentTeam}
                      onClick={onOpenDrawer}
                      className={`rounded-lg border p-2 flex flex-col items-center justify-center transition touch-manipulation ${
                        currentTeam
                          ? 'border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 cursor-pointer'
                          : 'border-slate-800 bg-slate-900 opacity-60 cursor-not-allowed'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                        <Users className="w-3 h-3" />
                        My Squad & XI
                      </span>
                      <span className="text-xs font-extrabold text-white mt-0.5">
                        {currentTeam
                          ? `(${currentSquadIds.length}/${MAX_SQUAD_SIZE})`
                          : 'Spectator'}
                      </span>
                    </button>

                    <div className="rounded-lg border border-slate-800 bg-slate-900 p-2">
                      <p className="text-[10px] uppercase tracking-wider text-slate-400">
                        Next Step
                      </p>
                      <p className="text-xs font-extrabold text-amber-300 mt-0.5">
                        {highestBidder ? `+${formatPrice(increment)}` : 'Base Price'}
                      </p>
                    </div>

                    <div className="rounded-lg border border-slate-800 bg-slate-900 p-2">
                      <p className="text-[10px] uppercase tracking-wider text-slate-400">
                        Your OS Slots
                      </p>
                      <p
                        className={`text-xs font-extrabold mt-0.5 ${
                          currentOsCount >= MAX_OVERSEAS_PLAYERS
                            ? 'text-rose-400'
                            : 'text-emerald-300'
                        }`}
                      >
                        {currentOsCount}/{MAX_OVERSEAS_PLAYERS}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="py-10 flex flex-col items-center justify-center gap-2 text-center">
            <Loader2 className="w-6 h-6 text-amber-400 animate-spin" />
            <p className="text-xs font-semibold text-slate-300">
              {room.status === 'live'
                ? 'Preparing next player on the auction stage...'
                : 'No player currently on stage.'}
            </p>
          </div>
        )}

        <div className="mt-4 pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {currentTeam && !currentTeam.isEliminated && (
              <button
                type="button"
                disabled={!canMarkTradeReady}
                onClick={onMarkReadyForTrade}
                className={`inline-flex items-center gap-1.5 rounded-lg min-h-[38px] px-3 py-1.5 text-xs font-bold transition touch-manipulation ${
                  currentTeam.readyForTrade
                    ? 'border border-sky-500/40 bg-sky-500/15 text-sky-300 cursor-default'
                    : canMarkTradeReady
                      ? 'border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 cursor-pointer'
                      : 'border border-slate-800 bg-slate-950 text-slate-500 cursor-not-allowed'
                }`}
              >
                {currentTeam.readyForTrade ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Waiting for Trade ({readyCount}/{activeTeams.length})
                  </>
                ) : (
                  <>
                    <HandCoins className="w-3.5 h-3.5" />
                    Done / Ready for Trade ({currentSquadIds.length}/{MIN_SQUAD_SIZE})
                  </>
                )}
              </button>
            )}

            <div className="inline-flex items-center gap-1 rounded-full border border-slate-800 bg-slate-950 px-1.5 py-0.5">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onSendReaction(emoji)}
                  className="rounded-full min-w-[34px] min-h-[34px] flex items-center justify-center text-sm leading-none hover:bg-slate-800 active:scale-90 transition cursor-pointer touch-manipulation"
                  title={`Send ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          {isHost && (
            <div className="flex flex-wrap gap-1.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={onFinalizeCurrent}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-slate-200 transition cursor-pointer touch-manipulation"
              >
                <SkipForward className="w-3.5 h-3.5 text-sky-400" />
                Hammer Now
              </button>
              <button
                type="button"
                onClick={onAutoSimulate}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-emerald-300 transition cursor-pointer touch-manipulation"
              >
                <FastForward className="w-3.5 h-3.5" />
                Auto-Draft Remaining → Trade
              </button>
            </div>
          )}
        </div>
      </div>

      <RoomChat
        messages={messages}
        onSendMessage={onSendMessage}
        collapsible
        defaultOpen={false}
      />

      <AuctionTicker
        soldLog={safeSoldLog}
        teamsById={safeTeamsById}
        playersById={safePlayersById}
      />

      <section className="rounded-xl border border-slate-800 bg-slate-900 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-amber-400" />
            Teams & Details ({allTeamsList.length})
          </h3>
          <span className="text-[10px] text-slate-400">
            Tap any row to inspect
          </span>
        </div>

        <div className="space-y-1.5 max-h-[320px] overflow-y-auto">
          {allTeamsList.map((team) => {
            const squadIds = team.squadPlayerIds ?? []
            const isSelf = currentTeam?.id === team.id
            const isLeading = room.highestBidderId === team.id
            const isBot = team.id.startsWith('bot-')
            const osCount = getOverseasCount(squadIds, safePlayersById)
            const osCapped = osCount >= MAX_OVERSEAS_PLAYERS
            const meta = getIPLTeamMeta(team.iplTeamId, team.teamName)

            return (
              <button
                key={team.id}
                type="button"
                onClick={() => onSelectTeam(team.id)}
                style={
                  meta
                    ? {
                        borderLeftColor: meta.primaryColor,
                        borderLeftWidth: '3px',
                      }
                    : undefined
                }
                className={`w-full rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 text-left transition cursor-pointer touch-manipulation ${
                  team.isEliminated
                    ? 'border-rose-500/40 bg-rose-950/20 opacity-75'
                    : isLeading
                      ? 'border-emerald-400 bg-emerald-500/10'
                      : isSelf
                        ? 'border-amber-500/60 bg-amber-500/10'
                        : 'border-slate-800 bg-slate-950 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <TeamLogo
                    team={meta}
                    teamName={team.teamName}
                    size="sm"
                  />
                  <span className="truncate text-xs font-bold text-white">
                    {team.teamName}
                  </span>
                  {team.id === room.hostId && (
                    <Crown className="w-3 h-3 text-amber-400 shrink-0" />
                  )}
                  {isBot && <Bot className="w-3 h-3 text-sky-400 shrink-0" />}
                  {isSelf && (
                    <span className="rounded bg-emerald-500/20 px-1 py-0.2 text-[9px] font-bold text-emerald-300 shrink-0">
                      YOU
                    </span>
                  )}
                  {team.isEliminated ? (
                    <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-rose-400 shrink-0">
                      <AlertTriangle className="w-2.5 h-2.5" /> OUT
                    </span>
                  ) : team.readyForTrade ? (
                    <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/20 px-1 py-0.2 text-[9px] font-bold text-sky-300 shrink-0">
                      <Clock className="w-2.5 h-2.5" /> Trade
                    </span>
                  ) : isLeading ? (
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.2 text-[9px] font-extrabold text-emerald-300 shrink-0">
                      LEADING
                    </span>
                  ) : null}
                </div>

                <div className="flex items-center gap-2.5 sm:gap-4 text-[11px] shrink-0">
                  <span className="font-extrabold text-emerald-400 whitespace-nowrap">
                    {formatPrice(team.purseRemaining)}
                  </span>
                  <span
                    className={`font-bold whitespace-nowrap ${
                      squadIds.length >= MIN_SQUAD_SIZE
                        ? 'text-slate-200'
                        : 'text-amber-300'
                    }`}
                  >
                    {squadIds.length}/{MAX_SQUAD_SIZE}
                  </span>
                  <span
                    className={`font-bold whitespace-nowrap ${
                      osCapped ? 'text-rose-400' : 'text-sky-300'
                    }`}
                  >
                    OS:{osCount}/{MAX_OVERSEAS_PLAYERS}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      </section>
    </div>
  )
}
