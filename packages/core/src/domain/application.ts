import { z } from 'zod'
import { isoDateTime, uuid } from './common'

/**
 * Application Assist never submits. It reads a live form through the
 * accessibility tree, proposes values from the profile or the answer bank,
 * and writes only the fields the user approved.
 */
export const applicationFieldType = z.enum([
  'text',
  'email',
  'tel',
  'url',
  'number',
  'date',
  'textarea',
  'select',
  'checkbox',
  'radio',
  'file',
  'unsupported'
])
export type ApplicationFieldType = z.infer<typeof applicationFieldType>

/** Where a proposed value came from. No proposal is ever source-less. */
export const applicationProvenance = z.enum([
  'profile',
  'answer_bank',
  'generated',
  'resume',
  'none'
])
export type ApplicationProvenance = z.infer<typeof applicationProvenance>

export const applicationFieldState = z.enum([
  'proposed',
  'approved',
  'rejected',
  'filled',
  'failed',
  'blocked',
  'manual'
])
export type ApplicationFieldState = z.infer<typeof applicationFieldState>

export const applicationSessionStatus = z.enum([
  'open',
  'mapped',
  'filling',
  'filled',
  'closed',
  'failed'
])
export type ApplicationSessionStatus = z.infer<typeof applicationSessionStatus>

export const applicationOption = z
  .object({
    value: z.string().max(500),
    label: z.string().max(500)
  })
  .strict()
export type ApplicationOption = z.infer<typeof applicationOption>

/** A control read from the live page, before any value is proposed. */
export const applicationFormField = z
  .object({
    backendNodeId: z.number().int().positive(),
    nodeId: z.string().min(1),
    label: z.string().max(500),
    groupLabel: z.string().max(500).nullable(),
    fieldType: applicationFieldType,
    required: z.boolean(),
    options: z.array(applicationOption).max(500),
    name: z.string().max(200).nullable(),
    autocomplete: z.string().max(100).nullable(),
    placeholder: z.string().max(500).nullable(),
    helpText: z.string().max(1000).nullable(),
    maxLength: z.number().int().positive().nullable(),
    checked: z.boolean().nullable()
  })
  .strict()
export type ApplicationFormField = z.infer<typeof applicationFormField>

export const applicationField = z
  .object({
    id: uuid,
    sessionId: uuid,
    backendNodeId: z.number().int().positive(),
    nodeId: z.string().min(1),
    label: z.string().max(500),
    groupLabel: z.string().max(500).nullable(),
    fieldType: applicationFieldType,
    required: z.boolean(),
    options: z.array(applicationOption).max(500),
    proposedValue: z.string().max(8000).nullable(),
    provenance: applicationProvenance,
    sourceLabel: z.string().max(500).nullable(),
    confidence: z.number().min(0).max(1),
    state: applicationFieldState,
    reason: z.string().max(1000).nullable(),
    filledAt: isoDateTime.nullable(),
    createdAt: isoDateTime,
    updatedAt: isoDateTime
  })
  .strict()
export type ApplicationField = z.infer<typeof applicationField>

/** A mapped control before it is written to the database. */
export const applicationFieldProposal = applicationField.omit({
  id: true,
  sessionId: true,
  filledAt: true,
  createdAt: true,
  updatedAt: true
})
export type ApplicationFieldProposal = z.infer<typeof applicationFieldProposal>

export const applicationFieldCounts = z
  .object({
    mapped: z.number().int().nonnegative(),
    proposed: z.number().int().nonnegative(),
    approved: z.number().int().nonnegative(),
    rejected: z.number().int().nonnegative(),
    filled: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    blocked: z.number().int().nonnegative(),
    manual: z.number().int().nonnegative()
  })
  .strict()
export type ApplicationFieldCounts = z.infer<typeof applicationFieldCounts>

export const applicationMapReport = z
  .object({
    model: z.string().nullable(),
    path: z.string().nullable(),
    local: z.number().int().nonnegative(),
    copilot: z.number().int().nonnegative(),
    blocked: z.number().int().nonnegative(),
    manual: z.number().int().nonnegative(),
    warnings: z.array(z.string().max(500)).max(20),
    promptTokens: z.number().int().nonnegative(),
    completionTokens: z.number().int().nonnegative()
  })
  .strict()
export type ApplicationMapReport = z.infer<typeof applicationMapReport>

export const applicationSession = z
  .object({
    id: uuid,
    jobId: uuid,
    url: z.url(),
    pageTitle: z.string().max(500).nullable(),
    profileHash: z.string(),
    status: applicationSessionStatus,
    model: z.string(),
    mapReport: applicationMapReport,
    createdAt: isoDateTime,
    updatedAt: isoDateTime
  })
  .strict()
export type ApplicationSession = z.infer<typeof applicationSession>

export const applicationAuditAction = z.enum([
  'session_opened',
  'session_closed',
  'session_failed',
  'navigation',
  'navigation_blocked',
  'window_blocked',
  'download_blocked',
  'snapshot',
  'mapped',
  'approved',
  'rejected',
  'field_reset',
  'fill_started',
  'filled',
  'fill_failed',
  'mark_applied'
])
export type ApplicationAuditAction = z.infer<typeof applicationAuditAction>

export const applicationAuditEvent = z
  .object({
    id: uuid,
    sessionId: uuid,
    fieldId: uuid.nullable(),
    action: applicationAuditAction,
    detail: z.record(z.string(), z.unknown()),
    createdAt: isoDateTime
  })
  .strict()
export type ApplicationAuditEvent = z.infer<typeof applicationAuditEvent>

/** The tracking row. `applied_at` is only set by an explicit user action. */
export const applicationStatus = z.enum([
  'prepared',
  'applied',
  'interviewing',
  'offer',
  'rejected',
  'withdrawn'
])
export type ApplicationStatus = z.infer<typeof applicationStatus>

export const applicationRecord = z
  .object({
    id: uuid,
    jobId: uuid,
    status: applicationStatus,
    appliedAt: isoDateTime.nullable(),
    resumeVariantId: uuid.nullable(),
    coverLetterId: uuid.nullable(),
    notes: z.string().nullable(),
    createdAt: isoDateTime,
    updatedAt: isoDateTime
  })
  .strict()
export type ApplicationRecord = z.infer<typeof applicationRecord>

/** Reusable answers to questions every form asks. */
export const applicationAnswer = z
  .object({
    id: uuid,
    question: z.string().min(1).max(500),
    answer: z.string().min(1).max(8000),
    tags: z.array(z.string().min(1).max(60)).max(20),
    createdAt: isoDateTime,
    updatedAt: isoDateTime
  })
  .strict()
export type ApplicationAnswer = z.infer<typeof applicationAnswer>

export const applicationAnswerDraft = applicationAnswer.omit({
  id: true,
  createdAt: true,
  updatedAt: true
})
export type ApplicationAnswerDraft = z.input<typeof applicationAnswerDraft>
