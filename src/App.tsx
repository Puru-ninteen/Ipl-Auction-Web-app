import { Component, type ErrorInfo, type ReactNode, useMemo, useState } from 'react'
import { AuctionStage } from './components/AuctionStage'
import { EvaluationScreen } from './components/EvaluationScreen'
import { Lobby } from './components/Lobby'
import { PlayingXIDrawer } from './components/PlayingXIDrawer'
import { TeamDetailModal } from './components/TeamDetailModal'
import { TeamStatusBar } from './components/TeamStatusBar'
import { TradeWindow } from './components/TradeWindow'
import { WishlistPanel } from './components/WishlistPanel'
import { useAuctionRoom } from './hooks/useAuctionRoom'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
  message: string
  stack: string
}

class AppErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = {
      hasError: false,
      message: '',
      stack: '',
    }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected application error',
      stack: error?.stack || '',
    }
  }

  componentDidCatch(_error: Error, info: ErrorInfo) {
    if (info.componentStack) {
      this.setState((prev) => ({
        ...prev,
        stack: prev.stack || info.componentStack || '',
      }))
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl border border-rose-500/40 bg-slate-900 p-6 space-y-4">
            <p className="text-xs font-extrabold uppercase tracking-wider text-rose-400">
              Auction Stage Error
            </p>
            <h1 className="text-xl font-extrabold text-white">
              Something went wrong rendering this screen
            </h1>
            <div className="rounded-xl border border-rose-500/30 bg-slate-950 p-3 text-xs font-mono text-rose-300 break-words">
              {this.state.message}
            </div>
            {this.state.stack && (
              <pre className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-[10px] font-mono text-slate-400 max-h-40 overflow-auto whitespace-pre-wrap break-words">
                {this.state.stack}
              </pre>
            )}
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '', stack: '' })}
                className="min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 px-4 py-2 text-xs font-extrabold transition cursor-pointer touch-manipulation"
              >
                Try Recovering
              </button>
              <button
                type="button"
                onClick={() => {
                  sessionStorage.clear()
                  window.location.reload()
                }}
                className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-100 px-4 py-2 text-xs font-bold transition cursor-pointer touch-manipulation"
              >
                Reset Session & Reload
              </button>
            </div>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}

