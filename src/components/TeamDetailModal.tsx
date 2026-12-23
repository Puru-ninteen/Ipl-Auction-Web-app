import { useMemo, useState } from 'react'
import {
  Bot,
  Crown,
  Gavel,
  Globe,
  History,
  Users,
  X,
} from 'lucide-react'
import { getIPLTeamMeta } from '../data/iplTeams'
import type { Player, PlayerRole, RoomState, Team } from '../types/auction'
import {
  MAX_OVERSEAS_PLAYERS,
  MAX_SQUAD_SIZE,
  getOverseasCount,
} from '../utils/auctionRules'
import { formatPrice } from '../utils/formatters'
import { TeamLogo } from './TeamLogo'

interface TeamDetailModalProps {
  team: Team | null
  room: RoomState
  playersById: Record<string, Player>
  teamsById: Record<string, Team>
  onClose: () => void
}

interface BidHistoryRow {
  key: string
  playerId: string
  playerName: string
  role: PlayerRole | null
  isOverseas: boolean
  teamHighestBid: number
  finalPrice: number
  outcome: 'WON' | 'LOST' | 'LEADING' | 'OUTBID'
  winnerName: string | null
}

export function TeamDetailModal({
  team,
  room,
  playersById,
  teamsById,
  onClose,
}: TeamDetailModalProps) {
  const [activeTab, setActiveTab] = useState<'squad' | 'bids'>('squad')

  const squadPlayers = useMemo(() => {
    if (!team) {
      return []
    }
    return (team.squadPlayerIds ?? [])
      .map((id) => playersById[id])
      .filter((p): p is Player => Boolean(p))
  }, [team, playersById])

  const roleCounts = useMemo(() => {
    const counts: Record<PlayerRole, number> = { BAT: 0, BOWL: 0, AR: 0, WK: 0 }
    for (const p of squadPlayers) {
      counts[p.role] = (counts[p.role] ?? 0) + 1
    }
    return counts
  }, [squadPlayers])

  const bidHistoryRows = useMemo<BidHistoryRow[]>(() => {
    if (!team) {
      return []
    }
    const rows: BidHistoryRow[] = []

    const activeId = room.currentPlayerId
    const activePlayer = activeId ? playersById[activeId] ?? null : null
    const liveTeamBid = room.currentPlayerBids?.[team.id]
    if (activePlayer && typeof liveTeamBid === 'number' && liveTeamBid > 0) {
      const isLeading = room.highestBidderId === team.id
      const leaderTeam = room.highestBidderId
        ? teamsById[room.highestBidderId] ?? null
        : null
      rows.push({
        key: `live-${activePlayer.id}`,
        playerId: activePlayer.id,
        playerName: activePlayer.name,
        role: activePlayer.role,
        isOverseas: activePlayer.isOverseas,
        teamHighestBid: liveTeamBid,
        finalPrice: room.currentBid,
        outcome: isLeading ? 'LEADING' : 'OUTBID',
        winnerName: leaderTeam?.teamName ?? null,
      })
    }

    for (const entry of room.soldLog ?? []) {
      const bidAmount = entry.bidsByTeam?.[team.id]
      const wonThisPlayer = entry.status === 'sold' && entry.teamId === team.id
      if (!wonThisPlayer && (typeof bidAmount !== 'number' || bidAmount <= 0)) {
        continue
      }
      const p = playersById[entry.playerId]
      rows.push({
        key: `${entry.playerId}-${entry.timestamp}`,
        playerId: entry.playerId,
        playerName: entry.playerName,
        role: p?.role ?? null,
        isOverseas: p?.isOverseas ?? false,
        teamHighestBid:
          typeof bidAmount === 'number' && bidAmount > 0 ? bidAmount : entry.price,
        finalPrice: entry.price,
        outcome: wonThisPlayer ? 'WON' : 'LOST',
        winnerName: entry.status === 'sold' ? entry.teamName : 'Unsold',
      })
    }

    return rows
  }, [team, room, playersById, teamsById])

  if (!team) {
    return null
  }

  const meta = getIPLTeamMeta(team.iplTeamId, team.teamName)
  const osCount = getOverseasCount(team.squadPlayerIds ?? [], playersById)
  const isHostTeam = team.id === room.hostId
  const isBotTeam = team.id.startsWith('bot-')

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/85 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[88vh] rounded-t-2xl sm:rounded-xl border border-slate-800 bg-slate-900 flex flex-col overflow-hidden"
      >
        <div
          style={
            meta
              ? {
                  borderTopColor: meta.primaryColor,
                  borderTopWidth: '4px',
                }
              : undefined
          }
          className="px-4 sm:px-6 pt-4 pb-3 border-b border-slate-800 bg-slate-900/95 shrink-0"
        >
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-700 sm:hidden" />

          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <TeamLogo
                team={meta}
                teamName={team.teamName}
                size="md"
                className="w-10 h-10"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h3 className="text-base sm:text-lg font-extrabold text-white truncate">
                    {team.teamName}
                  </h3>
                  {isHostTeam && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                      <Crown className="w-3 h-3" /> HOST
                    </span>
                  )}
                  {isBotTeam && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                      <Bot className="w-3 h-3" /> AI
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400">Owner: {team.ownerName}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 bg-slate-800 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-300 hover:text-white transition cursor-pointer touch-manipulation"
              aria-label="Close team details"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-3 grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 px-2 py-1.5">
              <p className="text-[10px] text-slate-400">Purse</p>
              <p className="text-xs font-extrabold text-emerald-400">
                {formatPrice(team.purseRemaining)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 px-2 py-1.5">
              <p className="text-[10px] text-slate-400">Squad</p>
              <p className="text-xs font-extrabold text-white">
                {squadPlayers.length}/{MAX_SQUAD_SIZE}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 px-2 py-1.5">
              <p className="text-[10px] text-slate-400">Overseas</p>
              <p
                className={`text-xs font-extrabold ${
                  osCount >= MAX_OVERSEAS_PLAYERS ? 'text-rose-400' : 'text-amber-300'
                }`}
              >
                {osCount}/{MAX_OVERSEAS_PLAYERS}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 px-2 py-1.5">
              <p className="text-[10px] text-slate-400">BAT / WK</p>
              <p className="text-xs font-extrabold text-sky-300">
                {roleCounts.BAT} / {roleCounts.WK}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 px-2 py-1.5">
              <p className="text-[10px] text-slate-400">AR</p>
              <p className="text-xs font-extrabold text-emerald-300">
                {roleCounts.AR}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 px-2 py-1.5">
              <p className="text-[10px] text-slate-400">BOWL</p>
              <p className="text-xs font-extrabold text-rose-300">
                {roleCounts.BOWL}
              </p>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-slate-950 p-1 border border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('squad')}
              className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer touch-manipulation ${
                activeTab === 'squad'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Squad ({squadPlayers.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('bids')}
              className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer touch-manipulation ${
                activeTab === 'bids'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Bid History ({bidHistoryRows.length})
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2">
          {activeTab === 'squad' ? (
            squadPlayers.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                No players bought by this franchise yet.
              </div>
            ) : (
              squadPlayers.map((player, index) => (
                <div
                  key={player.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/75 px-3.5 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-5 text-[11px] font-mono text-slate-500 shrink-0">
                      #{index + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-bold text-white">
                          {player.name}
                        </span>
                        {player.isOverseas ? (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[10px] font-bold text-amber-300 shrink-0">
                            <Globe className="w-2.5 h-2.5" /> OS
                          </span>
                        ) : (
                          <span className="rounded bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 text-[10px] font-bold text-sky-300 shrink-0">
                            IND
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {player.role} · {player.country} · {player.set}
                      </p>
                    </div>
                  </div>

                  <span className="text-xs sm:text-sm font-extrabold text-emerald-400 shrink-0">
                    {formatPrice(player.soldPrice ?? player.basePrice)}
                  </span>
                </div>
              ))
            )
          ) : bidHistoryRows.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <Gavel className="w-6 h-6 text-slate-600" />
              <span>No bids recorded for this franchise yet.</span>
            </div>
          ) : (
            bidHistoryRows.map((row) => (
              <div
                key={row.key}
                className="rounded-xl border border-slate-800 bg-slate-950/75 px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-bold text-white">
                      {row.playerName}
                    </span>
                    {row.role && (
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-300 shrink-0">
                        {row.role}
                      </span>
                    )}
                    {row.isOverseas && (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300 shrink-0">
                        OS
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Highest Bid: <span className="font-semibold text-slate-200">{formatPrice(row.teamHighestBid)}</span>
                    {row.outcome === 'LOST' && row.winnerName
                      ? ` · Final: ${row.finalPrice > 0 ? `${formatPrice(row.finalPrice)} (${row.winnerName})` : 'Unsold'}`
                      : row.outcome === 'OUTBID' && row.winnerName
                        ? ` · Leading: ${formatPrice(row.finalPrice)} (${row.winnerName})`
                        : ''}
                  </p>
                </div>

                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                    row.outcome === 'WON'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : row.outcome === 'LEADING'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : row.outcome === 'OUTBID'
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                          : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                  }`}
                >
                  {row.outcome}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
