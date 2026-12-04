import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md';
  showWordmark?: boolean;
  subtitle?: string;
}

/** Geometric crimson monogram matching Global Logic Media's brand identity. */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  showWordmark = true,
  subtitle,
}) => {
  const dim = size === 'sm' ? 'h-8 w-8' : 'h-9 w-9';

  return (
    <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <div
        className={`${dim} flex items-center justify-center rounded-xl bg-[#FFFDF0] dark:bg-[#18161d] border border-[#e20001]/25 shadow-[0_2px_10px_rgba(226,0,1,0.1)] shrink-0`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 32 32" className="h-5 w-5" fill="none">
          <path
            d="M23.5 9.5L13.2 4.6L6.5 11.2V20.8L13.2 27.4L25.5 21.5V15.5H15.2"
            stroke="#e20001"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M11 16H21.2"
            stroke="#e20001"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      </div>
      {showWordmark && (
        <div className="flex flex-col leading-none">
          <span className="font-display text-base sm:text-[17px] font-black tracking-tight text-[#111827] dark:text-white">
            Global Logic <span className="text-[#e20001]">Media</span>
          </span>
          {subtitle && (
            <span className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#6b7280] dark:text-slate-400">
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
