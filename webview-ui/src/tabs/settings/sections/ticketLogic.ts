import type { ContextUpdate, WorkspaceContext } from '@api-types';

const MAX_LINK_LENGTH = 2048;
const HTTP_URL_PATTERN = /^https?:\/\/[^/?#]/i;
const FORBIDDEN_LINK_CHARACTERS = /[\s\u0000-\u001f\u007f-\u009f\\<>"]/;
const TEXT_FIELDS = ['ticket_name', 'context', 'notes', 'link'] as const;

export type LinkProblem = 'invalid' | 'tooLong';

function isParsableUrl(url: string): boolean {
  try {
    return new URL(url).hostname !== '';
  } catch {
    return false;
  }
}

export function findLinkProblem(link: string): LinkProblem | undefined {
  const trimmed = link.trim();
  if (trimmed === '') {
    return undefined;
  }
  if ([...trimmed].length > MAX_LINK_LENGTH) {
    return 'tooLong';
  }
  const isValid = HTTP_URL_PATTERN.test(trimmed) && !FORBIDDEN_LINK_CHARACTERS.test(trimmed) && isParsableUrl(trimmed);
  return isValid ? undefined : 'invalid';
}

function isSameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export function changedContextFields(saved: WorkspaceContext, draft: WorkspaceContext): ContextUpdate {
  const update: ContextUpdate = {};
  for (const field of TEXT_FIELDS) {
    const value = draft[field];
    if (value !== undefined && value !== saved[field]) {
      update[field] = value;
    }
  }
  if (!isSameList(saved.refs, draft.refs)) {
    update.refs = [...draft.refs];
  }
  return update;
}
