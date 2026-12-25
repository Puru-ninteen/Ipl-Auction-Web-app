import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  get,
  limitToLast,
  onDisconnect,
  onValue,
  query,
  ref,
  remove,
  runTransaction,
  set,
  update,
} from 'firebase/database'
import { db, isFirebaseConfigured } from '../config/firebase'
import { IPL_TEAMS, IPL_TEAMS_BY_ID, type IPLTeamId } from '../data/iplTeams'
import { createInitialPlayers } from '../data/players'
import {
  PLAYER_SETS,
  type ChatMessage,
  type Player,
  type ReactionEmoji,
  type ReactionEvent,
  type RoomEvaluationState,
  type RoomState,
  type SoldLogEntry,
  type Team,
  type TradeOffer,
} from '../types/auction'
import {
  ACCELERATED_TIMER_DURATION_MS,
  BID_COOLDOWN_MS,
  MAX_INDIAN_BID,
  MAX_OVERSEAS_BID,
  MAX_OVERSEAS_PLAYERS,
  MAX_SQUAD_SIZE,
  MIN_SQUAD_SIZE,
  REVEAL_GATE_MS,
  STARTING_PURSE,
  TIMER_DURATION_MS,
  TRADE_WINDOW_MS,
  canPlaceBid,
  canProposeTrade,
  checkElimination,
  getNextBidAmount,
  getOverseasCount,
  sortPlayingXIByPosition,
} from '../utils/auctionRules'
import {
  evaluateTeamsWithGemini,
  parseGeminiEvaluationJson,
} from '../utils/geminiEvaluator'

export interface PresenceEntry {
  teamId: string
  playerId: string
  online: boolean
  joinedAt: number
}

export interface RoomDocument {
  room: RoomState
  teams: Record<string, Team>
  players: Record<string, Player>
  playerOrder: string[]
  reactions?: Record<string, ReactionEvent>
  presence?: Record<string, PresenceEntry>
  evaluationResult?: RoomEvaluationState
}

export interface SavedRoomSeat {
  roomCode: string
  teamId: string
  ownerName: string
  iplTeamId: IPLTeamId | 'SPECTATOR'
  playerId: string
  exited: boolean
  joinedAt: number
}

const STORAGE_PREFIX = 'mega_auction_room_'
const CHAT_STORAGE_PREFIX = 'mega_auction_chat_'
const SEAT_STORAGE_PREFIX = 'mega_auction_seat_'
const PLAYER_ID_KEY = 'mega_auction_player_id'
const CHANNEL_NAME = 'mega_auction_sync'
const SESSION_ROOM_KEY = 'mega_auction_active_room'
const SESSION_TEAM_KEY = 'mega_auction_active_team'
const REACTION_TTL_MS = 2500
const MAX_CHAT_MESSAGES = 40

function getOrCreatePlayerId(): string {
  try {
    const existing = localStorage.getItem(PLAYER_ID_KEY)
    if (existing) {
      return existing
    }
    const created = `plr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    localStorage.setItem(PLAYER_ID_KEY, created)
    return created
  } catch {
    return `plr-${Date.now().toString(36)}`
  }
}

export function getSavedRoomSeat(roomCode: string): SavedRoomSeat | null {
  const code = roomCode.trim().toUpperCase()
  if (!code) {
    return null
  }
  try {
    const raw = localStorage.getItem(`${SEAT_STORAGE_PREFIX}${code}`)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as SavedRoomSeat
    if (!parsed || !parsed.teamId || !parsed.roomCode) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function saveRoomSeat(seat: SavedRoomSeat): void {
  try {
    localStorage.setItem(
      `${SEAT_STORAGE_PREFIX}${seat.roomCode.toUpperCase()}`,
      JSON.stringify(seat),
    )
  } catch {
    return
  }
}

function getInitialRestoredSession(): { roomCode: string | null; teamId: string | null } {
  const sRoom = sessionStorage.getItem(SESSION_ROOM_KEY)
  const sTeam = sessionStorage.getItem(SESSION_TEAM_KEY)
  if (sRoom && sTeam) {
    return { roomCode: sRoom, teamId: sTeam }
  }
  if (typeof window !== 'undefined') {
    const urlCode = new URLSearchParams(window.location.search)
      .get('room')
      ?.trim()
      .toUpperCase()
    if (urlCode) {
      const seat = getSavedRoomSeat(urlCode)
      if (seat && !seat.exited) {
        sessionStorage.setItem(SESSION_ROOM_KEY, seat.roomCode)
        sessionStorage.setItem(SESSION_TEAM_KEY, seat.teamId)
        return { roomCode: seat.roomCode, teamId: seat.teamId }
      }
    }
  }
  return { roomCode: null, teamId: null }
}

function getSecureRandomFloat(): number {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const buf = new Uint32Array(1)
    globalThis.crypto.getRandomValues(buf)
    return buf[0] / 4294967296
  }
  return Math.random()
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = ''
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(getSecureRandomFloat() * chars.length)]
  }
  return code
}

function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v)
      }
    }
    return out as T
  }
  return value
}

function createTeamRecord(
  id: string,
  ownerName: string,
  teamName: string,
  iplTeamId?: string,
): Team {
  return {
    id,
    ...(iplTeamId ? { iplTeamId } : {}),
    ownerName,
    teamName,
    purseRemaining: STARTING_PURSE,
    squadPlayerIds: [],
    playingXI: [],
    customXiOrder: false,
    captainId: null,
    viceCaptainId: null,
    wishlistIds: [],
    tradesUsed: 0,
    readyForTrade: false,
    doneTrading: false,
    readyForEval: false,
    isEliminated: false,
    lastBidTimestamp: 0,
  }
}

function normalizeArray<T>(val: unknown): T[] {
  if (Array.isArray(val)) {
    return val as T[]
  }
  if (val && typeof val === 'object') {
    const entries = Object.entries(val as Record<string, T>)
    entries.sort((a, b) => Number(a[0]) - Number(b[0]))
    return entries.map((entry) => entry[1])
  }
  return []
}

function normalizeRoomDoc(raw: RoomDocument): RoomDocument {
  const teams: Record<string, Team> = {}
  for (const [tid, t] of Object.entries(raw.teams ?? {})) {
    const normalizedTeam: Team = {
      ...t,
      squadPlayerIds: normalizeArray<string>(t.squadPlayerIds),
      playingXI: normalizeArray<string>(t.playingXI),
      customXiOrder: Boolean(t.customXiOrder),
      captainId: t.captainId ?? null,
      viceCaptainId: t.viceCaptainId ?? null,
      wishlistIds: normalizeArray<string>(t.wishlistIds),
      tradesUsed: t.tradesUsed ?? 0,
      readyForTrade: Boolean(t.readyForTrade),
      doneTrading: Boolean(t.doneTrading),
      readyForEval: Boolean(t.readyForEval),
      isEliminated: Boolean(t.isEliminated),
      lastBidTimestamp: t.lastBidTimestamp ?? 0,
    }
    if (t.iplTeamId) {
      normalizedTeam.iplTeamId = t.iplTeamId
    } else {
      delete normalizedTeam.iplTeamId
    }
    teams[tid] = normalizedTeam
  }

  const players: Record<string, Player> = {}
  for (const [pid, p] of Object.entries(raw.players ?? {})) {
    players[pid] = {
      ...p,
      soldTo: p.soldTo ?? null,
      soldPrice: p.soldPrice ?? null,
    }
  }

  const rawEval = raw.evaluationResult
  const evaluationResult: RoomEvaluationState = rawEval
    ? {
        status: rawEval.status ?? 'idle',
        results: normalizeArray(rawEval.results),
        generatedAt: rawEval.generatedAt ?? 0,
        ...(rawEval.championSummary
          ? { championSummary: rawEval.championSummary }
          : {}),
        ...(rawEval.errorMessage ? { errorMessage: rawEval.errorMessage } : {}),
      }
    : {
        status: 'idle',
        results: [],
        generatedAt: 0,
      }

  return {
    room: {
      ...raw.room,
      isAccelerated: Boolean(raw.room.isAccelerated),
      acceleratedTriedIds: normalizeArray<string>(raw.room.acceleratedTriedIds),
      currentPlayerId: raw.room.currentPlayerId ?? null,
      highestBidderId: raw.room.highestBidderId ?? null,
      currentPlayerBids: raw.room.currentPlayerBids ?? {},
      playerRevealAt: raw.room.playerRevealAt ?? null,
      timerEndsAt: raw.room.timerEndsAt ?? null,
      tradeWindowEndsAt: raw.room.tradeWindowEndsAt ?? null,
      activeTradeOffers: raw.room.activeTradeOffers ?? {},
      soldLog: normalizeArray<SoldLogEntry>(raw.room.soldLog),
    },
    teams,
    players,
    playerOrder: normalizeArray<string>(raw.playerOrder),
    reactions: raw.reactions ?? {},
    presence: raw.presence ?? {},
    evaluationResult,
  }
}

export function selectBestPlayingXI(
  squadIds: string[],
  players: Record<string, Player>,
): string[] {
  const squad = squadIds
    .map((id) => players[id])
    .filter((p): p is Player => Boolean(p))
    .sort(
      (a, b) =>
        (b.soldPrice ?? b.basePrice) - (a.soldPrice ?? a.basePrice) ||
        b.basePrice - a.basePrice,
    )

  const selected: Player[] = []
  const usedIds = new Set<string>()
  let overseasCount = 0

  const tryAdd = (player: Player): boolean => {
    if (selected.length >= 11 || usedIds.has(player.id)) {
      return false
    }
    if (player.isOverseas && overseasCount >= 4) {
      return false
    }
    selected.push(player)
    usedIds.add(player.id)
    if (player.isOverseas) {
      overseasCount += 1
    }
    return true
  }

  const pickByRole = (role: Player['role'], target: number) => {
    let added = 0
    for (const p of squad) {
      if (added >= target) {
        break
      }
      if (p.role === role && tryAdd(p)) {
        added += 1
      }
    }
  }

  pickByRole('WK', 1)
  pickByRole('BAT', 3)
  pickByRole('AR', 2)
  pickByRole('BOWL', 3)

  for (const p of squad) {
    if (selected.length >= 11) {
      break
    }
    tryAdd(p)
  }

  return sortPlayingXIByPosition(
    selected.map((p) => p.id),
    players,
  )
}

function fisherYatesShuffle<T>(items: T[]): T[] {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(getSecureRandomFloat() * (i + 1))
    const temp = arr[i]
    arr[i] = arr[j]
    arr[j] = temp
  }
  return arr
}

function shufflePlayersWithinSets(playersMap: Record<string, Player>): string[] {
  const bySet: Record<string, string[]> = {}
  for (const setName of PLAYER_SETS) {
    bySet[setName] = []
  }
  for (const player of Object.values(playersMap)) {
    if (!bySet[player.set]) {
      bySet[player.set] = []
    }
    bySet[player.set].push(player.id)
  }
  const ordered: string[] = []
  for (const setName of PLAYER_SETS) {
    ordered.push(...fisherYatesShuffle(bySet[setName]))
  }
  return ordered
}

export function pickLeadershipFromXI(
  xiIds: string[],
  players: Record<string, Player>,
): { captainId: string | null; viceCaptainId: string | null } {
  const sorted = xiIds
    .map((id) => players[id])
    .filter((p): p is Player => Boolean(p))
    .sort(
      (a, b) =>
        (b.soldPrice ?? b.basePrice) - (a.soldPrice ?? a.basePrice) ||
        b.basePrice - a.basePrice,
    )
  return {
    captainId: sorted[0]?.id ?? null,
    viceCaptainId: sorted[1]?.id ?? null,
  }
}

function getBotBidCeiling(player: Player): number {
  const jitter = 0.85 + getSecureRandomFloat() * 0.45
  if (player.set === 'Marquee Set 1' || player.set === 'Marquee Set 2') {
    return Math.round(player.basePrice * 6.5 * jitter)
  }
  if (player.set === 'Set 1') {
    return Math.round(player.basePrice * 5 * jitter)
  }
  if (
    player.set === 'Set 2' ||
    player.set === 'Set 3' ||
    player.set === 'BA1' ||
    player.set === 'AL1' ||
    player.set === 'WK1' ||
    player.set === 'FA1' ||
    player.set === 'SP1'
  ) {
    return Math.round(player.basePrice * 4 * jitter)
  }
  return Math.round(player.basePrice * 3 * jitter)
}

function readLocalRoom(roomCode: string): RoomDocument | null {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${roomCode}`)
    if (!raw) {
      return null
    }
    return normalizeRoomDoc(JSON.parse(raw) as RoomDocument)
  } catch {
    return null
  }
}

