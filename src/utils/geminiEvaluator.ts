import type {
  ChampionSummary,
  Player,
  ScenarioCategoryRating,
  ScenarioKey,
  ScenarioPoints,
  Team,
  TeamEvaluationResult,
} from '../types/auction'
import {
  MIN_SQUAD_SIZE,
  STARTING_PURSE,
  getOverseasCount,
  sortPlayingXIByPosition,
} from './auctionRules'
import { formatPrice } from './formatters'

interface GeminiOverseasItem {
  teamId?: string
  teamName?: string
  overseasPlayers?: string[]
  overseasCount?: number
  isLegal?: boolean
  flagReason?: string
}

interface GeminiLeaderboardItem {
  teamId?: string
  teamName?: string
  S1?: number
  S2?: number
  S3?: number
  S4?: number
  S5?: number
  S6?: number
  S7?: number
  totalPoints?: number
  rank?: number
}

interface GeminiCategoryRatingItem {
  scenarioKey?: string
  scenarioName?: string
  rank?: number
  points?: number
  reasoning?: string
}

interface GeminiInsightItem {
  teamId?: string
  teamName?: string
  best?: string
  worst?: string
  categoryRatings?: GeminiCategoryRatingItem[]
}

interface GeminiResponseSchema {
  overseasCheck?: GeminiOverseasItem[]
  leaderboard?: GeminiLeaderboardItem[]
  champion?: {
    teamId?: string
    teamName?: string
    verdict?: string
    whyWinnerWon?: string
    runnersUpShortfall?: string
  }
  teamInsights?: GeminiInsightItem[]
}

export interface ParsedGeminiEvaluation {
  results: TeamEvaluationResult[]
  championSummary?: ChampionSummary
}

export const SCENARIO_DEFINITIONS: Array<{
  key: ScenarioKey
  shortLabel: string
  title: string
}> = [
  {
    key: 'S1',
    shortLabel: 'S1',
    title: 'Flat Batting Paradise (220+ Par)',
  },
  {
    key: 'S2',
    shortLabel: 'S2',
    title: 'Slow, Grippy & Turning Track (155 Par)',
  },
  {
    key: 'S3',
    shortLabel: 'S3',
    title: 'Death-Overs Bowling & Defending Low Totals',
  },
  {
    key: 'S4',
    shortLabel: 'S4',
    title: 'Powerplay Dominance (Bat & Ball)',
  },
  {
    key: 'S5',
    shortLabel: 'S5',
    title: 'High-Pressure Run Chases (200+ Targets)',
  },
  {
    key: 'S6',
    shortLabel: 'S6',
    title: 'Squad Balance, Bowling Options & Batting Depth',
  },
  {
    key: 'S7',
    shortLabel: 'S7',
    title: 'Player Placement & Positional Relevancy',
  },
]

const GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
] as const

const MODEL_TIMEOUT_MS = 15000

