import React from 'react';
import { Check, ImagePlus, Ban, X } from 'lucide-react';
import { BACKDROPS } from '../backdrops.js';

/**
 * A grid of built-in pictures plus "your own picture" (and "none" for the app backdrop).
 * Used for the profile banner and for the backdrop behind the app.
 */
export const BackdropPicker: React.FC<{
  value: string;
  /** The picked picture, if any, as a data URL. */
  image: string | null;
  onChange: (id: string) => void;
  onUpload: () => void;
  onRemoveImage: () => void;
  allowNone?: boolean;
  accent: string;
  isTr: boolean;
}> = ({ value, image, onChange, onUpload, onRemoveImage, allowNone, accent, isTr }) => {
  const tile = (selected: boolean) =>
    `group/tile relative aspect-[16/10] rounded-[10px] overflow-hidden border transition-[border-color,transform] duration-200 hover:-translate-y-px [contain:strict] [transform:translateZ(0)] ${
      selected ? 'border-transparent' : 'border-white/10 hover:border-white/25'
    }`;
  const ring = (selected: boolean) =>
    selected ? { boxShadow: `0 0 0 2px ${accent}, 0 6px 18px -8px ${accent}` } : undefined;
  const mark = (
    <span className="absolute top-1.5 right-1.5 w-[18px] h-[18px] rounded-full flex items-center justify-center text-white" style={{ background: accent }}>
      <Check size={11} strokeWidth={3} />
    </span>
  );

  return (
    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
      {allowNone && (
        <button type="button" onClick={() => onChange('none')} className={`${tile(value === 'none')} bg-base-inset`} style={ring(value === 'none')}>
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-[11px] text-zinc-500">
            <Ban size={14} />
            {isTr ? 'Yok' : 'None'}
          </span>
          {value === 'none' && mark}
        </button>
      )}
      {BACKDROPS.map((b) => (
        <button
          key={b.id}
          type="button"
          onClick={() => onChange(b.id)}
          title={isTr ? b.name.tr : b.name.en}
          className={tile(value === b.id)}
          style={{ background: b.css, ...ring(value === b.id) }}
        >
          <span className="absolute inset-x-0 bottom-0 px-2 py-1 text-left text-[10.5px] font-medium text-white/85 bg-gradient-to-t from-black/50 to-transparent">
            {isTr ? b.name.tr : b.name.en}
          </span>
          {value === b.id && mark}
        </button>
      ))}
      <div className="relative">
        <button
          type="button"
          onClick={() => (image ? onChange('image') : onUpload())}
          className={`${tile(value === 'image')} w-full ${image ? '' : 'border-dashed bg-base-inset'}`}
          style={{ ...(image ? { background: `center / cover no-repeat url("${image}")` } : {}), ...ring(value === 'image') }}
        >
          {!image && (
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-[11px] text-zinc-400">
              <ImagePlus size={15} />
              {isTr ? 'Görsel yükle' : 'Upload image'}
            </span>
          )}
          {value === 'image' && image && mark}
        </button>
        {image && (
          <div className="absolute bottom-1.5 left-1.5 flex gap-1">
            <button
              type="button"
              onClick={onUpload}
              className="h-5 px-1.5 rounded-[5px] bg-black/70 text-[10px] text-white/90 hover:bg-black/80"
            >
              {isTr ? 'Değiştir' : 'Change'}
            </button>
            <button
              type="button"
              onClick={onRemoveImage}
              title={isTr ? 'Görseli kaldır' : 'Remove image'}
              aria-label={isTr ? 'Görseli kaldır' : 'Remove image'}
              className="h-5 w-5 flex items-center justify-center rounded-[5px] bg-black/70 text-white/90 hover:bg-black/80"
            >
              <X size={11} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
