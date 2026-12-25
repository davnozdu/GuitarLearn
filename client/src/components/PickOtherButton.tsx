import React, { type RefObject } from 'react';
import { ListMusic } from 'lucide-react';
import { revealOnSmallScreen } from '../useDevice';

/** На узком экране список стоит под тренажёром: кнопка переносит к нему */
export const PickOtherButton: React.FC<{
  label: string;
  targetRef: RefObject<HTMLElement | null>;
}> = ({ label, targetRef }) => (
  <button
    type="button"
    onClick={() => revealOnSmallScreen(targetRef.current)}
    className="lg:hidden inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 cursor-pointer"
  >
    <ListMusic className="w-3.5 h-3.5" />
    {label}
  </button>
);
