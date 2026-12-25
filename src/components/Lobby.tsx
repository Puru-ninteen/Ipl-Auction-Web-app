import { useEffect, useState } from 'react'
import {
  Bot,
  Crown,
  Eye,
  Gavel,
  LogIn,
  Play,
  Plus,
  Trash2,
  Users,
} from 'lucide-react'
import { isFirebaseConfigured } from '../config/firebase'
import { IPL_TEAMS, getIPLTeamMeta, type IPLTeamId } from '../data/iplTeams'
import { INITIAL_PLAYERS } from '../data/players'
import { getSavedRoomSeat, type RoomDocument } from '../hooks/useAuctionRoom'
import type { ChatMessage } from '../types/auction'
import { MAX_SQUAD_SIZE, MIN_SQUAD_SIZE } from '../utils/auctionRules'
import { formatPrice } from '../utils/formatters'
import { InviteBar } from './InviteBar'
import { RoomChat } from './RoomChat'
import { TeamLogo } from './TeamLogo'

interface LobbyProps {
  roomDoc: RoomDocument | null
  currentTeamId: string | null
  isHost: boolean
  error: string | null
  messages: ChatMessage[]
  onSendMessage: (text: string) => void
  onFetchTakenFranchises: (roomCode: string) => Promise<string[]>
  onCreateRoom: (ownerName: string, iplTeamId: IPLTeamId, botCount: number) => void
  onJoinRoom: (
    roomCode: string,
    ownerName: string,
    iplTeamId: IPLTeamId | 'SPECTATOR',
  ) => void
  onAddAiTeam: () => void
  onRemoveTeam: (teamId: string) => void
  onStartAuction: () => void
  onLeaveRoom: () => void
}

function getRoomCodeFromUrl(): string {
  if (typeof window === 'undefined') {
    return ''
  }
  const param = new URLSearchParams(window.location.search).get('room')
  return param ? param.trim().toUpperCase() : ''
}