function buildGeminiEndpoint(model: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`
}

export function hasGeminiApiKey(): boolean {
  const key = import.meta.env.VITE_GEMINI_API_KEY as string | undefined
  return Boolean(key && key.trim().length > 0)
}

export function getTeamOrderedXIIds(
  team: Team,
  playersById: Record<string, Player>,
): string[] {
  const sourceIds =
    team.playingXI.length > 0 ? team.playingXI : team.squadPlayerIds.slice(0, 11)
  return team.customXiOrder
    ? sourceIds.filter((id) => Boolean(playersById[id]))
    : sortPlayingXIByPosition(sourceIds, playersById)
}

function clampPoints(value: unknown, maxN: number): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 1
  return Math.max(1, Math.min(Math.max(1, maxN), num))
}

function countPointOccurrences(points: ScenarioPoints, target: number): number {
  return (
    (points.S1 === target ? 1 : 0) +
    (points.S2 === target ? 1 : 0) +
    (points.S3 === target ? 1 : 0) +
    (points.S4 === target ? 1 : 0) +
    (points.S5 === target ? 1 : 0) +
    (points.S6 === target ? 1 : 0) +
    (points.S7 === target ? 1 : 0)
  )
}

export function buildGeminiEvaluationPrompt(
  teams: Team[],
  playersById: Record<string, Player>,
): string {
  const activeTeams = teams.filter((t) => !t.isEliminated)
  const n = Math.max(1, activeTeams.length)

  const teamSections = activeTeams.map((team) => {
    const spent = Math.max(0, STARTING_PURSE - team.purseRemaining)
    const xiIds = getTeamOrderedXIIds(team, playersById)
    const xiLines = xiIds
      .map((id, idx) => {
        const p = playersById[id]
        if (!p) {
          return null
        }
        const price = formatPrice(p.soldPrice ?? p.basePrice)
        return `  #${idx + 1} ${p.name} [${p.role} | ${p.isOverseas ? 'OS' : 'IND'} | ${p.country}] - ${price}`
      })
      .filter((line): line is string => Boolean(line))

    const squadLines = team.squadPlayerIds
      .map((id) => playersById[id])
      .filter((p): p is Player => Boolean(p))
      .map((p) => {
        const price = formatPrice(p.soldPrice ?? p.basePrice)
        return `  - ${p.name} (${p.role}, ${p.isOverseas ? 'OS' : 'IND'}, ${price})`
      })

    return [
      `TEAM_ID: ${team.id}`,
      `FRANCHISE: ${team.teamName} (Owner: ${team.ownerName})`,
      `PURSE_SPENT: ${formatPrice(spent)} | PURSE_REMAINING: ${formatPrice(team.purseRemaining)}`,
      `PLAYING_XI_BATTING_ORDER (${xiLines.length}):`,
      ...xiLines,
      `FULL_SQUAD (${squadLines.length} players, OS: ${getOverseasCount(team.squadPlayerIds, playersById)}/8):`,
      ...squadLines,
    ].join('\n')
  })

  return [
    'You are an expert IPL T20 cricket analyst evaluating mock auction Playing XIs using current 2026 T20 form, playstyle, and role execution.',
    `There are N = ${n} active franchises to evaluate.`,
    '',
    '0. FAIR PLAYER EVALUATION (NO EXPERIENCE BIAS):',
    '- Do NOT downgrade or overlook young, emerging, or uncapped players just because they lack veteran caps or legacy reputation.',
    '- Evaluate EVERY player strictly on their actual playstyle, role execution, and current 2026 T20 form (strike rate, boundary-hitting intent, death-overs skill, powerplay aggression, spin control, and fielding/versatility).',
    '',
    '1. LEGALITY & OVERSEAS CHECK:',
    '- List each team\'s overseas players in their Playing 11 and confirm whether they stay within the maximum of 4 overseas players.',
    '- Flag any team exceeding 4 overseas players in their Playing 11.',
    '',
    '2. STRICT COMPARATIVE POINT SYSTEM (NO TIES ALLOWED):',
    `- For N = ${n} teams, you MUST rank all ${n} teams strictly relative to EACH OTHER from 1st to ${n}th inside EVERY single scenario S1 through S7.`,
    `- Never give absolute ratings or repeat the same score inside any scenario. Each scenario S1..S7 MUST assign every integer from ${n} down to 1 exactly once (1st = ${n}, 2nd = ${Math.max(1, n - 1)}, ..., ${n}th = 1).`,
    '- Do NOT assign similar/flat scores across scenarios. Judge each scenario strictly by its own condition below:',
    '- S1 (Flat Batting Paradise — 220+ Par Score): rank strictly on boundary-hitting firepower, strike rates, and batting depth No. 1 to No. 8.',
    '- S2 (Slow, Grippy & Turning Track — 155 Par Score): rank strictly on frontline spin quality (wrist/mystery/finger spin), economy rates, and middle-overs spin batting.',
    '- S3 (Death-Overs Bowling & Defending Low Totals — Overs 16-20): rank strictly on yorker accuracy, slower-ball variations, economy, and death-over composure.',
    '- S4 (Powerplay Dominance — First 6 Overs Bat & Ball): rank strictly on explosive opening pairs alongside new-ball swing, seam, bounce, and early wicket threat.',
    '- S5 (High-Pressure Run Chases — 200+ Targets): rank strictly on chase anchors, middle-order temperament, and finishing power No. 5 to No. 8.',
    '- S6 (Squad Balance, Bowling Options & Batting Depth): rank strictly on having 6+ genuine bowling options, batting depth to No. 8, and zero structural weak links.',
    '- S7 (Player Placement & Positional Relevancy): rank strictly on natural batting order (openers open, No. 3-4 middle overs, No. 5-7 finishers) and phase-matched bowlers.',
    '',
    '4. TIE-BREAKER RULE:',
    '(1) most 1st-place scenario finishes, (2) most 2nd-place finishes, (3) fewer last-place finishes.',
    '',
    '5. RETURN ONLY VALID JSON MATCHING THIS EXACT SCHEMA:',
    '{',
    '  "overseasCheck": [',
    '    {',
    '      "teamId": "exact TEAM_ID",',
    '      "teamName": "Franchise Name",',
    '      "overseasPlayers": ["Player A", "Player B"],',
    '      "overseasCount": 4,',
    '      "isLegal": true,',
    '      "flagReason": ""',
    '    }',
    '  ],',
    '  "leaderboard": [',
    '    {',
    '      "teamId": "exact TEAM_ID",',
    '      "teamName": "Franchise Name",',
    `      "S1": ${n},`,
    `      "S2": ${Math.max(1, n - 1)},`,
    `      "S3": ${n},`,
    `      "S4": ${n},`,
    `      "S5": ${Math.max(1, n - 1)},`,
    `      "S6": ${n},`,
    `      "S7": ${n},`,
    `      "totalPoints": ${n * 7 - 2},`,
    '      "rank": 1',
    '    }',
    '  ],',
    '  "champion": {',
    '    "teamId": "winner TEAM_ID",',
    '    "teamName": "Winner Franchise Name",',
    '    "verdict": "1 crisp headline sentence.",',
    '    "whyWinnerWon": "1 short sentence explaining why the winning XI won.",',
    '    "runnersUpShortfall": "1 short sentence on where runners-up fell short."',
    '  },',
    '  "teamInsights": [',
    '    {',
    '      "teamId": "exact TEAM_ID",',
    '      "teamName": "Franchise Name",',
    '      "best": "1 short sentence on the biggest strength.",',
    '      "worst": "1 short sentence on the key flaw or batting-order swap.",',
    '      "categoryRatings": [',
    '        {',
    '          "scenarioKey": "S1",',
    '          "scenarioName": "Flat Batting Paradise (220+ Par)",',
    '          "rank": 1,',
    `          "points": ${n},`,
    '          "reasoning": "1 crisp sentence under 20 words."',
    '        }',
    '      ]',
    '    }',
    '  ]',
    '}',
    '',
    'Keep each scenario reasoning strictly to 1 crisp sentence under 20 words, and keep best and worst to 1 short sentence each.',
    'Include all 7 scenario entries S1 through S7 in categoryRatings for every active team.',
    '',
    'PLAYING 11 SQUADS TO EVALUATE:',
    '',
    teamSections.join('\n\n---\n\n'),
  ].join('\n')
}

