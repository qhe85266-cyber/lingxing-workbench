export function NavIcon({ name }: { name: string }) {
  return (
    <svg className="nav-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {iconPath(name)}
    </svg>
  );
}

function iconPath(name: string) {
  if (name === "chat") return <><rect x="5" y="5" width="14" height="14" rx="3" /><path d="M12 8v8M8 12h8" /></>;
  if (name === "expert") return <><circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="2.4" /></>;
  if (name === "more") return <><circle cx="6" cy="12" r="1.15" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.15" fill="currentColor" stroke="none" /><circle cx="18" cy="12" r="1.15" fill="currentColor" stroke="none" /></>;
  if (name === "team") return <><circle cx="8" cy="9" r="2.1" /><circle cx="16" cy="9" r="2.1" /><path d="M4.5 18c.7-2.4 2.2-3.6 3.7-3.6S11.2 15.6 12 18M12 18c.8-2.4 2.3-3.6 3.8-3.6S18.8 15.6 19.5 18" /></>;
  if (name === "skills") return <><rect x="5" y="5" width="14" height="14" rx="3" /><path d="M12 8.2l.9 2.1 2.2.3-1.7 1.4.5 2.1L12 13.1 10.1 14.1l.5-2.1-1.7-1.4 2.2-.3z" /></>;
  if (name === "link") return <><path d="M9.2 14.8l5.6-5.6" /><path d="M8.2 11.2a2.6 2.6 0 0 1 0-3.7l1.5-1.5a2.6 2.6 0 0 1 3.7 3.7l-.7.7" /><path d="M15.8 12.8a2.6 2.6 0 0 1 0 3.7l-1.5 1.5a2.6 2.6 0 0 1-3.7-3.7l.7-.7" /></>;
  if (name === "clock") return <><circle cx="12" cy="12" r="7.5" /><path d="M12 8.5V12l2.6 1.6" /></>;
  if (name === "book") return <><path d="M5.5 6.2A2.2 2.2 0 0 1 7.7 4h11.3v14.2H7.7a2.2 2.2 0 0 0-2.2 2.2z" /><path d="M5.5 6.2A2.2 2.2 0 0 1 7.7 8.4h11.3" /></>;
  if (name === "board") return <><rect x="4.5" y="4.5" width="6.2" height="6.2" rx="1.4" /><rect x="13.3" y="4.5" width="6.2" height="6.2" rx="1.4" /><rect x="4.5" y="13.3" width="6.2" height="6.2" rx="1.4" /><rect x="13.3" y="13.3" width="6.2" height="6.2" rx="1.4" /></>;
  if (name === "search") return <><circle cx="11" cy="11" r="6" /><path d="M16 16l4 4" /></>;
  return <><rect x="5" y="5" width="14" height="14" rx="3" /></>;
}

const FACES: Record<string, { bg: string; skin: string; hair: string }> = {
  title: { bg: "#f3d2c4", skin: "#f3c7a8", hair: "#3a2a24" },
  promo: { bg: "#f6e2b8", skin: "#e8b892", hair: "#5a4632" },
  design: { bg: "#ead8cf", skin: "#f0c8b0", hair: "#6b3a32" },
  research: { bg: "#d5e4ea", skin: "#f2d2b8", hair: "#2e3a44" },
  pick: { bg: "#dce6d4", skin: "#efc8a4", hair: "#3d4a34" },
  video: { bg: "#f3d5dc", skin: "#f6d0b4", hair: "#4a2c38" },
  "tiktok-title": { bg: "#d9e0ee", skin: "#f0cbb0", hair: "#243044" },
  "tiktok-video": { bg: "#f0ddd2", skin: "#e7b898", hair: "#4a3024" },
  site: { bg: "#d7e4dc", skin: "#f3d0b6", hair: "#2f4036" },
  service: { bg: "#f0e4d4", skin: "#efc4a4", hair: "#4a3828" },
  local: { bg: "#e4d8ee", skin: "#f2cbb2", hair: "#3a2a48" },
  fact: { bg: "#f3d2c4", skin: "#f3c7a8", hair: "#3a2a24" },
  copy: { bg: "#dce8e2", skin: "#f0ccb0", hair: "#2c4038" },
  review: { bg: "#d9e0ee", skin: "#f2d0b4", hair: "#2a3348" },
};

