import { useState } from 'react'
import { AlertTriangle, Bot, Crown, LogOut, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { getIPLTeamMeta } from '../data/iplTeams'
import type { Player, RoomState, Team } from '../types/auction'
import {
  MAX_OVERSEAS_PLAYERS,
  MAX_SQUAD_SIZE,
  MAX_TRADES_PER_TEAM,
  MIN_SQUAD_SIZE,
  getOverseasCount,
} from '../utils/auctionRules'
import { formatPrice } from '../utils/formatters'
import { isMuted, toggleMute } from '../utils/soundEffects'
import { TeamLogo } from './TeamLogo'

interface TeamStatusBarProps {
  room: RoomState
  teams: Team[]
  playersById: Record<string, Player>
  currentTeamId: string | null
  isHost: boolean
  onTogglePause: () => void
  onLeaveRoom: () => void
  onSelectTeam?: (teamId: string) => void
}

const PHASE_LABELS: Record<RoomState['status'], string> = {
  lobby: 'Lobby',
  live: 'Live Bidding',
  paused: 'Paused',
  trade_window: 'Trade Window',
  playing_xi_selection: 'Playing XI Selection',
  evaluation: 'Final Evaluation',
}

export function TeamStatusBar({
  room,
  teams,
  playersById,
  currentTeamId,
  isHost,
  onTogglePause,
  onLeaveRoom,
  onSelectTeam,
}: TeamStatusBarProps) {
  const [soundMuted, setSoundMuted] = useState<boolean>(() => isMuted())
  const isAuctionPhase = room.status === 'live' || room.status === 'paused'

  return (
    <header className="border-b border-slate-800 bg-slate-900">
      <div className="max-w-5xl mx-auto px-3 sm:px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs sm:text-sm font-extrabold tracking-tight text-white">
              MEGA AUCTION
            </span>
            <span className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-amber-300">
              {room.roomCode}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                room.status === 'live'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : room.status === 'paused'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
              }`}
            >
              {PHASE_LABELS[room.status]}
            </span>
            {isAuctionPhase && room.isAccelerated && (
              <span className="rounded-full bg-rose-500/20 border border-rose-500/40 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-300">
                Accelerated 3s
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSoundMuted(toggleMute())}
              className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 min-w-[36px] min-h-[36px] px-2 py-1 text-xs font-semibold text-slate-300 hover:text-white transition cursor-pointer touch-manipulation"
              aria-label={soundMuted ? 'Unmute sound effects' : 'Mute sound effects'}
              title={soundMuted ? 'Unmute sound' : 'Mute sound'}
            >
              {soundMuted ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-400" />
              )}
            </button>
            {isHost && isAuctionPhase && (
              <button
                type="button"
                onClick={onTogglePause}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 min-h-[36px] px-2.5 py-1 text-xs font-semibold text-slate-100 transition cursor-pointer touch-manipulation"
              >
                {room.status === 'paused' ? (
                  <>
                    <Play className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Resume</span>
                  </>
                ) : (
                  <>
                    <Pause className="w-3.5 h-3.5 text-amber-400" />
                    <span>Pause</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onLeaveRoom}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 hover:bg-slate-800 min-h-[36px] px-2.5 py-1 text-xs font-semibold text-slate-400 hover:text-white transition cursor-pointer touch-manipulation"
            >
              <LogOut className="w-3.5 h-3.5" />
              Exit
            </button>
          </div>
        </div>

        {!isAuctionPhase && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1.5 mt-2.5">
            {(teams ?? []).map((team) => {
              const squadIds = team?.squadPlayerIds ?? []
              const isSelf = team.id === currentTeamId
              const isBot = team.id?.startsWith('bot-')
              const meetsMin = squadIds.length >= MIN_SQUAD_SIZE
              const osCount = getOverseasCount(squadIds, playersById ?? {})
              const osCapped = osCount >= MAX_OVERSEAS_PLAYERS
              const meta = getIPLTeamMeta(team.iplTeamId, team.teamName)

              return (
                <button
                  key={team.id}
                  type="button"
                  onClick={() => onSelectTeam?.(team.id)}
                  style={
                    meta
                      ? {
                          borderLeftColor: meta.primaryColor,
                          borderLeftWidth: '3px',
                        }
                      : undefined
                  }
                  className={`rounded-lg border px-2 py-1.5 transition text-left cursor-pointer touch-manipulation ${
                    team.isEliminated
                      ? 'border-rose-500/40 bg-rose-950/25 opacity-75'
                      : isSelf
                        ? 'border-amber-500/60 bg-amber-500/10'
                        : 'border-slate-800 bg-slate-950 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 mb-0.5">
                    <span className="truncate text-[11px] font-bold text-white flex items-center gap-1">
                      <TeamLogo
                        team={meta}
                        teamName={team.teamName}
                        size="sm"
                        className="w-4 h-4"
                      />
                      {team.id === room.hostId && (
                        <Crown className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                      )}
                      {isBot && <Bot className="w-2.5 h-2.5 text-sky-400 shrink-0" />}
                      <span className="truncate">{meta ? meta.shortName : team.teamName}</span>
                    </span>
                    {team.isEliminated && (
                      <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-rose-400 shrink-0">
                        <AlertTriangle className="w-2.5 h-2.5" /> OUT
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-1 text-[10px]">
                    <span className="font-semibold text-emerald-400">
                      {formatPrice(team.purseRemaining)}
                    </span>
                    <span
                      className={`font-medium ${
                        meetsMin ? 'text-slate-300' : 'text-amber-300'
                      }`}
                    >
                      {squadIds.length}/{MAX_SQUAD_SIZE}
                    </span>
                    <span
                      className={`font-bold ${
                        osCapped ? 'text-rose-400' : 'text-slate-400'
                      }`}
                    >
                      OS:{osCount}/{MAX_OVERSEAS_PLAYERS}
                    </span>
                    <span className="text-slate-500 hidden sm:inline">
                      T:{team.tradesUsed}/{MAX_TRADES_PER_TEAM}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </header>
  )
}
