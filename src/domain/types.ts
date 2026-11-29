export const clueTypes = ['screenshot', 'portrait', 'audio', 'synopsis'] as const
export type ClueType = typeof clueTypes[number]
export type Mode = ClueType | 'combined'

export interface Rights {
  source: string
  permission: string
  scope: string
  attribution: string
  restrictions: string
  expires: string | null
}
export interface Asset {
  id: string
  url: string
  mime: string
  size: number
  sha256: string
  rights: Rights
}
export interface Title {
  id: string
  title: string
  aliases: string[]
  rights: Rights
  clues: Partial<Record<ClueType, string>>
}
export interface Pack {
  version: 1
  id: string
  label: string
  synthetic: boolean
  snapshot: { id: string; source: string; retrieved: string; policy: string; ranking: string[]; rights: Rights }
  titles: Title[]
  assets: Asset[]
}
export interface InstalledPack {
  manifest: Pack
  media: Record<string, Blob>
}
