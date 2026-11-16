import type { ApplicationFieldType, ApplicationFormField, ApplicationOption } from '@job-ai/core'

import { readFrameTrees, type AxNode, type AxValue, type CdpClient } from './application-cdp'

interface DomMetadata {
  tag: string
  type: string
  name: string | null
  autocomplete: string | null
  placeholder: string | null
  required: boolean
  disabled: boolean
  readOnly: boolean
  maxLength: number | null
  options: ApplicationOption[]
  labels: string[]
  groupLabel: string | null
  helpText: string | null
  visible: boolean
  checked: boolean | null
  contentEditable: boolean
  role: string | null
  pseudo: string | null
}

export interface ApplicationSnapshot {
  fields: ApplicationFormField[]
  warnings: string[]
}

const CONTROL_ROLES = new Set([
  'textbox',
  'searchbox',
  'combobox',
  'checkbox',
  'radio',
  'spinbutton',
  'switch',
  'listbox',
  'Date',
  'button'
])

const METADATA_FUNCTION = `function () {
  const el = this;
  if (!el || !el.tagName) return null;
  const tag = el.tagName.toLowerCase();
  const type = String(el.getAttribute('type') || '').toLowerCase();
  const css = getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const text = (node) => node && node.textContent ? node.textContent.replace(/\\s+/g, ' ').trim() : '';
  const labels = [];
  if (el.labels) for (const label of el.labels) labels.push(text(label));
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    for (const id of labelledBy.split(/\\s+/)) {
      const node = document.getElementById(id);
      if (node) labels.push(text(node));
    }
  }
  let groupLabel = null;
  const group = el.closest('[role="radiogroup"], fieldset, [role="group"]');
  if (group) {
    const legend = group.querySelector('legend');
    groupLabel = text(legend) || group.getAttribute('aria-label') || null;
    if (!groupLabel) {
      const groupLabelledBy = group.getAttribute('aria-labelledby');
      if (groupLabelledBy) {
        const parts = [];
        for (const id of groupLabelledBy.split(/\\s+/)) {
          const node = document.getElementById(id);
          if (node) parts.push(text(node));
        }
        groupLabel = parts.filter(Boolean).join(' ') || null;
      }
    }
    // Some forms (Ashby) use a bare fieldset with the question in a heading
    // element and no legend/aria-label. Take the first child that carries text
    // but no controls, so option rows are never mistaken for the question.
    if (!groupLabel && group.tagName === 'FIELDSET') {
      for (const child of group.children) {
        if (child.querySelector('input, select, textarea, button')) continue;
        if (child.tagName === 'LABEL' && child.control) continue;
        const value = text(child);
        if (value && value.length <= 300) {
          groupLabel = value;
          break;
        }
      }
    }
  }
  const describedBy = el.getAttribute('aria-describedby');
  const help = [];
  if (describedBy) {
    for (const id of describedBy.split(/\\s+/)) {
      const node = document.getElementById(id);
      if (node) help.push(text(node));
    }
  }
  const title = el.getAttribute('title');
  if (title) help.push(text(title));
  const options = [];
  if (tag === 'select') {
    for (const option of el.options) {
      if (option.disabled) continue;
      options.push({ value: String(option.value), label: text(option) });
    }
  }
  const listId = el.getAttribute('list');
  if (listId) {
    const list = document.getElementById(listId);
    if (list) {
      for (const option of list.querySelectorAll('option')) {
        options.push({ value: String(option.value || ''), label: text(option) });
      }
    }
  }
  const rawMax = el.getAttribute('maxlength');
  const maxLength = rawMax !== null && rawMax !== '' && Number.isFinite(Number(rawMax))
    ? Number(rawMax)
    : null;
  const visible = css.display !== 'none' && css.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
  return {
    tag,
    type,
    name: el.getAttribute('name'),
    autocomplete: el.getAttribute('autocomplete'),
    placeholder: el.getAttribute('placeholder'),
    required: el.required === true || el.getAttribute('aria-required') === 'true',
    disabled: el.disabled === true || el.getAttribute('aria-disabled') === 'true',
    readOnly: el.readOnly === true || el.getAttribute('aria-readonly') === 'true',
    maxLength,
    options,
    labels: labels.filter(Boolean),
    groupLabel,
    helpText: help.filter(Boolean).join(' ').slice(0, 1000) || null,
    visible,
    checked: typeof el.checked === 'boolean' ? el.checked : null,
    contentEditable: el.isContentEditable === true,
    role: el.getAttribute('role'),
    pseudo: el.getAttribute('pseudo')
  };
}`

