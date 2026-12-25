import React from 'react';
import { CHROME_ROW, DRAG } from './WindowChrome.js';

interface PaneToolbarProps {
  /** The terminals as tabs; before them the traffic lights' room and the sidebar button while the sidebar is closed. */
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
}

/** The terminal panel's header and the window's top edge: the open terminals and the app tools. */
export const PaneToolbar: React.FC<PaneToolbarProps> = ({ leading, trailing }) => (
  <div className={`${CHROME_ROW} flex items-center justify-between gap-3 pr-3 select-none`} style={DRAG}>
    <div className="flex items-center gap-1 min-w-0">{leading}</div>
    <div className="flex items-center flex-shrink-0">{trailing}</div>
  </div>
);
