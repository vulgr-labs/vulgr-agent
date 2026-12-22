export type ReviewVerdict = 'approved' | 'rejected' | 'skipped';

/** Read the last explicit verdict, including the older STATUS and CHANGES forms. */
export function parseReviewVerdict(output: string): ReviewVerdict {
  const plain = output.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '');
  let verdict: ReviewVerdict = 'skipped';
  for (const [, word] of plain.matchAll(/^[ \t]*(?:VERDICT|STATUS):[ \t]*(APPROVED|REJECTED|CHANGES)\b[ \t]*(?::[^\r\n]*)?$/gim)) {
    verdict = word.toUpperCase() === 'APPROVED' ? 'approved' : 'rejected';
  }
  return verdict;
}

export const REVIEW_VERDICT_INSTRUCTION =
  'End your reply with exactly one line: "VERDICT: APPROVED" or "VERDICT: REJECTED: <reason>".';
