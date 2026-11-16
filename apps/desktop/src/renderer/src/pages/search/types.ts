import type {
  Continent,
  DatePosted,
  IpcOutput,
  LocationScope,
  SourceId,
  TitleMode
} from '@job-ai/core'

export type SavedSearch = IpcOutput<'searches:list'>['searches'][number]
export type Compiled = IpcOutput<'search:compile'>
export type RunResult = IpcOutput<'search:run'>
export type LocationKind = LocationScope['kind']

export interface Draft {
  name: string
  titlesText: string
  titleMode: TitleMode
  datePosted: DatePosted
  locationKind: LocationKind
  countryCode: string
  continent: Continent
  city: string
  cityCountry: string
  freeform: string
  sources: SourceId[]
  maxPerSource: string
  remoteOnly: boolean
}

export type UpdateDraft = <K extends keyof Draft>(key: K, value: Draft[K]) => void
