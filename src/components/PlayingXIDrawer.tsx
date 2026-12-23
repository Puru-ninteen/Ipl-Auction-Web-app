import { useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Globe,
  GripVertical,
  ListOrdered,
  Loader2,
  Lock,
  Sparkles,
  Trophy,
  Users,
  X,
} from 'lucide-react'
import type { Player, PlayerRole, RoomState, Team } from '../types/auction'
import { sortPlayingXIByPosition } from '../utils/auctionRules'
import { formatPrice } from '../utils/formatters'
import { generateBestPlayingXI } from '../utils/geminiEvaluator'

interface PlayingXIDrawerProps {
  isOpen: boolean
  isFullStage: boolean
  room: RoomState
  currentTeam: Team | null
  allTeams: Team[]
  playersById: Record<string, Player>
  isHost: boolean
  error: string | null
  onClose: () => void
  onTogglePlayer: (playerId: string) => void
  onReorderXI: (teamId: string, newOrder: string[]) => void
  onApplyCustomXI: (xiIds: string[]) => Promise<void>
  onSubmitXI: () => void
  onProceedToEval: () => void
}

const ROLE_GROUPS: Array<{ role: PlayerRole; label: string; colorClass: string }> = [
  { role: 'WK', label: 'Wicketkeepers (WK)', colorClass: 'text-amber-300' },
  { role: 'BAT', label: 'Batters (BAT)', colorClass: 'text-sky-300' },
  { role: 'AR', label: 'All-Rounders (AR)', colorClass: 'text-emerald-300' },
  { role: 'BOWL', label: 'Bowlers (BOWL)', colorClass: 'text-rose-300' },
]

