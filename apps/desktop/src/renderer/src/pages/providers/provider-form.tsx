import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@job-ai/ui'
import { Field, inputClass, selectClass, textareaClass } from '../../fields'
import {
  PRESETS,
  presetForm,
  type AuthStyle,
  type Discovery,
  type ProviderFormState
} from './presets'

export function ProviderForm({
  form,
  editing,
  busy,
  onChange,
  onSave,
  onClose
}: {
  form: ProviderFormState
  editing: boolean
  busy: string | null
  onChange: (form: ProviderFormState) => void
  onSave: () => void
  onClose: () => void
}) {
  const patch = (next: Partial<ProviderFormState>) => onChange({ ...form, ...next })
  const canSave = form.id.trim() !== '' && form.label.trim() !== '' && form.baseUrl.trim() !== ''

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle>
              {editing ? `Edit ${form.label.trim() || 'custom provider'}` : 'Add a custom provider'}
            </CardTitle>
            <CardDescription>
              NVIDIA NIM and OpenRouter are built in. A preset fills the endpoint only — model ids
              always come from the provider or from you.
            </CardDescription>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <p className="mb-1.5 text-[11px] font-medium text-zinc-400">Start from a preset</p>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((preset) => (
              <Button
                key={preset.key}
                variant="outline"
                size="sm"
                className="h-7 px-2 text-[10px]"
                title={preset.hint}
                onClick={() => {
                  const next = presetForm(preset)
                  onChange({
                    ...next,
                    id: editing ? form.id : next.id,
                    label: editing ? form.label : next.label,
                    modelIds: form.modelIds
                  })
                }}
              >
                {preset.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field
            label="Id"
            hint={editing ? 'fixed after creation' : 'lowercase slug, e.g. lm-studio'}
          >
            <input
              className={inputClass}
              value={form.id}
              onChange={(event) =>
                patch({ id: event.target.value.toLowerCase().replace(/\s+/g, '-') })
              }
              placeholder="lm-studio"
              spellCheck={false}
              disabled={editing}
            />
          </Field>
          <Field label="Label">
            <input
              className={inputClass}
              value={form.label}
              onChange={(event) => patch({ label: event.target.value })}
              placeholder="LM Studio"
            />
          </Field>
          <Field label="Base URL" hint="plain http only for localhost">
            <input
              className={inputClass}
              value={form.baseUrl}
              onChange={(event) => patch({ baseUrl: event.target.value })}
              placeholder="https://api.example.com/v1"
              spellCheck={false}
            />
          </Field>
          <Field label="Models path" hint="not used for static providers">
            <input
              className={inputClass}
              value={form.modelsPath}
              onChange={(event) => patch({ modelsPath: event.target.value })}
              spellCheck={false}
              disabled={form.discovery === 'static'}
            />
          </Field>
          <Field label="Auth style">
            <select
              className={selectClass}
              value={form.authStyle}
              onChange={(event) => patch({ authStyle: event.target.value as AuthStyle })}
            >
              <option value="none">none (local)</option>
              <option value="bearer">bearer token</option>
              <option value="header">custom header</option>
            </select>
          </Field>
          <Field label="Header name" hint="required for custom header auth">
            <input
              className={inputClass}
              value={form.headerName}
              onChange={(event) => patch({ headerName: event.target.value })}
              placeholder="x-api-key"
              disabled={form.authStyle !== 'header'}
              spellCheck={false}
            />
          </Field>
          <Field label="Discovery" hint="static means you declare the model ids">
            <select
              className={selectClass}
              value={form.discovery}
              onChange={(event) => patch({ discovery: event.target.value as Discovery })}
            >
              <option value="discover">fetch from /models</option>
              <option value="static">static list only</option>
            </select>
          </Field>
        </div>

        {form.discovery === 'static' ? (
          <Field label="Model ids" hint="one per line or comma separated — saved with the provider">
            <textarea
              className={textareaClass}
              rows={2}
              value={form.modelIds}
              onChange={(event) => patch({ modelIds: event.target.value })}
              placeholder={'model-a\nmodel-b'}
              spellCheck={false}
            />
          </Field>
        ) : null}

        <div className="flex items-center gap-2">
          <Button onClick={onSave} disabled={busy !== null || !canSave}>
            {busy === 'provider:save' ? 'Saving…' : editing ? 'Save changes' : 'Save provider'}
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <span className="text-[10px] text-zinc-600">
            Credentials are stored in the encrypted vault, never in the renderer.
          </span>
        </div>
      </CardContent>
    </Card>
  )
}
