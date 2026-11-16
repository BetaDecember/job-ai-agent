import type Database from 'better-sqlite3'
import { profileLink, workPreferences, type Profile, type ProfileDraft } from '@job-ai/core'

interface ProfileRow {
  id: string
  full_name: string | null
  email: string | null
  phone: string | null
  headline: string | null
  summary: string | null
  city: string | null
  country_code: string | null
  links: string
  work_preferences: string
  created_at: string
  updated_at: string
}

function toProfile(row: ProfileRow): Profile {
  return {
    id: 'me',
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    headline: row.headline,
    summary: row.summary,
    city: row.city,
    countryCode: row.country_code,
    links: profileLink.array().parse(JSON.parse(row.links)),
    workPreferences: workPreferences.parse(JSON.parse(row.work_preferences)),
    updatedAt: row.updated_at
  }
}

export function getProfile(db: Database.Database): Profile | null {
  const row = db.prepare('SELECT * FROM profile WHERE id = ?').get('me') as ProfileRow | undefined
  return row ? toProfile(row) : null
}

export function saveProfile(db: Database.Database, input: ProfileDraft, now: string): Profile {
  const links = profileLink.array().parse(input.links)
  const prefs = workPreferences.parse(input.workPreferences)
  db.prepare(
    `INSERT INTO profile
       (id, full_name, email, phone, headline, summary, city, country_code,
        links, work_preferences, created_at, updated_at)
     VALUES ('me', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       full_name = excluded.full_name,
       email = excluded.email,
       phone = excluded.phone,
       headline = excluded.headline,
       summary = excluded.summary,
       city = excluded.city,
       country_code = excluded.country_code,
       links = excluded.links,
       work_preferences = excluded.work_preferences,
       updated_at = excluded.updated_at`
  ).run(
    input.fullName,
    input.email,
    input.phone,
    input.headline,
    input.summary,
    input.city,
    input.countryCode,
    JSON.stringify(links),
    JSON.stringify(prefs),
    now,
    now
  )

  const saved = getProfile(db)
  if (!saved) throw new Error('Profile was not persisted')
  return saved
}