export function PlayingXIDrawer({
  isOpen,
  isFullStage,
  room,
  currentTeam,
  allTeams,
  playersById,
  isHost,
  error,
  onClose,
  onTogglePlayer,
  onReorderXI,
  onApplyCustomXI,
  onSubmitXI,
  onProceedToEval,
}: PlayingXIDrawerProps) {
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null)
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)
  const [aiLoading, setAiLoading] = useState(false)
  const [aiReason, setAiReason] = useState<string | null>(null)
  const [aiError, setAiError] = useState<string | null>(null)
  const dragIndexRef = useRef<number | null>(null)
  const hoverIndexRef = useRef<number | null>(null)

  const squadPlayers = useMemo(
    () =>
      (currentTeam?.squadPlayerIds ?? [])
        .map((id) => playersById[id])
        .filter((p): p is Player => Boolean(p))
        .sort(
          (a, b) =>
            (b.soldPrice ?? b.basePrice) - (a.soldPrice ?? a.basePrice) ||
            a.name.localeCompare(b.name),
        ),
    [currentTeam?.squadPlayerIds, playersById],
  )

  const groupedSquad = useMemo(() => {
    const map: Record<PlayerRole, Player[]> = {
      WK: [],
      BAT: [],
      AR: [],
      BOWL: [],
    }
    for (const p of squadPlayers) {
      map[p.role].push(p)
    }
    return map
  }, [squadPlayers])

  const orderedXIIds = useMemo(() => {
    const rawIds = currentTeam?.playingXI ?? []
    if (currentTeam?.customXiOrder) {
      return rawIds.filter((id) => Boolean(playersById[id]))
    }
    return sortPlayingXIByPosition(rawIds, playersById)
  }, [currentTeam?.playingXI, currentTeam?.customXiOrder, playersById])

  const xiPlayers = useMemo(
    () =>
      orderedXIIds
        .map((id) => playersById[id])
        .filter((p): p is Player => Boolean(p)),
    [orderedXIIds, playersById],
  )

  if (!isFullStage && !isOpen) {
    return null
  }

  const moveItem = (fromIndex: number, toIndex: number) => {
    if (
      !currentTeam ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= orderedXIIds.length ||
      toIndex >= orderedXIIds.length ||
      fromIndex === toIndex
    ) {
      return
    }
    const nextOrder = [...orderedXIIds]
    const [moved] = nextOrder.splice(fromIndex, 1)
    nextOrder.splice(toIndex, 0, moved)
    onReorderXI(currentTeam.id, nextOrder)
  }

  const handlePointerStart = (
    e: React.PointerEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (isReadOnly) {
      return
    }
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragIndexRef.current = index
    hoverIndexRef.current = index
    setDraggingIndex(index)
    setHoverIndex(index)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragIndexRef.current === null) {
      return
    }
    const el = document.elementFromPoint(e.clientX, e.clientY)
    const rowEl = el?.closest('[data-xi-index]') as HTMLElement | null
    if (rowEl && rowEl.dataset.xiIndex !== undefined) {
      const targetIdx = Number(rowEl.dataset.xiIndex)
      if (!Number.isNaN(targetIdx) && targetIdx !== hoverIndexRef.current) {
        hoverIndexRef.current = targetIdx
        setHoverIndex(targetIdx)
      }
    }
  }

  const handlePointerEnd = () => {
    const from = dragIndexRef.current
    const to = hoverIndexRef.current
    dragIndexRef.current = null
    hoverIndexRef.current = null
    setDraggingIndex(null)
    setHoverIndex(null)
    if (from !== null && to !== null && from !== to) {
      moveItem(from, to)
    }
  }

  const overseasInXI = xiPlayers.filter((p) => p.isOverseas).length
  const wkCount = xiPlayers.filter((p) => p.role === 'WK').length
  const batCount = xiPlayers.filter((p) => p.role === 'BAT').length
  const arCount = xiPlayers.filter((p) => p.role === 'AR').length
  const bowlCount = xiPlayers.filter((p) => p.role === 'BOWL').length

  const requiredXI = Math.min(11, squadPlayers.length)
  const isReadOnly =
    room.status === 'evaluation' || Boolean(currentTeam?.isEliminated)

  const activeTeams = allTeams.filter((t) => !t.isEliminated)
  const allTeamsLocked =
    activeTeams.length > 0 && activeTeams.every((t) => t.readyForEval)
  const canUseAiBestXI =
    Boolean(currentTeam) &&
    squadPlayers.length >= 11 &&
    !currentTeam?.readyForEval &&
    !isReadOnly &&
    !aiLoading

  const handleGenerateAiBestXI = async () => {
    if (!canUseAiBestXI) {
      return
    }
    setAiLoading(true)
    setAiError(null)
    try {
      const recommendation = await generateBestPlayingXI(squadPlayers)
      const squadSet = new Set(squadPlayers.map((p) => p.id))
      const uniqueIds = new Set(recommendation.xiIds)
      const validIds =
        recommendation.xiIds.length === 11 &&
        uniqueIds.size === 11 &&
        recommendation.xiIds.every((id) => squadSet.has(id))
      if (!validIds) {
        throw new Error('AI returned an invalid player selection for your squad')
      }
      const overseasTotal = recommendation.xiIds.filter(
        (id) => playersById[id]?.isOverseas,
      ).length
      if (overseasTotal > 4) {
        throw new Error(`AI exceeded 4 overseas limit (${overseasTotal}/4)`)
      }
      await onApplyCustomXI(recommendation.xiIds)
      setAiReason(recommendation.reason)
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Could not generate AI Best XI. Pick manually or retry.',
      )
    } finally {
      setAiLoading(false)
    }
  }

  const content = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-amber-400" />
              {currentTeam?.teamName ?? 'Your Squad'} — Playing XI
            </h2>
            {currentTeam && !currentTeam.isEliminated && (
              <button
                type="button"
                disabled={!canUseAiBestXI}
                onClick={() => void handleGenerateAiBestXI()}
                className="inline-flex items-center gap-1 rounded-full border border-violet-500/50 bg-violet-500/15 hover:bg-violet-500/25 disabled:opacity-45 px-2.5 py-1 text-[11px] font-bold text-violet-200 transition cursor-pointer disabled:cursor-not-allowed touch-manipulation"
              >
                {aiLoading ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Generating...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3 h-3 text-amber-300" />
                    AI Best XI
                  </>
                )}
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Select up to 11 players (max 4 OS), arrange batting order (#1–#11), and lock your XI.
          </p>
        </div>

        {!isFullStage && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 bg-slate-900 min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-400 hover:text-white transition cursor-pointer touch-manipulation"
            aria-label="Close squad drawer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {aiReason && (
        <div className="rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 py-2 flex items-start justify-between gap-2 text-xs text-violet-200">
          <span className="inline-flex items-start gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
            <span>{aiReason}</span>
          </span>
          <button
            type="button"
            onClick={() => setAiReason(null)}
            className="text-slate-400 hover:text-white shrink-0 cursor-pointer"
            aria-label="Dismiss AI note"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {aiError && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {aiError}
        </div>
      )}

      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
          <p className="text-[10px] text-slate-400">Selected XI</p>
          <p className="text-sm font-extrabold text-white">
            {xiPlayers.length}/{requiredXI}
          </p>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
          <p className="text-[10px] text-slate-400">Overseas</p>
          <p
            className={`text-sm font-extrabold ${
              overseasInXI > 4 ? 'text-rose-400' : 'text-amber-300'
            }`}
          >
            {overseasInXI}/4
          </p>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
          <p className="text-[10px] text-slate-400">WK</p>
          <p className="text-sm font-extrabold text-amber-300">{wkCount}</p>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
          <p className="text-[10px] text-slate-400">BAT</p>
          <p className="text-sm font-extrabold text-sky-300">{batCount}</p>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
          <p className="text-[10px] text-slate-400">AR</p>
          <p className="text-sm font-extrabold text-emerald-300">{arCount}</p>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
          <p className="text-[10px] text-slate-400">BOWL</p>
          <p className="text-sm font-extrabold text-rose-300">{bowlCount}</p>
        </div>
      </div>

      {isFullStage && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {currentTeam && !currentTeam.isEliminated && (
            <button
              type="button"
              onClick={onSubmitXI}
              className={`inline-flex items-center gap-1.5 rounded-lg min-h-[42px] px-4 py-2 text-xs font-bold transition cursor-pointer touch-manipulation ${
                currentTeam.readyForEval
                  ? 'bg-emerald-500/20 border border-emerald-500/50 text-emerald-300'
                  : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
              }`}
            >
              {currentTeam.readyForEval ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" /> Playing XI Locked
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5" /> Lock Playing XI
                </>
              )}
            </button>
          )}

          {isHost && (
            <button
              type="button"
              onClick={onProceedToEval}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg min-h-[42px] w-full sm:w-auto px-5 py-2 text-xs font-extrabold transition-all duration-500 cursor-pointer touch-manipulation ${
                allTeamsLocked
                  ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 ring-2 ring-emerald-300/70 shadow-[0_0_20px_rgba(16,185,129,0.5)]'
                  : 'bg-emerald-600/80 hover:bg-emerald-500 text-slate-950'
              }`}
            >
              <Trophy className="w-4 h-4" />
              Run Evaluation
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      {isFullStage && (
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
            Team Lock Status:
          </span>
          {allTeams.map((team) => (
            <span
              key={team.id}
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                team.isEliminated
                  ? 'bg-rose-500/20 text-rose-300'
                  : team.readyForEval
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
              }`}
            >
              {team.teamName}:{' '}
              {team.isEliminated ? 'Eliminated' : team.readyForEval ? 'Locked' : 'Selecting'}
            </span>
          ))}
        </div>
      )}

      {xiPlayers.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <ListOrdered className="w-3.5 h-3.5 text-emerald-400" />
              Playing XI Batting Order ({xiPlayers.length}/11)
            </h3>
            <span className="text-[10px] text-slate-500">
              Drag handle or tap arrows
            </span>
          </div>

          <div className="grid sm:grid-cols-2 gap-1.5">
            {xiPlayers.map((player, index) => {
              const isDragged = draggingIndex === index
              const isDropTarget =
                draggingIndex !== null &&
                draggingIndex !== index &&
                hoverIndex === index

              return (
                <div
                  key={player.id}
                  data-xi-index={index}
                  className={`rounded-lg border px-2 py-1.5 flex items-center justify-between gap-1.5 transition select-none ${
                    isDragged
                      ? 'border-amber-400 bg-amber-500/20'
                      : isDropTarget
                        ? 'border-sky-400 bg-sky-500/15'
                        : 'border-slate-800 bg-slate-900'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {!isReadOnly && (
                      <button
                        type="button"
                        onPointerDown={(e) => handlePointerStart(e, index)}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerEnd}
                        onPointerCancel={handlePointerEnd}
                        className="touch-none rounded p-1 text-slate-400 hover:text-amber-300 cursor-grab active:cursor-grabbing shrink-0"
                        aria-label={`Drag ${player.name} to reorder`}
                      >
                        <GripVertical className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <span className="w-5 text-[11px] font-mono font-bold text-amber-300 shrink-0">
                      #{index + 1}
                    </span>
                    <span className="rounded bg-slate-800 px-1 py-0.2 text-[9px] font-bold text-sky-300 shrink-0">
                      {player.role}
                    </span>
                    <span className="truncate text-xs font-bold text-white">
                      {player.name}
                    </span>
                    {player.isOverseas && (
                      <Globe className="w-3 h-3 text-amber-400 shrink-0" />
                    )}
                  </div>

                  {!isReadOnly && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => moveItem(index, index - 1)}
                        className="rounded border border-slate-700 bg-slate-950 hover:bg-slate-800 disabled:opacity-30 min-w-[28px] min-h-[28px] flex items-center justify-center text-slate-300 cursor-pointer disabled:cursor-not-allowed touch-manipulation"
                        aria-label={`Move ${player.name} up`}
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={index === xiPlayers.length - 1}
                        onClick={() => moveItem(index, index + 1)}
                        className="rounded border border-slate-700 bg-slate-950 hover:bg-slate-800 disabled:opacity-30 min-w-[28px] min-h-[28px] flex items-center justify-center text-slate-300 cursor-pointer disabled:cursor-not-allowed touch-manipulation"
                        aria-label={`Move ${player.name} down`}
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {squadPlayers.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-slate-950 py-10 text-center text-xs text-slate-500">
          No players drafted yet. Win bids on the Auction Stage to build your squad.
        </div>
      ) : (
        <div className="space-y-3">
          {ROLE_GROUPS.map(({ role, label, colorClass }) => {
            const list = groupedSquad[role] ?? []
            if (list.length === 0) {
              return null
            }
            return (
              <div key={role} className="space-y-1.5">
                <h3
                  className={`text-[11px] font-extrabold uppercase tracking-wider ${colorClass}`}
                >
                  {label} · {list.length}
                </h3>
                <div className="space-y-1">
                  {list.map((player) => {
                    const xiPosition = orderedXIIds.indexOf(player.id)
                    const isSelected = xiPosition !== -1
                    return (
                      <button
                        key={player.id}
                        type="button"
                        disabled={isReadOnly}
                        onClick={() => onTogglePlayer(player.id)}
                        className={`w-full rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 text-left transition cursor-pointer disabled:cursor-not-allowed touch-manipulation ${
                          isSelected
                            ? 'border-emerald-500/70 bg-emerald-500/15'
                            : 'border-slate-800 bg-slate-950 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-300 shrink-0">
                            {player.role}
                          </span>
                          <span className="truncate text-xs font-bold text-white">
                            {player.name}
                          </span>
                          {player.isOverseas && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1 py-0.2 text-[9px] font-bold text-amber-300 shrink-0">
                              <Globe className="w-2.5 h-2.5" /> OS
                            </span>
                          )}
                          <span className="hidden sm:inline text-[10px] text-slate-400 shrink-0">
                            {player.country}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] font-semibold text-emerald-400">
                            {formatPrice(player.soldPrice ?? player.basePrice)}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                              isSelected
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {isSelected ? `#${xiPosition + 1}` : 'Bench'}
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )

  if (isFullStage) {
    return (
      <div className="max-w-5xl mx-auto px-3 sm:px-4 py-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 sm:p-5">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[10px] font-bold text-amber-300 mb-3">
            <Sparkles className="w-3 h-3" />
            FINAL SQUAD LOCK PHASE
          </div>
          {content}
        </div>
      </div>
    )
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/85"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl bg-slate-900 border-l border-slate-800 h-full overflow-y-auto overscroll-contain p-4 sm:p-5 pb-10"
      >
        {content}
      </div>
    </div>
  )
}
