/**
 * Blocky art for the Heads shelf on the Cosmetics page: a suit head cube wearing the hat, or the
 * bedrock block. Drawn with SVG so every tile shows its headgear without a texture download.
 */
export function HeadArt({ id }: { id: string }) {
  const suit = (
    <>
      <polygon points="22,24 34,14 58,14 46,24" fill="#3fa9d8" />
      <polygon points="46,24 58,14 58,40 46,52" fill="#1979a8" />
      <rect x="22" y="24" width="24" height="28" fill="#2092c4" />
      <rect x="24" y="27" width="20" height="3" fill="#f3f5f8" />
      <rect x="25" y="30" width="18" height="16" fill="#ffe4d2" />
      <rect x="25" y="44" width="18" height="2" fill="#f3f5f8" />
      <rect x="29" y="36" width="2" height="2" fill="#281a1a" />
      <rect x="38" y="36" width="2" height="2" fill="#281a1a" />
      <rect x="32" y="42" width="4" height="1.5" fill="#ec9f95" />
    </>
  );

  if (id === 'head-bedrock') {
    return (
      <svg viewBox="0 0 72 72" aria-hidden="true">
        <polygon points="22,24 34,14 58,14 46,24" fill="#5b6068" />
        <polygon points="46,24 58,14 58,40 46,52" fill="#26292e" />
        <rect x="22" y="24" width="24" height="28" fill="#3b3f46" />
        {[
          [25, 27, 4, 3, '#6a7078'], [31, 25, 3, 4, '#4a4f56'], [36, 28, 5, 3, '#7a818a'],
          [42, 26, 3, 4, '#4f545c'], [24, 33, 5, 4, '#535960'], [32, 34, 4, 3, '#2c3035'],
          [38, 35, 5, 4, '#666c74'], [26, 40, 4, 4, '#2f3338'], [33, 41, 5, 3, '#737a83'],
          [40, 42, 4, 3, '#474c53'], [27, 47, 6, 3, '#5e646c'], [36, 47, 5, 3, '#30343a'],
          [28, 17, 5, 3, '#777e87'], [38, 16, 4, 3, '#6a7078'], [48, 19, 4, 3, '#3f444a']
        ].map(([x, y, w, h, c], i) => (
          <rect key={i} x={x as number} y={y as number} width={w as number} height={h as number} fill={c as string} />
        ))}
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 72 72" aria-hidden="true">
      {suit}
      {id === 'head-cap' && (
        <>
          <path d="M17 24 Q19 9 37 9 Q55 9 57 24 L46 24 L22 24 Z" fill="#2f8fc9" />
          <path d="M24 18 Q28 11 37 11 Q46 11 49 18 Q42 15 37 15 Q30 15 24 18 Z" fill="#55b5e3" />
          <path d="M8 26 L20 21 L46 21 L57 25 L55 29 L22 28 L10 30 Z" fill="#1b6f9f" />
          <circle cx="37" cy="9" r="3" fill="#e2574c" />
          <rect x="48" y="17" width="5" height="5" rx="1" fill="#f3f5f8" />
          <rect x="15" y="24" width="5" height="3" fill="#e2574c" />
        </>
      )}
      {id === 'head-beanie' && (
        <>
          <defs>
            <clipPath id="beanie-dome">
              <path d="M17 24 Q19 10 37 10 Q55 10 57 24 Z" />
            </clipPath>
          </defs>
          <path d="M17 24 Q19 10 37 10 Q55 10 57 24 Z" fill="#d9534f" />
          <g clipPath="url(#beanie-dome)">
            <rect x="14" y="12" width="48" height="3" fill="#c8ccd2" />
            <rect x="14" y="18" width="48" height="3" fill="#c8ccd2" />
          </g>
          <rect x="16" y="22" width="42" height="4" rx="2" fill="#b9bec6" />
          <circle cx="37" cy="8" r="4" fill="#e9eaee" />
        </>
      )}
      {id === 'head-crown' && (
        <>
          <path d="M17 24 L15 11 L23 18 L30 7 L37 16 L44 7 L51 18 L59 11 L57 24 Z" fill="#f2b53c" />
          <path d="M17 24 L15 11 L23 18 L30 7 L37 16 L44 7 L51 18 L59 11 L57 24 Z" fill="none" stroke="#c98a16" strokeWidth="1" />
          <rect x="17" y="21" width="40" height="4" fill="#e09b22" />
          <circle cx="24" cy="18" r="2" fill="#4cc2f0" />
          <circle cx="37" cy="15" r="2.4" fill="#e2574c" />
          <circle cx="50" cy="18" r="2" fill="#8b6fd6" />
        </>
      )}
      {id === 'head-visor' && (
        <>
          <path d="M13 23 L22 18 L56 18 L59 23 L46 24 L22 24 Z" fill="#4cc2f0" />
          <rect x="24" y="20" width="15" height="2" fill="#e9f8ff" />
          <rect x="17" y="25" width="38" height="4" fill="#2f8fc9" />
          <rect x="19" y="30" width="34" height="3" fill="#5fbf8b" />
          <rect x="21" y="34" width="30" height="3" fill="#8b6fd6" />
        </>
      )}
      {id === 'head-horns' && (
        <>
          <path d="M23 22 Q10 17 9 5 Q18 9 27 19 Z" fill="#f1f2f4" />
          <path d="M9 5 Q12 6 15 9 Q12 10 10 13 Q8 9 9 5 Z" fill="#d9433c" />
          <path d="M51 22 Q64 17 65 5 Q56 9 47 19 Z" fill="#f1f2f4" />
          <path d="M65 5 Q62 6 59 9 Q62 10 64 13 Q66 9 65 5 Z" fill="#d9433c" />
        </>
      )}
      {id === 'head-headset' && (
        <>
          <path d="M20 26 Q20 5 37 5 Q54 5 54 26" fill="none" stroke="#c9b6ff" strokeWidth="5" strokeLinecap="round" />
          <rect x="14" y="27" width="8" height="13" rx="2.5" fill="#7de3ff" />
          <rect x="52" y="27" width="8" height="13" rx="2.5" fill="#7de3ff" />
          <path d="M56 39 Q54 47 45 46" fill="none" stroke="#c9b6ff" strokeWidth="2.5" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}