export function AppTile({ name, size = 44 }: { name: string; size?: number }) {
  const tone = TILES[name] || TILES.book;
  return (
    <svg className="app-tile" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <rect width="48" height="48" rx="14" fill={tone.bg} />
      <g fill="none" stroke={tone.fg} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {tileMark(name)}
      </g>
    </svg>
  );
}

const TILES: Record<string, { bg: string; fg: string }> = {
  brand: { bg: "#e7f6ee", fg: "#1f7a4d" },
  banned: { bg: "#fdecea", fg: "#c2412d" },
  glossary: { bg: "#e7f1fb", fg: "#1d4f91" },
  rule: { bg: "#fff4e5", fg: "#b45309" },
  example: { bg: "#f3e8ff", fg: "#6d28d9" },
  layer: { bg: "#eef2ff", fg: "#3730a3" },
  book: { bg: "#f4efe8", fg: "#6b5c4e" },
  amazon: { bg: "#fff4e8", fg: "#c2410c" },
  tiktok: { bg: "#f3f4f6", fg: "#111827" },
  shop: { bg: "#ecfdf3", fg: "#047857" },
};

function tileMark(name: string) {
  if (name === "brand") return <><path d="M16 30V18l8-4 8 4v12" /><path d="M16 22h16" /><circle cx="24" cy="26" r="1.4" fill="#1f7a4d" stroke="none" /></>;
  if (name === "banned") return <><circle cx="24" cy="24" r="8" /><path d="M18.5 29.5l11-11" /></>;
  if (name === "glossary") return <><path d="M16 16h7v16h-7a2 2 0 0 1-2-2V18a2 2 0 0 1 2-2z" /><path d="M32 16h-7v16h7a2 2 0 0 0 2-2V18a2 2 0 0 0-2-2z" /><path d="M23 16v16" /></>;
  if (name === "rule") return <><path d="M16 32V16h16v16" /><path d="M20 22h8M20 26h5" /></>;
  if (name === "example") return <><path d="M18 30l2.2-6.2L24 18l3.8 5.8L30 30" /><path d="M17 30h14" /></>;
  if (name === "amazon") return <><path d="M15 28c3 3 15 3 18-1" /><path d="M30 25l3 2-3 1" /><path d="M18 20h12" /></>;
  if (name === "tiktok") return <><path d="M22 16v14a4 4 0 1 1-3-3.8" /><path d="M22 18c1.2 2 3 3 5.5 3" /></>;
  if (name === "shop") return <><path d="M16 20h16l-1.2 10H17.2z" /><path d="M18 20l2-4h8l2 4" /></>;
  return <><path d="M18 16h12v16H18z" /><path d="M21 21h6M21 25h4" /></>;
}

