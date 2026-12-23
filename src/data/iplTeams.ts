export type IPLTeamId =
  | 'CSK'
  | 'MI'
  | 'RCB'
  | 'KKR'
  | 'SRH'
  | 'RR'
  | 'DC'
  | 'PBKS'
  | 'GT'
  | 'LSG'

export interface IPLTeamMeta {
  id: IPLTeamId
  shortName: IPLTeamId
  name: string
  primaryColor: string
  secondaryColor: string
  textOnPrimary: string
  logoUrl: string
}

const TEAM_SEEDS: Array<Omit<IPLTeamMeta, 'logoUrl'>> = [
  {
    id: 'CSK',
    shortName: 'CSK',
    name: 'Chennai Super Kings',
    primaryColor: '#facc15',
    secondaryColor: '#1d4ed8',
    textOnPrimary: '#0f172a',
  },
  {
    id: 'MI',
    shortName: 'MI',
    name: 'Mumbai Indians',
    primaryColor: '#1d4ed8',
    secondaryColor: '#eab308',
    textOnPrimary: '#ffffff',
  },
  {
    id: 'RCB',
    shortName: 'RCB',
    name: 'Royal Challengers Bengaluru',
    primaryColor: '#dc2626',
    secondaryColor: '#f59e0b',
    textOnPrimary: '#ffffff',
  },
  {
    id: 'KKR',
    shortName: 'KKR',
    name: 'Kolkata Knight Riders',
    primaryColor: '#6b21a8',
    secondaryColor: '#facc15',
    textOnPrimary: '#facc15',
  },
  {
    id: 'SRH',
    shortName: 'SRH',
    name: 'Sunrisers Hyderabad',
    primaryColor: '#f97316',
    secondaryColor: '#18181b',
    textOnPrimary: '#111827',
  },
  {
    id: 'RR',
    shortName: 'RR',
    name: 'Rajasthan Royals',
    primaryColor: '#ec4899',
    secondaryColor: '#1e40af',
    textOnPrimary: '#ffffff',
  },
  {
    id: 'DC',
    shortName: 'DC',
    name: 'Delhi Capitals',
    primaryColor: '#2563eb',
    secondaryColor: '#ef4444',
    textOnPrimary: '#ffffff',
  },
  {
    id: 'PBKS',
    shortName: 'PBKS',
    name: 'Punjab Kings',
    primaryColor: '#be123c',
    secondaryColor: '#cbd5e1',
    textOnPrimary: '#ffffff',
  },
  {
    id: 'GT',
    shortName: 'GT',
    name: 'Gujarat Titans',
    primaryColor: '#0f172a',
    secondaryColor: '#eab308',
    textOnPrimary: '#facc15',
  },
  {
    id: 'LSG',
    shortName: 'LSG',
    name: 'Lucknow Super Giants',
    primaryColor: '#0d9488',
    secondaryColor: '#f97316',
    textOnPrimary: '#ffffff',
  },
]

export const IPL_TEAMS: IPLTeamMeta[] = TEAM_SEEDS.map((seed) => ({
  ...seed,
  logoUrl: `/logos/${seed.shortName.toLowerCase()}.png`,
}))

export const IPL_TEAMS_BY_ID: Record<string, IPLTeamMeta> = Object.fromEntries(
  IPL_TEAMS.map((team) => [team.id, team]),
)

export function getIPLTeamMeta(
  iplTeamId?: string | null,
  teamName?: string | null,
): IPLTeamMeta | null {
  if (iplTeamId && IPL_TEAMS_BY_ID[iplTeamId]) {
    return IPL_TEAMS_BY_ID[iplTeamId]
  }
  if (teamName) {
    const lower = teamName.trim().toLowerCase()
    const match = IPL_TEAMS.find(
      (t) => t.name.toLowerCase() === lower || t.shortName.toLowerCase() === lower,
    )
    if (match) {
      return match
    }
  }
  return null
}