function findMatchingItem<T extends { teamId?: string; teamName?: string }>(
  list: T[] | undefined,
  team: Team,
): T | undefined {
  if (!Array.isArray(list)) {
    return undefined
  }
  return (
    list.find((item) => item.teamId === team.id) ??
    list.find(
      (item) =>
        typeof item.teamName === 'string' &&
        item.teamName.toLowerCase() === team.teamName.toLowerCase(),
    )
  )
}

export function parseGeminiEvaluationJson(
  rawText: string,
  teams: Team[],
  playersById: Record<string, Player>,
): ParsedGeminiEvaluation {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()

  const parsed = JSON.parse(cleaned) as Partial<GeminiResponseSchema>
  if (!parsed || !Array.isArray(parsed.leaderboard)) {
    throw new Error('Gemini response did not include a leaderboard array')
  }

  const activeTeams = teams.filter((t) => !t.isEliminated)
  const n = Math.max(1, activeTeams.length)
  const maxPoints = n * 7

  const activeResults: TeamEvaluationResult[] = []
  const eliminatedResults: TeamEvaluationResult[] = []

  for (const team of teams) {
    const xiIds = getTeamOrderedXIIds(team, playersById)
    const xiOverseasNames = xiIds
      .map((id) => playersById[id])
      .filter((p): p is Player => Boolean(p && p.isOverseas))
      .map((p) => p.name)
    const overseasInXI = xiOverseasNames.length

    if (team.isEliminated) {
      eliminatedResults.push({
        teamId: team.id,
        teamName: team.teamName,
        ownerName: team.ownerName,
        rank: null,
        eliminated: true,
        eliminationReason: `Failed minimum squad size (${team.squadPlayerIds.length}/${MIN_SQUAD_SIZE}) with insufficient purse`,
        totalPoints: 0,
        maxPoints,
        scenarioPoints: { S1: 0, S2: 0, S3: 0, S4: 0, S5: 0, S6: 0, S7: 0 },
        best: 'N/A',
        worst: 'Incomplete squad',
        overseasCheck: {
          overseasPlayers: xiOverseasNames,
          overseasCount: overseasInXI,
          isLegal: overseasInXI <= 4,
        },
        categoryRatings: [],
        xiCount: xiIds.length,
        squadCount: team.squadPlayerIds.length,
        overseasInXI,
        purseRemaining: team.purseRemaining,
      })
      continue
    }

    const lbMatch = findMatchingItem(parsed.leaderboard, team)
    if (!lbMatch) {
      throw new Error(`Missing Gemini leaderboard entry for ${team.teamName}`)
    }

    const osMatch = findMatchingItem(parsed.overseasCheck, team)
    const insightMatch = findMatchingItem(parsed.teamInsights, team)

    const scenarioPoints: ScenarioPoints = {
      S1: clampPoints(lbMatch.S1, n),
      S2: clampPoints(lbMatch.S2, n),
      S3: clampPoints(lbMatch.S3, n),
      S4: clampPoints(lbMatch.S4, n),
      S5: clampPoints(lbMatch.S5, n),
      S6: clampPoints(lbMatch.S6, n),
      S7: clampPoints(lbMatch.S7, n),
    }

    const totalPoints =
      scenarioPoints.S1 +
      scenarioPoints.S2 +
      scenarioPoints.S3 +
      scenarioPoints.S4 +
      scenarioPoints.S5 +
      scenarioPoints.S6 +
      scenarioPoints.S7

    const categoryRatings: ScenarioCategoryRating[] = SCENARIO_DEFINITIONS.map((def) => {
      const matchedRating = insightMatch?.categoryRatings?.find(
        (c) =>
          c.scenarioKey?.toUpperCase() === def.key ||
          c.scenarioName?.toLowerCase().includes(def.key.toLowerCase()),
      )
      const pts = scenarioPoints[def.key]
      const computedRank = n - pts + 1
      return {
        scenarioKey: def.key,
        scenarioName: matchedRating?.scenarioName?.trim() || def.title,
        rank:
          typeof matchedRating?.rank === 'number' && Number.isFinite(matchedRating.rank)
            ? Math.max(1, Math.min(n, Math.round(matchedRating.rank)))
            : computedRank,
        points: pts,
        reasoning:
          typeof matchedRating?.reasoning === 'string' && matchedRating.reasoning.trim()
            ? matchedRating.reasoning.trim()
            : `Ranked #${computedRank} (${pts} pts) in ${def.title}.`,
      }
    })

    const isLegal =
      typeof osMatch?.isLegal === 'boolean' ? osMatch.isLegal : overseasInXI <= 4
    const overseasPlayers =
      Array.isArray(osMatch?.overseasPlayers) && osMatch.overseasPlayers.length > 0
        ? osMatch.overseasPlayers
        : xiOverseasNames
    const flagReason =
      !isLegal
        ? osMatch?.flagReason?.trim() ||
          `Exceeds maximum 4 overseas players (${overseasInXI} in Playing 11).`
        : osMatch?.flagReason?.trim() || undefined

    activeResults.push({
      teamId: team.id,
      teamName: team.teamName,
      ownerName: team.ownerName,
      rank: typeof lbMatch.rank === 'number' ? lbMatch.rank : null,
      eliminated: false,
      totalPoints,
      maxPoints,
      scenarioPoints,
      best:
        typeof insightMatch?.best === 'string' && insightMatch.best.trim()
          ? insightMatch.best.trim()
          : 'Balanced tactical Playing XI core.',
      worst:
        typeof insightMatch?.worst === 'string' && insightMatch.worst.trim()
          ? insightMatch.worst.trim()
          : 'Minor depth or phase-bowling vulnerability.',
      overseasCheck: {
        overseasPlayers,
        overseasCount:
          typeof osMatch?.overseasCount === 'number'
            ? osMatch.overseasCount
            : overseasInXI,
        isLegal,
        flagReason,
      },
      categoryRatings,
      xiCount: xiIds.length,
      squadCount: team.squadPlayerIds.length,
      overseasInXI,
      purseRemaining: team.purseRemaining,
    })
  }

  for (const def of SCENARIO_DEFINITIONS) {
    const orderedForScenario = [...activeResults].sort((a, b) => {
      const aPts = a.scenarioPoints[def.key]
      const bPts = b.scenarioPoints[def.key]
      if (bPts !== aPts) {
        return bPts - aPts
      }
      const aRank =
        a.categoryRatings.find((c) => c.scenarioKey === def.key)?.rank ?? n
      const bRank =
        b.categoryRatings.find((c) => c.scenarioKey === def.key)?.rank ?? n
      if (aRank !== bRank) {
        return aRank - bRank
      }
      return b.purseRemaining - a.purseRemaining
    })

    orderedForScenario.forEach((teamResult, idx) => {
      const uniquePoints = n - idx
      const uniqueRank = idx + 1
      teamResult.scenarioPoints[def.key] = uniquePoints
      const cat = teamResult.categoryRatings.find((c) => c.scenarioKey === def.key)
      if (cat) {
        cat.points = uniquePoints
        cat.rank = uniqueRank
      }
    })
  }

  for (const teamResult of activeResults) {
    teamResult.totalPoints =
      teamResult.scenarioPoints.S1 +
      teamResult.scenarioPoints.S2 +
      teamResult.scenarioPoints.S3 +
      teamResult.scenarioPoints.S4 +
      teamResult.scenarioPoints.S5 +
      teamResult.scenarioPoints.S6 +
      teamResult.scenarioPoints.S7
  }

  activeResults.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) {
      return b.totalPoints - a.totalPoints
    }
    const aFirsts = countPointOccurrences(a.scenarioPoints, n)
    const bFirsts = countPointOccurrences(b.scenarioPoints, n)
    if (bFirsts !== aFirsts) {
      return bFirsts - aFirsts
    }
    if (n >= 2) {
      const aSeconds = countPointOccurrences(a.scenarioPoints, n - 1)
      const bSeconds = countPointOccurrences(b.scenarioPoints, n - 1)
      if (bSeconds !== aSeconds) {
        return bSeconds - aSeconds
      }
    }
    const aLasts = countPointOccurrences(a.scenarioPoints, 1)
    const bLasts = countPointOccurrences(b.scenarioPoints, 1)
    if (aLasts !== bLasts) {
      return aLasts - bLasts
    }
    return b.purseRemaining - a.purseRemaining
  })

  const ranked = activeResults.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }))

  const winner = ranked[0]
  const championSummary: ChampionSummary | undefined = winner
    ? {
        teamId: winner.teamId,
        teamName: winner.teamName,
        verdict:
          parsed.champion?.verdict?.trim() ||
          `${winner.teamName} tops the 7-scenario championship table with ${winner.totalPoints}/${winner.maxPoints} points.`,
        whyWinnerWon:
          parsed.champion?.whyWinnerWon?.trim() ||
          `${winner.teamName} secured the highest cumulative ranking points across all seven T20 tactical scenarios.`,
        runnersUpShortfall:
          parsed.champion?.runnersUpShortfall?.trim() ||
          'Chasing franchises lost critical points in middle-overs balance and death-bowling depth.',
      }
    : undefined

  return {
    results: [...ranked, ...eliminatedResults],
    championSummary,
  }
}