export function KnowledgeScene({ kind }: { kind: string }) {
  if (kind === "banned") {
    return (
      <svg className="kb-scene" viewBox="0 0 280 160" aria-hidden="true">
        <rect width="280" height="160" rx="18" fill="#fff6f4" />
        <rect x="28" y="36" width="92" height="28" rx="14" fill="#fff" stroke="#f0c2ba" />
        <rect x="132" y="36" width="70" height="28" rx="14" fill="#fff" stroke="#f0c2ba" />
        <rect x="28" y="78" width="120" height="28" rx="14" fill="#fff" stroke="#f0c2ba" />
        <path d="M40 50h60M40 92h80" stroke="#c2412d" strokeWidth="2" />
        <text x="36" y="54" fontSize="11" fill="#7a3b32">best</text>
        <text x="144" y="54" fontSize="11" fill="#7a3b32">#1</text>
        <text x="36" y="96" fontSize="11" fill="#7a3b32">certified</text>
      </svg>
    );
  }
  if (kind === "glossary") {
    return (
      <svg className="kb-scene" viewBox="0 0 280 160" aria-hidden="true">
        <rect width="280" height="160" rx="18" fill="#f3f8fd" />
        <rect x="24" y="28" width="108" height="104" rx="14" fill="#fff" />
        <rect x="148" y="28" width="108" height="104" rx="14" fill="#fff" />
        <text x="40" y="58" fontSize="12" fill="#1d4f91">Power Bank</text>
        <text x="164" y="58" fontSize="12" fill="#1d4f91">Powerbank</text>
        <text x="40" y="92" fontSize="12" fill="#1d4f91">Fast Charging</text>
        <text x="164" y="92" fontSize="12" fill="#1d4f91">Schnellladen</text>
      </svg>
    );
  }
  if (kind === "rule") {
    return (
      <svg className="kb-scene" viewBox="0 0 280 160" aria-hidden="true">
        <rect width="280" height="160" rx="18" fill="#fff8ef" />
        <rect x="36" y="28" width="208" height="104" rx="14" fill="#fff" />
        <rect x="52" y="48" width="120" height="10" rx="5" fill="#f3d7b0" />
        <rect x="52" y="70" width="160" height="8" rx="4" fill="#f6e7d4" />
        <rect x="52" y="86" width="140" height="8" rx="4" fill="#f6e7d4" />
        <text x="52" y="118" fontSize="12" fill="#b45309">5 条 · 每条 ≤ 200</text>
      </svg>
    );
  }
  if (kind === "example") {
    return (
      <svg className="kb-scene" viewBox="0 0 280 160" aria-hidden="true">
        <rect width="280" height="160" rx="18" fill="#f8f4ff" />
        <rect x="28" y="24" width="92" height="112" rx="12" fill="#fff" />
        <rect x="40" y="36" width="68" height="52" rx="8" fill="#efe6ff" />
        <rect x="136" y="36" width="112" height="12" rx="6" fill="#ddd6fe" />
        <rect x="136" y="60" width="96" height="8" rx="4" fill="#ede9fe" />
        <rect x="136" y="76" width="80" height="8" rx="4" fill="#ede9fe" />
        <text x="136" y="112" fontSize="12" fill="#6d28d9">高转化样例</text>
      </svg>
    );
  }
  return (
    <svg className="kb-scene" viewBox="0 0 280 160" aria-hidden="true">
      <rect width="280" height="160" rx="18" fill="#f3faf6" />
      <rect x="78" y="28" width="124" height="104" rx="16" fill="#fff" />
      <rect x="96" y="46" width="88" height="52" rx="10" fill="#d9f3e4" />
      <rect x="96" y="108" width="64" height="8" rx="4" fill="#b7e4c7" />
      <circle cx="168" cy="78" r="10" fill="#1f7a4d" />
    </svg>
  );
}

const AGENT_PHOTO: Record<string, string> = {
  fact: "/agents/creator-outreach.webp",
  copy: "/agents/amazon-image.webp",
  design: "/agents/tiktok-video.webp",
  review: "/agents/amazon-report.webp",
  local: "/agents/gmv-ads.webp",
  title: "/agents/amazon-image.webp",
  promo: "/agents/gmv-ads.webp",
  research: "/agents/creator-outreach.webp",
  pick: "/agents/amazon-report.webp",
  video: "/agents/tiktok-video.webp",
  "tiktok-title": "/agents/tiktok-video.webp",
  "tiktok-video": "/agents/tiktok-video.webp",
  site: "/agents/amazon-image.webp",
  service: "/agents/creator-outreach.webp",
};

export function RedPanda({ size = 28 }: { size?: number }) {
  return <img className="panda" src="/red-panda.png?v=2" alt="" width={size} height={size} style={{ width: size, height: "auto" }} />;
}

export function Face({ id, size = 36 }: { id: string; size?: number }) {
  const src = AGENT_PHOTO[id] || AGENT_PHOTO.fact;
  return <img className="expert-face" src={src} width={size} height={size} alt="" style={{ width: size, height: size }} />;
}
