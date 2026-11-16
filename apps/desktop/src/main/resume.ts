import { createHash, randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, extname, join, sep } from 'node:path'
import { app, dialog } from 'electron'
import type { BrowserWindow } from 'electron'
import mammoth from 'mammoth'
import { segmentResume, type IpcInput, type IpcOutput, type ResumePreview } from '@job-ai/core'
import { createResumeVariant, listResumeBlocks } from '@job-ai/db'
import { requireDatabase } from './db'

const MAX_BYTES = 20 * 1024 * 1024
const MAX_PDF_PAGES = 50
const MAX_TEXT_CHARS = 2_000_000

type ResumeFormat = 'pdf' | 'docx'

interface PickedFile {
  format: ResumeFormat
  sha256: string
  size: number
}

/**
 * Files the user actually chose in this session, with the content hash seen at
 * preview time. A commit may only copy a file whose bytes still match.
 */
const pickedFiles = new Map<string, PickedFile>()

function digestOf(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

function detectFormat(path: string): ResumeFormat {
  const extension = extname(path).toLowerCase()
  if (extension === '.pdf') return 'pdf'
  if (extension === '.docx') return 'docx'
  throw new Error('Only PDF and DOCX files are supported')
}

async function extractPdf(buffer: Buffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')

  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    disableFontFace: true,
    useSystemFonts: false
  })

  const pdf = await task.promise
  const pages: string[] = []
  let total = 0

  try {
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new Error(`Resume PDFs must have ${MAX_PDF_PAGES} pages or fewer`)
    }

    for (let index = 1; index <= pdf.numPages; index += 1) {
      const page = await pdf.getPage(index)
      const content = await page.getTextContent()
      const lines: string[] = []
      let current = ''

      for (const item of content.items) {
        if (!('str' in item) || typeof item.str !== 'string') continue
        current += item.str
        if ('hasEOL' in item && item.hasEOL) {
          lines.push(current)
          current = ''
        }
      }

      if (current.trim().length > 0) lines.push(current)
      const pageText = lines.join('\n')
      total += pageText.length
      if (total > MAX_TEXT_CHARS) {
        throw new Error('The resume contains too much text to import safely')
      }
      pages.push(pageText)
      page.cleanup()
    }
  } finally {
    await task.destroy()
  }

  return pages.join('\n\n')
}

async function extractDocx(buffer: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer })
  if (result.value.length > MAX_TEXT_CHARS) {
    throw new Error('The resume contains too much text to import safely')
  }
  return result.value
}

export async function pickResume(window: BrowserWindow | null): Promise<ResumePreview | null> {
  const options: Electron.OpenDialogOptions = {
    title: 'Choose a resume',
    buttonLabel: 'Import',
    properties: ['openFile'],
    filters: [{ name: 'Resume', extensions: ['pdf', 'docx'] }]
  }

  const override = !app.isPackaged ? process.env.JOB_AI_PICK_FILE : undefined

  const result = override
    ? { canceled: false, filePaths: [override] }
    : window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)

  const sourcePath = result.filePaths[0]
  if (result.canceled || !sourcePath) return null

  const sourceFormat = detectFormat(sourcePath)
  const info = await stat(sourcePath)

  if (!info.isFile()) throw new Error('That path is not a file')
  if (info.size === 0) throw new Error('That file is empty')
  if (info.size > MAX_BYTES) throw new Error('Resume must be smaller than 20 MB')

  const buffer = await readFile(sourcePath)
  if (buffer.byteLength > MAX_BYTES) throw new Error('Resume must be smaller than 20 MB')

  const raw = sourceFormat === 'pdf' ? await extractPdf(buffer) : await extractDocx(buffer)
  const draft = segmentResume(raw)

  pickedFiles.set(sourcePath, {
    format: sourceFormat,
    sha256: digestOf(buffer),
    size: buffer.byteLength
  })

  return {
    fileName: basename(sourcePath),
    sourcePath,
    sourceFormat,
    text: draft.text,
    contact: draft.contact,
    blocks: draft.blocks,
    warnings: draft.warnings
  }
}

export async function commitResume(
  input: IpcInput<'resume:commit'>
): Promise<IpcOutput<'resume:commit'>> {
  const picked = pickedFiles.get(input.sourcePath)
  if (!picked) {
    throw new Error('Import the file again before saving it')
  }
  if (
    picked.format !== input.sourceFormat ||
    detectFormat(input.sourcePath) !== input.sourceFormat
  ) {
    throw new Error('The file type changed since it was imported')
  }

  // Re-read and hash at commit time. This closes the window between preview
  // and save in which another process could swap the file.
  const info = await stat(input.sourcePath)
  if (!info.isFile() || info.size === 0 || info.size > MAX_BYTES) {
    throw new Error('The file changed since it was imported. Import it again.')
  }
  const buffer = await readFile(input.sourcePath)
  if (buffer.byteLength > MAX_BYTES || digestOf(buffer) !== picked.sha256) {
    throw new Error('The file changed since it was imported. Import it again.')
  }

  const id = randomUUID()
  const directory = join(app.getPath('userData'), 'resumes')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  await chmod(directory, 0o700).catch(() => undefined)

  const destination = join(directory, `${id}.${input.sourceFormat}`)
  await writeFile(destination, buffer, { mode: 0o600, flag: 'wx' })

  let variant
  try {
    variant = createResumeVariant(requireDatabase(), {
      id,
      name: input.name,
      sourceFormat: input.sourceFormat,
      sourcePath: destination,
      isDefault: false,
      blocks: input.blocks,
      now: new Date().toISOString()
    })
  } catch (cause) {
    await unlink(destination).catch(() => undefined)
    throw cause
  }

  pickedFiles.delete(input.sourcePath)

  return { variant, blocks: listResumeBlocks(requireDatabase(), id) }
}

export async function removeResumeFile(sourcePath: string | null): Promise<void> {
  if (!sourcePath) return

  const directory = join(app.getPath('userData'), 'resumes')
  if (!sourcePath.startsWith(`${directory}${sep}`)) return

  await unlink(sourcePath).catch(() => undefined)
}