function writeLocalRoom(roomCode: string, docData: RoomDocument): void {
  localStorage.setItem(`${STORAGE_PREFIX}${roomCode}`, JSON.stringify(docData))
}

function readLocalChat(roomCode: string): ChatMessage[] {
  try {
    const raw = localStorage.getItem(`${CHAT_STORAGE_PREFIX}${roomCode}`)
    if (!raw) {
      return []
    }
    const parsed = JSON.parse(raw) as ChatMessage[]
    return Array.isArray(parsed) ? parsed.slice(-MAX_CHAT_MESSAGES) : []
  } catch {
    return []
  }
}

function writeLocalChat(roomCode: string, messages: ChatMessage[]): void {
  localStorage.setItem(
    `${CHAT_STORAGE_PREFIX}${roomCode}`,
    JSON.stringify(messages.slice(-MAX_CHAT_MESSAGES)),
  )
}

function findNextPlayerForRound(
  playerOrder: string[],
  players: Record<string, Player>,
  isAccelerated: boolean,
  acceleratedTriedIds: string[],
  currentPlayerId?: string | null,
): string | null {
  if (isAccelerated) {
    const triedSet = new Set(acceleratedTriedIds)
    for (let i = 0; i < playerOrder.length; i++) {
      const id = playerOrder[i]
      if (players[id]?.status === 'unsold' && !triedSet.has(id)) {
        return id
      }
    }
  }
  const currentIndex = currentPlayerId ? playerOrder.indexOf(currentPlayerId) : -1
  const startIndex = currentIndex >= 0 ? currentIndex + 1 : 0
  for (let i = startIndex; i < playerOrder.length; i++) {
    const id = playerOrder[i]
    if (players[id]?.status === 'upcoming') {
      return id
    }
  }
  for (let i = 0; i < startIndex; i++) {
    const id = playerOrder[i]
    if (players[id]?.status === 'upcoming') {
      return id
    }
  }
  return null
}

function applyTeamEliminationFlags(teams: Record<string, Team>): Record<string, Team> {
  const updated: Record<string, Team> = {}
  for (const [id, team] of Object.entries(teams)) {
    updated[id] = {
      ...team,
      isEliminated: team.isEliminated || checkElimination(team),
    }
  }
  return updated
}

function areAllActiveTeamsReadyForTrade(teams: Record<string, Team>): boolean {
  const activeTeams = Object.values(teams).filter((t) => !t.isEliminated)
  if (activeTeams.length === 0) {
    return false
  }
  return activeTeams.every((t) => t.readyForTrade)
}

function pickNextUnusedIPLTeam(existingTeams: Record<string, Team>) {
  const takenIds = new Set(
    Object.values(existingTeams)
      .map((t) => t.iplTeamId)
      .filter((id): id is string => Boolean(id)),
  )
  const takenNames = new Set(
    Object.values(existingTeams).map((t) => t.teamName.toLowerCase()),
  )
  return (
    IPL_TEAMS.find(
      (meta) =>
        !takenIds.has(meta.id) && !takenNames.has(meta.name.toLowerCase()),
    ) ?? null
  )
}

