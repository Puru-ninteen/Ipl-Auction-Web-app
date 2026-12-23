import { memo, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Clock,
  FastForward,
  Send,
  X,
} from 'lucide-react'
import type { Player, RoomState, Team } from '../types/auction'
import { MAX_TRADES_PER_TEAM, canProposeTrade } from '../utils/auctionRules'
import { formatCountdown, formatPrice } from '../utils/formatters'

interface TradeWindowProps {
  room: RoomState
  currentTeam: Team | null
  allTeams: Team[]
  teamsById: Record<string, Team>
  playersById: Record<string, Player>
  isHost: boolean
  getServerNow: () => number
  error: string | null
  onProposeTrade: (
    toTeamId: string,
    offeredPlayerId: string,
    requestedPlayerId: string,
    cashAdjustmentLakhs: number,
  ) => void
  onRespondToTrade: (offerId: string, decision: 'accepted' | 'rejected') => void
  onToggleDoneTrading: () => void
  onProceedToPlayingXI: () => void
}

const TradeCountdown = memo(function TradeCountdown({
  tradeWindowEndsAt,
  getServerNow,
}: {
  tradeWindowEndsAt: number | null
  getServerNow: () => number
}) {
  const [tickNow, setTickNow] = useState<number>(() => getServerNow())

  useEffect(() => {
    const id = window.setInterval(() => {
      setTickNow(getServerNow())
    }, 500)
    return () => window.clearInterval(id)
  }, [getServerNow])

  const timeLeft = tradeWindowEndsAt ? Math.max(0, tradeWindowEndsAt - tickNow) : 0

  return (
    <div className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 flex items-center gap-2">
      <Clock className="w-4 h-4 text-amber-400" />
      <span className="font-mono text-sm font-bold text-white">
        {formatCountdown(timeLeft)}
      </span>
    </div>
  )
})

