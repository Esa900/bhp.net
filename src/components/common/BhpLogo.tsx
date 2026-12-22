import React from 'react';

interface BhpLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'light' | 'dark' | 'auto';
  showTagline?: boolean;
  className?: string;
}

export const BhpLogo: React.FC<BhpLogoProps> = ({
  size = 'md',
  variant = 'auto',
  showTagline = false,
  className = '',
}) => {
  // Sizing definitions
  const dimensions = {
    sm: { icon: 28, bhp: 'text-lg', world: 'text-[10px]', gap: 'gap-2', tagline: 'text-[9px]' },
    md: { icon: 36, bhp: 'text-2xl', world: 'text-[11px]', gap: 'gap-2.5', tagline: 'text-[10px]' },
    lg: { icon: 44, bhp: 'text-3xl', world: 'text-xs', gap: 'gap-3', tagline: 'text-[10.5px]' },
    xl: { icon: 54, bhp: 'text-4xl', world: 'text-sm', gap: 'gap-3.5', tagline: 'text-[11px]' },
  }[size];

  // Unique SVG gradient IDs to avoid collision
  const bgGrad = `bhp-world-bg-${size}`;
  const ringGrad = `bhp-world-ring-${size}`;
  const arcGrad = `bhp-world-arc-${size}`;

  const isLightSurface = variant === 'light';

  return (
    <div className={`inline-flex items-center ${dimensions.gap} select-none group ${className}`}>
      {/* Original BHP WORLD Orbital Globe Emblem */}
      <div className="relative shrink-0 transition-transform duration-300 group-hover:scale-105">
        <svg
          width={dimensions.icon}
          height={dimensions.icon}
          viewBox="0 0 48 48"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="drop-shadow-[0_3px_10px_rgba(13,148,136,0.35)]"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={bgGrad} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#0F2A44" />
              <stop offset="55%" stopColor="#0D4F5C" />
              <stop offset="100%" stopColor="#0A3A3F" />
            </linearGradient>
            <linearGradient id={ringGrad} x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#2DD4BF" />
              <stop offset="50%" stopColor="#38BDF8" />
              <stop offset="100%" stopColor="#FBBF24" />
            </linearGradient>
            <linearGradient id={arcGrad} x1="10" y1="24" x2="38" y2="24" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#5EEAD4" />
              <stop offset="100%" stopColor="#FCD34D" />
            </linearGradient>
          </defs>

          {/* Rounded Octagonal Badge */}
          <rect
            x="3"
            y="3"
            width="42"
            height="42"
            rx="12"
            fill={`url(#${bgGrad})`}
            stroke={`url(#${ringGrad})`}
            strokeWidth="2"
          />

          {/* Outer Meridian Circle */}
          <circle
            cx="24"
            cy="24"
            r="13"
            stroke="#5EEAD4"
            strokeWidth="1.5"
            strokeOpacity="0.85"
          />

          {/* Vertical Meridian Arcs */}
          <ellipse
            cx="24"
            cy="24"
            rx="6.5"
            ry="13"
            stroke="#38BDF8"
            strokeWidth="1.35"
            strokeOpacity="0.9"
          />

          {/* Equator Line */}
          <path
            d="M11 24H37"
            stroke={`url(#${arcGrad})`}
            strokeWidth="1.5"
            strokeLinecap="round"
          />

          {/* Tilted Orbital Sweep */}
          <ellipse
            cx="24"
            cy="24"
            rx="16.5"
            ry="6"
            transform="rotate(-24 24 24)"
            stroke="#FBBF24"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeDasharray="36 18"
          />

          {/* Orbiting Node */}
          <circle cx="38.5" cy="17.5" r="2.6" fill="#FBBF24" />
          {/* Center Compass Star */}
          <path
            d="M24 19.5L25.4 22.6L28.5 24L25.4 25.4L24 28.5L22.6 25.4L19.5 24L22.6 22.6L24 19.5Z"
            fill="#FFFFFF"
          />
        </svg>
      </div>

      {/* Original Sculpted BHP WORLD Wordmark */}
      <div className="flex flex-col justify-center">
        <div className="flex items-center gap-2 leading-none">
          <span
            className={`font-black tracking-[0.04em] leading-none ${dimensions.bhp} ${
              isLightSurface
                ? 'text-[#0F2A44]'
                : 'bg-gradient-to-r from-[#5EEAD4] via-[#38BDF8] to-[#E0F2FE] bg-clip-text text-transparent'
            }`}
            style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
          >
            BHP
          </span>
          <span
            className={`h-4 w-px ${isLightSurface ? 'bg-slate-300' : 'bg-teal-400/50'}`}
            aria-hidden="true"
          />
          <span
            className={`font-bold uppercase tracking-[0.22em] px-2 py-0.5 rounded-md border ${dimensions.world} ${
              isLightSurface
                ? 'text-[#0D4F5C] bg-teal-50 border-teal-200'
                : 'text-[#FCD34D] bg-amber-400/10 border-amber-400/35'
            }`}
            style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
          >
            WORLD
          </span>
        </div>

        {showTagline && (
          <span
            className={`font-medium tracking-[0.14em] uppercase mt-1 ${dimensions.tagline} ${
              isLightSurface ? 'text-slate-500' : 'text-teal-200/75 group-hover:text-teal-100 transition-colors'
            }`}
          >
            Independent Visa &amp; Network Portal
          </span>
        )}
      </div>
    </div>
  );
};