export function useAuctionRoom() {
  const [initialSession] = useState(() => getInitialRestoredSession())
  const [roomCode, setRoomCode] = useState<string | null>(initialSession.roomCode)
  const [currentTeamId, setCurrentTeamId] = useState<string | null>(initialSession.teamId)
  const [roomDoc, setRoomDoc] = useState<RoomDocument | null>(() => {
    const savedCode = initialSession.roomCode
    if (!savedCode || isFirebaseConfigured) {
      return null
    }
    return readLocalRoom(savedCode)
  })
  const [error, setError] = useState<string | null>(null)
  const [isBidding, setIsBidding] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const savedCode = initialSession.roomCode
    if (!savedCode || isFirebaseConfigured) {
      return []
    }
    return readLocalChat(savedCode)
  })
  const [reactionTick, setReactionTick] = useState<number>(() => Date.now())

  const roomDocRef = useRef<RoomDocument | null>(roomDoc)
  const serverTimeOffsetRef = useRef<number>(0)
  const channelRef = useRef<BroadcastChannel | null>(null)
  const resolvingPlayerRef = useRef<string | null>(null)
  const evalTriggeredRef = useRef<boolean>(false)
  const biddingRef = useRef<boolean>(false)
  const localPlayerIdRef = useRef<string>(getOrCreatePlayerId())

  useEffect(() => {
    roomDocRef.current = roomDoc
  }, [roomDoc])

  const getServerNow = useCallback(
    () => Date.now() + serverTimeOffsetRef.current,
    [],
  )

  useEffect(() => {
    if (!isFirebaseConfigured || !db) {
      return
    }
    const offsetRef = ref(db, '.info/serverTimeOffset')
    const unsub = onValue(offsetRef, (snapshot) => {
      const val = snapshot.val()
      if (typeof val === 'number') {
        serverTimeOffsetRef.current = val
      }
    })
    return () => unsub()
  }, [])

  useEffect(() => {
    const entries = Object.values(roomDoc?.reactions ?? {})
    if (entries.length === 0) {
      return
    }
    const serverNow = getServerNow()
    const syncTimer = window.setTimeout(() => {
      setReactionTick(getServerNow())
    }, 0)

    let soonestExpireMs = Infinity
    for (const r of entries) {
      const remaining = r.createdAt + REACTION_TTL_MS - serverNow
      if (remaining > 0 && remaining < soonestExpireMs) {
        soonestExpireMs = remaining
      }
    }
    if (!Number.isFinite(soonestExpireMs)) {
      return () => window.clearTimeout(syncTimer)
    }
    const timeout = window.setTimeout(() => {
      setReactionTick(getServerNow())
    }, soonestExpireMs + 30)
    return () => {
      window.clearTimeout(syncTimer)
      window.clearTimeout(timeout)
    }
  }, [roomDoc?.reactions, reactionTick, getServerNow])

  const persistRoomDoc = useCallback(async (nextDoc: RoomDocument) => {
    const normalized = stripUndefined(normalizeRoomDoc(nextDoc))
    const code = normalized.room.roomCode
    setRoomDoc(normalized)
    roomDocRef.current = normalized

    if (isFirebaseConfigured && db) {
      await set(ref(db, `rooms/${code}`), normalized)
    } else {
      writeLocalRoom(code, normalized)
      channelRef.current?.postMessage({ type: 'SYNC', roomCode: code, payload: normalized })
    }
  }, [])

  const patchRoomPath = useCallback(
    async (code: string, updates: Record<string, unknown>, fallbackDoc: RoomDocument) => {
      const normalized = stripUndefined(normalizeRoomDoc(fallbackDoc))
      setRoomDoc(normalized)
      roomDocRef.current = normalized

      if (isFirebaseConfigured && db) {
        const cleanUpdates: Record<string, unknown> = {}
        for (const [key, val] of Object.entries(updates)) {
          if (val !== undefined) {
            cleanUpdates[key] = val === null ? null : stripUndefined(val)
          }
        }
        await update(ref(db, `rooms/${code}`), cleanUpdates)
      } else {
        writeLocalRoom(code, normalized)
        channelRef.current?.postMessage({
          type: 'SYNC',
          roomCode: code,
          payload: normalized,
        })
      }
    },
    [],
  )

  useEffect(() => {
    if (!error) {
      return
    }
    const timer = window.setTimeout(() => {
      setError(null)
    }, 3500)
    return () => window.clearTimeout(timer)
  }, [error])

  useEffect(() => {
    if (!roomCode) {
      return
    }

    if (isFirebaseConfigured && db) {
      const roomRef = ref(db, `rooms/${roomCode}`)
      const unsubRoom = onValue(roomRef, (snapshot) => {
        if (snapshot.exists()) {
          const normalized = normalizeRoomDoc(snapshot.val() as RoomDocument)
          setRoomDoc(normalized)
          roomDocRef.current = normalized
        }
      })
      const messagesQuery = query(
        ref(db, `rooms/${roomCode}/messages`),
        limitToLast(MAX_CHAT_MESSAGES),
      )
      const unsubMessages = onValue(messagesQuery, (snapshot) => {
        if (!snapshot.exists()) {
          setMessages([])
          return
        }
        const raw = snapshot.val() as Record<string, ChatMessage>
        const list = Object.values(raw ?? {})
          .filter((m): m is ChatMessage => Boolean(m && m.text))
          .sort((a, b) => a.createdAt - b.createdAt)
          .slice(-MAX_CHAT_MESSAGES)
        setMessages(list)
      })
      return () => {
        unsubRoom()
        unsubMessages()
      }
    }

    const channel = new BroadcastChannel(CHANNEL_NAME)
    channelRef.current = channel
    channel.onmessage = (event) => {
      const data = event.data as {
        type: string
        roomCode: string
        payload: unknown
      }
      if (data?.type === 'SYNC' && data.roomCode === roomCode) {
        const normalized = normalizeRoomDoc(data.payload as RoomDocument)
        setRoomDoc(normalized)
        roomDocRef.current = normalized
      } else if (data?.type === 'CHAT' && data.roomCode === roomCode) {
        const list = (data.payload as ChatMessage[]).slice(-MAX_CHAT_MESSAGES)
        setMessages(list)
      }
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key === `${STORAGE_PREFIX}${roomCode}` && event.newValue) {
        try {
          const parsed = normalizeRoomDoc(JSON.parse(event.newValue) as RoomDocument)
          setRoomDoc(parsed)
          roomDocRef.current = parsed
        } catch {
          return
        }
      } else if (event.key === `${CHAT_STORAGE_PREFIX}${roomCode}` && event.newValue) {
        try {
          const parsed = JSON.parse(event.newValue) as ChatMessage[]
          setMessages(Array.isArray(parsed) ? parsed.slice(-MAX_CHAT_MESSAGES) : [])
        } catch {
          return
        }
      }
    }
    window.addEventListener('storage', onStorage)

    return () => {
      window.removeEventListener('storage', onStorage)
      channel.close()
      channelRef.current = null
    }
  }, [roomCode])

  useEffect(() => {
    if (
      !isFirebaseConfigured ||
      !db ||
      !roomCode ||
      !currentTeamId ||
      currentTeamId === 'spectator'
    ) {
      return
    }
    const connectedRef = ref(db, '.info/connected')
    const presenceRef = ref(db, `rooms/${roomCode}/presence/${currentTeamId}`)
    const savedSeat = getSavedRoomSeat(roomCode)
    const joinedAt = savedSeat?.joinedAt ?? getServerNow()

    const unsub = onValue(connectedRef, (snap) => {
      if (snap.val() !== true) {
        return
      }
      void onDisconnect(presenceRef)
        .remove()
        .then(() =>
          set(presenceRef, {
            teamId: currentTeamId,
            playerId: localPlayerIdRef.current,
            online: true,
            joinedAt,
          }),
        )
        .catch(() => {})
    })

    return () => {
      unsub()
      void onDisconnect(presenceRef).cancel().catch(() => {})
    }
  }, [roomCode, currentTeamId, getServerNow])

  useEffect(() => {
    if (
      !isFirebaseConfigured ||
      !db ||
      !roomDoc ||
      !roomCode ||
      !currentTeamId ||
      currentTeamId === 'spectator'
    ) {
      return
    }

    const activeHostId = roomDoc.room.hostId
    const presenceMap = roomDoc.presence ?? {}
    if (presenceMap[activeHostId]?.online) {
      return
    }

    const onlineHumans = Object.values(presenceMap)
      .filter(
        (p): p is PresenceEntry =>
          Boolean(
            p &&
              p.online &&
              p.teamId &&
              !p.teamId.startsWith('bot-') &&
              roomDoc.teams[p.teamId],
          ),
      )
      .sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0) || a.teamId.localeCompare(b.teamId))

    if (onlineHumans.length === 0) {
      return
    }
    const nextHostId = onlineHumans[0].teamId
    if (nextHostId !== currentTeamId || nextHostId === activeHostId) {
      return
    }

    const timer = window.setTimeout(() => {
      const latest = roomDocRef.current
      if (!latest || !db) {
        return
      }
      const latestPresence = latest.presence ?? {}
      if (latestPresence[latest.room.hostId]?.online) {
        return
      }
      void runTransaction(
        ref(db, `rooms/${latest.room.roomCode}/room/hostId`),
        (currHost) => {
          const latestOnline = Object.values(
            roomDocRef.current?.presence ?? {},
          ).filter(
            (p) =>
              p?.online &&
              p.teamId &&
              !p.teamId.startsWith('bot-') &&
              Boolean(roomDocRef.current?.teams[p.teamId]),
          )
          if (latestOnline.length === 0) {
            return currHost
          }
          if (currHost && roomDocRef.current?.presence?.[currHost as string]?.online) {
            return currHost
          }
          latestOnline.sort(
            (a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0) || a.teamId.localeCompare(b.teamId),
          )
          return latestOnline[0].teamId
        },
      ).catch(() => {})
    }, 1200)

    return () => window.clearTimeout(timer)
  }, [roomDoc, roomCode, currentTeamId])

  const fetchRoomTakenFranchises = useCallback(
    async (codeInput: string): Promise<string[]> => {
      const code = codeInput.trim().toUpperCase()
      if (code.length < 4) {
        return []
      }
      if (isFirebaseConfigured && db) {
        const snap = await get(ref(db, `rooms/${code}/teams`))
        if (snap.exists()) {
          const teamsVal = snap.val() as Record<string, Team>
          return Object.values(teamsVal)
            .map((t) => t.iplTeamId)
            .filter((id): id is string => Boolean(id))
        }
        return []
      }
      const existing = readLocalRoom(code)
      if (!existing) {
        return []
      }
      return Object.values(existing.teams)
        .map((t) => t.iplTeamId)
        .filter((id): id is string => Boolean(id))
    },
    [],
  )

  const createRoom = useCallback(
    async (ownerName: string, iplTeamId: IPLTeamId, botCount: number = 3) => {
      setError(null)
      evalTriggeredRef.current = false
      const selectedMeta = IPL_TEAMS_BY_ID[iplTeamId]
      if (!selectedMeta) {
        setError('Select an IPL franchise first')
        return
      }
      const code = generateRoomCode()
      const hostTeamId = generateId('team')
      const playersList = createInitialPlayers()
      const playersMap: Record<string, Player> = {}

      for (const p of playersList) {
        playersMap[p.id] = p
      }

      const playerOrder = shufflePlayersWithinSets(playersMap)

      const teams: Record<string, Team> = {
        [hostTeamId]: createTeamRecord(
          hostTeamId,
          ownerName.trim(),
          selectedMeta.name,
          selectedMeta.id,
        ),
      }

      const maxBots = Math.min(botCount, IPL_TEAMS.length - 1)
      for (let i = 0; i < maxBots; i++) {
        const botMeta = pickNextUnusedIPLTeam(teams)
        if (!botMeta) {
          break
        }
        const botId = `bot-${i + 1}-${generateId('ai')}`
        teams[botId] = createTeamRecord(
          botId,
          `AI (${botMeta.shortName})`,
          botMeta.name,
          botMeta.id,
        )
      }

      const newDoc: RoomDocument = {
        room: {
          roomCode: code,
          hostId: hostTeamId,
          status: 'lobby',
          isAccelerated: false,
          acceleratedTriedIds: [],
          currentPlayerId: null,
          currentBid: 0,
          highestBidderId: null,
          currentPlayerBids: {},
          playerRevealAt: null,
          timerEndsAt: null,
          tradeWindowEndsAt: null,
          activeTradeOffers: {},
          soldLog: [],
        },
        teams,
        players: playersMap,
        playerOrder,
        reactions: {},
        evaluationResult: {
          status: 'idle',
          results: [],
          generatedAt: 0,
        },
      }

      try {
        const joinedAt = getServerNow()
        sessionStorage.setItem(SESSION_ROOM_KEY, code)
        sessionStorage.setItem(SESSION_TEAM_KEY, hostTeamId)
        saveRoomSeat({
          roomCode: code,
          teamId: hostTeamId,
          ownerName: ownerName.trim(),
          iplTeamId: selectedMeta.id,
          playerId: localPlayerIdRef.current,
          exited: false,
          joinedAt,
        })
        setRoomCode(code)
        setCurrentTeamId(hostTeamId)
        await persistRoomDoc(newDoc)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to create room')
      }
    },
    [getServerNow, persistRoomDoc],
  )

  const joinRoom = useCallback(
    async (
      codeInput: string,
      ownerName: string,
      iplTeamId: IPLTeamId | 'SPECTATOR',
    ) => {
      setError(null)
      const code = codeInput.trim().toUpperCase()
      if (!code) {
        setError('Enter a valid room code')
        return
      }

      let existing: RoomDocument | null = null
      try {
        if (isFirebaseConfigured && db) {
          const snap = await get(ref(db, `rooms/${code}`))
          if (snap.exists()) {
            existing = normalizeRoomDoc(snap.val() as RoomDocument)
          }
        } else {
          existing = readLocalRoom(code)
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load room')
        return
      }

      if (!existing) {
        setError(`Room ${code} not found`)
        return
      }

      const savedSeat = getSavedRoomSeat(code)
      const joinedAt = savedSeat?.joinedAt ?? getServerNow()

      if (iplTeamId === 'SPECTATOR') {
        sessionStorage.setItem(SESSION_ROOM_KEY, code)
        sessionStorage.setItem(SESSION_TEAM_KEY, 'spectator')
        saveRoomSeat({
          roomCode: code,
          teamId: 'spectator',
          ownerName: ownerName.trim() || 'Spectator',
          iplTeamId: 'SPECTATOR',
          playerId: localPlayerIdRef.current,
          exited: false,
          joinedAt,
        })
        if (!isFirebaseConfigured) {
          setMessages(readLocalChat(code))
        }
        setRoomCode(code)
        setCurrentTeamId('spectator')
        setRoomDoc(existing)
        roomDocRef.current = existing
        return
      }

      const selectedMeta = IPL_TEAMS_BY_ID[iplTeamId]
      if (!selectedMeta) {
        setError('Select an IPL franchise first')
        return
      }

      const franchiseHolder = Object.values(existing.teams).find(
        (t) =>
          t.iplTeamId === selectedMeta.id ||
          t.teamName.toLowerCase() === selectedMeta.name.toLowerCase(),
      )

      const matchesSavedSeat = Boolean(
        franchiseHolder && savedSeat && franchiseHolder.id === savedSeat.teamId,
      )
      const matchesOwnerName = Boolean(
        franchiseHolder &&
          franchiseHolder.ownerName.toLowerCase() === ownerName.trim().toLowerCase(),
      )

      if (franchiseHolder && !matchesSavedSeat && !matchesOwnerName) {
        setError(`${selectedMeta.name} (${selectedMeta.shortName}) is already taken in this room`)
        return
      }

      const teamId = franchiseHolder ? franchiseHolder.id : generateId('team')
      const nextTeams = { ...existing.teams }
      if (!franchiseHolder) {
        nextTeams[teamId] = createTeamRecord(
          teamId,
          ownerName.trim(),
          selectedMeta.name,
          selectedMeta.id,
        )
      }

      const updatedDoc: RoomDocument = {
        ...existing,
        teams: nextTeams,
      }

      sessionStorage.setItem(SESSION_ROOM_KEY, code)
      sessionStorage.setItem(SESSION_TEAM_KEY, teamId)
      saveRoomSeat({
        roomCode: code,
        teamId,
        ownerName: franchiseHolder ? franchiseHolder.ownerName : ownerName.trim(),
        iplTeamId: selectedMeta.id,
        playerId: localPlayerIdRef.current,
        exited: false,
        joinedAt,
      })
      if (!isFirebaseConfigured) {
        setMessages(readLocalChat(code))
      }
      setRoomCode(code)
      setCurrentTeamId(teamId)

      if (!franchiseHolder) {
        await patchRoomPath(
          code,
          { [`teams/${teamId}`]: nextTeams[teamId] },
          updatedDoc,
        )
      } else {
        setRoomDoc(updatedDoc)
        roomDocRef.current = updatedDoc
      }
    },
    [getServerNow, patchRoomPath],
  )

  const leaveRoom = useCallback(() => {
    const activeCode = roomCode ?? roomDocRef.current?.room.roomCode ?? null
    const activeTeamId = currentTeamId
    const latestDoc = roomDocRef.current

    if (activeCode) {
      const seat = getSavedRoomSeat(activeCode)
      if (seat) {
        saveRoomSeat({ ...seat, exited: true })
      }
    }

    if (
      isFirebaseConfigured &&
      db &&
      activeCode &&
      activeTeamId &&
      activeTeamId !== 'spectator'
    ) {
      const presenceRef = ref(db, `rooms/${activeCode}/presence/${activeTeamId}`)
      void remove(presenceRef).catch(() => {})

      if (latestDoc && latestDoc.room.hostId === activeTeamId) {
        const nextOnlineHuman = Object.values(latestDoc.presence ?? {})
          .filter(
            (p) =>
              p &&
              p.online &&
              p.teamId !== activeTeamId &&
              !p.teamId.startsWith('bot-') &&
              Boolean(latestDoc.teams[p.teamId]),
          )
          .sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0) || a.teamId.localeCompare(b.teamId))[0]
        const fallbackHuman = Object.values(latestDoc.teams).find(
          (t) => t.id !== activeTeamId && !t.id.startsWith('bot-'),
        )
        const nextHostId = nextOnlineHuman?.teamId ?? fallbackHuman?.id
        if (nextHostId) {
          void update(ref(db, `rooms/${activeCode}/room`), {
            hostId: nextHostId,
          }).catch(() => {})
        }
      }
    }

    sessionStorage.removeItem(SESSION_ROOM_KEY)
    sessionStorage.removeItem(SESSION_TEAM_KEY)
    evalTriggeredRef.current = false
    biddingRef.current = false
    setIsBidding(false)
    setRoomCode(null)
    setCurrentTeamId(null)
    setRoomDoc(null)
    setMessages([])
    setError(null)
  }, [roomCode, currentTeamId])

  const addAiTeam = useCallback(async () => {
    const docData = roomDocRef.current
    if (!docData) {
      return
    }
    const existingCount = Object.keys(docData.teams).length
    if (existingCount >= IPL_TEAMS.length) {
      setError(`Maximum ${IPL_TEAMS.length} franchises allowed in a room`)
      return
    }
    const botMeta = pickNextUnusedIPLTeam(docData.teams)
    if (!botMeta) {
      setError('All 10 IPL franchises are already assigned')
      return
    }
    const botIndex = Object.values(docData.teams).filter((t) =>
      t.id.startsWith('bot-'),
    ).length
    const botId = `bot-${botIndex + 1}-${generateId('ai')}`
    const botTeam = createTeamRecord(
      botId,
      `AI (${botMeta.shortName})`,
      botMeta.name,
      botMeta.id,
    )

    await patchRoomPath(
      docData.room.roomCode,
      { [`teams/${botId}`]: botTeam },
      {
        ...docData,
        teams: {
          ...docData.teams,
          [botId]: botTeam,
        },
      },
    )
  }, [patchRoomPath])

  const removeTeam = useCallback(
    async (teamId: string) => {
      const docData = roomDocRef.current
      if (!docData || teamId === docData.room.hostId) {
        return
      }
      const nextTeams = { ...docData.teams }
      delete nextTeams[teamId]
      await patchRoomPath(
        docData.room.roomCode,
        { [`teams/${teamId}`]: null },
        {
          ...docData,
          teams: nextTeams,
        },
      )
    },
    [patchRoomPath],
  )

  const startAuction = useCallback(async () => {
    const docData = roomDocRef.current
    if (!docData) {
      return
    }
    const basePlayers =
      Object.keys(docData.players ?? {}).length > 0
        ? docData.players
        : Object.fromEntries(createInitialPlayers().map((p) => [p.id, p]))
    const shuffledOrder = shufflePlayersWithinSets(basePlayers)
    const firstId = shuffledOrder[0]
    if (!firstId || !basePlayers[firstId]) {
      setError('No players available in auction pool')
      return
    }
    const firstPlayer = basePlayers[firstId]
    const basePrice = firstPlayer.basePrice ?? 30
    const duration = docData.room.isAccelerated
      ? ACCELERATED_TIMER_DURATION_MS
      : TIMER_DURATION_MS
    const serverNow = getServerNow()
    const playerRevealAt = serverNow + REVEAL_GATE_MS
    const timerEndsAt = playerRevealAt + duration

    try {
      setError(null)
      await patchRoomPath(
        docData.room.roomCode,
        {
          playerOrder: shuffledOrder,
          [`players/${firstId}/status`]: 'live',
          'room/status': 'live',
          'room/currentPlayerId': firstId,
          'room/currentBid': basePrice,
          'room/highestBidderId': null,
          'room/currentPlayerBids': {},
          'room/playerRevealAt': playerRevealAt,
          'room/timerEndsAt': timerEndsAt,
        },
        {
          ...docData,
          playerOrder: shuffledOrder,
          players: {
            ...basePlayers,
            [firstId]: { ...firstPlayer, status: 'live' },
          },
          room: {
            ...docData.room,
            status: 'live',
            currentPlayerId: firstId,
            currentBid: basePrice,
            highestBidderId: null,
            currentPlayerBids: {},
            playerRevealAt,
            timerEndsAt,
          },
        },
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start auction')
    }
  }, [getServerNow, patchRoomPath])

  const togglePause = useCallback(async () => {
    const docData = roomDocRef.current
    if (!docData) {
      return
    }
    if (docData.room.status === 'live') {
      await patchRoomPath(
        docData.room.roomCode,
        {
          'room/status': 'paused',
          'room/playerRevealAt': null,
          'room/timerEndsAt': null,
        },
        {
          ...docData,
          room: {
            ...docData.room,
            status: 'paused',
            playerRevealAt: null,
            timerEndsAt: null,
          },
        },
      )
    } else if (docData.room.status === 'paused') {
      const duration = docData.room.isAccelerated
        ? ACCELERATED_TIMER_DURATION_MS
        : TIMER_DURATION_MS
      const timerEndsAt = getServerNow() + duration
      await patchRoomPath(
        docData.room.roomCode,
        {
          'room/status': 'live',
          'room/playerRevealAt': null,
          'room/timerEndsAt': timerEndsAt,
        },
        {
          ...docData,
          room: {
            ...docData.room,
            status: 'live',
            playerRevealAt: null,
            timerEndsAt,
          },
        },
      )
    }
  }, [getServerNow, patchRoomPath])

  const toggleAcceleratedRound = useCallback(async () => {
    const docData = roomDocRef.current
    if (!docData || docData.room.hostId !== currentTeamId) {
      return
    }
    const nextAccelerated = !docData.room.isAccelerated
    const serverNow = getServerNow()
    let nextTimerEndsAt = docData.room.timerEndsAt
    const effectiveStart = Math.max(serverNow, docData.room.playerRevealAt ?? 0)
    if (docData.room.status === 'live') {
      if (nextAccelerated) {
        const suddenDeathEnd = effectiveStart + ACCELERATED_TIMER_DURATION_MS
        nextTimerEndsAt =
          nextTimerEndsAt !== null
            ? Math.min(nextTimerEndsAt, suddenDeathEnd)
            : suddenDeathEnd
      } else {
        nextTimerEndsAt = effectiveStart + TIMER_DURATION_MS
      }
    }

    await patchRoomPath(
      docData.room.roomCode,
      {
        'room/isAccelerated': nextAccelerated,
        'room/timerEndsAt': nextTimerEndsAt,
      },
      {
        ...docData,
        room: {
          ...docData.room,
          isAccelerated: nextAccelerated,
          timerEndsAt: nextTimerEndsAt,
        },
      },
    )
  }, [currentTeamId, getServerNow, patchRoomPath])

  const placeBid = useCallback(
    async (actingTeamId?: string) => {
      const docData = roomDocRef.current
      const bidderId = actingTeamId ?? currentTeamId
      if (!docData || !bidderId) {
        return
      }
      if (!actingTeamId && biddingRef.current) {
        return
      }

      const code = docData.room.roomCode
      if (!actingTeamId) {
        biddingRef.current = true
        setIsBidding(true)
      }

      try {
        if (isFirebaseConfigured && db) {
          const teamSnap = await get(ref(db, `rooms/${code}/teams/${bidderId}`))
          const freshTeamRaw = teamSnap.exists()
            ? (teamSnap.val() as Team)
            : docData.teams[bidderId]
          if (!freshTeamRaw) {
            if (!actingTeamId) {
              setError('Team record not found in room')
            }
            return
          }
          const latestTeam: Team = {
            ...freshTeamRaw,
            squadPlayerIds: normalizeArray<string>(freshTeamRaw.squadPlayerIds),
            playingXI: normalizeArray<string>(freshTeamRaw.playingXI),
            wishlistIds: normalizeArray<string>(freshTeamRaw.wishlistIds),
            lastBidTimestamp: freshTeamRaw.lastBidTimestamp ?? 0,
          }

          let committed = false
          let rejectionReason: string | null = null
          let lastTxSnapVal: RoomState | null = null

          for (let attempt = 0; attempt < 3; attempt++) {
            rejectionReason = null
            const bidNow = getServerNow()
            const roomNodeRef = ref(db, `rooms/${code}/room`)
            const txResult = await runTransaction(roomNodeRef, (rawRoom) => {
              if (!rawRoom) {
                return rawRoom
              }
              const latestRoom = rawRoom as RoomState
              const latestPlayers = roomDocRef.current?.players ?? docData.players
              const latestPlayer = latestRoom.currentPlayerId
                ? latestPlayers[latestRoom.currentPlayerId]
                : null

              if (!latestPlayer) {
                rejectionReason = 'No active player on stage'
                return undefined
              }

              const normalizedRoom: RoomState = {
                ...latestRoom,
                isAccelerated: Boolean(latestRoom.isAccelerated),
                acceleratedTriedIds: normalizeArray<string>(latestRoom.acceleratedTriedIds),
                currentPlayerId: latestRoom.currentPlayerId ?? null,
                highestBidderId: latestRoom.highestBidderId ?? null,
                currentPlayerBids: latestRoom.currentPlayerBids ?? {},
                playerRevealAt: latestRoom.playerRevealAt ?? null,
                timerEndsAt: latestRoom.timerEndsAt ?? null,
                tradeWindowEndsAt: latestRoom.tradeWindowEndsAt ?? null,
                activeTradeOffers: latestRoom.activeTradeOffers ?? {},
                soldLog: normalizeArray<SoldLogEntry>(latestRoom.soldLog),
              }

              const nextBid = getNextBidAmount(
                normalizedRoom.currentBid,
                latestPlayer.basePrice,
                normalizedRoom.highestBidderId !== null,
              )

              const check = canPlaceBid(
                latestTeam,
                latestPlayer,
                normalizedRoom.currentBid,
                nextBid,
                normalizedRoom,
                bidNow,
                latestPlayers,
              )

              if (!check.allowed) {
                rejectionReason = check.reason ?? 'Bid rejected'
                return undefined
              }

              const duration = normalizedRoom.isAccelerated
                ? ACCELERATED_TIMER_DURATION_MS
                : TIMER_DURATION_MS

              return stripUndefined({
                ...normalizedRoom,
                currentBid: nextBid,
                highestBidderId: bidderId,
                currentPlayerBids: {
                  ...(normalizedRoom.currentPlayerBids ?? {}),
                  [bidderId]: nextBid,
                },
                timerEndsAt: bidNow + duration,
              })
            })

            if (txResult.committed) {
              committed = true
              if (txResult.snapshot.exists()) {
                lastTxSnapVal = txResult.snapshot.val() as RoomState
              }
              break
            }

            if (rejectionReason) {
              break
            }
          }

          if (!committed) {
            if (!actingTeamId) {
              setError(rejectionReason ?? 'Bid conflict — tap again')
            }
            return
          }

          const finalBidTime = getServerNow()
          void update(ref(db, `rooms/${code}/teams/${bidderId}`), {
            lastBidTimestamp: finalBidTime,
          }).catch(() => {})

          if (lastTxSnapVal) {
            const base = roomDocRef.current ?? docData
            const updatedDoc = normalizeRoomDoc({
              ...base,
              teams: {
                ...base.teams,
                [bidderId]: {
                  ...latestTeam,
                  lastBidTimestamp: finalBidTime,
                },
              },
              room: lastTxSnapVal,
            })
            setRoomDoc(updatedDoc)
            roomDocRef.current = updatedDoc
          }

          if (!actingTeamId) {
            setError(null)
          }
          return
        }

        const serverTimestamp = getServerNow()
        const team = docData.teams[bidderId]
        const player = docData.room.currentPlayerId
          ? docData.players[docData.room.currentPlayerId]
          : null
        if (!team || !player) {
          return
        }

        const nextBid = getNextBidAmount(
          docData.room.currentBid,
          player.basePrice,
          docData.room.highestBidderId !== null,
        )

        const check = canPlaceBid(
          team,
          player,
          docData.room.currentBid,
          nextBid,
          docData.room,
          serverTimestamp,
          docData.players,
        )

        if (!check.allowed) {
          if (!actingTeamId) {
            setError(check.reason ?? 'Bid rejected')
          }
          return
        }

        const duration = docData.room.isAccelerated
          ? ACCELERATED_TIMER_DURATION_MS
          : TIMER_DURATION_MS

        setError(null)
        await persistRoomDoc({
          ...docData,
          teams: {
            ...docData.teams,
            [bidderId]: {
              ...team,
              lastBidTimestamp: serverTimestamp,
            },
          },
          room: {
            ...docData.room,
            currentBid: nextBid,
            highestBidderId: bidderId,
            currentPlayerBids: {
              ...(docData.room.currentPlayerBids ?? {}),
              [bidderId]: nextBid,
            },
            timerEndsAt: serverTimestamp + duration,
          },
        })
      } catch (err) {
        if (!actingTeamId) {
          setError(err instanceof Error ? err.message : 'Failed to place bid')
        }
      } finally {
        if (!actingTeamId) {
          biddingRef.current = false
          setIsBidding(false)
        }
      }
    },
    [currentTeamId, getServerNow, persistRoomDoc],
  )

  const finalizeCurrentPlayer = useCallback(async () => {
    const docData = roomDocRef.current
    if (!docData || !docData.room.currentPlayerId) {
      return
    }
    const targetPlayerId = docData.room.currentPlayerId
    if (resolvingPlayerRef.current === targetPlayerId) {
      return
    }
    const currentPlayer = docData.players[targetPlayerId]
    if (!currentPlayer) {
      return
    }

    resolvingPlayerRef.current = targetPlayerId

    try {
      const serverTimestamp = getServerNow()
      const nextPlayers = { ...docData.players }
      let nextTeams = { ...docData.teams }
      const nextLog: SoldLogEntry[] = [...docData.room.soldLog]
      const nextTriedIds = [...docData.room.acceleratedTriedIds]
      const winnerId = docData.room.highestBidderId
      const playerBidsSnapshot = { ...(docData.room.currentPlayerBids ?? {}) }
      const atomicUpdates: Record<string, unknown> = {}

      if (winnerId && nextTeams[winnerId]) {
        const winner = nextTeams[winnerId]
        const updatedPurse = Math.max(0, winner.purseRemaining - docData.room.currentBid)
        const updatedSquad = [...winner.squadPlayerIds, currentPlayer.id]
        nextPlayers[currentPlayer.id] = {
          ...currentPlayer,
          status: 'sold',
          soldTo: winnerId,
          soldPrice: docData.room.currentBid,
        }
        nextTeams[winnerId] = {
          ...winner,
          purseRemaining: updatedPurse,
          squadPlayerIds: updatedSquad,
        }
        nextLog.unshift({
          playerId: currentPlayer.id,
          playerName: currentPlayer.name,
          teamId: winnerId,
          teamName: winner.teamName,
          price: docData.room.currentBid,
          status: 'sold',
          timestamp: serverTimestamp,
          bidsByTeam: playerBidsSnapshot,
        })
        atomicUpdates[`players/${currentPlayer.id}/status`] = 'sold'
        atomicUpdates[`players/${currentPlayer.id}/soldTo`] = winnerId
        atomicUpdates[`players/${currentPlayer.id}/soldPrice`] = docData.room.currentBid
        atomicUpdates[`teams/${winnerId}/purseRemaining`] = updatedPurse
        atomicUpdates[`teams/${winnerId}/squadPlayerIds`] = updatedSquad
      } else {
        nextPlayers[currentPlayer.id] = {
          ...currentPlayer,
          status: 'unsold',
          soldTo: null,
          soldPrice: null,
        }
        if (docData.room.isAccelerated && !nextTriedIds.includes(currentPlayer.id)) {
          nextTriedIds.push(currentPlayer.id)
        }
        nextLog.unshift({
          playerId: currentPlayer.id,
          playerName: currentPlayer.name,
          teamId: null,
          teamName: null,
          price: 0,
          status: 'unsold',
          timestamp: serverTimestamp,
          bidsByTeam: playerBidsSnapshot,
        })
        atomicUpdates[`players/${currentPlayer.id}/status`] = 'unsold'
        atomicUpdates[`players/${currentPlayer.id}/soldTo`] = null
        atomicUpdates[`players/${currentPlayer.id}/soldPrice`] = null
      }

      nextTeams = applyTeamEliminationFlags(nextTeams)
      for (const [tid, t] of Object.entries(nextTeams)) {
        if (t.isEliminated !== docData.teams[tid]?.isEliminated) {
          atomicUpdates[`teams/${tid}/isEliminated`] = t.isEliminated
        }
      }

      const allReadyForTrade = areAllActiveTeamsReadyForTrade(nextTeams)
      const anyTeamStillBidding = Object.values(nextTeams).some(
        (t) =>
          !t.isEliminated &&
          !t.readyForTrade &&
          t.squadPlayerIds.length < MAX_SQUAD_SIZE,
      )

      const nextPlayerId =
        !allReadyForTrade && anyTeamStillBidding
          ? findNextPlayerForRound(
              docData.playerOrder,
              nextPlayers,
              docData.room.isAccelerated,
              nextTriedIds,
              targetPlayerId,
            )
          : null

      atomicUpdates['room/acceleratedTriedIds'] = nextTriedIds
      atomicUpdates['room/soldLog'] = nextLog

      if (nextPlayerId) {
        const upcoming = nextPlayers[nextPlayerId]
        nextPlayers[nextPlayerId] = { ...upcoming, status: 'live' }
        const duration = docData.room.isAccelerated
          ? ACCELERATED_TIMER_DURATION_MS
          : TIMER_DURATION_MS
        const playerRevealAt = serverTimestamp + REVEAL_GATE_MS
        const timerEndsAt = playerRevealAt + duration

        atomicUpdates[`players/${nextPlayerId}/status`] = 'live'
        atomicUpdates['room/currentPlayerId'] = nextPlayerId
        atomicUpdates['room/currentBid'] = upcoming.basePrice
        atomicUpdates['room/highestBidderId'] = null
        atomicUpdates['room/currentPlayerBids'] = {}
        atomicUpdates['room/playerRevealAt'] = playerRevealAt
        atomicUpdates['room/timerEndsAt'] = timerEndsAt

        await patchRoomPath(docData.room.roomCode, atomicUpdates, {
          ...docData,
          players: nextPlayers,
          teams: nextTeams,
          room: {
            ...docData.room,
            acceleratedTriedIds: nextTriedIds,
            currentPlayerId: nextPlayerId,
            currentBid: upcoming.basePrice,
            highestBidderId: null,
            currentPlayerBids: {},
            playerRevealAt,
            timerEndsAt,
            soldLog: nextLog,
          },
        })
      } else {
        const tradeWindowEndsAt = serverTimestamp + TRADE_WINDOW_MS
        atomicUpdates['room/status'] = 'trade_window'
        atomicUpdates['room/currentPlayerId'] = null
        atomicUpdates['room/currentBid'] = 0
        atomicUpdates['room/highestBidderId'] = null
        atomicUpdates['room/currentPlayerBids'] = {}
        atomicUpdates['room/playerRevealAt'] = null
        atomicUpdates['room/timerEndsAt'] = null
        atomicUpdates['room/tradeWindowEndsAt'] = tradeWindowEndsAt

        await patchRoomPath(docData.room.roomCode, atomicUpdates, {
          ...docData,
          players: nextPlayers,
          teams: nextTeams,
          room: {
            ...docData.room,
            status: 'trade_window',
            acceleratedTriedIds: nextTriedIds,
            currentPlayerId: null,
            currentBid: 0,
            highestBidderId: null,
            currentPlayerBids: {},
            playerRevealAt: null,
            timerEndsAt: null,
            tradeWindowEndsAt,
            soldLog: nextLog,
          },
        })
      }
    } finally {
      if (resolvingPlayerRef.current === targetPlayerId) {
        resolvingPlayerRef.current = null
      }
    }
  }, [getServerNow, patchRoomPath])

  const markReadyForTrade = useCallback(
    async (targetTeamId?: string) => {
      const docData = roomDocRef.current
      const actingId = targetTeamId ?? currentTeamId
      if (!docData || !actingId) {
        return
      }
      const team = docData.teams[actingId]
      if (!team || team.isEliminated || team.readyForTrade) {
        return
      }
      if (team.squadPlayerIds.length < MIN_SQUAD_SIZE) {
        if (!targetTeamId) {
          setError(`Draft at least ${MIN_SQUAD_SIZE} players before locking for Trade Window`)
        }
        return
      }

      const serverTimestamp = getServerNow()

      const applyMark = (latest: RoomDocument): RoomDocument | null => {
        const latestTeam = latest.teams[actingId]
        if (
          !latestTeam ||
          latestTeam.isEliminated ||
          latestTeam.readyForTrade ||
          latestTeam.squadPlayerIds.length < MIN_SQUAD_SIZE
        ) {
          return null
        }

        const nextTeams: Record<string, Team> = {
          ...latest.teams,
          [actingId]: {
            ...latestTeam,
            readyForTrade: true,
          },
        }

        const everyoneReady = areAllActiveTeamsReadyForTrade(nextTeams)
        if (!everyoneReady) {
          return {
            ...latest,
            teams: nextTeams,
          }
        }

        const nextPlayers = { ...latest.players }
        if (latest.room.currentPlayerId && nextPlayers[latest.room.currentPlayerId]) {
          const curr = nextPlayers[latest.room.currentPlayerId]
          if (curr.status === 'live') {
            nextPlayers[curr.id] = { ...curr, status: 'upcoming' }
          }
        }

        return {
          ...latest,
          players: nextPlayers,
          teams: nextTeams,
          room: {
            ...latest.room,
            status: 'trade_window',
            currentPlayerId: null,
            currentBid: 0,
            highestBidderId: null,
            playerRevealAt: null,
            timerEndsAt: null,
            tradeWindowEndsAt: serverTimestamp + TRADE_WINDOW_MS,
          },
        }
      }

      setError(null)
      if (isFirebaseConfigured && db) {
        const txResult = await runTransaction(
          ref(db, `rooms/${docData.room.roomCode}`),
          (rawData) => {
            if (!rawData) {
              return rawData
            }
            const next = applyMark(normalizeRoomDoc(rawData as RoomDocument))
            return next ? stripUndefined(next) : undefined
          },
        )
        if (txResult.committed && txResult.snapshot.exists()) {
          const updated = normalizeRoomDoc(txResult.snapshot.val() as RoomDocument)
          setRoomDoc(updated)
          roomDocRef.current = updated
        }
        return
      }

      const next = applyMark(docData)
      if (next) {
        await persistRoomDoc(next)
      }
    },
    [currentTeamId, getServerNow, persistRoomDoc],
  )

  const autoSimulateRemainingAuction = useCallback(async () => {
    const docData = roomDocRef.current
    if (!docData) {
      return
    }
    const serverTimestamp = getServerNow()
    const nextPlayers = { ...docData.players }
    let nextTeams = { ...docData.teams }
    const nextLog: SoldLogEntry[] = [...docData.room.soldLog]

    if (docData.room.currentPlayerId && nextPlayers[docData.room.currentPlayerId]) {
      const active = nextPlayers[docData.room.currentPlayerId]
      if (active.status === 'live') {
        nextPlayers[active.id] = { ...active, status: 'upcoming' }
      }
    }

    const remainingIds = docData.playerOrder.filter(
      (id) => nextPlayers[id]?.status === 'upcoming' || nextPlayers[id]?.status === 'unsold',
    )

    for (const pid of remainingIds) {
      const player = nextPlayers[pid]
      const eligibleTeams = Object.values(nextTeams).filter((t) => {
        if (
          t.isEliminated ||
          t.readyForTrade ||
          t.squadPlayerIds.length >= MAX_SQUAD_SIZE
        ) {
          return false
        }
        if (
          player.isOverseas &&
          getOverseasCount(t.squadPlayerIds, nextPlayers) >= MAX_OVERSEAS_PLAYERS
        ) {
          return false
        }
        const needCount = Math.max(0, MIN_SQUAD_SIZE - t.squadPlayerIds.length - 1)
        const minReserve = needCount * 30
        const maxCap = player.isOverseas ? MAX_OVERSEAS_BID : MAX_INDIAN_BID
        return (
          t.purseRemaining - player.basePrice >= minReserve &&
          player.basePrice <= maxCap
        )
      })

      if (eligibleTeams.length === 0) {
        nextPlayers[pid] = { ...player, status: 'unsold' }
        continue
      }

      eligibleTeams.sort((a, b) => {
        const aNeed = MIN_SQUAD_SIZE - a.squadPlayerIds.length
        const bNeed = MIN_SQUAD_SIZE - b.squadPlayerIds.length
        if (aNeed !== bNeed) {
          return bNeed - aNeed
        }
        return b.purseRemaining - a.purseRemaining
      })

      const buyer = eligibleTeams[0]
      const needCount = Math.max(0, MIN_SQUAD_SIZE - buyer.squadPlayerIds.length - 1)
      const spendable = Math.max(
        player.basePrice,
        buyer.purseRemaining - needCount * 30,
      )
      const cap = player.isOverseas ? MAX_OVERSEAS_BID : MAX_INDIAN_BID
      const mult = 1 + Math.floor(getSecureRandomFloat() * 4)
      const rawEst = Math.round((player.basePrice * mult) / 25) * 25
      const finalPrice = Math.max(player.basePrice, Math.min(cap, spendable, rawEst))

      nextPlayers[pid] = {
        ...player,
        status: 'sold',
        soldTo: buyer.id,
        soldPrice: finalPrice,
      }
      nextTeams[buyer.id] = {
        ...buyer,
        purseRemaining: buyer.purseRemaining - finalPrice,
        squadPlayerIds: [...buyer.squadPlayerIds, pid],
      }
      nextLog.unshift({
        playerId: pid,
        playerName: player.name,
        teamId: buyer.id,
        teamName: buyer.teamName,
        price: finalPrice,
        status: 'sold',
        timestamp: serverTimestamp,
      })

      const allMinimumMet = Object.values(nextTeams).every(
        (t) => t.isEliminated || t.squadPlayerIds.length >= MIN_SQUAD_SIZE,
      )
      if (allMinimumMet) {
        break
      }
    }

    nextTeams = applyTeamEliminationFlags(nextTeams)

    for (const [tid, team] of Object.entries(nextTeams)) {
      if (team.squadPlayerIds.length < MIN_SQUAD_SIZE && team.purseRemaining < 30) {
        nextTeams[tid] = { ...team, isEliminated: true }
      } else if (!team.isEliminated && team.squadPlayerIds.length >= MIN_SQUAD_SIZE) {
        nextTeams[tid] = { ...team, readyForTrade: true }
      }
    }

    await persistRoomDoc({
      ...docData,
      players: nextPlayers,
      teams: nextTeams,
      room: {
        ...docData.room,
        status: 'trade_window',
        currentPlayerId: null,
        currentBid: 0,
        highestBidderId: null,
        playerRevealAt: null,
        timerEndsAt: null,
        tradeWindowEndsAt: serverTimestamp + TRADE_WINDOW_MS,
        soldLog: nextLog,
      },
    })
  }, [getServerNow, persistRoomDoc])

  const sendChatMessage = useCallback(
    async (rawText: string) => {
      const docData = roomDocRef.current
      const text = rawText.trim().slice(0, 180)
      if (!docData || !currentTeamId || !text) {
        return
      }
      const team = docData.teams[currentTeamId]
      if (!team && currentTeamId !== 'spectator') {
        return
      }
      const meta = team?.iplTeamId ? IPL_TEAMS_BY_ID[team.iplTeamId as IPLTeamId] : null
      const msg: ChatMessage = {
        id: generateId('msg'),
        senderName: team ? team.ownerName : 'Spectator',
        teamShortName: meta ? meta.shortName : team ? team.teamName.slice(0, 6) : 'SPEC',
        teamColor: meta ? meta.primaryColor : '#38bdf8',
        text,
        createdAt: getServerNow(),
      }
      const code = docData.room.roomCode

      if (isFirebaseConfigured && db) {
        await set(ref(db, `rooms/${code}/messages/${msg.id}`), msg)
        return
      }

      const nextList = [...readLocalChat(code), msg].slice(-MAX_CHAT_MESSAGES)
      writeLocalChat(code, nextList)
      setMessages(nextList)
      channelRef.current?.postMessage({
        type: 'CHAT',
        roomCode: code,
        payload: nextList,
      })
    },
    [currentTeamId, getServerNow],
  )

  const sendReaction = useCallback(
    async (emoji: ReactionEmoji) => {
      const docData = roomDocRef.current
      if (!docData || !currentTeamId) {
        return
      }
      const team = docData.teams[currentTeamId]
      if (!team && currentTeamId !== 'spectator') {
        return
      }
      const reactionId = generateId('rx')
      const reaction: ReactionEvent = {
        id: reactionId,
        emoji,
        teamName: team ? team.teamName : 'Spectator',
        createdAt: getServerNow(),
      }
      const nextReactions: Record<string, ReactionEvent> = {
        ...(docData.reactions ?? {}),
        [reactionId]: reaction,
      }

      if (isFirebaseConfigured && db) {
        setRoomDoc({
          ...docData,
          reactions: nextReactions,
        })
        await set(
          ref(db, `rooms/${docData.room.roomCode}/reactions/${reactionId}`),
          reaction,
        )
      } else {
        await patchRoomPath(
          docData.room.roomCode,
          { [`reactions/${reactionId}`]: reaction },
          {
            ...docData,
            reactions: nextReactions,
          },
        )
      }
    },
    [currentTeamId, getServerNow, patchRoomPath],
  )

  const toggleWishlist = useCallback(
    async (playerId: string) => {
      const docData = roomDocRef.current
      if (!docData || !currentTeamId) {
        return
      }
      const team = docData.teams[currentTeamId]
      if (!team) {
        return
      }
      const exists = team.wishlistIds.includes(playerId)
      const nextWishlist = exists
        ? team.wishlistIds.filter((id) => id !== playerId)
        : [...team.wishlistIds, playerId]

      await patchRoomPath(
        docData.room.roomCode,
        { [`teams/${currentTeamId}/wishlistIds`]: nextWishlist },
        {
          ...docData,
          teams: {
            ...docData.teams,
            [currentTeamId]: {
              ...team,
              wishlistIds: nextWishlist,
            },
          },
        },
      )
    },
    [currentTeamId, patchRoomPath],
  )

  const proposeTrade = useCallback(
    async (
      toTeamId: string,
      offeredPlayerId: string,
      requestedPlayerId: string,
      cashAdjustmentLakhs: number,
    ) => {
      const docData = roomDocRef.current
      if (!docData || !currentTeamId) {
        return
      }
      const fromTeam = docData.teams[currentTeamId]
      const toTeam = docData.teams[toTeamId]
      if (!fromTeam || !toTeam) {
        return
      }
      const offeredPlayer = docData.players[offeredPlayerId]
      const requestedPlayer = docData.players[requestedPlayerId]
      if (
        !fromTeam.squadPlayerIds.includes(offeredPlayerId) ||
        !toTeam.squadPlayerIds.includes(requestedPlayerId) ||
        !offeredPlayer ||
        !requestedPlayer
      ) {
        setError('Selected players must belong to the respective squads')
        return
      }
      if (!canProposeTrade(fromTeam, toTeam, offeredPlayer, requestedPlayer, docData.players)) {
        setError('Trade violates trade limit, elimination rule, or 8 Overseas cap')
        return
      }
      if (cashAdjustmentLakhs > 0 && fromTeam.purseRemaining < cashAdjustmentLakhs) {
        setError('Insufficient purse for offered cash adjustment')
        return
      }
      if (cashAdjustmentLakhs < 0 && toTeam.purseRemaining < Math.abs(cashAdjustmentLakhs)) {
        setError('Target team has insufficient purse for requested cash')
        return
      }

      const offerId = generateId('trade')
      const offer: TradeOffer = {
        id: offerId,
        fromTeamId: currentTeamId,
        toTeamId,
        offeredPlayerId,
        requestedPlayerId,
        cashAdjustmentLakhs,
        status: 'pending',
        createdAt: getServerNow(),
      }

      let nextDoc: RoomDocument = {
        ...docData,
        room: {
          ...docData.room,
          activeTradeOffers: {
            ...docData.room.activeTradeOffers,
            [offerId]: offer,
          },
        },
      }

      if (toTeam.id.startsWith('bot-')) {
        const offeredVal = offeredPlayer.soldPrice ?? offeredPlayer.basePrice
        const requestedVal = requestedPlayer.soldPrice ?? requestedPlayer.basePrice
        const fairValue = offeredVal - requestedVal + cashAdjustmentLakhs >= -50
        if (fairValue) {
          const updatedFromSquad = fromTeam.squadPlayerIds
            .filter((id) => id !== offeredPlayerId)
            .concat(requestedPlayerId)
          const updatedToSquad = toTeam.squadPlayerIds
            .filter((id) => id !== requestedPlayerId)
            .concat(offeredPlayerId)
          nextDoc = {
            ...nextDoc,
            teams: {
              ...nextDoc.teams,
              [fromTeam.id]: {
                ...fromTeam,
                squadPlayerIds: updatedFromSquad,
                playingXI: fromTeam.playingXI.filter((id) => id !== offeredPlayerId),
                captainId: fromTeam.captainId === offeredPlayerId ? null : fromTeam.captainId,
                viceCaptainId:
                  fromTeam.viceCaptainId === offeredPlayerId ? null : fromTeam.viceCaptainId,
                purseRemaining: fromTeam.purseRemaining - cashAdjustmentLakhs,
                tradesUsed: fromTeam.tradesUsed + 1,
              },
              [toTeam.id]: {
                ...toTeam,
                squadPlayerIds: updatedToSquad,
                playingXI: toTeam.playingXI.filter((id) => id !== requestedPlayerId),
                captainId: toTeam.captainId === requestedPlayerId ? null : toTeam.captainId,
                viceCaptainId:
                  toTeam.viceCaptainId === requestedPlayerId ? null : toTeam.viceCaptainId,
                purseRemaining: toTeam.purseRemaining + cashAdjustmentLakhs,
                tradesUsed: toTeam.tradesUsed + 1,
              },
            },
            players: {
              ...nextDoc.players,
              [offeredPlayerId]: { ...offeredPlayer, soldTo: toTeam.id },
              [requestedPlayerId]: { ...requestedPlayer, soldTo: fromTeam.id },
            },
            room: {
              ...nextDoc.room,
              activeTradeOffers: {
                ...nextDoc.room.activeTradeOffers,
                [offerId]: { ...offer, status: 'accepted' },
              },
            },
          }
        } else {
          nextDoc = {
            ...nextDoc,
            room: {
              ...nextDoc.room,
              activeTradeOffers: {
                ...nextDoc.room.activeTradeOffers,
                [offerId]: { ...offer, status: 'rejected' },
              },
            },
          }
        }
        setError(null)
        await persistRoomDoc(nextDoc)
        return
      }

      setError(null)
      await patchRoomPath(
        docData.room.roomCode,
        { [`room/activeTradeOffers/${offerId}`]: offer },
        nextDoc,
      )
    },
    [currentTeamId, getServerNow, patchRoomPath, persistRoomDoc],
  )

  const respondToTrade = useCallback(
    async (offerId: string, decision: 'accepted' | 'rejected') => {
      const docData = roomDocRef.current
      if (!docData) {
        return
      }
      const offer = docData.room.activeTradeOffers[offerId]
      if (!offer || offer.status !== 'pending') {
        return
      }

      if (decision === 'rejected') {
        await patchRoomPath(
          docData.room.roomCode,
          { [`room/activeTradeOffers/${offerId}/status`]: 'rejected' },
          {
            ...docData,
            room: {
              ...docData.room,
              activeTradeOffers: {
                ...docData.room.activeTradeOffers,
                [offerId]: { ...offer, status: 'rejected' },
              },
            },
          },
        )
        return
      }

      const fromTeam = docData.teams[offer.fromTeamId]
      const toTeam = docData.teams[offer.toTeamId]
      const offeredPlayer = docData.players[offer.offeredPlayerId]
      const requestedPlayer = docData.players[offer.requestedPlayerId]

      if (
        !fromTeam ||
        !toTeam ||
        !offeredPlayer ||
        !requestedPlayer ||
        !canProposeTrade(fromTeam, toTeam, offeredPlayer, requestedPlayer, docData.players)
      ) {
        setError('Trade is no longer valid (trade cap or 8 Overseas limit)')
        return
      }

      if (
        !fromTeam.squadPlayerIds.includes(offer.offeredPlayerId) ||
        !toTeam.squadPlayerIds.includes(offer.requestedPlayerId)
      ) {
        setError('Players are no longer in the required squads')
        return
      }

      if (
        (offer.cashAdjustmentLakhs > 0 &&
          fromTeam.purseRemaining < offer.cashAdjustmentLakhs) ||
        (offer.cashAdjustmentLakhs < 0 &&
          toTeam.purseRemaining < Math.abs(offer.cashAdjustmentLakhs))
      ) {
        setError('Insufficient purse to settle trade cash adjustment')
        return
      }

      const nextFromTeam: Team = {
        ...fromTeam,
        squadPlayerIds: fromTeam.squadPlayerIds
          .filter((id) => id !== offer.offeredPlayerId)
          .concat(offer.requestedPlayerId),
        playingXI: fromTeam.playingXI.filter((id) => id !== offer.offeredPlayerId),
        captainId: fromTeam.captainId === offer.offeredPlayerId ? null : fromTeam.captainId,
        viceCaptainId:
          fromTeam.viceCaptainId === offer.offeredPlayerId ? null : fromTeam.viceCaptainId,
        purseRemaining: fromTeam.purseRemaining - offer.cashAdjustmentLakhs,
        tradesUsed: fromTeam.tradesUsed + 1,
      }
      const nextToTeam: Team = {
        ...toTeam,
        squadPlayerIds: toTeam.squadPlayerIds
          .filter((id) => id !== offer.requestedPlayerId)
          .concat(offer.offeredPlayerId),
        playingXI: toTeam.playingXI.filter((id) => id !== offer.requestedPlayerId),
        captainId: toTeam.captainId === offer.requestedPlayerId ? null : toTeam.captainId,
        viceCaptainId:
          toTeam.viceCaptainId === offer.requestedPlayerId ? null : toTeam.viceCaptainId,
        purseRemaining: toTeam.purseRemaining + offer.cashAdjustmentLakhs,
        tradesUsed: toTeam.tradesUsed + 1,
      }

      const updatedTeams = applyTeamEliminationFlags({
        ...docData.teams,
        [fromTeam.id]: nextFromTeam,
        [toTeam.id]: nextToTeam,
      })

      await patchRoomPath(
        docData.room.roomCode,
        {
          [`teams/${fromTeam.id}`]: updatedTeams[fromTeam.id],
          [`teams/${toTeam.id}`]: updatedTeams[toTeam.id],
          [`players/${offer.offeredPlayerId}/soldTo`]: toTeam.id,
          [`players/${offer.requestedPlayerId}/soldTo`]: fromTeam.id,
          [`room/activeTradeOffers/${offerId}/status`]: 'accepted',
        },
        {
          ...docData,
          teams: updatedTeams,
          players: {
            ...docData.players,
            [offer.offeredPlayerId]: { ...offeredPlayer, soldTo: toTeam.id },
            [offer.requestedPlayerId]: { ...requestedPlayer, soldTo: fromTeam.id },
          },
          room: {
            ...docData.room,
            activeTradeOffers: {
              ...docData.room.activeTradeOffers,
              [offerId]: { ...offer, status: 'accepted' },
            },
          },
        },
      )
    },
    [patchRoomPath],
  )

  const proceedToPlayingXI = useCallback(async () => {
    const docData = roomDocRef.current
    if (!docData) {
      return
    }
    const updatedTeams: Record<string, Team> = {}
    for (const [tid, team] of Object.entries(docData.teams)) {
      if (tid.startsWith('bot-') && !team.isEliminated) {
        const autoXI = selectBestPlayingXI(team.squadPlayerIds, docData.players)
        const leadership = pickLeadershipFromXI(autoXI, docData.players)
        updatedTeams[tid] = {
          ...team,
          playingXI: autoXI,
          customXiOrder: false,
          captainId: leadership.captainId,
          viceCaptainId: leadership.viceCaptainId,
          readyForEval: true,
        }
      } else {
        updatedTeams[tid] = team
      }
    }

    await patchRoomPath(
      docData.room.roomCode,
      {
        teams: updatedTeams,
        'room/status': 'playing_xi_selection',
        'room/tradeWindowEndsAt': null,
      },
      {
        ...docData,
        teams: updatedTeams,
        room: {
          ...docData.room,
          status: 'playing_xi_selection',
          tradeWindowEndsAt: null,
        },
      },
    )
  }, [patchRoomPath])

  const toggleDoneTrading = useCallback(async () => {
    const docData = roomDocRef.current
    if (!docData || !currentTeamId) {
      return
    }
    const team = docData.teams[currentTeamId]
    if (!team) {
      return
    }
    const nextDone = !team.doneTrading
    const updatedTeams = {
      ...docData.teams,
      [currentTeamId]: {
        ...team,
        doneTrading: nextDone,
      },
    }
    const humanTeams = Object.values(updatedTeams).filter(
      (t) => !t.id.startsWith('bot-') && !t.isEliminated,
    )
    const allHumansReady =
      humanTeams.length > 0 && humanTeams.every((t) => t.doneTrading)

    if (allHumansReady) {
      const finalizedTeams: Record<string, Team> = {}
      for (const [tid, t] of Object.entries(updatedTeams)) {
        if (tid.startsWith('bot-') && !t.isEliminated) {
          const autoXI = selectBestPlayingXI(t.squadPlayerIds, docData.players)
          const leadership = pickLeadershipFromXI(autoXI, docData.players)
          finalizedTeams[tid] = {
            ...t,
            playingXI: autoXI,
            customXiOrder: false,
            captainId: leadership.captainId,
            viceCaptainId: leadership.viceCaptainId,
            readyForEval: true,
          }
        } else {
          finalizedTeams[tid] = t
        }
      }
      await patchRoomPath(
        docData.room.roomCode,
        {
          teams: finalizedTeams,
          'room/status': 'playing_xi_selection',
          'room/tradeWindowEndsAt': null,
        },
        {
          ...docData,
          teams: finalizedTeams,
          room: {
            ...docData.room,
            status: 'playing_xi_selection',
            tradeWindowEndsAt: null,
          },
        },
      )
      return
    }

    await patchRoomPath(
      docData.room.roomCode,
      { [`teams/${currentTeamId}/doneTrading`]: nextDone },
      {
        ...docData,
        teams: updatedTeams,
      },
    )
  }, [currentTeamId, patchRoomPath])

  const togglePlayingXIPlayer = useCallback(
    async (playerId: string) => {
      const docData = roomDocRef.current
      if (!docData || !currentTeamId) {
        return
      }
      const team = docData.teams[currentTeamId]
      const player = docData.players[playerId]
      if (!team || !player || !team.squadPlayerIds.includes(playerId)) {
        return
      }

      const inXI = team.playingXI.includes(playerId)
      let nextXI: string[]
      let nextCaptain = team.captainId
      let nextViceCaptain = team.viceCaptainId

      if (inXI) {
        nextXI = team.playingXI.filter((id) => id !== playerId)
        if (nextCaptain === playerId) {
          nextCaptain = null
        }
        if (nextViceCaptain === playerId) {
          nextViceCaptain = null
        }
      } else {
        if (team.playingXI.length >= 11) {
          setError('Playing XI already has 11 players')
          return
        }
        const overseasCount = team.playingXI.filter(
          (id) => docData.players[id]?.isOverseas,
        ).length
        if (player.isOverseas && overseasCount >= 4) {
          setError('Maximum 4 Overseas players allowed in Playing XI')
          return
        }
        nextXI = [...team.playingXI, playerId]
      }

      const sortedXI = sortPlayingXIByPosition(nextXI, docData.players)

      setError(null)
      await patchRoomPath(
        docData.room.roomCode,
        {
          [`teams/${currentTeamId}/playingXI`]: sortedXI,
          [`teams/${currentTeamId}/customXiOrder`]: false,
          [`teams/${currentTeamId}/captainId`]: nextCaptain,
          [`teams/${currentTeamId}/viceCaptainId`]: nextViceCaptain,
          [`teams/${currentTeamId}/readyForEval`]: false,
        },
        {
          ...docData,
          teams: {
            ...docData.teams,
            [currentTeamId]: {
              ...team,
              playingXI: sortedXI,
              customXiOrder: false,
              captainId: nextCaptain,
              viceCaptainId: nextViceCaptain,
              readyForEval: false,
            },
          },
        },
      )
    },
    [currentTeamId, patchRoomPath],
  )

  const reorderPlayingXI = useCallback(
    async (teamId: string, newOrder: string[]) => {
      const docData = roomDocRef.current
      if (!docData) {
        return
      }
      const team = docData.teams[teamId]
      if (!team) {
        return
      }
      const validIds = newOrder.filter((id) => team.playingXI.includes(id))
      if (validIds.length !== team.playingXI.length) {
        return
      }

      await patchRoomPath(
        docData.room.roomCode,
        {
          [`teams/${teamId}/playingXI`]: validIds,
          [`teams/${teamId}/customXiOrder`]: true,
          [`teams/${teamId}/readyForEval`]: false,
        },
        {
          ...docData,
          teams: {
            ...docData.teams,
            [teamId]: {
              ...team,
              playingXI: validIds,
              customXiOrder: true,
              readyForEval: false,
            },
          },
        },
      )
    },
    [patchRoomPath],
  )

  const applyCustomPlayingXI = useCallback(
    async (xiIds: string[]) => {
      const docData = roomDocRef.current
      if (!docData || !currentTeamId) {
        return
      }
      const team = docData.teams[currentTeamId]
      if (!team || team.isEliminated || team.readyForEval) {
        return
      }
      if (xiIds.length !== 11 || new Set(xiIds).size !== 11) {
        return
      }
      const squadSet = new Set(team.squadPlayerIds)
      let overseasCount = 0
      for (const id of xiIds) {
        if (!squadSet.has(id)) {
          return
        }
        if (docData.players[id]?.isOverseas) {
          overseasCount += 1
        }
      }
      if (overseasCount > 4) {
        return
      }

      setError(null)
      await patchRoomPath(
        docData.room.roomCode,
        {
          [`teams/${currentTeamId}/playingXI`]: xiIds,
          [`teams/${currentTeamId}/customXiOrder`]: true,
          [`teams/${currentTeamId}/readyForEval`]: false,
        },
        {
          ...docData,
          teams: {
            ...docData.teams,
            [currentTeamId]: {
              ...team,
              playingXI: xiIds,
              customXiOrder: true,
              readyForEval: false,
            },
          },
        },
      )
    },
    [currentTeamId, patchRoomPath],
  )

  const resetPlayingXIOrder = useCallback(async () => {
    const docData = roomDocRef.current
    if (!docData || !currentTeamId) {
      return
    }
    const team = docData.teams[currentTeamId]
    if (!team) {
      return
    }
    const sortedXI = sortPlayingXIByPosition(team.playingXI, docData.players)
    await patchRoomPath(
      docData.room.roomCode,
      {
        [`teams/${currentTeamId}/playingXI`]: sortedXI,
        [`teams/${currentTeamId}/customXiOrder`]: false,
        [`teams/${currentTeamId}/readyForEval`]: false,
      },
      {
        ...docData,
        teams: {
          ...docData.teams,
          [currentTeamId]: {
            ...team,
            playingXI: sortedXI,
            customXiOrder: false,
            readyForEval: false,
          },
        },
      },
    )
  }, [currentTeamId, patchRoomPath])

  const setLeadershipRole = useCallback(
    async (playerId: string, role: 'C' | 'VC') => {
      const docData = roomDocRef.current
      if (!docData || !currentTeamId) {
        return
      }
      const team = docData.teams[currentTeamId]
      if (!team || !team.playingXI.includes(playerId)) {
        return
      }

      let nextCaptain = team.captainId
      let nextViceCaptain = team.viceCaptainId

      if (role === 'C') {
        if (nextCaptain === playerId) {
          nextCaptain = null
        } else {
          nextCaptain = playerId
          if (nextViceCaptain === playerId) {
            nextViceCaptain = null
          }
        }
      } else {
        if (nextViceCaptain === playerId) {
          nextViceCaptain = null
        } else {
          nextViceCaptain = playerId
          if (nextCaptain === playerId) {
            nextCaptain = null
          }
        }
      }

      await patchRoomPath(
        docData.room.roomCode,
        {
          [`teams/${currentTeamId}/captainId`]: nextCaptain,
          [`teams/${currentTeamId}/viceCaptainId`]: nextViceCaptain,
          [`teams/${currentTeamId}/readyForEval`]: false,
        },
        {
          ...docData,
          teams: {
            ...docData.teams,
            [currentTeamId]: {
              ...team,
              captainId: nextCaptain,
              viceCaptainId: nextViceCaptain,
              readyForEval: false,
            },
          },
        },
      )
    },
    [currentTeamId, patchRoomPath],
  )

  const autoPickPlayingXI = useCallback(async () => {
    const docData = roomDocRef.current
    if (!docData || !currentTeamId) {
      return
    }
    const team = docData.teams[currentTeamId]
    if (!team) {
      return
    }
    const bestXI = selectBestPlayingXI(team.squadPlayerIds, docData.players)
    const leadership = pickLeadershipFromXI(bestXI, docData.players)
    setError(null)
    await patchRoomPath(
      docData.room.roomCode,
      {
        [`teams/${currentTeamId}/playingXI`]: bestXI,
        [`teams/${currentTeamId}/customXiOrder`]: false,
        [`teams/${currentTeamId}/captainId`]: leadership.captainId,
        [`teams/${currentTeamId}/viceCaptainId`]: leadership.viceCaptainId,
        [`teams/${currentTeamId}/readyForEval`]: false,
      },
      {
        ...docData,
        teams: {
          ...docData.teams,
          [currentTeamId]: {
            ...team,
            playingXI: bestXI,
            customXiOrder: false,
            captainId: leadership.captainId,
            viceCaptainId: leadership.viceCaptainId,
            readyForEval: false,
          },
        },
      },
    )
  }, [currentTeamId, patchRoomPath])

  const runGeminiEvaluation = useCallback(
    async (force: boolean = false) => {
      const docData = roomDocRef.current
      if (!docData || docData.room.hostId !== currentTeamId) {
        return
      }
      if (!force && evalTriggeredRef.current) {
        return
      }
      if (
        !force &&
        (docData.evaluationResult?.status === 'ready' ||
          docData.evaluationResult?.status === 'loading')
      ) {
        return
      }

      evalTriggeredRef.current = true
      const loadingState: RoomEvaluationState = {
        status: 'loading',
        results: [],
        generatedAt: getServerNow(),
      }
      await patchRoomPath(
        docData.room.roomCode,
        { evaluationResult: loadingState },
        {
          ...docData,
          evaluationResult: loadingState,
        },
      )

      try {
        const latestDoc = roomDocRef.current ?? docData
        const parsed = await evaluateTeamsWithGemini(
          Object.values(latestDoc.teams),
          latestDoc.players,
        )
        const readyState: RoomEvaluationState = {
          status: 'ready',
          results: parsed.results,
          ...(parsed.championSummary
            ? { championSummary: parsed.championSummary }
            : {}),
          generatedAt: getServerNow(),
        }
        const freshest = roomDocRef.current ?? latestDoc
        await patchRoomPath(
          freshest.room.roomCode,
          { evaluationResult: readyState },
          {
            ...freshest,
            evaluationResult: readyState,
          },
        )
      } catch (err) {
        evalTriggeredRef.current = false
        const message =
          err instanceof Error ? err.message : 'Failed to evaluate squads with Gemini'
        const errorState: RoomEvaluationState = {
          status: 'error',
          results: [],
          errorMessage: message,
          generatedAt: getServerNow(),
        }
        const freshest = roomDocRef.current ?? docData
        await patchRoomPath(
          freshest.room.roomCode,
          { evaluationResult: errorState },
          {
            ...freshest,
            evaluationResult: errorState,
          },
        )
      }
    },
    [currentTeamId, getServerNow, patchRoomPath],
  )

  const applyManualEvaluationJson = useCallback(
    async (rawJson: string) => {
      const docData = roomDocRef.current
      if (!docData || docData.room.hostId !== currentTeamId) {
        return
      }
      try {
        const parsed = parseGeminiEvaluationJson(
          rawJson,
          Object.values(docData.teams),
          docData.players,
        )
        const readyState: RoomEvaluationState = {
          status: 'ready',
          results: parsed.results,
          ...(parsed.championSummary
            ? { championSummary: parsed.championSummary }
            : {}),
          generatedAt: getServerNow(),
        }
        setError(null)
        await patchRoomPath(
          docData.room.roomCode,
          { evaluationResult: readyState },
          {
            ...docData,
            evaluationResult: readyState,
          },
        )
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid Gemini JSON payload')
      }
    },
    [currentTeamId, getServerNow, patchRoomPath],
  )

  const submitPlayingXI = useCallback(async () => {
    const docData = roomDocRef.current
    if (!docData || !currentTeamId) {
      return
    }
    const team = docData.teams[currentTeamId]
    if (!team) {
      return
    }
    const requiredXI = Math.min(11, team.squadPlayerIds.length)
    if (team.playingXI.length < requiredXI) {
      setError(`Select ${requiredXI} players for your Playing XI before locking`)
      return
    }

    const updatedTeams: Record<string, Team> = {
      ...docData.teams,
      [currentTeamId]: {
        ...team,
        readyForEval: true,
      },
    }

    setError(null)
    await patchRoomPath(
      docData.room.roomCode,
      {
        [`teams/${currentTeamId}/readyForEval`]: true,
      },
      {
        ...docData,
        teams: updatedTeams,
      },
    )
  }, [currentTeamId, patchRoomPath])

  const proceedToEvaluation = useCallback(async () => {
    const docData = roomDocRef.current
    if (!docData) {
      return
    }
    const updatedTeams: Record<string, Team> = {}
    for (const [tid, team] of Object.entries(docData.teams)) {
      const rawXi =
        team.playingXI.length === Math.min(11, team.squadPlayerIds.length)
          ? team.playingXI
          : selectBestPlayingXI(team.squadPlayerIds, docData.players)
      const xi = team.customXiOrder
        ? rawXi
        : sortPlayingXIByPosition(rawXi, docData.players)
      const fallbackLeadership = pickLeadershipFromXI(xi, docData.players)
      updatedTeams[tid] = {
        ...team,
        playingXI: xi,
        captainId:
          team.captainId && xi.includes(team.captainId)
            ? team.captainId
            : fallbackLeadership.captainId,
        viceCaptainId:
          team.viceCaptainId && xi.includes(team.viceCaptainId)
            ? team.viceCaptainId
            : fallbackLeadership.viceCaptainId,
        readyForEval: true,
      }
    }
    await patchRoomPath(
      docData.room.roomCode,
      {
        teams: updatedTeams,
        'room/status': 'evaluation',
      },
      {
        ...docData,
        teams: updatedTeams,
        room: {
          ...docData.room,
          status: 'evaluation',
        },
      },
    )
  }, [patchRoomPath])

  useEffect(() => {
    if (
      roomDoc?.room.status === 'evaluation' &&
      currentTeamId === roomDoc.room.hostId &&
      roomDoc.evaluationResult?.status === 'idle'
    ) {
      void runGeminiEvaluation(false)
    }
  }, [
    roomDoc?.room.status,
    roomDoc?.room.hostId,
    roomDoc?.evaluationResult?.status,
    currentTeamId,
    runGeminiEvaluation,
  ])

  useEffect(() => {
    const interval = window.setInterval(() => {
      const docData = roomDocRef.current
      if (!docData || currentTeamId !== docData.room.hostId) {
        return
      }

      const serverNow = getServerNow()

      const entries = Object.values(docData.reactions ?? {})
      const stale = entries.filter((r) => serverNow - r.createdAt > REACTION_TTL_MS + 1000)
      if (stale.length > 0) {
        const cleanupUpdates: Record<string, null> = {}
        const remaining: Record<string, ReactionEvent> = {}
        for (const r of entries) {
          if (serverNow - r.createdAt > REACTION_TTL_MS + 1000) {
            cleanupUpdates[`reactions/${r.id}`] = null
          } else {
            remaining[r.id] = r
          }
        }
        if (isFirebaseConfigured && db) {
          void update(ref(db, `rooms/${docData.room.roomCode}`), cleanupUpdates)
        } else {
          void patchRoomPath(docData.room.roomCode, cleanupUpdates, {
            ...docData,
            reactions: remaining,
          })
        }
      }

      if (
        docData.room.status === 'trade_window' &&
        docData.room.tradeWindowEndsAt !== null &&
        serverNow >= docData.room.tradeWindowEndsAt
      ) {
        void proceedToPlayingXI()
        return
      }

      if (docData.room.status !== 'live' || !docData.room.currentPlayerId) {
        return
      }

      if (docData.room.timerEndsAt !== null && serverNow >= docData.room.timerEndsAt) {
        void finalizeCurrentPlayer()
        return
      }

      if (
        docData.room.playerRevealAt !== null &&
        serverNow < docData.room.playerRevealAt
      ) {
        return
      }

      const activePlayer = docData.players[docData.room.currentPlayerId]
      if (!activePlayer) {
        return
      }

      const humanTeams = Object.values(docData.teams).filter(
        (t) => !t.id.startsWith('bot-') && !t.isEliminated,
      )
      const allHumansReadyForTrade =
        humanTeams.length > 0 && humanTeams.every((t) => t.readyForTrade)

      const bots = Object.values(docData.teams).filter((t) => t.id.startsWith('bot-'))
      for (const bot of bots) {
        if (
          !bot.isEliminated &&
          !bot.readyForTrade &&
          bot.squadPlayerIds.length >= MIN_SQUAD_SIZE &&
          (allHumansReadyForTrade ||
            bot.squadPlayerIds.length >= 20 ||
            bot.purseRemaining < 200)
        ) {
          void markReadyForTrade(bot.id)
          return
        }
      }

      const timerDuration = docData.room.isAccelerated
        ? ACCELERATED_TIMER_DURATION_MS
        : TIMER_DURATION_MS
      const timerLeft = (docData.room.timerEndsAt ?? 0) - serverNow
      if (timerLeft < 350 || timerLeft > timerDuration - 600) {
        return
      }

      for (const bot of bots) {
        if (bot.readyForTrade) {
          continue
        }
        const nextBid = getNextBidAmount(
          docData.room.currentBid,
          activePlayer.basePrice,
          docData.room.highestBidderId !== null,
        )

        const needCount = Math.max(0, MIN_SQUAD_SIZE - bot.squadPlayerIds.length - 1)
        const reserve = needCount * 30
        const maxAffordable = bot.purseRemaining - reserve
        const targetMax = getBotBidCeiling(activePlayer)

        if (nextBid > maxAffordable || nextBid > targetMax) {
          continue
        }

        if (serverNow - bot.lastBidTimestamp < BID_COOLDOWN_MS + 300) {
          continue
        }

        const check = canPlaceBid(
          bot,
          activePlayer,
          docData.room.currentBid,
          nextBid,
          docData.room,
          serverNow,
          docData.players,
        )
        if (check.allowed) {
          void placeBid(bot.id)
          break
        }
      }
    }, 120)

    return () => window.clearInterval(interval)
  }, [
    currentTeamId,
    getServerNow,
    finalizeCurrentPlayer,
    proceedToPlayingXI,
    markReadyForTrade,
    placeBid,
    patchRoomPath,
  ])

  const activeReactions = useMemo(() => {
    const entries = Object.values(roomDoc?.reactions ?? {})
    return entries
      .filter(
        (r) =>
          reactionTick - r.createdAt >= -500 &&
          reactionTick - r.createdAt <= REACTION_TTL_MS,
      )
      .sort((a, b) => a.createdAt - b.createdAt)
  }, [roomDoc?.reactions, reactionTick])

  const currentTeam = useMemo(
    () => (roomDoc && currentTeamId ? roomDoc.teams[currentTeamId] ?? null : null),
    [roomDoc, currentTeamId],
  )

  const currentPlayer = useMemo(
    () =>
      roomDoc && roomDoc.room.currentPlayerId
        ? roomDoc.players[roomDoc.room.currentPlayerId] ?? null
        : null,
    [roomDoc],
  )

  const isHost = Boolean(
    roomDoc && currentTeamId && roomDoc.room.hostId === currentTeamId,
  )

  return {
    roomDoc,
    currentTeam,
    currentPlayer,
    activeReactions,
    messages,
    isBidding,
    isHost,
    getServerNow,
    error,
    clearError: () => setError(null),
    fetchRoomTakenFranchises,
    createRoom,
    joinRoom,
    leaveRoom,
    addAiTeam,
    removeTeam,
    startAuction,
    togglePause,
    toggleAcceleratedRound,
    placeBid: () => placeBid(),
    finalizeCurrentPlayer,
    markReadyForTrade: () => markReadyForTrade(),
    autoSimulateRemainingAuction,
    sendReaction,
    sendChatMessage,
    toggleWishlist,
    proposeTrade,
    respondToTrade,
    toggleDoneTrading,
    proceedToPlayingXI,
    togglePlayingXIPlayer,
    reorderPlayingXI,
    applyCustomPlayingXI,
    resetPlayingXIOrder,
    setLeadershipRole,
    autoPickPlayingXI,
    submitPlayingXI,
    proceedToEvaluation,
    retryGeminiEvaluation: () => runGeminiEvaluation(true),
    applyManualEvaluationJson,
  }
}
