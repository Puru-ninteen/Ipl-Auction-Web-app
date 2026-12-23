import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, MessageSquare, Send } from 'lucide-react'
import type { ChatMessage } from '../types/auction'
import { TeamLogo } from './TeamLogo'

interface RoomChatProps {
  messages: ChatMessage[]
  onSendMessage: (text: string) => void
  collapsible?: boolean
  defaultOpen?: boolean
}

export function RoomChat({
  messages,
  onSendMessage,
  collapsible = false,
  defaultOpen = true,
}: RoomChatProps) {
  const [open, setOpen] = useState(defaultOpen)
  const [draft, setDraft] = useState('')
  const listRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open || !listRef.current) {
      return
    }
    listRef.current.scrollTop = listRef.current.scrollHeight
  }, [messages.length, open])

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = draft.trim()
    if (!clean) {
      return
    }
    onSendMessage(clean)
    setDraft('')
  }

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
      {collapsible ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-800/60 transition cursor-pointer touch-manipulation"
        >
          <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-200">
            <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
            Room Chat ({messages.length})
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400">
            {open ? 'Hide' : 'Tap to chat'}
            {open ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </span>
        </button>
      ) : (
        <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
            <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
            Lobby Chat ({messages.length})
          </span>
          <span className="text-[10px] text-slate-500">Latest 40</span>
        </div>
      )}

      {open && (
        <div className={collapsible ? 'border-t border-slate-800' : ''}>
          <div
            ref={listRef}
            className="h-36 overflow-y-auto px-3 py-2 space-y-1.5 bg-slate-950/70"
          >
            {messages.length === 0 ? (
              <p className="text-[11px] text-slate-500 text-center py-8">
                No messages yet. Say hello to the room.
              </p>
            ) : (
              messages.map((msg) => (
                <div key={msg.id} className="flex items-center gap-2 text-xs leading-snug">
                  <TeamLogo
                    shortName={msg.teamShortName}
                    primaryColor={msg.teamColor}
                    size="sm"
                  />
                  <div className="min-w-0 break-words">
                    <span className="font-bold text-slate-300 mr-1.5">
                      {msg.senderName}:
                    </span>
                    <span className="text-slate-100">{msg.text}</span>
                  </div>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={handleSend}
            className="flex items-center gap-1.5 p-2 border-t border-slate-800 bg-slate-900"
          >
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={180}
              placeholder="Send a quick message..."
              className="flex-1 min-w-0 min-h-[38px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              className="min-h-[38px] rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 px-3 py-1.5 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed touch-manipulation"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