export function Lobby({
  roomDoc,
  currentTeamId,
  isHost,
  error,
  messages,
  onSendMessage,
  onFetchTakenFranchises,
  onCreateRoom,
  onJoinRoom,
  onAddAiTeam,
  onRemoveTeam,
  onStartAuction,
  onLeaveRoom,
}: LobbyProps) {
  const [initialUrlCode] = useState(() => getRoomCodeFromUrl())
  const [initialSeat] = useState(() =>
    initialUrlCode ? getSavedRoomSeat(initialUrlCode) : null,
  )
  const [mode, setMode] = useState<'create' | 'join'>(() =>
    initialUrlCode ? 'join' : 'create',
  )
  const [ownerName, setOwnerName] = useState(() => initialSeat?.ownerName ?? '')
  const [selectedTeamId, setSelectedTeamId] = useState<IPLTeamId | 'SPECTATOR'>(
    () => initialSeat?.iplTeamId ?? 'CSK',
  )
  const [roomCodeInput, setRoomCodeInput] = useState(() => initialUrlCode)
  const [takenTeamIds, setTakenTeamIds] = useState<string[]>([])
  const [botCount, setBotCount] = useState(3)

  const cleanJoinCode = roomCodeInput.trim().toUpperCase()
  const activeSavedSeat =
    mode === 'join' && cleanJoinCode.length >= 4
      ? getSavedRoomSeat(cleanJoinCode)
      : null

  useEffect(() => {
    if (mode !== 'join') {
      return
    }
    if (cleanJoinCode.length < 4) {
      return
    }
    let cancelled = false
    void onFetchTakenFranchises(cleanJoinCode).then((ids) => {
      if (!cancelled) {
        setTakenTeamIds(ids)
        const ownSeat = getSavedRoomSeat(cleanJoinCode)
        if (
          selectedTeamId !== 'SPECTATOR' &&
          ids.includes(selectedTeamId) &&
          ownSeat?.iplTeamId !== selectedTeamId
        ) {
          const firstOpen = IPL_TEAMS.find(
            (t) => !ids.includes(t.id) || ownSeat?.iplTeamId === t.id,
          )
          setSelectedTeamId(firstOpen ? firstOpen.id : 'SPECTATOR')
        }
      }
    })
    return () => {
      cancelled = true
    }
  }, [mode, cleanJoinCode, onFetchTakenFranchises, selectedTeamId])

  const activeTakenSet = new Set(
    mode === 'join' && cleanJoinCode.length >= 4
      ? takenTeamIds.filter((id) => id !== activeSavedSeat?.iplTeamId)
      : [],
  )

  const trimmedOwner = ownerName.trim()
  const isOwnerValid = trimmedOwner.length >= 4
  const canSubmitForm =
    isOwnerValid &&
    (mode === 'create'
      ? selectedTeamId !== 'SPECTATOR'
      : roomCodeInput.trim().length >= 4)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSubmitForm) {
      return
    }
    if (mode === 'create') {
      if (selectedTeamId === 'SPECTATOR') {
        return
      }
      onCreateRoom(trimmedOwner, selectedTeamId, botCount)
      return
    }
    onJoinRoom(roomCodeInput, trimmedOwner, selectedTeamId)
  }

  if (!roomDoc) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-3 sm:p-4">
        <div className="w-full max-w-4xl grid lg:grid-cols-12 gap-4 items-stretch">
          <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-slate-900 p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-bold text-amber-300 mb-3">
                <Gavel className="w-3 h-3" />
                T20 FRANCHISE MEGA AUCTION
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white mb-2">
                Build Your Ultimate IPL Franchise
              </h1>
              <p className="text-xs text-slate-300 leading-relaxed">
                ₹120 Cr purse, {INITIAL_PLAYERS.length} players across 14 sets, live chat,
                3-minute trade window, and 7-scenario tactical evaluation.
              </p>
            </div>

            <div className="space-y-2 text-xs text-slate-300">
              <div className="flex items-center justify-between rounded-lg bg-slate-950 border border-slate-800 px-3 py-2">
                <span className="text-slate-400">Starting Purse</span>
                <span className="font-semibold text-emerald-400">₹120.00 Cr</span>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-slate-950 border border-slate-800 px-3 py-2">
                <span className="text-slate-400">Squad Rules</span>
                <span className="font-semibold text-slate-100">
                  {MIN_SQUAD_SIZE}–{MAX_SQUAD_SIZE} Players · Max 8 OS
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-slate-950 border border-slate-800 px-3 py-2">
                <span className="text-slate-400">Max Bid Caps</span>
                <span className="font-semibold text-amber-300">₹25 Cr IND · ₹20 Cr OS</span>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-slate-950 border border-slate-800 px-3 py-2">
                <span className="text-slate-400">Sync Mode</span>
                <span className="font-semibold text-sky-400">
                  {isFirebaseConfigured ? 'Firebase Cloud Sync' : 'Multi-Tab Local Sync'}
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-slate-900 p-4 sm:p-5 flex flex-col justify-center">
            <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-950 p-1 border border-slate-800 mb-4">
              <button
                type="button"
                onClick={() => {
                  setMode('create')
                  setTakenTeamIds([])
                  if (selectedTeamId === 'SPECTATOR') {
                    setSelectedTeamId('CSK')
                  }
                }}
                className={`rounded-md min-h-[40px] py-1.5 text-xs font-bold transition cursor-pointer touch-manipulation ${
                  mode === 'create'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Create Room
              </button>
              <button
                type="button"
                onClick={() => setMode('join')}
                className={`rounded-md min-h-[40px] py-1.5 text-xs font-bold transition cursor-pointer touch-manipulation ${
                  mode === 'join'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Join Room
              </button>
            </div>

            {mode === 'join' && activeSavedSeat && (
              <div className="mb-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <TeamLogo
                    iplTeamId={
                      activeSavedSeat.iplTeamId === 'SPECTATOR'
                        ? undefined
                        : activeSavedSeat.iplTeamId
                    }
                    shortName={
                      activeSavedSeat.iplTeamId === 'SPECTATOR'
                        ? 'SPEC'
                        : activeSavedSeat.iplTeamId
                    }
                    size="sm"
                  />
                  <div className="min-w-0 text-xs">
                    <p className="font-bold text-emerald-200 truncate">
                      Saved Seat: {activeSavedSeat.iplTeamId} ({activeSavedSeat.ownerName})
                    </p>
                    <p className="text-[10px] text-emerald-300/80">
                      Rejoin your live purse, squad &amp; wishlist instantly
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onJoinRoom(
                      activeSavedSeat.roomCode,
                      activeSavedSeat.ownerName,
                      activeSavedSeat.iplTeamId,
                    )
                  }
                  className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-3 py-1.5 text-xs font-extrabold transition cursor-pointer touch-manipulation shrink-0"
                >
                  Rejoin Now
                </button>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className={`grid gap-2.5 ${mode === 'join' ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
                {mode === 'join' && (
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                      Room Code
                    </label>
                    <input
                      type="text"
                      value={roomCodeInput}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase()
                        setRoomCodeInput(val)
                        if (val.trim().length < 4) {
                          setTakenTeamIds([])
                        }
                      }}
                      placeholder="e.g. K7X9P2"
                      maxLength={8}
                      required
                      className="w-full min-h-[40px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono uppercase tracking-widest text-white placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                    Owner Name (min 4 chars)
                  </label>
                  <input
                    type="text"
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="Enter at least 4 characters"
                    required
                    minLength={4}
                    className="w-full min-h-[40px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
                  />
                  {trimmedOwner.length > 0 && !isOwnerValid && (
                    <p className="text-[11px] text-amber-300 mt-1">
                      Enter at least 4 characters ({trimmedOwner.length}/4)
                    </p>
                  )}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Select IPL Franchise
                  </label>
                  <span className="text-[11px] font-semibold text-amber-300">
                    {selectedTeamId === 'SPECTATOR'
                      ? 'Spectator Mode'
                      : IPL_TEAMS.find((t) => t.id === selectedTeamId)?.name}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                  {IPL_TEAMS.map((team) => {
                    const isTaken = activeTakenSet.has(team.id)
                    const isOwnSeat = activeSavedSeat?.iplTeamId === team.id
                    const isSelected = selectedTeamId === team.id
                    return (
                      <button
                        key={team.id}
                        type="button"
                        disabled={isTaken}
                        onClick={() => setSelectedTeamId(team.id)}
                        style={
                          isSelected && !isTaken
                            ? {
                                borderColor: team.primaryColor,
                              }
                            : undefined
                        }
                        className={`relative rounded-lg border px-2 py-1.5 flex items-center gap-1.5 text-left transition min-h-[44px] touch-manipulation ${
                          isTaken
                            ? 'border-slate-800 bg-slate-950/40 opacity-40 grayscale cursor-not-allowed'
                            : isSelected
                              ? 'bg-slate-800 cursor-pointer'
                              : isOwnSeat
                                ? 'border-emerald-500/60 bg-emerald-500/10 cursor-pointer'
                                : 'border-slate-800 bg-slate-950 hover:border-slate-700 cursor-pointer'
                        }`}
                      >
                        <TeamLogo team={team} size="sm" className="w-6 h-6" />
                        <div className="min-w-0">
                          <span className="block text-[11px] font-extrabold text-white leading-tight">
                            {team.shortName}
                          </span>
                          <span
                            className={`block text-[9px] leading-tight truncate ${
                              isOwnSeat ? 'font-bold text-emerald-300' : 'text-slate-400'
                            }`}
                          >
                            {isTaken ? 'TAKEN' : isOwnSeat ? 'YOUR SEAT' : team.name}
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>

                {mode === 'join' && (
                  <button
                    type="button"
                    onClick={() => setSelectedTeamId('SPECTATOR')}
                    className={`mt-2 w-full min-h-[40px] rounded-lg border px-3 py-1.5 flex items-center justify-between text-xs font-semibold transition cursor-pointer touch-manipulation ${
                      selectedTeamId === 'SPECTATOR'
                        ? 'border-sky-400 bg-sky-500/15 text-sky-200'
                        : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5 text-sky-400" />
                      <span>Join as Spectator</span>
                    </span>
                    <span className="text-[10px] text-slate-400">Watch live only</span>
                  </button>
                )}
              </div>

              {mode === 'create' && (
                <div>
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                    <span>AI Rival Franchises</span>
                    <span className="text-amber-400">{botCount} AI Teams</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={9}
                    value={botCount}
                    onChange={(e) => setBotCount(Number(e.target.value))}
                    className="w-full accent-amber-500"
                  />
                </div>
              )}

              {error && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={!canSubmitForm}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold py-2.5 text-xs transition cursor-pointer disabled:cursor-not-allowed touch-manipulation"
              >
                {mode === 'create' ? (
                  <>
                    <Plus className="w-4 h-4" />
                    Launch Auction Room
                  </>
                ) : selectedTeamId === 'SPECTATOR' ? (
                  <>
                    <Eye className="w-4 h-4" />
                    Watch as Spectator
                  </>
                ) : (
                  <>
                    <LogIn className="w-4 h-4" />
                    Enter Auction Room
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      </div>
    )
  }

  const teamsList = Object.values(roomDoc.teams ?? {})
  const canStart = teamsList.length >= 2

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-4xl space-y-3">
        <InviteBar roomCode={roomDoc.room.roomCode} compact />

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-amber-400">
                Auction War Room Lobby
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold text-white">
                  Room {roomDoc.room.roomCode}
                </h2>
                {!currentTeamId && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                    <Eye className="w-3 h-3" />
                    Spectator
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onLeaveRoom}
              className="rounded-lg border border-slate-700 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 transition cursor-pointer touch-manipulation"
            >
              Leave Room
            </button>
          </div>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Users className="w-4 h-4 text-amber-400" />
              Franchises ({teamsList.length}/{IPL_TEAMS.length})
            </div>
            {isHost && teamsList.length < IPL_TEAMS.length && (
              <button
                type="button"
                onClick={onAddAiTeam}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 min-h-[36px] px-2.5 py-1 text-xs font-semibold text-slate-200 transition cursor-pointer touch-manipulation"
              >
                <Bot className="w-3.5 h-3.5 text-sky-400" />
                Add AI Franchise
              </button>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-2">
            {teamsList.map((team) => {
              const isSelf = team.id === currentTeamId
              const isRoomHost = team.id === roomDoc.room.hostId
              const isBot = team.id.startsWith('bot-')
              const meta = getIPLTeamMeta(team.iplTeamId, team.teamName)
              return (
                <div
                  key={team.id}
                  style={
                    meta
                      ? {
                          borderLeftColor: meta.primaryColor,
                          borderLeftWidth: '3px',
                        }
                      : undefined
                  }
                  className={`rounded-lg border px-3 py-2 flex items-center justify-between ${
                    isSelf
                      ? 'border-amber-500/60 bg-amber-500/10'
                      : 'border-slate-800 bg-slate-950'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <TeamLogo team={meta} teamName={team.teamName} size="md" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="font-bold text-white text-xs truncate">
                          {team.teamName}
                        </span>
                        {isRoomHost && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                            <Crown className="w-2.5 h-2.5" /> HOST
                          </span>
                        )}
                        {isBot && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-bold text-sky-300">
                            <Bot className="w-2.5 h-2.5" /> AI
                          </span>
                        )}
                        {isSelf && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                            YOU
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400">{team.ownerName}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-bold text-emerald-400">
                      {formatPrice(team.purseRemaining)}
                    </span>
                    {isHost && !isRoomHost && (
                      <button
                        type="button"
                        onClick={() => onRemoveTeam(team.id)}
                        className="rounded-lg min-w-[32px] min-h-[32px] flex items-center justify-center text-slate-500 hover:bg-rose-500/15 hover:text-rose-400 transition cursor-pointer touch-manipulation"
                        title="Remove franchise"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          <RoomChat messages={messages} onSendMessage={onSendMessage} />

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
            <p className="text-xs text-slate-400">
              {isHost
                ? canStart
                  ? `Ready to begin with ${INITIAL_PLAYERS.length} players.`
                  : 'Add at least 1 more franchise (human or AI) to start.'
                : 'Waiting for the room host to start the auction...'}
            </p>

            {isHost && (
              <button
                type="button"
                disabled={!canStart}
                onClick={onStartAuction}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold px-5 py-2.5 text-xs transition cursor-pointer disabled:cursor-not-allowed touch-manipulation"
              >
                <Play className="w-4 h-4" />
                Start Mega Auction
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
