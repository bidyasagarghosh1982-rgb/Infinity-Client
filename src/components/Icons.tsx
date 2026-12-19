import type { JSX } from 'react';

type IconProps = { size?: number; className?: string };

/**
 * Icon family: 24px grid, 1.6 stroke, rounded joins, with a 13% duotone
 * fill on the primary shape so the set reads as one visual system.
 */
const base = (size = 20) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true
});

const soft = { fill: 'currentColor', fillOpacity: 0.13 };

export const Icon = {
  Home: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M3.6 10.2 12 3.4l8.4 6.8V19a2 2 0 0 1-2 2H5.6a2 2 0 0 1-2-2v-8.8Z" {...soft} />
      <path d="M3.6 10.4 12 3.6l8.4 6.8" />
      <path d="M5.9 9.3V19a1.6 1.6 0 0 0 1.6 1.6h9a1.6 1.6 0 0 0 1.6-1.6V9.3" />
      <path d="M9.7 20.6v-4.8a1.2 1.2 0 0 1 1.2-1.2h2.2a1.2 1.2 0 0 1 1.2 1.2v4.8" />
    </svg>
  ),
  Layers: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M12 3.2l8.6 4.5-8.6 4.5-8.6-4.5L12 3.2Z" {...soft} />
      <path d="m3.4 12 8.6 4.5 8.6-4.5" />
      <path d="m3.4 16.4 8.6 4.5 8.6-4.5" />
    </svg>
  ),
  Compass: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <circle cx="12" cy="12" r="8.6" {...soft} />
      <path d="m16 8-2.2 5.8L8 16l2.2-5.8L16 8Z" />
      <circle cx="12" cy="12" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  ),
  Shirt: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path
        d="M9 3.5 4.6 5.8a1.4 1.4 0 0 0-.7 1.7l1.1 3.3a1.2 1.2 0 0 0 1.1.8h1.9v7.6a1.4 1.4 0 0 0 1.4 1.4h5.2a1.4 1.4 0 0 0 1.4-1.4v-7.6h1.9a1.2 1.2 0 0 0 1.1-.8l1.1-3.3a1.4 1.4 0 0 0-.7-1.7L15 3.5"
        {...soft}
      />
      <path d="M9 3.5c.3 1.7 1.5 2.8 3 2.8s2.7-1.1 3-2.8" />
    </svg>
  ),
  User: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <circle cx="12" cy="8.2" r="4.1" {...soft} />
      <path d="M4.8 20.4c.6-3.8 3.6-6.3 7.2-6.3s6.6 2.5 7.2 6.3" {...soft} />
    </svg>
  ),
  Users: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <circle cx="9.4" cy="8.4" r="3.5" {...soft} />
      <path d="M3.4 20.2c.5-3.4 3-5.6 6-5.6s5.5 2.2 6 5.6" {...soft} />
      <path d="M16 5.5a3.2 3.2 0 0 1 0 6" />
      <path d="M17.6 15.1c1.9.6 3.2 2.3 3.5 4.4" />
    </svg>
  ),
  Gear: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path
        d="M12.2 2.6h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.3a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.3a2 2 0 0 1-1-1.7v-.2a2 2 0 0 0-2-2Z"
        {...soft}
      />
      <circle cx="12" cy="12" r="3.1" />
    </svg>
  ),
  Cube: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M12 2.9 20.6 7.8v8.4L12 21.1 3.4 16.2V7.8L12 2.9Z" {...soft} />
      <path d="M3.4 7.8 12 12.7l8.6-4.9M12 12.7v8.4" />
      <path d="m7.7 5.4 8.6 4.9" opacity=".55" />
    </svg>
  ),
  Server: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <rect x="3.4" y="3.8" width="17.2" height="7.2" rx="2.2" {...soft} />
      <rect x="3.4" y="13" width="17.2" height="7.2" rx="2.2" {...soft} />
      <path d="M7.2 7.4h.01M7.2 16.6h.01" strokeWidth="2.4" />
      <path d="M10.8 7.4h6.2M10.8 16.6h6.2" />
    </svg>
  ),
  Palette: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path
        d="M12 3.4c-4.8 0-8.7 3.6-8.7 8.3 0 4.4 3.4 7.6 7.4 7.6 1.6 0 2.2-1 2.2-2.1 0-1.3-.9-1.6-.9-2.7 0-1 .8-1.8 2-1.8h1.5c2.5 0 4.2-1.5 4.2-3.7 0-3-3.4-5.6-7.7-5.6Z"
        {...soft}
      />
      <circle cx="7.9" cy="10.6" r="1" fill="currentColor" stroke="none" />
      <circle cx="9.9" cy="7.2" r="1" fill="currentColor" stroke="none" />
      <circle cx="13.9" cy="7.2" r="1" fill="currentColor" stroke="none" />
    </svg>
  ),
  Chip: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <rect x="5.8" y="5.8" width="12.4" height="12.4" rx="2.4" {...soft} />
      <rect x="9.7" y="9.7" width="4.6" height="4.6" rx="1.1" />
      <path d="M9.4 2.6v3.2M14.6 2.6v3.2M9.4 18.2v3.2M14.6 18.2v3.2M2.6 9.4h3.2M2.6 14.6h3.2M18.2 9.4h3.2M18.2 14.6h3.2" />
    </svg>
  ),
  Play: ({ size = 22, className }: IconProps = {}) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth={1.2}
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M8.7 5.2c0-.9 1-1.4 1.7-.9l8.3 6.1c.6.4.6 1.4 0 1.8l-8.3 6.1c-.7.5-1.7 0-1.7-.9V5.2Z" />
    </svg>
  ),
  Search: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <circle cx="10.8" cy="10.8" r="6.6" {...soft} />
      <path d="m15.7 15.7 4.1 4.1" />
      <path d="M8.6 10.4a2.3 2.3 0 0 1 1.8-1.8" opacity=".6" />
    </svg>
  ),
  Download: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M12 3.6v11" />
      <path d="m7.7 10.5 4.3 4.3 4.3-4.3" />
      <path d="M4.2 16.2v2.6a1.6 1.6 0 0 0 1.6 1.6h12.4a1.6 1.6 0 0 0 1.6-1.6v-2.6" />
    </svg>
  ),
  Plus: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M12 5.2v13.6M5.2 12h13.6" />
    </svg>
  ),
  Close: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="m6.2 6.2 11.6 11.6M17.8 6.2 6.2 17.8" />
    </svg>
  ),
  Folder: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path
        d="M3.4 7.6a2 2 0 0 1 2-2h3.3a2 2 0 0 1 1.6.8l1 1.4h6.3a2 2 0 0 1 2 2v7.4a2 2 0 0 1-2 2H5.4a2 2 0 0 1-2-2V7.6Z"
        {...soft}
      />
      <path d="M3.4 10.4h17.2" opacity=".5" />
    </svg>
  ),
  Bolt: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path
        d="M13.4 2.8 5.1 13.4a.7.7 0 0 0 .5 1.1h4.7l-1.2 6.7a.7.7 0 0 0 1.2.6l8.3-10.6a.7.7 0 0 0-.5-1.1h-4.7l1.2-6.7a.7.7 0 0 0-1.2-.6Z"
        {...soft}
      />
    </svg>
  ),
  Check: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="m4.7 12.7 4.7 4.6L19.3 6.6" strokeWidth="1.8" />
    </svg>
  ),
  Chevron: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="m6 9.4 6 5.8 6-5.8" />
    </svg>
  ),
  Trash: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M4.2 7.1h15.6" />
      <path d="M9.4 7.1V5.4a1.7 1.7 0 0 1 1.7-1.7h1.8a1.7 1.7 0 0 1 1.7 1.7v1.7" />
      <path d="M6.5 7.1l.8 12.2a1.8 1.8 0 0 0 1.8 1.6h5.8a1.8 1.8 0 0 0 1.8-1.6l.8-12.2" {...soft} />
      <path d="M10.4 10.9v6.1M13.6 10.9v6.1" />
    </svg>
  ),
  Eye: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M2.6 12S6.1 5.9 12 5.9 21.4 12 21.4 12 17.9 18.1 12 18.1 2.6 12 2.6 12Z" {...soft} />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ),
  Lock: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <rect x="4.7" y="10.3" width="14.6" height="9.6" rx="2.2" {...soft} />
      <path d="M8.5 10.3V7.7a3.5 3.5 0 0 1 7 0v2.6" />
    </svg>
  ),
  Volume: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M4.2 9.4h3.1l4.3-3.4a.7.7 0 0 1 1.1.6v11a.7.7 0 0 1-1.1.6l-4.3-3.4H4.2a1 1 0 0 1-1-1v-3.4a1 1 0 0 1 1-1Z" {...soft} />
      <path d="M15.9 9.2a4.1 4.1 0 0 1 0 5.6" />
      <path d="M18.3 6.7a7.6 7.6 0 0 1 0 10.6" opacity=".6" />
    </svg>
  ),
  Mic: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <rect x="9.1" y="2.9" width="5.8" height="10.4" rx="2.9" {...soft} />
      <path d="M5.9 11.6a6.1 6.1 0 0 0 12.2 0" />
      <path d="M12 17.7v3.4M9.2 21.1h5.6" />
    </svg>
  ),
  Refresh: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M19.6 12a7.6 7.6 0 1 1-2.3-5.4" />
      <path d="M19.9 4v4.5h-4.5" />
    </svg>
  ),
  Terminal: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <rect x="3.2" y="4.4" width="17.6" height="15.2" rx="2.6" {...soft} />
      <path d="m7.5 9.4 2.9 2.6-2.9 2.6" />
      <path d="M13.1 14.6h3.6" />
    </svg>
  ),
  Link: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="m9.7 14.3 4.6-4.6" />
      <path d="m11 6.9 1.4-1.4a3.9 3.9 0 0 1 5.5 5.5L16.5 12.4" />
      <path d="m13 17.1-1.4 1.4a3.9 3.9 0 0 1-5.5-5.5L7.5 11.6" />
    </svg>
  ),
  Minus: ({ size, className }: IconProps = {}) => (
    <svg width={size ?? 12} height={size ?? 12} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" className={className} aria-hidden>
      <path d="M2.4 6h7.2" />
    </svg>
  ),
  Square: ({ size, className }: IconProps = {}) => (
    <svg width={size ?? 12} height={size ?? 12} viewBox="0 0 12 12" stroke="currentColor" strokeWidth={1.4} fill="none" strokeLinejoin="round" className={className} aria-hidden>
      <rect x="2.6" y="2.6" width="6.8" height="6.8" rx="1.2" />
    </svg>
  ),
  X: ({ size, className }: IconProps = {}) => (
    <svg width={size ?? 12} height={size ?? 12} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" className={className} aria-hidden>
      <path d="m2.8 2.8 6.4 6.4M9.2 2.8 2.8 9.2" />
    </svg>
  ),
  Package: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M12 2.8 20.6 7.1 12 11.4 3.4 7.1Z" {...soft} />
      <path d="M3.4 7.1v9.8L12 21.2l8.6-4.3V7.1L12 2.8 3.4 7.1Z" />
      <path d="M12 11.4v9.8" />
    </svg>
  ),
  Database: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <ellipse cx="12" cy="5.5" rx="8.5" ry="3.2" {...soft} />
      <path d="M3.5 5.5v5.2c0 1.8 4.1 3.2 8.5 3.2s8.5-1.4 8.5-3.2V5.5" />
      <path d="M3.5 10.7v5.2c0 1.8 4.1 3.2 8.5 3.2s8.5-1.4 8.5-3.2v-5.2" />
      <path d="M3.5 5.5c0 3.3 4.1 5.2 8.5 5.2s8.5-1.9 8.5-5.2" />
    </svg>
  ),
  Code: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="m8.6 7.8-4.2 4.2 4.2 4.2" />
      <path d="m15.4 7.8 4.2 4.2-4.2 4.2" />
      <path d="m13.4 5.2-2.8 13.6" opacity=".55" />
    </svg>
  ),
  Plug: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M9 3.2v4.4M15 3.2v4.4" />
      <path d="M6.2 7.6h11.6v3.2a5.8 5.8 0 0 1-11.6 0V7.6Z" {...soft} />
      <path d="M12 16.6v4.2" />
    </svg>
  ),
  Rewind: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M19.4 12a7.4 7.4 0 1 1-2.2-5.2" />
      <path d="M19.8 4.2v4.6h-4.6" />
      <path d="M10.4 9.4 15 12l-4.6 2.6V9.4Z" fill="currentColor" stroke="none" />
    </svg>
  ),
  Wand: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M5 19.6 15 9.6" strokeWidth="2" />
      <path d="m14.2 8.4 2.4 2.4" />
      <path d="M17.4 3.4l1 2.2 2.2 1-2.2 1-1 2.2-1-2.2-2.2-1 2.2-1 1-2.2Z" {...soft} />
      <path d="M6.6 4.4l.7 1.5 1.5.7-1.5.7-.7 1.5-.7-1.5-1.5-.7 1.5-.7.7-1.5Z" />
    </svg>
  ),
  Cloak: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M12 3.2c3 1.6 4.6 4.8 4.6 8.6v8.4H7.4v-8.4C7.4 8 9 4.8 12 3.2Z" {...soft} />
      <path d="M12 3.6c-1.4 1-2.2 2.6-2.4 4.6-.2 2.2.6 3.6 2.4 4.4 1.8-.8 2.6-2.2 2.4-4.4-.2-2-1-3.6-2.4-4.6Z" />
      <path d="M9 20.2v-3.6M15 20.2v-3.6" opacity=".5" />
    </svg>
  ),
  Sparkles: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M11 3.6l1.7 4.2 4.2 1.7-4.2 1.7L11 15.4 9.3 11.2 5.1 9.5l4.2-1.7L11 3.6Z" {...soft} />
      <path d="M17.6 14.4l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1Z" />
    </svg>
  ),
  Wing: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M11.6 9.2C10.7 6 8.6 4.1 5.1 3.7c-.6 3.5.4 6.4 2.9 8.6 1.1.9 2.4 1.5 3.6 1.6V9.2Z" {...soft} />
      <path d="M12.4 9.2c.9-3.2 3-5.1 6.5-5.5.6 3.5-.4 6.4-2.9 8.6-1.1.9-2.4 1.5-3.6 1.6V9.2Z" {...soft} />
      <path d="M7.4 6.8l3.8 2.9M16.6 6.8l-3.8 2.9M6 9.8l5.2 2.4M18 9.8l-5.2 2.4" opacity=".5" />
      <path d="M12 13.6v6.8M10 20.4h4" opacity=".7" />
    </svg>
  ),
  Book: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M12 6.6C10.2 5.2 7.8 4.6 4.6 5v12.6c3.2-.4 5.6.2 7.4 1.6 1.8-1.4 4.2-2 7.4-1.6V5c-3.2-.4-5.6.2-7.4 1.6Z" {...soft} />
      <path d="M12 6.6v12.6" />
    </svg>
  ),
  Stop: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <rect x="5.4" y="5.4" width="13.2" height="13.2" rx="2.4" fill="currentColor" stroke="none" />
    </svg>
  ),
  Studio: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <rect x="2.8" y="7.4" width="12.4" height="9.4" rx="2.4" {...soft} />
      <path d="m15.2 12.1 5.6-3.3v6.6l-5.6-3.3Z" {...soft} />
      <circle cx="9" cy="12.1" r="2.3" />
    </svg>
  ),
  Cape: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M9 4.6a3 3 0 0 0 6 0h1.6c1.2 2.2 1.4 4.4 1.4 7v7.2c-2.4 1-4.2 1.4-6 1.4s-3.6-.4-6-1.4V11.6c0-2.6.2-4.8 1.4-7H9Z" {...soft} />
      <path d="M9 4.6c.7.9 1.7 1.4 3 1.4s2.3-.5 3-1.4" />
      <path d="M9.8 8.6v11.2M14.2 8.6v11.2" opacity=".5" />
    </svg>
  ),
  Crate: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <rect x="3.6" y="4.4" width="16.8" height="15.2" rx="2.4" {...soft} />
      <path d="M3.6 9.2h16.8" />
      <path d="M12 9.2v10.4" />
      <path d="M9.4 9.2V6.8a1.4 1.4 0 0 1 1.4-1.4h2.4a1.4 1.4 0 0 1 1.4 1.4v2.4" opacity=".6" />
    </svg>
  ),
  Infinity: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className} strokeWidth={1.8}>
      <path d="M9.6 15.4a3.4 3.4 0 1 1 0-6.8c2.5 0 3.5 1.9 4.9 3.4 1.3 1.5 2.3 3.4 4.8 3.4a3.4 3.4 0 1 0 0-6.8c-2.5 0-3.5 1.9-4.9 3.4-1.3 1.5-2.3 3.4-4.8 3.4Z" />
    </svg>
  ),
  Gamepad: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path
        d="M7.6 8.2h8.8a4 4 0 0 1 3.9 3.1l.9 4.1a2.2 2.2 0 0 1-3.7 2l-1.7-1.5a3.2 3.2 0 0 0-2.1-.8h-3.4a3.2 3.2 0 0 0-2.1.8l-1.7 1.5a2.2 2.2 0 0 1-3.7-2l.9-4.1a4 4 0 0 1 3.9-3.1Z"
        {...soft}
      />
      <path d="M8.6 12.1v2.6M7.3 13.4H9.9" />
      <circle cx="15.2" cy="12.6" r=".95" fill="currentColor" stroke="none" />
      <circle cx="17.1" cy="14.4" r=".95" fill="currentColor" stroke="none" />
    </svg>
  ),
  Globe: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <circle cx="12" cy="12" r="8.6" {...soft} />
      <path d="M3.5 12h17" />
      <path d="M12 3.4c2.4 2.3 3.6 5.3 3.6 8.6s-1.2 6.3-3.6 8.6c-2.4-2.3-3.6-5.3-3.6-8.6S9.6 5.7 12 3.4Z" />
    </svg>
  ),
  Radar: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <circle cx="12" cy="12" r="8.4" {...soft} />
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 12 17.6 6.4" />
      <circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  ),
  Grid: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <rect x="3.6" y="3.6" width="7.2" height="7.2" rx="2" {...soft} />
      <rect x="13.2" y="3.6" width="7.2" height="7.2" rx="2" />
      <rect x="3.6" y="13.2" width="7.2" height="7.2" rx="2" />
      <rect x="13.2" y="13.2" width="7.2" height="7.2" rx="2" {...soft} />
    </svg>
  ),
  Block: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M12 3 20.4 7.5v9L12 21l-8.4-4.5v-9L12 3Z" {...soft} />
      <path d="M3.6 7.5 12 12l8.4-4.5M12 12v9" />
      <path d="m7.8 5.2 8.4 4.5v4.4" opacity=".45" />
    </svg>
  ),
  Puzzle: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M4.5 5.5h4.8a2.4 2.4 0 0 1 4.8 0h4.9v4.6a2.4 2.4 0 0 1 0 4.8v4.6h-4.9a2.4 2.4 0 0 0-4.8 0H4.5v-4.6a2.4 2.4 0 0 1 0-4.8V5.5Z" {...soft} />
    </svg>
  ),
  Gauge: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M3.8 18.2a9 9 0 1 1 16.4 0" {...soft} />
      <path d="M3.8 18.2h16.4" />
      <path d="M12 18.2 16.2 11" />
      <circle cx="12" cy="18.2" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  ),
  Activity: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <rect x="3.4" y="3.4" width="17.2" height="17.2" rx="4.2" {...soft} />
      <path d="M6.4 14.6h2.8l2.2-5.6 2.8 8 1.8-4.2h1.6" />
    </svg>
  ),
  Brush: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M6.6 14.2 14 6.8a2.6 2.6 0 0 1 3.7 3.7l-7.4 7.4" {...soft} />
      <path d="M6.6 14.2 4.8 17.6c-.5 1.2 1 2.7 2.2 2.2l3.3-1.8" />
      <path d="m15.2 5.6 3.2 3.2" />
    </svg>
  ),
  Shield: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M12 3.2 19.4 6v6.1c0 4-3 7.5-7.4 8.7C7.6 19.6 4.6 16.1 4.6 12.1V6L12 3.2Z" {...soft} />
      <path d="m8.8 12.2 2.2 2.2 4.2-4.4" />
    </svg>
  ),
  Scale: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M12 4.2v15.4M6.4 8h11.2" />
      <path d="M6.4 8 3.6 14h5.6L6.4 8Z" {...soft} />
      <path d="M17.6 8 14.8 14h5.6L17.6 8Z" {...soft} />
    </svg>
  ),
  Warning: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" {...soft} />
      <line x1="12" y1="9" x2="12" y2="13" {...soft} />
      <line x1="12" y1="17" x2="12.01" y2="17" {...soft} />
    </svg>
  ),
  Sprout: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M7 20h10" {...soft} />
      <path d="M12 20v-6" {...soft} />
      <path d="M12 14c-3-3-6-3-6-7 4 0 6 2 6 7z" {...soft} />
      <path d="M12 14c3-3 6-3 6-7-4 0-6 2-6 7z" {...soft} />
    </svg>
  ),
  FileDoc: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" {...soft} />
      <polyline points="14 2 14 8 20 8" {...soft} />
      <line x1="8" y1="13" x2="16" y2="13" {...soft} />
      <line x1="8" y1="17" x2="13" y2="17" {...soft} />
    </svg>
  ),
  Share: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <circle cx="18" cy="5" r="3" {...soft} />
      <circle cx="6" cy="12" r="3" {...soft} />
      <circle cx="18" cy="19" r="3" {...soft} />
      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" {...soft} />
      <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" {...soft} />
    </svg>
  ),
  Clock: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <circle cx="12" cy="12" r="8.4" {...soft} />
      <path d="M12 7.4V12l3.2 2" />
    </svg>
  ),
  Pulse: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <rect x="3.4" y="4.4" width="17.2" height="15.2" rx="4.2" {...soft} />
      <path d="M3.8 12h3.4l1.9-4.6 3 9.2 2.1-4.6h6.4" />
    </svg>
  ),
  Archive: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <rect x="3.4" y="4.2" width="17.2" height="4.4" rx="1.8" {...soft} />
      <path d="M4.9 8.6v9.4a1.8 1.8 0 0 0 1.8 1.8h10.6a1.8 1.8 0 0 0 1.8-1.8V8.6" />
      <path d="M9.8 12.4h4.4" />
    </svg>
  ),
  World: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <circle cx="12" cy="12" r="8.6" {...soft} />
      <path d="M3.5 12h17M12 3.4a9.4 9.4 0 0 1 0 17.2a9.4 9.4 0 0 1 0-17.2Z" opacity=".9" />
    </svg>
  ),
  /** Musical note for music rows and player artwork. */
  Music: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M9 18.5a3.2 3.2 0 1 0 2 3V8.4l8-2.6v11.6" {...soft} />
      <circle cx="6.8" cy="18.5" r="3" />
      <circle cx="14.8" cy="15.9" r="3" />
    </svg>
  ),
  /** Two rounded bars, matching the Play triangle's weight. */
  Pause: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <rect x="7.2" y="4.8" width="3.2" height="14.4" rx="1.2" fill="currentColor" stroke="none" />
      <rect x="13.6" y="4.8" width="3.2" height="14.4" rx="1.2" fill="currentColor" stroke="none" />
    </svg>
  ),
  /** Heart: outline when empty, filled when the track is favourited. */
  Heart: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M12 20s-7.4-4.7-7.4-10a4.3 4.3 0 0 1 7.4-2.8A4.3 4.3 0 0 1 12 10a4.3 4.3 0 0 1 7.4 2.8c0 5.3-7.4 10-7.4 10Z" {...soft} />
    </svg>
  ),
  HeartSolid: ({ size, className }: IconProps = {}) => (
    <svg width={size ?? 16} height={size ?? 16} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M12 20s-7.4-4.7-7.4-10a4.3 4.3 0 0 1 7.4-2.8A4.3 4.3 0 0 1 12 10a4.3 4.3 0 0 1 7.4 2.8c0 5.3-7.4 10-7.4 10Z" />
    </svg>
  ),
  Pencil: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M4 20h4.5L19 9.5a2.1 2.1 0 0 0-3-3L5.5 17 4 20Z" {...soft} />
      <path d="m17.2 7.3 3 3" />
    </svg>
  ),
  ArrowDown: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M12 4.4v14.2M6 12l6 6.2L18 12" />
    </svg>
  ),
  Shuffle: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M3 7h4.2c1.9 0 3.4 1.1 4.7 2.6l3.2 4.1c1 1 2.4 2.2 4.7 2.2H21" />
      <path d="m17 3.4 3.8 3.6L17 10.6" />
      <path d="m17 13.8 3.8 3.6L17 21" />
      <path d="M3 17h4.2c1.9 0 3.4-1.1 4.7-2.6l3.2-4.1c1-1 2.4-2.2 4.7-2.2H21" opacity=".55" />
    </svg>
  ),
  Repeat: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M4 8h11a3.6 3.6 0 0 1 0 7.2H10" />
      <path d="m7.6 4.8 3.6 3.2-3.6 3.2" />
      <path d="M20 16H9a3.6 3.6 0 0 1 0-7.2h5" />
      <path d="m14.4 11.2 3.6 3.2-3.6 3.2" />
    </svg>
  ),
  External: ({ size, className }: IconProps = {}) => (
    <svg {...base(size)} className={className}>
      <path d="M13.5 4.5h6v6" />
      <path d="M19.5 4.5l-8.5 8.5" />
      <path d="M17.5 15.6v2.7a2 2 0 0 1-2 2H5.8a2 2 0 0 1-2-2V8.5a2 2 0 0 1 2-2h2.7" />
    </svg>
  )
};

export type IconName = keyof typeof Icon;
export type { JSX };