const FILL_FUNCTION = `function (value, fieldType, expectedLabel, expectedGroup) {
  const el = this;
  if (!el || !el.tagName) return { ok: false, reason: 'The control is no longer on the page', actual: null };
  const tag = el.tagName.toLowerCase();
  const type = String(el.getAttribute('type') || '').toLowerCase();
  const norm = (input) => String(input || '').toLowerCase().replace(/\\s+/g, ' ').trim();
  const text = (node) => node && node.textContent ? node.textContent.replace(/\\s+/g, ' ').trim() : '';
  const clip = (input) => norm(input).slice(0, 500);

  const labelCandidates = [];
  const aria = norm(el.getAttribute('aria-label'));
  if (aria) labelCandidates.push(aria);
  if (el.labels) for (const label of el.labels) labelCandidates.push(norm(label.textContent));
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    for (const id of labelledBy.split(/\\s+/)) {
      const node = document.getElementById(id);
      if (node) labelCandidates.push(norm(text(node)));
    }
  }
  const placeholder = norm(el.getAttribute('placeholder'));
  const nameAttr = norm(el.getAttribute('name'));
  const titleAttr = norm(el.getAttribute('title'));

  const wantedLabel = clip(expectedLabel);
  if (wantedLabel && wantedLabel !== 'unlabelled field') {
    // Match the same priority the mapper used: accessible labels and
    // placeholder first, name only when nothing better exists. A page that
    // changes the visible question but keeps the name attribute must fail.
    const candidates = labelCandidates.some(Boolean) || placeholder
      ? [...labelCandidates, placeholder].filter(Boolean)
      : [nameAttr, titleAttr].filter(Boolean);
    if (!candidates.some((candidate) => clip(candidate) === wantedLabel)) {
      return { ok: false, reason: 'The control label changed since it was mapped', actual: labelCandidates[0] || placeholder || nameAttr || null };
    }
  }

  const groupText = () => {
    const group = el.closest('[role="radiogroup"], fieldset, [role="group"]');
    if (!group) return '';
    const legend = group.querySelector('legend');
    let found = norm(text(legend)) || norm(group.getAttribute('aria-label'));
    if (!found) {
      const ids = group.getAttribute('aria-labelledby');
      if (ids) {
        const parts = [];
        for (const id of ids.split(/\\s+/)) {
          const node = document.getElementById(id);
          if (node) parts.push(text(node));
        }
        found = norm(parts.filter(Boolean).join(' '));
      }
    }
    if (!found && group.tagName === 'FIELDSET') {
      for (const child of group.children) {
        if (child.querySelector('input, select, textarea, button')) continue;
        if (child.tagName === 'LABEL' && child.control) continue;
        const candidate = norm(text(child));
        if (candidate && candidate.length <= 300) { found = candidate; break; }
      }
    }
    return found;
  };

  const wantedGroup = clip(expectedGroup);
  if (wantedGroup) {
    const actualGroup = groupText();
    if (actualGroup && clip(actualGroup) !== wantedGroup) {
      return { ok: false, reason: 'The control group changed since it was mapped', actual: actualGroup };
    }
  }

  if (fieldType === 'select') {
    if (tag !== 'select') return { ok: false, reason: 'The control is no longer a select', actual: null };
    const wanted = norm(value);
    let option = Array.from(el.options).find((entry) => norm(entry.value) === wanted || norm(entry.text) === wanted);
    if (!option) {
      option = Array.from(el.options).find((entry) => {
        const label = norm(entry.text);
        return label.length >= 3 && (label.includes(wanted) || wanted.includes(label));
      });
    }
    if (!option) return { ok: false, reason: 'No matching option is present now', actual: null };
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    setter.call(el, option.value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: el.value === option.value, reason: el.value === option.value ? null : 'The browser rejected the option', actual: norm(option.text) };
  }

  if (fieldType === 'checkbox' || fieldType === 'radio') {
    if (tag !== 'input' || type !== fieldType) {
      return { ok: false, reason: 'The control is no longer a ' + fieldType, actual: null };
    }
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked').set;
    setter.call(el, true);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: el.checked === true, reason: el.checked === true ? null : 'The browser rejected the checked state', actual: el.checked ? 'checked' : 'unchecked' };
  }

  const allowedTypes = {
    text: ['', 'text', 'search'],
    email: ['email'],
    tel: ['tel'],
    url: ['url'],
    number: ['number'],
    date: ['date']
  };
  const expectedTypes = allowedTypes[fieldType];
  if (fieldType === 'textarea') {
    if (tag !== 'textarea') return { ok: false, reason: 'The control is no longer a text area', actual: null };
  } else {
    if (!expectedTypes) {
      return { ok: false, reason: 'This control type cannot be filled automatically', actual: null };
    }
    if (tag !== 'input') return { ok: false, reason: 'The control is no longer a text input', actual: null };
    if (!expectedTypes.includes(type)) {
      return { ok: false, reason: 'The input type changed since it was mapped', actual: type || 'text' };
    }
  }
  const proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  setter.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  const actual = String(el.value || '').slice(0, 300);
  return { ok: el.value === value, reason: el.value === value ? null : 'The browser normalised or rejected the value', actual };
}`

