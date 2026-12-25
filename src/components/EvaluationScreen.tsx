import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Globe,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trophy,
} from 'lucide-react'
import { getIPLTeamMeta, type IPLTeamMeta } from '../data/iplTeams'
import type {
  Player,
  RoomEvaluationState,
  Team,
  TeamEvaluationResult,
} from '../types/auction'
import { STARTING_PURSE, sortPlayingXIByPosition } from '../utils/auctionRules'
import { formatPrice } from '../utils/formatters'
import {
  SCENARIO_DEFINITIONS,
  buildGeminiEvaluationPrompt,
  hasGeminiApiKey,
} from '../utils/geminiEvaluator'
import { playChampionFanfare } from '../utils/soundEffects'
import { TeamLogo } from './TeamLogo'

interface EvaluationScreenProps {
  teams: Team[]
  playersById: Record<string, Player>
  currentTeamId: string | null
  isHost: boolean
  evaluationResult: RoomEvaluationState
  error: string | null
  onRetryGemini: () => void
  onApplyManualJson: (rawJson: string) => void
  onLeaveRoom: () => void
}

function getOrderedTeamXI(
  team: Team | null,
  playersById: Record<string, Player>,
): Player[] {
  if (!team) {
    return []
  }
  const sourceIds =
    team.playingXI.length > 0 ? team.playingXI : team.squadPlayerIds.slice(0, 11)
  const orderedIds = team.customXiOrder
    ? sourceIds.filter((id) => Boolean(playersById[id]))
    : sortPlayingXIByPosition(sourceIds, playersById)
  return orderedIds
    .map((id) => playersById[id])
    .filter((p): p is Player => Boolean(p))
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

function drawIPLCrestOnCanvas(
  ctx: CanvasRenderingContext2D,
  meta: IPLTeamMeta,
  x: number,
  y: number,
  size: number,
) {
  ctx.save()
  ctx.translate(x, y)
  const scale = size / 96
  ctx.scale(scale, scale)

  ctx.beginPath()
  ctx.moveTo(48, 6)
  ctx.lineTo(84, 20)
  ctx.lineTo(84, 48)
  ctx.quadraticCurveTo(84, 70, 48, 90)
  ctx.quadraticCurveTo(12, 70, 12, 48)
  ctx.lineTo(12, 20)
  ctx.closePath()
  ctx.fillStyle = meta.primaryColor
  ctx.fill()
  ctx.lineWidth = 4
  ctx.strokeStyle = meta.secondaryColor
  ctx.stroke()

  ctx.fillStyle = meta.textOnPrimary
  ctx.font = `900 ${meta.shortName.length >= 4 ? 22 : 26}px Inter, system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.fillText(meta.shortName, 48, 56)
  ctx.restore()
}

function downloadSquadCardPng(
  result: TeamEvaluationResult,
  team: Team,
  playersById: Record<string, Player>,
) {
  const width = 1080
  const height = 1350
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    return
  }

  const meta = getIPLTeamMeta(team.iplTeamId, team.teamName)

  const bgGrad = ctx.createLinearGradient(0, 0, 0, height)
  bgGrad.addColorStop(0, '#090d1a')
  bgGrad.addColorStop(1, '#020617')
  ctx.fillStyle = bgGrad
  ctx.fillRect(0, 0, width, height)

  ctx.strokeStyle = meta ? meta.primaryColor : result.rank === 1 ? '#f59e0b' : '#1e293b'
  ctx.lineWidth = 4
  drawRoundedRect(ctx, 24, 24, width - 48, height - 48, 28)
  ctx.stroke()

  ctx.fillStyle = '#0f172a'
  drawRoundedRect(ctx, 48, 48, width - 96, 170, 22)
  ctx.fill()
  ctx.strokeStyle = meta ? meta.secondaryColor : '#334155'
  ctx.lineWidth = 2
  ctx.stroke()

  const textStartX = meta ? 190 : 80
  if (meta) {
    drawIPLCrestOnCanvas(ctx, meta, 72, 81, 104)
  }

  ctx.fillStyle = meta ? meta.primaryColor : '#f59e0b'
  ctx.font = '700 20px Inter, system-ui, sans-serif'
  ctx.fillText('MEGA AUCTION · OFFICIAL PLAYING XI CARD', textStartX, 92)

  ctx.fillStyle = '#ffffff'
  ctx.font = '800 40px Inter, system-ui, sans-serif'
  ctx.fillText(team.teamName, textStartX, 144)

  ctx.fillStyle = '#94a3b8'
  ctx.font = '500 21px Inter, system-ui, sans-serif'
  const spent = Math.max(0, STARTING_PURSE - team.purseRemaining)
  ctx.fillText(
    `Owner: ${team.ownerName}  ·  Spent: ${formatPrice(spent)}  ·  Left: ${formatPrice(team.purseRemaining)}`,
    textStartX,
    185,
  )

  const badgeX = width - 285
  ctx.fillStyle = result.eliminated
    ? '#7f1d1d'
    : result.rank === 1
      ? '#f59e0b'
      : '#1e293b'
  drawRoundedRect(ctx, badgeX, 74, 205, 118, 18)
  ctx.fill()

  ctx.textAlign = 'center'
  ctx.fillStyle = result.rank === 1 && !result.eliminated ? '#020617' : '#ffffff'
  ctx.font = '800 36px Inter, system-ui, sans-serif'
  ctx.fillText(
    result.eliminated ? 'OUT' : `RANK #${result.rank}`,
    badgeX + 102,
    126,
  )
  ctx.font = '700 22px Inter, system-ui, sans-serif'
  ctx.fillText(
    result.eliminated ? 'Eliminated' : `${result.totalPoints} / ${result.maxPoints} pts`,
    badgeX + 102,
    166,
  )
  ctx.textAlign = 'left'

  const xiPlayers = getOrderedTeamXI(team, playersById)

  ctx.fillStyle = '#f8fafc'
  ctx.font = '800 24px Inter, system-ui, sans-serif'
  ctx.fillText(`PLAYING XI BATTING ORDER (${xiPlayers.length} Players)`, 56, 268)

  const startY = 294
  const rowH = 90
  xiPlayers.slice(0, 11).forEach((p, idx) => {
    const col = idx < 6 ? 0 : 1
    const row = idx < 6 ? idx : idx - 6
    const cardX = col === 0 ? 56 : 550
    const cardY = startY + row * rowH
    const cardW = 474
    const cardH = 74

    ctx.fillStyle = '#0f172a'
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 14)
    ctx.fill()
    ctx.strokeStyle = '#1e293b'
    ctx.lineWidth = 1.5
    ctx.stroke()

    ctx.fillStyle = '#f59e0b'
    ctx.font = '800 20px Inter, system-ui, sans-serif'
    ctx.fillText(`#${idx + 1}`, cardX + 16, cardY + 44)

    ctx.fillStyle = '#1e293b'
    drawRoundedRect(ctx, cardX + 64, cardY + 21, 56, 32, 8)
    ctx.fill()
    ctx.fillStyle = '#38bdf8'
    ctx.font = '800 15px Inter, system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(p.role, cardX + 92, cardY + 42)
    ctx.textAlign = 'left'

    ctx.fillStyle = '#ffffff'
    ctx.font = '700 19px Inter, system-ui, sans-serif'
    const nameText = p.isOverseas ? `${p.name} (OS)` : p.name
    ctx.fillText(nameText, cardX + 130, cardY + 44)

    const priceText = formatPrice(p.soldPrice ?? p.basePrice)
    ctx.fillStyle = '#34d399'
    ctx.font = '700 15px Inter, system-ui, sans-serif'
    ctx.textAlign = 'right'
    ctx.fillText(priceText, cardX + cardW - 14, cardY + 43)
    ctx.textAlign = 'left'
  })

  const scenarioTop = 870
  ctx.fillStyle = '#0f172a'
  drawRoundedRect(ctx, 48, scenarioTop, width - 96, height - scenarioTop - 80, 22)
  ctx.fill()
  ctx.strokeStyle = '#334155'
  ctx.lineWidth = 1.5
  ctx.stroke()

  ctx.fillStyle = '#f8fafc'
  ctx.font = '800 22px Inter, system-ui, sans-serif'
  ctx.fillText('7-SCENARIO POINTS BREAKDOWN', 76, scenarioTop + 44)

  const maxScenarioPts = Math.max(1, Math.round(result.maxPoints / 7))
  SCENARIO_DEFINITIONS.forEach(({ key, title }, idx) => {
    const val = result.scenarioPoints?.[key] ?? 0
    const col = idx % 2
    const row = Math.floor(idx / 2)
    const x = col === 0 ? 76 : 556
    const y = scenarioTop + 74 + row * 72
    const barW = 448

    ctx.fillStyle = '#cbd5e1'
    ctx.font = '600 16px Inter, system-ui, sans-serif'
    ctx.fillText(`${key}: ${title.slice(0, 28)}`, x, y + 18)

    ctx.fillStyle = '#ffffff'
    ctx.font = '800 17px Inter, system-ui, sans-serif'
    ctx.textAlign = 'right'
    ctx.fillText(`${val}/${maxScenarioPts} pts`, x + barW, y + 18)
    ctx.textAlign = 'left'

    ctx.fillStyle = '#1e293b'
    drawRoundedRect(ctx, x, y + 30, barW, 14, 7)
    ctx.fill()

    const pct = Math.min(100, Math.max(0, (val / maxScenarioPts) * 100))
    ctx.fillStyle = pct >= 75 ? '#34d399' : pct >= 50 ? '#38bdf8' : '#f59e0b'
    drawRoundedRect(ctx, x, y + 30, Math.max(8, (barW * pct) / 100), 14, 7)
    ctx.fill()
  })

  ctx.fillStyle = '#64748b'
  ctx.font = '600 16px Inter, system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(
    'Generated by Cricket Mega Auction War Room · Evaluated by Gemini AI',
    width / 2,
    height - 42,
  )

  const link = document.createElement('a')
  const safeName = team.teamName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  link.download = `${safeName || 'franchise'}-playing-xi.png`
  link.href = canvas.toDataURL('image/png')
  link.click()
}