export interface BestXIRecommendation {
  xiIds: string[]
  reason: string
}

async function callGeminiWithFallback<T>(
  prompt: string,
  parseAndValidate: (rawText: string) => T,
  missingKeyMessage: string,
): Promise<T> {
  const apiKey = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim()
  if (!apiKey) {
    throw new Error(missingKeyMessage)
  }

  let lastError: Error | null = null

  for (const model of GEMINI_MODELS) {
    const endpoint = `${buildGeminiEndpoint(model)}?key=${encodeURIComponent(apiKey)}`
    const useLowThinking =
      model === 'gemini-3.8-flash' || model === 'gemini-4-hydrogen'
    const requestBody = JSON.stringify({
      contents: [
        {
          parts: [{ text: prompt }],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.2,
        ...(useLowThinking ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
      },
    })

    const controller = new AbortController()
    const timeoutId = window.setTimeout(() => {
      controller.abort()
    }, MODEL_TIMEOUT_MS)

    let shouldAbortAll = false
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: requestBody,
        signal: controller.signal,
      })

      if (!response.ok) {
        const errText = await response.text().catch(() => '')
        const isTransient = response.status === 503 || response.status === 429
        lastError = new Error(
          isTransient
            ? `${model} temporarily overloaded (${response.status}).`
            : `Gemini API error on ${model} (${response.status}): ${errText.slice(0, 180) || response.statusText}`,
        )

        if (response.status === 401 || response.status === 403) {
          shouldAbortAll = true
          throw lastError
        }

        continue
      }

      const data = (await response.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{ text?: string }>
          }
        }>
      }

      const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text
      if (!rawText) {
        lastError = new Error(`Gemini model ${model} returned an empty response`)
        continue
      }

      return parseAndValidate(rawText)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        lastError = new Error(`Gemini model ${model} timed out after 15s`)
        continue
      }
      lastError =
        err instanceof Error
          ? err
          : new Error(`Failed calling Gemini model ${model}`)
      if (shouldAbortAll) {
        throw lastError
      }
    } finally {
      window.clearTimeout(timeoutId)
    }
  }

  throw (
    lastError ??
    new Error('All Gemini models in the fallback chain failed. Please retry.')
  )
}

