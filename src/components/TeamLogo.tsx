import { useState } from 'react'
import { getIPLTeamMeta, type IPLTeamMeta } from '../data/iplTeams'

export type TeamLogoSize = 'sm' | 'md' | 'lg'

interface TeamLogoProps {
  team?: IPLTeamMeta | null
  iplTeamId?: string | null
  teamName?: string | null
  shortName?: string
  primaryColor?: string
  secondaryColor?: string
  textOnPrimary?: string
  size?: TeamLogoSize
  className?: string
}

const SIZE_CLASSES: Record<TeamLogoSize, string> = {
  sm: 'w-5 h-5 text-[8px]',
  md: 'w-8 h-8 text-[10px]',
  lg: 'w-14 h-14 text-sm',
}

export function TeamLogo({
  team,
  iplTeamId,
  teamName,
  shortName,
  primaryColor,
  secondaryColor,
  textOnPrimary,
  size = 'md',
  className = '',
}: TeamLogoProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)

  const resolvedMeta = team ?? getIPLTeamMeta(iplTeamId, teamName ?? shortName)
  const logoUrl = resolvedMeta?.logoUrl ?? null
  const label =
    resolvedMeta?.shortName ??
    shortName ??
    (teamName ? teamName.slice(0, 4).toUpperCase() : 'IPL')
  const bg = resolvedMeta?.primaryColor ?? primaryColor ?? '#334155'
  const border = resolvedMeta?.secondaryColor ?? secondaryColor ?? '#64748b'
  const fg = resolvedMeta?.textOnPrimary ?? textOnPrimary ?? '#ffffff'

  const sizeClass = SIZE_CLASSES[size]
  const showImage = Boolean(logoUrl && failedSrc !== logoUrl)

  if (showImage && logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={label}
        onError={() => setFailedSrc(logoUrl)}
        className={`${sizeClass} object-contain shrink-0 ${className}`.trim()}
      />
    )
  }

  return (
    <span
      style={{
        backgroundColor: bg,
        borderColor: border,
        color: fg,
      }}
      className={`${sizeClass} rounded-full border-2 inline-flex items-center justify-center font-black tracking-tight shrink-0 select-none ${className}`.trim()}
      aria-label={label}
    >
      {label}
    </span>
  )
}
