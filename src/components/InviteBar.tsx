import { useState } from 'react'
import { Check, Copy, Link2, MessageCircle, Share2 } from 'lucide-react'

interface InviteBarProps {
  roomCode: string
  compact?: boolean
}

export function InviteBar({ roomCode, compact = false }: InviteBarProps) {
  const [copied, setCopied] = useState(false)

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://ipl-mock-auction-48030.web.app'
  const inviteUrl = `${origin}/?room=${encodeURIComponent(roomCode)}`
  const inviteMessage = `Join my IPL Mock Auction! Room: ${roomCode}\n${inviteUrl}`
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(inviteMessage)}`

  const copyInviteLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  const handleWhatsAppShare = () => {
    window.open(whatsappUrl, '_blank', 'noopener,noreferrer')
  }

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'IPL Mock Auction',
          text: inviteMessage,
          url: inviteUrl,
        })
        return
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return
        }
      }
    }
    await copyInviteLink()
  }

  return (
    <div
      className={`rounded-xl border border-slate-800 bg-slate-950/80 ${
        compact ? 'px-3 py-2' : 'px-4 py-3'
      } flex flex-wrap items-center justify-between gap-2.5`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Link2 className="w-4 h-4 text-amber-400 shrink-0" />
        <span className="text-xs font-semibold text-slate-400">Invite Friends</span>
        <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-xs font-extrabold tracking-wider text-amber-300">
          {roomCode}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => void copyInviteLink()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-semibold text-slate-200 transition cursor-pointer touch-manipulation"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <Copy className="w-3.5 h-3.5 text-amber-400" />
          )}
          <span>{copied ? 'Copied!' : 'Copy Invite Link'}</span>
        </button>

        <button
          type="button"
          onClick={handleWhatsAppShare}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-semibold text-emerald-300 transition cursor-pointer touch-manipulation"
        >
          <MessageCircle className="w-3.5 h-3.5" />
          <span>WhatsApp</span>
        </button>

        <button
          type="button"
          onClick={() => void handleNativeShare()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-semibold text-sky-300 transition cursor-pointer touch-manipulation"
        >
          <Share2 className="w-3.5 h-3.5" />
          <span>Share</span>
        </button>
      </div>
    </div>
  )
}