function ConfettiBurst({ primaryColor, secondaryColor }: { primaryColor: string; secondaryColor: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return
    }
    const rect = canvas.getBoundingClientRect()
    const w = Math.max(300, Math.round(rect.width))
    const h = Math.max(160, Math.round(rect.height))
    canvas.width = w
    canvas.height = h

    const colors = [primaryColor, secondaryColor, '#f59e0b', '#10b981', '#38bdf8', '#ffffff']
    const particles = Array.from({ length: 64 }, (_, i) => {
      const angle = (Math.PI * 2 * i) / 64 + (Math.random() - 0.5) * 0.4
      const speed = 2.5 + Math.random() * 5.2
      return {
        x: w * (0.2 + Math.random() * 0.6),
        y: h * 0.35,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 2.2,
        size: 4 + Math.random() * 4,
        color: colors[i % colors.length],
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 0.2,
      }
    })

    const start = performance.now()
    let rafId = 0

    const draw = (now: number) => {
      const elapsed = now - start
      if (elapsed > 2400) {
        ctx.clearRect(0, 0, w, h)
        return
      }
      ctx.clearRect(0, 0, w, h)
      const alpha = Math.max(0, 1 - elapsed / 2400)
      ctx.globalAlpha = alpha
      for (const p of particles) {
        p.x += p.vx
        p.y += p.vy
        p.vy += 0.14
        p.rot += p.vrot
        ctx.save()
        ctx.translate(p.x, p.y)
        ctx.rotate(p.rot)
        ctx.fillStyle = p.color
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6)
        ctx.restore()
      }
      ctx.globalAlpha = 1
      rafId = window.requestAnimationFrame(draw)
    }

    rafId = window.requestAnimationFrame(draw)
    return () => window.cancelAnimationFrame(rafId)
  }, [primaryColor, secondaryColor])

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 w-full h-full z-10"
    />
  )
}

