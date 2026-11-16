import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Profile, ResumePreview } from '@job-ai/core'
import { Button } from '@job-ai/ui'
import { AgentContextCard } from './profile/agent-context-card'
import { blankForm, errorText, nullable, toForm } from './profile/form'
import { IdentityCard } from './profile/identity-card'
import { ImportReviewCard } from './profile/import-review-card'
import { ResumesCard } from './profile/resumes-card'
import type { FormState, VariantSummary } from './profile/types'

export function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [form, setForm] = useState<FormState>(blankForm)
  const [variants, setVariants] = useState<VariantSummary[]>([])
  const [preview, setPreview] = useState<ResumePreview | null>(null)
  const [previewName, setPreviewName] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    setError(null)
    try {
      const [profileResult, resumeResult] = await Promise.all([
        window.jobai.profile.get(),
        window.jobai.resumes.list()
      ])
      setProfile(profileResult.profile)
      setForm(toForm(profileResult.profile))
      setVariants(resumeResult.variants)
      setLoaded(true)
    } catch (cause) {
      setError(errorText(cause))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((previous) => ({ ...previous, [key]: value }))
  }

  const save = async () => {
    setBusy('save')
    setError(null)
    setNotice(null)

    try {
      const saved = await window.jobai.profile.save({
        fullName: nullable(form.fullName),
        email: nullable(form.email),
        phone: nullable(form.phone),
        headline: nullable(form.headline),
        summary: nullable(form.summary),
        city: nullable(form.city),
        countryCode: nullable(form.countryCode.toUpperCase()),
        links: form.links
          .map((link) => ({ label: link.label.trim(), url: link.url.trim() }))
          .filter((link) => link.label.length > 0 && link.url.length > 0),
        workPreferences: {
          remoteOnly: form.remoteOnly,
          timezone: nullable(form.timezone),
          seniority: form.seniority,
          mustHaveSkills: form.mustHaveSkills
            .split(',')
            .map((skill) => skill.trim())
            .filter((skill) => skill.length > 0)
        }
      })
      setProfile(saved)
      setNotice('Profile saved')
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(null)
    }
  }

  const importResume = async () => {
    setBusy('import')
    setError(null)
    setNotice(null)

    try {
      const { preview: picked } = await window.jobai.resumes.pick()
      if (!picked) return

      setPreview(picked)
      setPreviewName(picked.fileName.replace(/\.(pdf|docx)$/i, ''))
      setForm((previous) => ({
        ...previous,
        fullName: previous.fullName || picked.contact.name || '',
        email: previous.email || picked.contact.email || '',
        phone: previous.phone || picked.contact.phone || '',
        city: previous.city || picked.contact.city || '',
        countryCode: previous.countryCode || picked.contact.countryCode || '',
        links: previous.links.length > 0 ? previous.links : picked.contact.links,
        summary:
          previous.summary || picked.blocks.find((block) => block.kind === 'summary')?.text || ''
      }))
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(null)
    }
  }

  const commitResume = async () => {
    if (!preview) return

    const blocks = preview.blocks
      .filter((block) => block.text.trim().length > 0)
      .map((block) => ({ ...block, text: block.text.trim() }))

    if (blocks.length === 0 || previewName.trim().length === 0) return

    setBusy('commit')
    setError(null)
    setNotice(null)

    try {
      const result = await window.jobai.resumes.commit({
        name: previewName.trim(),
        sourceFormat: preview.sourceFormat,
        sourcePath: preview.sourcePath,
        blocks
      })
      setPreview(null)
      setPreviewName('')
      setVariants((previous) => {
        const rest = previous.filter((variant) => variant.id !== result.variant.id)
        return [
          {
            id: result.variant.id,
            name: result.variant.name,
            sourceFormat: result.variant.sourceFormat,
            blockCount: result.blocks.length,
            isDefault: result.variant.isDefault,
            createdAt: result.variant.createdAt
          },
          ...rest
        ]
      })
      setNotice(`Saved ${result.variant.name}`)
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(null)
    }
  }

  const removeVariant = async (variant: VariantSummary) => {
    if (!window.confirm(`Delete "${variant.name}"? The original file stays on disk.`)) return

    setBusy(variant.id)
    setError(null)
    try {
      await window.jobai.resumes.remove({ id: variant.id })
      await load()
      setNotice('Resume removed')
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(null)
    }
  }

  const makeDefault = async (variant: VariantSummary) => {
    setBusy(variant.id)
    setError(null)
    try {
      await window.jobai.resumes.setDefault({ id: variant.id })
      setVariants((previous) =>
        previous.map((entry) => ({ ...entry, isDefault: entry.id === variant.id }))
      )
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(null)
    }
  }

  const patchPreviewBlock = (id: string, patch: Partial<ResumePreview['blocks'][number]>) => {
    setPreview((previous) =>
      previous
        ? {
            ...previous,
            blocks: previous.blocks.map((block) =>
              block.id === id ? { ...block, ...patch } : block
            )
          }
        : previous
    )
  }

  const removePreviewBlock = (id: string) => {
    setPreview((previous) =>
      previous
        ? { ...previous, blocks: previous.blocks.filter((block) => block.id !== id) }
        : previous
    )
  }

  const addPreviewBlock = () => {
    setPreview((previous) =>
      previous
        ? {
            ...previous,
            blocks: [
              ...previous.blocks,
              {
                id: crypto.randomUUID(),
                kind: 'bullet',
                ordinal: previous.blocks.filter((block) => block.kind === 'bullet').length,
                text: '',
                meta: {}
              }
            ]
          }
        : previous
    )
  }

  const summary = useMemo(() => {
    if (!profile) return 'Not saved yet'
    return `Updated ${new Date(profile.updatedAt).toLocaleString()}`
  }, [profile])

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto flex max-w-[1180px] flex-col gap-6">
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold text-zinc-100">Profile</h1>
              <p className="text-xs text-zinc-500">
                The facts every agent grounds its output in. {summary}
              </p>
            </div>
            <Button onClick={save} disabled={busy !== null || !loaded}>
              {busy === 'save' ? 'Saving…' : 'Save profile'}
            </Button>
          </header>

          {error ? (
            <div className="rounded-md border border-red-900/70 bg-red-950/40 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div className="rounded-md border border-emerald-900/70 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-300">
              {notice}
            </div>
          ) : null}

          <div className="grid gap-6 xl:grid-cols-2">
            <IdentityCard form={form} onUpdate={update} />
            <ResumesCard
              variants={variants}
              busy={busy}
              onImport={importResume}
              onMakeDefault={makeDefault}
              onRemove={removeVariant}
            />
          </div>

          {preview ? (
            <ImportReviewCard
              preview={preview}
              previewName={previewName}
              busy={busy}
              onPreviewNameChange={setPreviewName}
              onCommit={commitResume}
              onDiscard={() => {
                setPreview(null)
                setPreviewName('')
              }}
              onPatchBlock={patchPreviewBlock}
              onRemoveBlock={removePreviewBlock}
              onAddBlock={addPreviewBlock}
            />
          ) : null}

          {profile ? <AgentContextCard profile={profile} variants={variants} /> : null}
        </div>
      </div>
    </main>
  )
}