function textOf(value: AxValue | undefined): string {
  return typeof value?.value === 'string' ? value.value.trim() : ''
}

function property(node: AxNode, name: string): unknown {
  return node.properties?.find((entry) => entry.name === name)?.value?.value
}

const GROUP_ROLES = new Set(['radiogroup', 'group', 'fieldset', 'list'])

/**
 * Option labels ("Man", "Asian or Asian American") say nothing on their own.
 * Walk up the AX tree to the named group so a demographic question is still
 * recognised as demographic.
 */
function axGroupLabel(node: AxNode, byId: Map<string, AxNode>): string | null {
  let parentId = node.parentId
  for (let depth = 0; parentId && depth < 8; depth += 1) {
    const parent = byId.get(parentId)
    if (!parent) return null
    if (!parent.ignored && GROUP_ROLES.has(textOf(parent.role))) {
      const name = textOf(parent.name)
      if (name) return name
    }
    parentId = parent.parentId
  }
  return null
}

async function resolve(client: CdpClient, backendNodeId: number): Promise<string | null> {
  const result = (await client.sendCommand('DOM.resolveNode', { backendNodeId })) as {
    object?: { objectId?: string }
  }
  return result.object?.objectId ?? null
}

async function call<T>(
  client: CdpClient,
  objectId: string,
  functionDeclaration: string,
  args: { value: unknown }[]
): Promise<T | null> {
  const result = (await client.sendCommand('Runtime.callFunctionOn', {
    objectId,
    functionDeclaration,
    returnByValue: true,
    awaitPromise: false,
    arguments: args
  })) as {
    result?: { value?: T }
    exceptionDetails?: unknown
  }
  if (result.exceptionDetails) return null
  return result.result?.value ?? null
}

function fieldTypeOf(meta: DomMetadata): ApplicationFieldType | null {
  if (meta.contentEditable) return 'unsupported'
  if (meta.role === 'combobox' && meta.tag !== 'select') return 'unsupported'
  if (meta.tag === 'select') return 'select'
  if (meta.tag === 'textarea') return 'textarea'
  if (meta.tag !== 'input') return 'unsupported'
  switch (meta.type) {
    case '':
    case 'text':
    case 'search':
      return 'text'
    case 'email':
      return 'email'
    case 'tel':
      return 'tel'
    case 'url':
      return 'url'
    case 'number':
      return 'number'
    case 'date':
      return 'date'
    case 'checkbox':
      return 'checkbox'
    case 'radio':
      return 'radio'
    case 'file':
      return 'file'
    case 'password':
    case 'hidden':
    case 'submit':
    case 'button':
    case 'reset':
    case 'image':
      return null
    default:
      return 'unsupported'
  }
}