function AuctionAppContent() {
  const {
    roomDoc,
    currentTeam,
    activeReactions,
    messages,
    isBidding,
    isHost,
    getServerNow,
    error,
    fetchRoomTakenFranchises,
    createRoom,
    joinRoom,
    leaveRoom,
    addAiTeam,
    removeTeam,
    startAuction,
    togglePause,
    toggleAcceleratedRound,
    placeBid,
    finalizeCurrentPlayer,
    markReadyForTrade,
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
    submitPlayingXI,
    proceedToEvaluation,
    retryGeminiEvaluation,
    applyManualEvaluationJson,
  } = useAuctionRoom()

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [setsWishlistOpen, setSetsWishlistOpen] = useState(false)
  const [inspectedTeamId, setInspectedTeamId] = useState<string | null>(null)
  const [confirmExitOpen, setConfirmExitOpen] = useState(false)

  const handleConfirmExit = () => {
    setConfirmExitOpen(false)
    setDrawerOpen(false)
    setSetsWishlistOpen(false)
    setInspectedTeamId(null)
    leaveRoom()
  }

  const exitConfirmModal = confirmExitOpen ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
      onClick={() => setConfirmExitOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-4"
      >
        <div className="space-y-1.5">
          <h3 className="text-base font-extrabold text-white">Leave Auction?</h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            You can rejoin anytime using the same room link.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setConfirmExitOpen(false)}
            className="min-h-[42px] rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 transition cursor-pointer touch-manipulation"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmExit}
            className="min-h-[42px] rounded-lg bg-rose-500 hover:bg-rose-400 px-3 py-2 text-xs font-extrabold text-white transition cursor-pointer touch-manipulation"
          >
            Confirm Exit
          </button>
        </div>
      </div>
    </div>
  ) : null

  const orderedPlayers = useMemo(() => {
    if (!roomDoc) {
      return []
    }
    const order = roomDoc.playerOrder ?? []
    const playersMap = roomDoc.players ?? {}
    return order.map((id) => playersMap[id]).filter((p) => Boolean(p))
  }, [roomDoc])

  const teamsList = useMemo(
    () => (roomDoc?.teams ? Object.values(roomDoc.teams) : []),
    [roomDoc],
  )

  if (!roomDoc || roomDoc.room?.status === 'lobby') {
    return (
      <>
        <Lobby
          roomDoc={roomDoc}
          currentTeamId={currentTeam?.id ?? null}
          isHost={isHost}
          error={error}
          messages={messages}
          onSendMessage={(text) => void sendChatMessage(text)}
          onFetchTakenFranchises={fetchRoomTakenFranchises}
          onCreateRoom={(owner, teamId, bots) => void createRoom(owner, teamId, bots)}
          onJoinRoom={(code, owner, teamId) => void joinRoom(code, owner, teamId)}
          onAddAiTeam={() => void addAiTeam()}
          onRemoveTeam={(id) => void removeTeam(id)}
          onStartAuction={() => void startAuction()}
          onLeaveRoom={() => setConfirmExitOpen(true)}
        />
        {exitConfirmModal}
      </>
    )
  }

  const safePlayersMap = roomDoc.players ?? {}
  const safeTeamsMap = roomDoc.teams ?? {}
  const inspectedTeam = inspectedTeamId
    ? safeTeamsMap[inspectedTeamId] ?? null
    : null

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 overflow-x-hidden">
      <TeamStatusBar
        room={roomDoc.room}
        teams={teamsList}
        playersById={safePlayersMap}
        currentTeamId={currentTeam?.id ?? null}
        isHost={isHost}
        onTogglePause={() => void togglePause()}
        onLeaveRoom={() => setConfirmExitOpen(true)}
        onSelectTeam={(teamId) => setInspectedTeamId(teamId)}
      />

      {(roomDoc.room.status === 'live' || roomDoc.room.status === 'paused') && (
        <main className="max-w-5xl mx-auto px-3 sm:px-4 py-3 sm:py-5">
          <AuctionStage
            room={roomDoc.room}
            playersById={safePlayersMap}
            currentTeam={currentTeam}
            teamsById={safeTeamsMap}
            activeReactions={activeReactions ?? []}
            messages={messages}
            isBidding={isBidding}
            isHost={isHost}
            getServerNow={getServerNow}
            error={error}
            onPlaceBid={() => void placeBid()}
            onToggleAccelerated={() => void toggleAcceleratedRound()}
            onFinalizeCurrent={() => void finalizeCurrentPlayer()}
            onAutoSimulate={() => void autoSimulateRemainingAuction()}
            onMarkReadyForTrade={() => void markReadyForTrade()}
            onSendReaction={(emoji) => void sendReaction(emoji)}
            onSendMessage={(text) => void sendChatMessage(text)}
            onOpenDrawer={() => setDrawerOpen(true)}
            onOpenSetsWishlist={() => setSetsWishlistOpen(true)}
            onSelectTeam={(teamId) => setInspectedTeamId(teamId)}
          />
        </main>
      )}

      {roomDoc.room.status === 'trade_window' && (
        <TradeWindow
          room={roomDoc.room}
          currentTeam={currentTeam}
          allTeams={teamsList}
          teamsById={safeTeamsMap}
          playersById={safePlayersMap}
          isHost={isHost}
          getServerNow={getServerNow}
          error={error}
          onProposeTrade={(toId, offId, reqId, cash) =>
            void proposeTrade(toId, offId, reqId, cash)
          }
          onRespondToTrade={(offerId, decision) =>
            void respondToTrade(offerId, decision)
          }
          onToggleDoneTrading={() => void toggleDoneTrading()}
          onProceedToPlayingXI={() => void proceedToPlayingXI()}
        />
      )}

      {roomDoc.room.status === 'playing_xi_selection' && (
        <PlayingXIDrawer
          isOpen={true}
          isFullStage={true}
          room={roomDoc.room}
          currentTeam={currentTeam}
          allTeams={teamsList}
          playersById={safePlayersMap}
          isHost={isHost}
          error={error}
          onClose={() => setDrawerOpen(false)}
          onTogglePlayer={(pid) => void togglePlayingXIPlayer(pid)}
          onReorderXI={(teamId, newOrder) => void reorderPlayingXI(teamId, newOrder)}
          onApplyCustomXI={(xiIds) => applyCustomPlayingXI(xiIds)}
          onSubmitXI={() => void submitPlayingXI()}
          onProceedToEval={() => void proceedToEvaluation()}
        />
      )}

      {roomDoc.room.status === 'evaluation' && (
        <EvaluationScreen
          teams={teamsList}
          playersById={safePlayersMap}
          currentTeamId={currentTeam?.id ?? null}
          isHost={isHost}
          evaluationResult={
            roomDoc.evaluationResult ?? { status: 'idle', results: [], generatedAt: 0 }
          }
          error={error}
          onRetryGemini={() => void retryGeminiEvaluation()}
          onApplyManualJson={(rawJson) => void applyManualEvaluationJson(rawJson)}
          onLeaveRoom={leaveRoom}
        />
      )}

      {(roomDoc.room.status === 'live' || roomDoc.room.status === 'paused') && (
        <WishlistPanel
          isOpen={setsWishlistOpen}
          onClose={() => setSetsWishlistOpen(false)}
          currentPlayerId={roomDoc.room.currentPlayerId}
          players={orderedPlayers}
          currentTeam={currentTeam}
          teamsById={safeTeamsMap}
          onToggleWishlist={(pid) => void toggleWishlist(pid)}
        />
      )}

      <TeamDetailModal
        team={inspectedTeam}
        room={roomDoc.room}
        playersById={safePlayersMap}
        teamsById={safeTeamsMap}
        onClose={() => setInspectedTeamId(null)}
      />

      {roomDoc.room.status !== 'playing_xi_selection' && (
        <PlayingXIDrawer
          isOpen={drawerOpen}
          isFullStage={false}
          room={roomDoc.room}
          currentTeam={currentTeam}
          allTeams={teamsList}
          playersById={safePlayersMap}
          isHost={isHost}
          error={error}
          onClose={() => setDrawerOpen(false)}
          onTogglePlayer={(pid) => void togglePlayingXIPlayer(pid)}
          onReorderXI={(teamId, newOrder) => void reorderPlayingXI(teamId, newOrder)}
          onApplyCustomXI={(xiIds) => applyCustomPlayingXI(xiIds)}
          onSubmitXI={() => void submitPlayingXI()}
          onProceedToEval={() => void proceedToEvaluation()}
        />
      )}

      {exitConfirmModal}
    </div>
  )
}

export function App() {
  return (
    <AppErrorBoundary>
      <AuctionAppContent />
    </AppErrorBoundary>
  )
}

export default App