export function TradeWindow({
  room,
  currentTeam,
  allTeams,
  teamsById,
  playersById,
  isHost,
  getServerNow,
  error,
  onProposeTrade,
  onRespondToTrade,
  onToggleDoneTrading,
  onProceedToPlayingXI,
}: TradeWindowProps) {
  const tradePartners = useMemo(
    () =>
      allTeams.filter(
        (t) => currentTeam && canProposeTrade(currentTeam, t),
      ),
    [allTeams, currentTeam],
  )

  const [targetTeamId, setTargetTeamId] = useState<string>(
    () => tradePartners[0]?.id ?? '',
  )
  const [offeredPlayerId, setOfferedPlayerId] = useState<string>('')
  const [requestedPlayerId, setRequestedPlayerId] = useState<string>('')
  const [cashAdjustmentLakhs, setCashAdjustmentLakhs] = useState<number>(0)

  const effectiveTargetId = tradePartners.some((t) => t.id === targetTeamId)
    ? targetTeamId
    : tradePartners[0]?.id ?? ''
  const targetTeam = effectiveTargetId ? teamsById[effectiveTargetId] ?? null : null

  const mySquad = useMemo(
    () =>
      (currentTeam?.squadPlayerIds ?? [])
        .map((id) => playersById[id])
        .filter((p): p is Player => Boolean(p)),
    [currentTeam?.squadPlayerIds, playersById],
  )

  const partnerSquad = useMemo(
    () =>
      (targetTeam?.squadPlayerIds ?? [])
        .map((id) => playersById[id])
        .filter((p): p is Player => Boolean(p)),
    [targetTeam?.squadPlayerIds, playersById],
  )

  const effectiveOfferedId = mySquad.some((p) => p.id === offeredPlayerId)
    ? offeredPlayerId
    : mySquad[0]?.id ?? ''

  const effectiveRequestedId = partnerSquad.some((p) => p.id === requestedPlayerId)
    ? requestedPlayerId
    : partnerSquad[0]?.id ?? ''

  const offeredPlayerObj = effectiveOfferedId ? playersById[effectiveOfferedId] ?? null : null
  const requestedPlayerObj = effectiveRequestedId
    ? playersById[effectiveRequestedId] ?? null
    : null
  const tradeAllowedWithPlayers = Boolean(
    currentTeam &&
      targetTeam &&
      offeredPlayerObj &&
      requestedPlayerObj &&
      canProposeTrade(
        currentTeam,
        targetTeam,
        offeredPlayerObj,
        requestedPlayerObj,
        playersById,
      ),
  )

  const offers = useMemo(
    () =>
      Object.values(room.activeTradeOffers).sort((a, b) => b.createdAt - a.createdAt),
    [room.activeTradeOffers],
  )

  const handleSubmitTrade = (e: React.FormEvent) => {
    e.preventDefault()
    if (!effectiveTargetId || !effectiveOfferedId || !effectiveRequestedId) {
      return
    }
    onProposeTrade(
      effectiveTargetId,
      effectiveOfferedId,
      effectiveRequestedId,
      cashAdjustmentLakhs,
    )
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-sky-500/15 border border-sky-500/30 px-3 py-1 text-xs font-bold text-sky-300 mb-2">
            <ArrowLeftRight className="w-3.5 h-3.5" />
            POST-AUCTION TRADE WINDOW
          </div>
          <h2 className="text-xl font-extrabold text-white">
            Swap Players & Balance Squads (Max {MAX_TRADES_PER_TEAM} Trades per Team)
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <TradeCountdown
            key={room.tradeWindowEndsAt ?? 0}
            tradeWindowEndsAt={room.tradeWindowEndsAt}
            getServerNow={getServerNow}
          />

          {currentTeam && !currentTeam.isEliminated && (
            <button
              type="button"
              onClick={onToggleDoneTrading}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold transition cursor-pointer ${
                currentTeam.doneTrading
                  ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300'
                  : 'border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-100'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              {currentTeam.doneTrading ? 'Ready for Playing XI' : 'Mark Trades Done'}
            </button>
          )}

          {isHost && (
            <button
              type="button"
              onClick={onProceedToPlayingXI}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 px-4 py-2.5 text-xs font-extrabold transition cursor-pointer"
            >
              <FastForward className="w-4 h-4" />
              Proceed to Playing XI
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-300">
          {error}
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 min-w-0 rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5">
          <h3 className="text-sm font-bold text-white mb-4">Propose Player Trade</h3>

          {!currentTeam || currentTeam.isEliminated ? (
            <p className="text-xs text-slate-400">
              Eliminated teams cannot participate in the trade window.
            </p>
          ) : currentTeam.tradesUsed >= MAX_TRADES_PER_TEAM ? (
            <p className="text-xs text-amber-300">
              You have used all {MAX_TRADES_PER_TEAM} allowed trades.
            </p>
          ) : tradePartners.length === 0 ? (
            <p className="text-xs text-slate-400">
              No eligible trade partners available right now.
            </p>
          ) : (
            <form onSubmit={handleSubmitTrade} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">
                  Target Franchise
                </label>
                <select
                  value={effectiveTargetId}
                  onChange={(e) => setTargetTeamId(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white focus:border-amber-500 focus:outline-none"
                >
                  {tradePartners.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.teamName} ({formatPrice(t.purseRemaining)} · {t.tradesUsed}/
                      {MAX_TRADES_PER_TEAM} trades)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">
                  You Offer
                </label>
                <select
                  value={effectiveOfferedId}
                  onChange={(e) => setOfferedPlayerId(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white focus:border-amber-500 focus:outline-none"
                >
                  {mySquad.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.role} · {p.isOverseas ? 'OS' : 'IND'} ·{' '}
                      {formatPrice(p.soldPrice ?? p.basePrice)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">
                  You Request
                </label>
                <select
                  value={effectiveRequestedId}
                  onChange={(e) => setRequestedPlayerId(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white focus:border-amber-500 focus:outline-none"
                >
                  {partnerSquad.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.role} · {p.isOverseas ? 'OS' : 'IND'} ·{' '}
                      {formatPrice(p.soldPrice ?? p.basePrice)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-semibold text-slate-400">Cash Adjustment</span>
                  <span className="font-bold text-amber-300">
                    {cashAdjustmentLakhs === 0
                      ? 'Even Swap (₹0 L)'
                      : cashAdjustmentLakhs > 0
                        ? `You pay ${formatPrice(cashAdjustmentLakhs)}`
                        : `You receive ${formatPrice(Math.abs(cashAdjustmentLakhs))}`}
                  </span>
                </div>
                <input
                  type="range"
                  min={-500}
                  max={500}
                  step={25}
                  value={cashAdjustmentLakhs}
                  onChange={(e) => setCashAdjustmentLakhs(Number(e.target.value))}
                  className="w-full accent-amber-500"
                />
              </div>

              <button
                type="submit"
                disabled={!tradeAllowedWithPlayers}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold py-2.5 text-xs transition cursor-pointer disabled:cursor-not-allowed touch-manipulation"
              >
                <Send className="w-3.5 h-3.5" />
                {!tradeAllowedWithPlayers && offeredPlayerObj && requestedPlayerObj
                  ? 'Blocked (8/8 Overseas Limit)'
                  : 'Send Trade Offer'}
              </button>
            </form>
          )}
        </div>

        <div className="lg:col-span-7 min-w-0 rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5">
          <h3 className="text-sm font-bold text-white mb-4">
            Active & Completed Trade Offers ({offers.length})
          </h3>

          {offers.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 py-14 text-center text-xs text-slate-500">
              No trade offers proposed yet.
            </div>
          ) : (
            <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
              {offers.map((offer) => {
                const fromTeam = teamsById[offer.fromTeamId]
                const toTeam = teamsById[offer.toTeamId]
                const offered = playersById[offer.offeredPlayerId]
                const requested = playersById[offer.requestedPlayerId]
                const isIncomingPending =
                  offer.status === 'pending' && offer.toTeamId === currentTeam?.id

                return (
                  <div
                    key={offer.id}
                    className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold text-white">
                          {fromTeam?.teamName ?? 'Team'}
                        </span>
                        <ArrowLeftRight className="w-3.5 h-3.5 text-slate-500" />
                        <span className="font-bold text-white">
                          {toTeam?.teamName ?? 'Team'}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            offer.status === 'accepted'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : offer.status === 'rejected'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {offer.status}
                        </span>
                      </div>

                      <p className="text-xs text-slate-300">
                        <span className="text-sky-300 font-semibold">
                          {offered?.name ?? offer.offeredPlayerId}
                        </span>{' '}
                        for{' '}
                        <span className="text-amber-300 font-semibold">
                          {requested?.name ?? offer.requestedPlayerId}
                        </span>
                        {offer.cashAdjustmentLakhs !== 0 && (
                          <span className="text-slate-400">
                            {' '}
                            (
                            {offer.cashAdjustmentLakhs > 0
                              ? `${fromTeam?.teamName} +${formatPrice(offer.cashAdjustmentLakhs)}`
                              : `${toTeam?.teamName} +${formatPrice(Math.abs(offer.cashAdjustmentLakhs))}`}
                            )
                          </span>
                        )}
                      </p>
                    </div>

                    {isIncomingPending && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onRespondToTrade(offer.id, 'accepted')}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 min-h-[44px] sm:min-h-[34px] px-3.5 py-1.5 text-xs font-bold transition cursor-pointer touch-manipulation"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => onRespondToTrade(offer.id, 'rejected')}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 min-h-[44px] sm:min-h-[34px] px-3.5 py-1.5 text-xs font-bold transition cursor-pointer touch-manipulation"
                        >
                          <X className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