export async function readApplicationForm(client: CdpClient): Promise<ApplicationSnapshot> {
  const warnings: string[] = []
  await client.sendCommand('Accessibility.enable')
  await client.sendCommand('DOM.enable')
  await client.sendCommand('Runtime.enable')

  const { frames, unreadableFrames } = await readFrameTrees(client)
  const totalNodes = frames.reduce((sum, frame) => sum + frame.nodes.length, 0)
  if (totalNodes === 0) {
    return { fields: [], warnings: ['The page returned no accessibility tree'] }
  }

  const fields: ApplicationFormField[] = []
  const seen = new Set<number>()

  for (const frame of frames) {
    const byId = new Map(frame.nodes.map((node) => [node.nodeId, node]))
    for (const node of frame.nodes) {
      if (node.ignored) continue
      const role = textOf(node.role)
      if (!CONTROL_ROLES.has(role)) continue
      const backendNodeId = node.backendDOMNodeId
      if (!backendNodeId || seen.has(backendNodeId)) continue
      seen.add(backendNodeId)

      try {
        const objectId = await resolve(client, backendNodeId)
        if (!objectId) continue
        const meta = await call<DomMetadata>(client, objectId, METADATA_FUNCTION, [])
        if (!meta || !meta.visible || meta.disabled || meta.readOnly) continue
        const fieldType = fieldTypeOf(meta)
        if (!fieldType) continue
        // A button role is only interesting when it represents a file picker.
        if (role === 'button' && fieldType !== 'file') continue
        // Chrome exposes the inner day/month/year pieces of a date input as
        // pseudo-elements with role="spinbutton". They are not fields a user
        // can answer, and filling them would not set the real date input.
        if (meta.pseudo !== null) continue
        const nativeControl =
          meta.tag === 'input' || meta.tag === 'select' || meta.tag === 'textarea'
        if (!nativeControl && !meta.contentEditable && !meta.role) continue

        const axName = textOf(node.name)
        const label =
          axName ||
          meta.labels[0] ||
          meta.placeholder?.trim() ||
          meta.name?.trim() ||
          'Unlabelled field'
        const groupLabel =
          fieldType === 'radio' || fieldType === 'checkbox'
            ? (axGroupLabel(node, byId) ?? meta.groupLabel)
            : null
        const required = property(node, 'required') === true || meta.required
        const checked = property(node, 'checked')
        fields.push({
          backendNodeId,
          nodeId: node.nodeId,
          label: label.slice(0, 500),
          groupLabel: groupLabel ? groupLabel.slice(0, 500) : null,
          fieldType,
          required,
          options: meta.options.slice(0, 500),
          name: meta.name ? meta.name.slice(0, 200) : null,
          autocomplete: meta.autocomplete ? meta.autocomplete.slice(0, 100) : null,
          placeholder: meta.placeholder ? meta.placeholder.slice(0, 500) : null,
          helpText: meta.helpText ? meta.helpText.slice(0, 1000) : null,
          maxLength: meta.maxLength,
          checked: typeof checked === 'boolean' ? checked : meta.checked
        })
      } catch {
        warnings.push('One control could not be inspected and was skipped')
        if (warnings.length >= 10) break
      }
    }
    if (warnings.length >= 10) break
  }

  if (fields.length === 0 && unreadableFrames > 0) {
    warnings.push(
      'A form inside an embedded frame could not be inspected. Open the employer’s application page directly.'
    )
  }

  return { fields, warnings }
}

export interface FillTarget {
  backendNodeId: number
  fieldType: ApplicationFieldType
  value: string
  /** The label and group observed at mapping time. Verified again before writing. */
  label: string
  groupLabel: string | null
}

export interface FillOutcome {
  ok: boolean
  reason: string | null
  actual: string | null
}

export async function fillApplicationField(
  client: CdpClient,
  target: FillTarget
): Promise<FillOutcome> {
  try {
    const objectId = await resolve(client, target.backendNodeId)
    if (!objectId) {
      return { ok: false, reason: 'The control is no longer on the page', actual: null }
    }
    const result = await call<FillOutcome>(client, objectId, FILL_FUNCTION, [
      { value: target.value },
      { value: target.fieldType },
      { value: target.label },
      { value: target.groupLabel ?? '' }
    ])
    return result ?? { ok: false, reason: 'The fill script did not return a result', actual: null }
  } catch (cause) {
    return {
      ok: false,
      reason: cause instanceof Error ? cause.message : String(cause),
      actual: null
    }
  }
}
