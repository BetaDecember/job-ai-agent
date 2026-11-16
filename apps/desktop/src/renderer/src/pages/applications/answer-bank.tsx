import { useState } from 'react'
import type { IpcInput, IpcOutput } from '@job-ai/core'
import { Button } from '@job-ai/ui'
import { inputClass, textareaClass } from '../../fields'

type Answer = IpcOutput<'applications:answers'>['answers'][number]
type Draft = IpcInput<'applications:answerSave'>

export function AnswerBank({
  answers,
  busy,
  onSave,
  onDelete
}: {
  answers: Answer[]
  busy: boolean
  onSave: (draft: Draft) => Promise<void>
  onDelete: (id: string) => Promise<void>
}) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [tags, setTags] = useState('')

  function reset(): void {
    setEditingId(null)
    setQuestion('')
    setAnswer('')
    setTags('')
  }

  function edit(item: Answer): void {
    setEditingId(item.id)
    setQuestion(item.question)
    setAnswer(item.answer)
    setTags(item.tags.join(', '))
  }

  async function save(): Promise<void> {
    const trimmedQuestion = question.trim()
    const trimmedAnswer = answer.trim()
    if (!trimmedQuestion || !trimmedAnswer) return
    await onSave({
      ...(editingId ? { id: editingId } : {}),
      question: trimmedQuestion,
      answer: trimmedAnswer,
      tags: tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 20)
    })
    reset()
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-md border border-zinc-800 bg-zinc-950/60 p-3">
        <p className="text-[11px] font-medium text-zinc-300">
          {editingId ? 'Edit answer' : 'Add a reusable answer'}
        </p>
        <p className="mt-1 text-[10px] leading-relaxed text-zinc-600">
          Answers only become proposals when a field question matches. Every value still needs your
          approval before it is written to a form.
        </p>
        <div className="mt-2 flex flex-col gap-2">
          <input
            className={inputClass}
            placeholder="Question, e.g. Are you authorized to work in the EU?"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
          />
          <textarea
            className={textareaClass}
            rows={3}
            placeholder="Answer"
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
          />
          <input
            className={inputClass}
            placeholder="Tags, comma separated (authorization, salary, notice)"
            value={tags}
            onChange={(event) => setTags(event.target.value)}
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={busy || question.trim() === '' || answer.trim() === ''}
              onClick={() => void save()}
            >
              {editingId ? 'Update answer' : 'Add answer'}
            </Button>
            {editingId ? (
              <Button size="sm" variant="ghost" onClick={reset}>
                Cancel
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {answers.length === 0 ? (
        <p className="rounded-md border border-dashed border-zinc-800 px-3 py-6 text-center text-[11px] text-zinc-600">
          No saved answers yet.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {answers.map((item) => (
            <div key={item.id} className="rounded-md border border-zinc-800 bg-zinc-950/40 p-2.5">
              <p className="text-[11px] font-medium leading-snug text-zinc-300">{item.question}</p>
              <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-zinc-400">
                {item.answer}
              </p>
              {item.tags.length > 0 ? (
                <p className="mt-1 text-[10px] text-zinc-600">{item.tags.join(' · ')}</p>
              ) : null}
              <div className="mt-2 flex gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-[10px]"
                  disabled={busy}
                  onClick={() => edit(item)}
                >
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-[10px]"
                  disabled={busy}
                  onClick={() => void onDelete(item.id)}
                >
                  Delete
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