function parseBestXIResponse(
  rawText: string,
  squadPlayers: Player[],
): BestXIRecommendation {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()

  const parsed = JSON.parse(cleaned) as {
    xiIds?: unknown
    reason?: unknown
  }

  if (!Array.isArray(parsed?.xiIds) || parsed.xiIds.length !== 11) {
    throw new Error('Gemini did not return exactly 11 player IDs')
  }

  const xiIds = parsed.xiIds.filter((id): id is string => typeof id === 'string')
  if (xiIds.length !== 11 || new Set(xiIds).size !== 11) {
    throw new Error('Gemini returned duplicate or invalid player IDs')
  }

  const squadMap = new Map(squadPlayers.map((p) => [p.id, p]))
  let overseasCount = 0
  for (const id of xiIds) {
    const player = squadMap.get(id)
    if (!player) {
      throw new Error('Gemini selected a player outside your squad')
    }
    if (player.isOverseas) {
      overseasCount += 1
    }
  }

  if (overseasCount > 4) {
    throw new Error(`Gemini selection exceeded 4 overseas players (${overseasCount}/4)`)
  }

  const reason =
    typeof parsed.reason === 'string' && parsed.reason.trim()
      ? parsed.reason.trim()
      : 'Balanced 11 selected with strong batting depth, bowling coverage, and natural role order.'

  return { xiIds, reason }
}

