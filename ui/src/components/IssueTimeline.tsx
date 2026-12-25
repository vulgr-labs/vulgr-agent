import React from 'react';
import { motion } from 'motion/react';
import { Bot, ExternalLink, History, MessageSquare, Tag, UserRound } from 'lucide-react';
import type { RepositoryIssue } from '../../../src/types/subchat.js';
import { Person } from './GitParts.js';
import {
  CARD_ROW, CARD_RULE, Description, Fact, FACE, HEAD, LabelChip, Labels, type Lane, LINE, LINES, outsideCard, primaryButton, RailCard, RailEmpty, rowTimes, since, TRUNK, useFoldKey, useNow, useWidth,
} from './RepositoryParts.js';
import { ToolButton } from './ToolParts.js';

/* The project's open issues as stops on one line, the newest first; one unfolds into what it says. */

const LANES: Lane[] = [{ key: 'issues', x: TRUNK }];
const LEFT = TRUNK + 60;

export function IssueTimeline({ issues, open, tr, canDelegate, onOpenIssue, onDelegate, onOpen }: {
  issues: RepositoryIssue[];
  /** The issue whose card is open. */
  open: number | null;
  tr: boolean;
  canDelegate: boolean;
  onOpenIssue: (number: number | null) => void;
  onDelegate: (issue: RepositoryIssue) => void;
  onOpen: (url: string) => void;
}) {
  const host = React.useRef<HTMLDivElement>(null);
  const width = useWidth(host);
  const now = useNow(20_000);
  useFoldKey(open !== null, () => onOpenIssue(null));
  const narrow = width > 0 && width < 700;
  const times = rowTimes(issues.map((issue) => issue.createdAt), now, tr);
  const quiet = issues.filter((issue) => !issue.assignees.length).length;

  return (
    <div ref={host} className="relative" onClick={(e) => { if (open !== null && outsideCard(e)) onOpenIssue(null); }}>
      <div className="relative flex items-start" style={{ height: HEAD, paddingLeft: LEFT }}>
        <span className="absolute bottom-0 top-0 w-0.5 -translate-x-1/2" style={{ left: TRUNK, background: 'color-mix(in srgb, var(--fg-overlay) 60%, var(--popover))' }} aria-hidden />
        <span className="flex h-10 min-w-0 flex-1 items-center justify-between gap-3">
          <span className="truncate text-zinc-100">{tr ? 'Açık issue’lar' : 'Open issues'}</span>
          {quiet > 0 && <span className="truncate text-[12px] tabular-nums text-zinc-500">{tr ? `${quiet} tanesi kimseye atanmamış` : `${quiet} without an assignee`}</span>}
        </span>
      </div>
      {!issues.length && <RailEmpty title={tr ? 'Açık issue yok' : 'No open issues'} hint={tr ? 'GitHub’da açılan issue’lar burada görünür, istersen ajana verirsin.' : 'Issues opened on GitHub show up here, ready to hand to an agent.'} />}
      <ul aria-label={tr ? 'Açık issue’lar' : 'Open issues'}>
        {issues.map((issue, i) => {
          const active = issue.number === open;
          const who = issue.author ?? (tr ? 'Biri' : 'Someone');
          const color = issue.labels.find((label) => label.color)?.color;
          return (
            <RailCard
              key={issue.number} id={'issue-' + issue.number} x={TRUNK} left={LEFT} color="#3fa37a" stop={color && `color-mix(in srgb, ${color} 82%, var(--fg-overlay))`} time={times[i]} row={i} lanes={LANES}
              open={active} aside={open !== null && !active} tr={tr}
              face={<Person name={who} src={issue.avatar} size={FACE} className="ring-1 ring-fg/[0.12] ring-offset-2 ring-offset-popover" />}
              title={issue.title}
              note={<span className="truncate">{tr ? `${who} açtı` : `${who} opened this`} · #{issue.number}</span>}
              openNote={<span className="truncate">{tr ? `${who} ${since(issue.createdAt, tr)} açtı` : `${who} opened this ${since(issue.createdAt, tr)}`} · #{issue.number}</span>}
              side={
                <>
                  {!narrow && <Labels labels={issue.labels} most={2} />}
                  {issue.comments > 0 && <span className="flex items-center gap-1.5 text-[12px] tabular-nums text-zinc-500" title={tr ? `${issue.comments} yorum` : `${issue.comments} comments`}><MessageSquare size={13} aria-hidden />{issue.comments}</span>}
                </>
              }
              onToggle={() => onOpenIssue(active ? null : issue.number)}
            >
              <motion.div variants={LINES} initial="hidden" animate="shown">
                {issue.body
                  ? <motion.div variants={LINE} className="pb-3"><Description body={issue.body} summary={issue.summary} tr={tr} /></motion.div>
                  : <motion.p variants={LINE} className="pb-3 text-zinc-500">{tr ? 'Açıklama yazılmamış.' : 'No description.'}</motion.p>}
                {!!issue.labels.length && <motion.div variants={LINE} className="flex flex-wrap items-center gap-1.5 pb-3">{issue.labels.map((label) => <LabelChip key={label.name} label={label} />)}</motion.div>}
                <motion.dl variants={LINE} className={`${CARD_RULE} grid grid-cols-2 gap-x-6 py-2`}>
                  <Fact label={tr ? 'Kimde' : 'Assigned'} icon={<UserRound className={issue.assignees.length ? 'text-[#5b8def]' : 'text-zinc-500'} />} title={issue.assignees.join(', ')}>{issue.assignees.join(', ') || (tr ? 'Kimsede değil' : 'No one')}</Fact>
                  <Fact label={tr ? 'Yorumlar' : 'Comments'} icon={<MessageSquare className="text-zinc-500" />}>{issue.comments}</Fact>
                  <Fact label={tr ? 'Son hareket' : 'Last change'} icon={<History className="text-zinc-500" />}>{since(issue.updatedAt, tr)}</Fact>
                  <Fact label={tr ? 'Etiketler' : 'Labels'} icon={<Tag className="text-zinc-500" />}>{issue.labels.length || (tr ? 'Yok' : 'None')}</Fact>
                </motion.dl>
                <motion.div variants={LINE} className="flex items-center gap-2 pb-4 pt-1.5">
                  {canDelegate && <ToolButton onClick={() => onDelegate(issue)} className={`h-8 px-3.5 ${primaryButton}`}><Bot />{tr ? 'Ajana ver' : 'Give to an agent'}</ToolButton>}
                  <ToolButton onClick={() => onOpen(issue.url)} className="h-8 px-3.5"><ExternalLink />{tr ? 'GitHub’da aç' : 'Open on GitHub'}</ToolButton>
                </motion.div>
              </motion.div>
            </RailCard>
          );
        })}
      </ul>
      {!!issues.length && <span className="block w-0.5 -translate-x-1/2" style={{ marginLeft: TRUNK, height: CARD_ROW / 2, background: 'linear-gradient(to bottom, color-mix(in srgb, var(--fg-overlay) 60%, var(--popover)), transparent)' }} aria-hidden />}
    </div>
  );
}
