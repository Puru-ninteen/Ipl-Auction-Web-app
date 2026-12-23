import { useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, Gavel, History, X } from 'lucide-react'
import { getIPLTeamMeta } from '../data/iplTeams'
import type { Player, SoldLogEntry, Team } from '../types/auction'
import { formatPrice } from '../utils/formatters'
import { TeamLogo } from './TeamLogo'

interface AuctionTickerProps {
  soldLog?: SoldLogEntry[]
  teamsById?: Record<string, Team>
  playersById?: Record<string, Player>
}

export function AuctionTicker({
  soldLog = [],
  teamsById = {},
  playersById = {},
}: AuctionTickerProps) {
  const [expanded, setExpanded] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)

  const orderedLog = useMemo(
    () =>
      [...(soldLog ?? [])]
        .filter((item): item is SoldLogEntry => Boolean(item && item.playerName))
        .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0)),
    [soldLog],
  )

  return (
    <>
      <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-800/50 transition cursor-pointer touch-manipulation"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
            <span className="text-xs font-bold text-slate-200 truncate">
              Live Auction Ticker ({orderedLog.length}) — Tap to view
            </span>
          </div>
          {expanded ? (
            <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
          )}
        </button>

        {expanded && (
          <div className="border-t border-slate-800 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">
                Latest hammer results
              </span>
              {orderedLog.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 hover:bg-slate-800 px-2 py-1 text-[11px] font-bold text-amber-300 transition cursor-pointer touch-manipulation"
                >
                  <History className="w-3 h-3" />
                  Full Log
                </button>
              )}
            </div>

            {orderedLog.length === 0 ? (
              <p className="text-xs text-slate-500 py-1">
                Waiting for the first hammer... Sold & unsold results appear here.
              </p>
            ) : (
              <div className="flex items-center gap-1.5 overflow-x-auto touch-pan-x pb-1">
                {orderedLog.map((entry, idx) => {
                  const team = entry.teamId ? teamsById?.[entry.teamId] ?? null : null
                  const meta = getIPLTeamMeta(team?.iplTeamId, entry.teamName)
                  if (entry.status === 'sold') {
                    const teamLabel = meta ? meta.shortName : entry.teamName ?? 'SOLD'
                    return (
                      <div
                        key={`${entry.playerId}-${entry.timestamp}-${idx}`}
                        style={
                          meta
                            ? {
                                borderColor: `${meta.primaryColor}88`,
                                backgroundColor: `${meta.primaryColor}18`,
                              }
                            : undefined
                        }
                        className="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-extrabold text-white"
                      >
                        <TeamLogo
                          team={meta}
                          teamName={entry.teamName ?? undefined}
                          size="sm"
                          className="w-4 h-4"
                        />
                        <span>
                          {(entry.playerName ?? 'PLAYER').toUpperCase()} → {teamLabel} (
                          {formatPrice(entry.price ?? 0)})
                        </span>
                      </div>
                    )
                  }

                  return (
                    <div
                      key={`${entry.playerId}-${entry.timestamp}-${idx}`}
                      className="shrink-0 inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-950/30 px-2.5 py-1 text-[11px] font-bold text-rose-300/90"
                    >
                      <span>UNSOLD: {(entry.playerName ?? 'PLAYER').toUpperCase()}</span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/85 p-0 sm:p-4"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-2xl max-h-[85vh] rounded-t-2xl sm:rounded-xl border border-slate-800 bg-slate-900 flex flex-col"
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Gavel className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-extrabold text-white">
                  Full Auction History Log ({orderedLog.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg border border-slate-700 bg-slate-950 min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-400 hover:text-white transition cursor-pointer touch-manipulation"
                aria-label="Close history log"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-3 space-y-1.5">
              {orderedLog.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-8">
                  No players resolved yet.
                </p>
              ) : (
                orderedLog.map((entry, idx) => {
                  const player = entry.playerId ? playersById?.[entry.playerId] : undefined
                  const team = entry.teamId ? teamsById?.[entry.teamId] ?? null : null
                  const meta = getIPLTeamMeta(team?.iplTeamId, entry.teamName)
                  const teamLabel = meta ? meta.shortName : entry.teamName ?? 'Sold'

                  return (
                    <div
                      key={`${entry.playerId}-${entry.timestamp}-${idx}`}
                      style={
                        entry.status === 'sold' && meta
                          ? {
                              borderLeftColor: meta.primaryColor,
                              borderLeftWidth: '3px',
                            }
                          : undefined
                      }
                      className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 ${
                        entry.status === 'sold'
                          ? 'border-slate-800 bg-slate-950'
                          : 'border-rose-500/25 bg-rose-950/20'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-white truncate">
                          {entry.status === 'sold'
                            ? `${entry.playerName.toUpperCase()} → ${teamLabel} (${formatPrice(entry.price)})`
                            : `UNSOLD: ${entry.playerName.toUpperCase()}`}
                        </p>
                        {player && (
                          <p className="text-[11px] text-slate-400">
                            {player.role} · {player.set} · {player.country}
                          </p>
                        )}
                      </div>

                      {entry.status === 'sold' ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <TeamLogo
                            team={meta}
                            teamName={entry.teamName ?? undefined}
                            size="sm"
                          />
                          <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                            {formatPrice(entry.price)}
                          </span>
                        </div>
                      ) : (
                        <span className="rounded bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 text-[10px] font-bold text-rose-300 shrink-0">
                          UNSOLD
                        </span>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
