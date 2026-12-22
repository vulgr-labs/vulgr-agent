import React from 'react';
import { themeSwatch, type ThemeDef } from '../themes.js';

/** A miniature of the app in a theme: sidebar, header row, a few lines of code in its colors. */
export const ThemeMiniature: React.FC<{ def: ThemeDef; className?: string }> = ({ def, className = '' }) => {
  const c = themeSwatch(def);
  const bar = (w: string, color: string, extra?: React.CSSProperties) => (
    <span className="h-[4px] rounded-full" style={{ width: w, background: color, ...extra }} />
  );
  return (
    <div className={`flex h-full ${className}`} style={{ background: c.bg }} aria-hidden="true">
      <div className="w-[28%] flex flex-col gap-[5px] p-2" style={{ background: c.side, borderRight: `1px solid ${c.line}` }}>
        {bar('75%', c.muted)}
        {bar('50%', c.muted, { opacity: 0.6 })}
        {bar('65%', c.muted, { opacity: 0.6 })}
      </div>
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="h-[14px] flex items-center px-2" style={{ borderBottom: `1px solid ${c.line}` }}>
          {bar('28%', c.muted)}
        </div>
        <div className="flex-1 flex flex-col gap-[5px] p-2">
          <span className="flex gap-[4px]">
            {bar('22%', def.syntax.keyword)}
            {bar('34%', def.syntax.fn)}
          </span>
          <span className="flex gap-[4px] pl-[10%]">
            {bar('18%', def.syntax.type)}
            {bar('40%', def.syntax.string)}
          </span>
          <span className="flex gap-[4px] pl-[10%]">{bar('46%', def.syntax.comment)}</span>
          <span className="flex gap-[4px]">
            {bar('14%', def.syntax.number)}
            {bar('30%', c.text)}
          </span>
        </div>
      </div>
    </div>
  );
};