export function EvaluationScreen({
  teams,
  playersById,
  currentTeamId,
  isHost,
  evaluationResult,
  error,
  onRetryGemini,
  onApplyManualJson,
  onLeaveRoom,
}: EvaluationScreenProps) {
  const results = evaluationResult.results
  const [expandedTeamIds, setExpandedTeamIds] = useState<Record<string, boolean>>({})
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const [manualJson, setManualJson] = useState('')
  const [showManualInput, setShowManualInput] = useState(false)
  const fanfarePlayedRef = useRef<boolean>(false)

  useEffect(() => {
    if (
      evaluationResult.status === 'ready' &&
      results.length > 0 &&
      !fanfarePlayedRef.current
    ) {
      fanfarePlayedRef.current = true
      playChampionFanfare()
    }
  }, [evaluationResult.status, results.length])

  const champion = results.find((r) => !r.eliminated)
  const teamsById = useMemo(
    () => Object.fromEntries(teams.map((t) => [t.id, t])),
    [teams],
  )
  const championTeam = champion ? teamsById[champion.teamId] : null
  const championMeta = championTeam
    ? getIPLTeamMeta(championTeam.iplTeamId, championTeam.teamName)
    : null
  const championSummary = evaluationResult.championSummary

  const handleCopyPrompt = async () => {
    const prompt = buildGeminiEvaluationPrompt(teams, playersById)
    try {
      await navigator.clipboard.writeText(prompt)
      setCopiedPrompt(true)
      window.setTimeout(() => setCopiedPrompt(false), 2000)
    } catch {
      setCopiedPrompt(false)
    }
  }

  const toggleExpanded = (teamId: string) => {
    setExpandedTeamIds((prev) => ({
      ...prev,
      [teamId]: !prev[teamId],
    }))
  }

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-4 py-4 sm:py-6 space-y-5">
      {(evaluationResult.status === 'idle' ||
        evaluationResult.status === 'loading') && (
        <div className="rounded-xl border border-violet-500/40 bg-slate-900 p-6 text-center space-y-3">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-violet-500/20 border border-violet-400/40 mx-auto">
            <Loader2 className="w-6 h-6 text-violet-300 animate-spin" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-white flex items-center justify-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" />
              Gemini is analyzing the Playing XIs...
            </h2>
            <p className="text-xs text-slate-300 mt-1 max-w-lg mx-auto">
              Checking overseas limits and ranking every franchise across all 7 T20 tactical scenarios.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyPrompt()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 min-h-[38px] px-3.5 py-1.5 text-xs font-bold text-slate-200 transition cursor-pointer touch-manipulation"
          >
            {copiedPrompt ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-amber-400" />
            )}
            {copiedPrompt ? 'Prompt Copied!' : 'Copy Squad Prompt for Gemini'}
          </button>
        </div>
      )}

      {evaluationResult.status === 'error' && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/20 p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-rose-300">
                Gemini AI Evaluation Unavailable
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                {evaluationResult.errorMessage ??
                  'Could not complete automatic Gemini evaluation.'}
              </p>
              {!hasGeminiApiKey() && (
                <p className="text-xs text-amber-300 mt-1">
                  Add <code className="rounded bg-slate-950 px-1 py-0.5">VITE_GEMINI_API_KEY</code>{' '}
                  to <code className="rounded bg-slate-950 px-1 py-0.5">.env.local</code> or paste JSON below.
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleCopyPrompt()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 min-h-[38px] px-3 py-1.5 text-xs font-bold text-slate-200 transition cursor-pointer touch-manipulation"
              >
                {copiedPrompt ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-amber-400" />
                )}
                {copiedPrompt ? 'Copied Prompt' : 'Copy Squad Prompt'}
              </button>

              {isHost && (
                <>
                  <button
                    type="button"
                    onClick={onRetryGemini}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 min-h-[38px] px-3 py-1.5 text-xs font-extrabold transition cursor-pointer touch-manipulation"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry Gemini
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowManualInput((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 min-h-[38px] px-3 py-1.5 text-xs font-bold transition cursor-pointer touch-manipulation"
                  >
                    Paste Gemini JSON
                  </button>
                </>
              )}
            </div>
          </div>

          {isHost && showManualInput && (
            <div className="space-y-2 pt-2 border-t border-rose-500/20">
              <textarea
                value={manualJson}
                onChange={(e) => setManualJson(e.target.value)}
                rows={6}
                placeholder='Paste JSON returned by Gemini here'
                className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
              />
              {error && <p className="text-xs text-rose-400">{error}</p>}
              <button
                type="button"
                onClick={() => onApplyManualJson(manualJson)}
                className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 min-h-[38px] px-4 py-1.5 text-xs font-extrabold transition cursor-pointer touch-manipulation"
              >
                Apply Pasted Evaluation
              </button>
            </div>
          )}
        </div>
      )}

      {results.length > 0 && (
        <>
          {champion && (
            <section
              style={
                championMeta
                  ? {
                      borderColor: championMeta.primaryColor,
                      background: `linear-gradient(135deg, ${championMeta.primaryColor}28 0%, #0f172a 55%, ${championMeta.secondaryColor}22 100%)`,
                    }
                  : undefined
              }
              className="relative overflow-hidden rounded-xl border-2 border-amber-500/60 bg-slate-900 p-5 sm:p-6"
            >
              <ConfettiBurst
                primaryColor={championMeta?.primaryColor ?? '#f59e0b'}
                secondaryColor={championMeta?.secondaryColor ?? '#10b981'}
              />

              <div className="relative z-20 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <TeamLogo
                      team={championMeta}
                      teamName={champion.teamName}
                      size="lg"
                    />
                    <div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 text-slate-950 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider mb-1">
                        <Trophy className="w-3 h-3" />
                        CHAMPION · RANK #1
                      </span>
                      <h2 className="text-2xl sm:text-3xl font-black text-white">
                        {champion.teamName}
                      </h2>
                      <p className="text-xs text-slate-200">
                        {champion.ownerName} ·{' '}
                        <span className="font-extrabold text-emerald-300">
                          {champion.totalPoints} / {champion.maxPoints} Total Points
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyPrompt()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 min-h-[38px] px-3 py-1.5 text-xs font-bold text-slate-200 transition cursor-pointer touch-manipulation"
                    >
                      {copiedPrompt ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-amber-400" />
                      )}
                      {copiedPrompt ? 'Copied' : 'Copy Prompt'}
                    </button>
                    <button
                      type="button"
                      onClick={onLeaveRoom}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 min-h-[38px] px-3 py-1.5 text-xs font-bold text-slate-200 transition cursor-pointer touch-manipulation"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      New Room
                    </button>
                  </div>
                </div>

                {championSummary && (
                  <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                    <div className="rounded-lg border border-emerald-500/30 bg-slate-950/80 p-3">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-400 mb-1">
                        Why {champion.teamName} Won
                      </p>
                      <p className="text-slate-200 leading-relaxed">
                        {championSummary.whyWinnerWon}
                      </p>
                    </div>
                    <div className="rounded-lg border border-amber-500/30 bg-slate-950/80 p-3">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-amber-400 mb-1">
                        Where Runners-Up Fell Short
                      </p>
                      <p className="text-slate-200 leading-relaxed">
                        {championSummary.runnersUpShortfall}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          <section className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-white">
                1. Final Standings Table
              </h2>
              <span className="text-[11px] text-slate-400">
                Ranked across 7 scenarios (S1–S7)
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950 text-[10px] uppercase tracking-wider text-slate-400">
                    <th className="py-2.5 px-3">Rank</th>
                    <th className="py-2.5 px-3">Team</th>
                    {SCENARIO_DEFINITIONS.map((s) => (
                      <th key={s.key} className="py-2.5 px-2 text-center">
                        {s.shortLabel}
                      </th>
                    ))}
                    <th className="py-2.5 px-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {results.map((res) => {
                    const teamObj = teamsById[res.teamId]
                    const meta = teamObj
                      ? getIPLTeamMeta(teamObj.iplTeamId, teamObj.teamName)
                      : null
                    const isSelf = res.teamId === currentTeamId
                    return (
                      <tr
                        key={res.teamId}
                        className={
                          res.eliminated
                            ? 'bg-rose-950/15 opacity-70'
                            : res.rank === 1
                              ? 'bg-amber-500/10'
                              : isSelf
                                ? 'bg-emerald-500/5'
                                : ''
                        }
                      >
                        <td className="py-2.5 px-3 font-extrabold whitespace-nowrap">
                          {res.eliminated ? (
                            <span className="text-rose-400">OUT</span>
                          ) : (
                            <span
                              className={
                                res.rank === 1
                                  ? 'text-amber-300'
                                  : res.rank === 2
                                    ? 'text-slate-200'
                                    : 'text-slate-400'
                              }
                            >
                              #{res.rank}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <TeamLogo
                              team={meta}
                              teamName={res.teamName}
                              size="sm"
                            />
                            <span className="font-bold text-white">
                              {meta ? meta.shortName : res.teamName}
                            </span>
                            {isSelf && (
                              <span className="rounded bg-emerald-500/20 px-1.5 py-0.2 text-[9px] font-bold text-emerald-300">
                                YOU
                              </span>
                            )}
                          </div>
                        </td>
                        {SCENARIO_DEFINITIONS.map((s) => {
                          const pts = res.scenarioPoints?.[s.key] ?? 0
                          const maxScenarioPts = Math.max(
                            1,
                            Math.round(res.maxPoints / 7),
                          )
                          const scenarioRank =
                            res.categoryRatings?.find((c) => c.scenarioKey === s.key)
                              ?.rank ?? Math.max(1, maxScenarioPts - pts + 1)
                          return (
                            <td
                              key={s.key}
                              className="py-2.5 px-2 text-center font-mono whitespace-nowrap"
                            >
                              {res.eliminated ? (
                                <span className="text-slate-500">—</span>
                              ) : (
                                <div className="inline-flex flex-col items-center leading-tight">
                                  <span
                                    className={`font-extrabold ${
                                      scenarioRank === 1
                                        ? 'text-amber-300'
                                        : 'text-slate-100'
                                    }`}
                                  >
                                    {pts}
                                  </span>
                                  <span className="text-[9px] text-slate-400">
                                    #{scenarioRank}
                                  </span>
                                </div>
                              )}
                            </td>
                          )
                        })}
                        <td className="py-2.5 px-3 text-right font-extrabold whitespace-nowrap">
                          {res.eliminated ? (
                            <span className="text-rose-400">0</span>
                          ) : (
                            <span className="text-emerald-400">{res.totalPoints}</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="px-3 py-2 border-t border-slate-800 bg-slate-950/70 text-[10px] text-slate-400 flex flex-wrap gap-x-3 gap-y-1">
              {SCENARIO_DEFINITIONS.map((s) => (
                <span key={s.key}>
                  <strong className="text-slate-300">{s.shortLabel}:</strong> {s.title}
                </span>
              ))}
            </div>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-white">
              2. Best &amp; Worst Summary
            </h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {results.map((res) => {
                const teamObj = teamsById[res.teamId]
                const meta = teamObj
                  ? getIPLTeamMeta(teamObj.iplTeamId, teamObj.teamName)
                  : null
                return (
                  <div
                    key={res.teamId}
                    style={
                      meta && !res.eliminated
                        ? {
                            borderLeftColor: meta.primaryColor,
                            borderLeftWidth: '3px',
                          }
                        : undefined
                    }
                    className="rounded-xl border border-slate-800 bg-slate-900 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <TeamLogo
                          team={meta}
                          teamName={res.teamName}
                          size="sm"
                          className="w-6 h-6"
                        />
                        <span className="text-xs font-extrabold text-white truncate">
                          {res.teamName}
                        </span>
                      </div>
                      <span className="text-[11px] font-bold text-amber-300 shrink-0">
                        {res.eliminated ? 'OUT' : `#${res.rank} · ${res.totalPoints} pts`}
                      </span>
                    </div>

                    <div className="space-y-1 text-[11px]">
                      <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1.5 text-emerald-200">
                        <span className="font-extrabold text-emerald-400">BEST: </span>
                        {res.best}
                      </div>
                      <div className="rounded-lg bg-rose-500/10 border border-rose-500/25 px-2.5 py-1.5 text-rose-200">
                        <span className="font-extrabold text-rose-400">WORST: </span>
                        {res.worst}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-white">
                3. Detailed Team Reports (Tap to expand)
              </h2>
            </div>

            <div className="space-y-2">
              {results.map((res) => {
                const isExpanded = Boolean(expandedTeamIds[res.teamId])
                const isSelf = res.teamId === currentTeamId
                const teamObj = teamsById[res.teamId]
                const teamMeta = teamObj
                  ? getIPLTeamMeta(teamObj.iplTeamId, teamObj.teamName)
                  : null
                const xiPlayers = getOrderedTeamXI(teamObj ?? null, playersById)

                return (
                  <div
                    key={res.teamId}
                    style={
                      teamMeta && !res.eliminated
                        ? {
                            borderLeftColor: teamMeta.primaryColor,
                            borderLeftWidth: '3px',
                          }
                        : undefined
                    }
                    className={`rounded-xl border transition ${
                      res.eliminated
                        ? 'border-rose-500/40 bg-rose-950/20'
                        : 'border-slate-800 bg-slate-900'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleExpanded(res.teamId)}
                      className="w-full p-3.5 flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer touch-manipulation"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {res.eliminated ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-rose-500/20 border border-rose-500/40 px-2 py-1 text-[10px] font-extrabold text-rose-300 shrink-0">
                            <AlertOctagon className="w-3 h-3" /> OUT
                          </span>
                        ) : (
                          <span
                            className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs shrink-0 ${
                              res.rank === 1
                                ? 'bg-amber-500 text-slate-950'
                                : 'bg-slate-800 text-slate-200'
                            }`}
                          >
                            #{res.rank}
                          </span>
                        )}
                        <TeamLogo
                          team={teamMeta}
                          teamName={res.teamName}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-extrabold text-white truncate">
                              {res.teamName}
                            </span>
                            {isSelf && (
                              <span className="rounded bg-emerald-500/20 px-1.5 py-0.2 text-[9px] font-bold text-emerald-300">
                                YOU
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400">
                            {res.ownerName} · OS {res.overseasInXI}/4 · Purse{' '}
                            {formatPrice(res.purseRemaining)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        {!res.eliminated && (
                          <span className="text-sm font-black text-emerald-400">
                            {res.totalPoints}/{res.maxPoints} pts
                          </span>
                        )}
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-slate-400" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="border-t border-slate-800 p-3.5 space-y-3 bg-slate-950/60">
                        {res.eliminated ? (
                          <p className="text-xs text-rose-300">{res.eliminationReason}</p>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900 p-2.5">
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5 text-xs font-bold">
                                  {res.overseasCheck?.isLegal ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                  ) : (
                                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                                  )}
                                  <span
                                    className={
                                      res.overseasCheck?.isLegal
                                        ? 'text-emerald-300'
                                        : 'text-rose-300'
                                    }
                                  >
                                    Overseas Check ({res.overseasCheck?.overseasCount ?? res.overseasInXI}/4):{' '}
                                    {res.overseasCheck?.isLegal ? 'LEGAL' : 'EXCEEDS LIMIT'}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-400">
                                  {(res.overseasCheck?.overseasPlayers ?? []).join(', ') ||
                                    'No overseas players in Playing XI'}
                                </p>
                                {res.overseasCheck?.flagReason && (
                                  <p className="text-[11px] text-rose-300">
                                    {res.overseasCheck.flagReason}
                                  </p>
                                )}
                              </div>

                              {teamObj && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    downloadSquadCardPng(res, teamObj, playersById)
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 min-h-[36px] px-3 py-1.5 text-xs font-bold text-slate-200 transition cursor-pointer touch-manipulation"
                                >
                                  <Download className="w-3.5 h-3.5 text-amber-400" />
                                  Download XI PNG
                                </button>
                              )}
                            </div>

                            <div className="space-y-1.5">
                              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                7-Scenario Category Ratings
                              </h4>
                              <div className="grid sm:grid-cols-2 gap-2">
                                {(res.categoryRatings ?? []).map((cat) => (
                                  <div
                                    key={cat.scenarioKey}
                                    className="rounded-lg border border-slate-800 bg-slate-900 p-2.5 space-y-1"
                                  >
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                      <span className="font-extrabold text-amber-300">
                                        {cat.scenarioKey} · {cat.scenarioName}
                                      </span>
                                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-300 shrink-0">
                                        #{cat.rank} ({cat.points} pts)
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-slate-300 leading-relaxed">
                                      {cat.reasoning}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </div>

                            {xiPlayers.length > 0 && (
                              <div className="space-y-1.5">
                                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                  Playing XI Batting Order ({xiPlayers.length})
                                </h4>
                                <div className="grid sm:grid-cols-2 gap-1.5">
                                  {xiPlayers.map((player, idx) => (
                                    <div
                                      key={player.id}
                                      className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs"
                                    >
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="font-mono text-[11px] font-bold text-amber-300 w-5 shrink-0">
                                          #{idx + 1}
                                        </span>
                                        <span className="rounded bg-slate-800 px-1 py-0.2 text-[9px] font-bold text-sky-300 shrink-0">
                                          {player.role}
                                        </span>
                                        <span className="truncate font-semibold text-white">
                                          {player.name}
                                        </span>
                                        {player.isOverseas && (
                                          <Globe className="w-3 h-3 text-amber-400 shrink-0" />
                                        )}
                                      </div>
                                      <span className="text-[11px] font-bold text-emerald-400 shrink-0">
                                        {formatPrice(player.soldPrice ?? player.basePrice)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