export async function generateBestPlayingXI(
  squadPlayers: Player[],
): Promise<BestXIRecommendation> {
  if (squadPlayers.length < 11) {
    throw new Error('Draft at least 11 players before using AI Best XI')
  }

  const squadLines = squadPlayers.map(
    (p) =>
      `- ID: "${p.id}" | ${p.name} | Role: ${p.role} | Origin: ${p.isOverseas ? 'OS' : 'IND'} (${p.country}) | Price: ${formatPrice(p.soldPrice ?? p.basePrice)}`,
  )

  const prompt = [
    'You are an expert IPL T20 selector choosing the optimal Playing XI in natural batting order (No. 1 to No. 11) from the squad below.',
    '',
    'STRICT CONSTRAINTS:',
    '1. Select strictly 11 unique player IDs from the provided squad.',
    '2. Maximum 4 overseas (OS) players in the 11.',
    '3. Include at least 1 wicketkeeper (WK).',
    '4. Include at least 5-6 genuine bowling options (BOWL + bowling AR) and strong batting depth down to No. 8.',
    '5. Arrange xiIds in strict natural batting order from No. 1 to No. 11:',
    '   - No. 1-2: Natural openers',
    '   - No. 3-4: Top/middle-order anchors & stroke-makers',
    '   - No. 5-7: Finishers and all-rounders',
    '   - No. 8-11: Bowling all-rounders and specialist bowlers',
    '',
    'Return ONLY valid JSON matching this exact schema:',
    '{',
    '  "xiIds": ["exact-id-1", "exact-id-2", "...", "exact-id-11"],',
    '  "reason": "One concise tactical sentence explaining the balance and batting order."',
    '}',
    '',
    `SQUAD (${squadPlayers.length} players):`,
    ...squadLines,
  ].join('\n')

  return callGeminiWithFallback(
    prompt,
    (rawText) => parseBestXIResponse(rawText, squadPlayers),
    'VITE_GEMINI_API_KEY is not configured in .env.local. Pick your XI manually or add your key.',
  )
}

export async function evaluateTeamsWithGemini(
  teams: Team[],
  playersById: Record<string, Player>,
): Promise<ParsedGeminiEvaluation> {
  const activeTeams = teams.filter((t) => !t.isEliminated)
  if (activeTeams.length === 0) {
    return parseGeminiEvaluationJson(
      JSON.stringify({ leaderboard: [] }),
      teams,
      playersById,
    )
  }

  const prompt = buildGeminiEvaluationPrompt(teams, playersById)
  return callGeminiWithFallback(
    prompt,
    (rawText) => parseGeminiEvaluationJson(rawText, teams, playersById),
    'VITE_GEMINI_API_KEY is not configured in .env.local. Use "Copy Squad Prompt for Gemini" below or add your key.',
  )
}
