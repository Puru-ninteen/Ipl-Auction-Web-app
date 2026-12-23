import { useMemo, useState } from 'react'
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  Globe,
  Layers,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import {
  PLAYER_SETS,
  type Player,
  type PlayerRole,
  type PlayerSet,
  type Team,
} from '../types/auction'
import { formatPrice } from '../utils/formatters'

interface WishlistPanelProps {
  isOpen: boolean
  onClose: () => void
  currentPlayerId: string | null
  players: Player[]
  currentTeam: Team | null
  teamsById: Record<string, Team>
  onToggleWishlist: (playerId: string) => void
}

const ROLES: Array<'ALL' | PlayerRole> = ['ALL', 'BAT', 'BOWL', 'AR', 'WK']
const EMPTY_PLAYERS: Player[] = []

export function WishlistPanel({
  isOpen,
  onClose,
  currentPlayerId,
  players = [],
  currentTeam,
  teamsById = {},
  onToggleWishlist,
}: WishlistPanelProps) {
  const [activeTab, setActiveTab] = useState<'sets' | 'wishlist'>('sets')
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<'ALL' | PlayerRole>('ALL')
  const [setFilter, setSetFilter] = useState<'ALL' | PlayerSet>('ALL')
  const [originFilter, setOriginFilter] = useState<'ALL' | 'IND' | 'OS'>('ALL')
  const [wishlistView, setWishlistView] = useState<'saved' | 'all'>('all')
  const [expandedSets, setExpandedSets] = useState<Record<string, boolean>>({})

  const safePlayers = players ?? EMPTY_PLAYERS

  const currentPlayerSet = useMemo(() => {
    if (!currentPlayerId) {
      return null
    }
    return safePlayers.find((p) => p?.id === currentPlayerId)?.set ?? null
  }, [currentPlayerId, safePlayers])

  const setBuckets = useMemo(() => {
    const map: Record<
      PlayerSet,
      { total: number; remaining: Player[]; hasLive: boolean }
    > = {} as Record<PlayerSet, { total: number; remaining: Player[]; hasLive: boolean }>
    for (const s of PLAYER_SETS) {
      map[s] = { total: 0, remaining: [], hasLive: false }
    }
    for (const p of safePlayers) {
      if (!p?.set || !map[p.set]) {
        continue
      }
      map[p.set].total += 1
      if (p.status === 'live') {
        map[p.set].hasLive = true
        map[p.set].remaining.push(p)
      } else if (p.status === 'upcoming') {
        map[p.set].remaining.push(p)
      }
    }
    return map
  }, [safePlayers])

  const wishlistSet = useMemo(
    () => new Set(currentTeam?.wishlistIds ?? []),
    [currentTeam?.wishlistIds],
  )

  const filteredPlayers = useMemo(() => {
    const q = query.trim().toLowerCase()
    return safePlayers.filter((p) => {
      if (!p) {
        return false
      }
      if (wishlistView === 'saved' && !wishlistSet.has(p.id)) {
        return false
      }
      if (roleFilter !== 'ALL' && p.role !== roleFilter) {
        return false
      }
      if (setFilter !== 'ALL' && p.set !== setFilter) {
        return false
      }
      if (originFilter === 'IND' && p.isOverseas) {
        return false
      }
      if (originFilter === 'OS' && !p.isOverseas) {
        return false
      }
      if (
        q &&
        !(p.name ?? '').toLowerCase().includes(q) &&
        !(p.country ?? '').toLowerCase().includes(q) &&
        !(p.set ?? '').toLowerCase().includes(q)
      ) {
        return false
      }
      return true
    })
  }, [
    safePlayers,
    wishlistView,
    wishlistSet,
    roleFilter,
    setFilter,
    originFilter,
    query,
  ])

  if (!isOpen) {
    return null
  }

  const toggleSetAccordion = (setName: PlayerSet) => {
    setExpandedSets((prev) => {
      const currentlyExpanded =
        prev[setName] ?? (currentPlayerSet === setName)
      return { ...prev, [setName]: !currentlyExpanded }
    })
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-end bg-slate-950/85"
      onClick={onClose}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg h-[88vh] sm:h-full rounded-t-2xl sm:rounded-none sm:border-l border-slate-800 bg-slate-900 flex flex-col overflow-hidden"
      >
        <div className="p-4 border-b border-slate-800 space-y-3 shrink-0">
          <div className="mx-auto h-1 w-10 rounded-full bg-slate-700 sm:hidden" />

          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-extrabold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" />
              Sets & Wishlist
            </h3>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 bg-slate-800 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-300 hover:text-white transition cursor-pointer touch-manipulation"
              aria-label="Close sets and wishlist"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-950 p-1 border border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('sets')}
              className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer touch-manipulation ${
                activeTab === 'sets'
                  ? 'bg-violet-500 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Sets ({PLAYER_SETS.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('wishlist')}
              className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer touch-manipulation ${
                activeTab === 'wishlist'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              Wishlist ({wishlistSet.size})
            </button>
          </div>
        </div>

        {activeTab === 'sets' ? (
          <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
            {PLAYER_SETS.map((setName) => {
              const bucket = setBuckets[setName] ?? {
                total: 0,
                remaining: [],
                hasLive: false,
              }
              const isLive = bucket.hasLive || currentPlayerSet === setName
              const isCompleted = bucket.total > 0 && bucket.remaining.length === 0 && !isLive
              const isExpanded = expandedSets[setName] ?? isLive

              return (
                <div
                  key={setName}
                  className={`rounded-xl border transition ${
                    isLive
                      ? 'border-violet-500/60 bg-violet-500/10'
                      : isCompleted
                        ? 'border-slate-800/70 bg-slate-950/40 opacity-75'
                        : 'border-slate-800 bg-slate-950/75'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleSetAccordion(setName)}
                    className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer touch-manipulation"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <span className="text-xs sm:text-sm font-bold text-white truncate">
                        {setName}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider shrink-0 ${
                          isLive
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : isCompleted
                              ? 'bg-slate-800 text-slate-400'
                              : 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                        }`}
                      >
                        {isLive ? 'LIVE' : isCompleted ? 'COMPLETED' : 'UPCOMING'}
                      </span>
                    </div>

                    <span className="text-xs font-bold text-slate-300 shrink-0">
                      {bucket.remaining.length}/{bucket.total} left
                    </span>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-slate-800/80 p-2.5 space-y-1.5 max-h-64 overflow-y-auto">
                      {bucket.remaining.length === 0 ? (
                        <p className="text-center text-[11px] text-slate-500 py-2">
                          All players in this set have been called.
                        </p>
                      ) : (
                        bucket.remaining.map((player) => {
                          const isSaved = wishlistSet.has(player.id)
                          return (
                            <div
                              key={player.id}
                              className={`rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 text-xs ${
                                player.status === 'live'
                                  ? 'border-emerald-500/50 bg-emerald-500/15'
                                  : 'border-slate-800 bg-slate-900/80'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate font-bold text-white">
                                    {player.name}
                                  </span>
                                  {player.isOverseas && (
                                    <Globe className="w-3 h-3 text-amber-400 shrink-0" />
                                  )}
                                </div>
                                <p className="text-[10px] text-slate-400">
                                  {player.role} · {player.country} · Base{' '}
                                  {formatPrice(player.basePrice)}
                                </p>
                              </div>

                              {currentTeam && (
                                <button
                                  type="button"
                                  onClick={() => onToggleWishlist(player.id)}
                                  className={`rounded-lg min-w-[36px] min-h-[36px] flex items-center justify-center transition cursor-pointer touch-manipulation shrink-0 ${
                                    isSaved
                                      ? 'bg-amber-500/20 text-amber-400'
                                      : 'text-slate-500 hover:text-slate-200 hover:bg-slate-800'
                                  }`}
                                  title="Toggle wishlist"
                                >
                                  <Bookmark
                                    className="w-3.5 h-3.5"
                                    fill={isSaved ? 'currentColor' : 'none'}
                                  />
                                </button>
                              )}
                            </div>
                          )
                        })
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          <>
            <div className="p-3 sm:p-4 border-b border-slate-800 space-y-2.5 shrink-0">
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-950 p-1 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setWishlistView('saved')}
                  className={`min-h-[36px] rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer touch-manipulation ${
                    wishlistView === 'saved'
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  My Wishlist ({wishlistSet.size})
                </button>
                <button
                  type="button"
                  onClick={() => setWishlistView('all')}
                  className={`min-h-[36px] rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer touch-manipulation ${
                    wishlistView === 'all'
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  All Players ({safePlayers.length})
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search player, country, or set..."
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 pl-8 pr-3 py-2 text-xs text-white placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <select
                value={setFilter}
                onChange={(e) => setSetFilter(e.target.value as 'ALL' | PlayerSet)}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-200 focus:border-amber-500 focus:outline-none"
              >
                <option value="ALL">All Auction Sets ({safePlayers.length})</option>
                {PLAYER_SETS.map((s) => (
                  <option key={s} value={s}>
                    {s} ({setBuckets[s]?.total ?? 0})
                  </option>
                ))}
              </select>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1">
                  {ROLES.map((role) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => setRoleFilter(role)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                        roleFilter === role
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {role}
                    </button>
                  ))}
                </div>

                <div className="flex gap-1">
                  {(['ALL', 'IND', 'OS'] as const).map((origin) => (
                    <button
                      key={origin}
                      type="button"
                      onClick={() => setOriginFilter(origin)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                        originFilter === origin
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                          : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {origin}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {!currentTeam && wishlistView === 'saved' ? (
                <p className="text-center text-xs text-slate-500 py-10">
                  Spectator mode cannot save a private wishlist. Switch to All Players to browse the pool.
                </p>
              ) : filteredPlayers.length === 0 ? (
                <div className="text-center text-xs text-slate-500 py-10 space-y-2">
                  <p>
                    {wishlistView === 'saved'
                      ? 'Your private wishlist is empty.'
                      : 'No matching players found.'}
                  </p>
                  {wishlistView === 'saved' && (
                    <button
                      type="button"
                      onClick={() => setWishlistView('all')}
                      className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-500/25 transition cursor-pointer"
                    >
                      Browse All Players to Bookmark
                    </button>
                  )}
                </div>
              ) : (
                filteredPlayers.map((player) => {
                  const isSaved = wishlistSet.has(player.id)
                  const buyer = player.soldTo ? teamsById?.[player.soldTo] ?? null : null
                  return (
                    <div
                      key={player.id}
                      className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 transition ${
                        player.status === 'live'
                          ? 'border-emerald-500/50 bg-emerald-500/10'
                          : isSaved
                            ? 'border-amber-500/40 bg-amber-500/5'
                            : 'border-slate-800/80 bg-slate-950/60 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={player.imageUrl}
                          alt={player.name}
                          className="w-9 h-9 rounded-lg shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-bold text-white">
                              {player.name}
                            </span>
                            {player.isOverseas && (
                              <Globe className="w-3 h-3 text-amber-400 shrink-0" />
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400 mt-0.5">
                            <span className="rounded bg-violet-500/15 border border-violet-500/30 px-1.5 py-0.2 font-semibold text-violet-300">
                              {player.set}
                            </span>
                            <span className="font-semibold text-slate-300">{player.role}</span>
                            <span>{player.country}</span>
                            <span>
                              {player.status === 'sold' && player.soldPrice
                                ? `${formatPrice(player.soldPrice)} · ${buyer?.teamName ?? 'Sold'}`
                                : player.status === 'unsold'
                                  ? 'Unsold'
                                  : `Base ${formatPrice(player.basePrice)}`}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            player.status === 'live'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : player.status === 'sold'
                                ? 'bg-sky-500/20 text-sky-300'
                                : player.status === 'unsold'
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {player.status}
                        </span>
                        {currentTeam && (
                          <button
                            type="button"
                            onClick={() => onToggleWishlist(player.id)}
                            className={`rounded-lg min-w-[38px] min-h-[38px] flex items-center justify-center transition cursor-pointer touch-manipulation ${
                              isSaved
                                ? 'bg-amber-500/20 text-amber-400'
                                : 'text-slate-500 hover:text-slate-200 hover:bg-slate-800'
                            }`}
                            title="Toggle wishlist"
                          >
                            <Bookmark
                              className="w-3.5 h-3.5"
                              fill={isSaved ? 'currentColor' : 'none'}
                            />
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  )
}
