const PATHS = {
  pos: "M3 5h18v11H3zM8 20h8M12 16v4",
  qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v6h-6",
  truck: "M2 6h12v10H2zM14 10h4l4 3v3h-8M6 19a2 2 0 100-4 2 2 0 000 4M18 19a2 2 0 100-4 2 2 0 000 4",
  bag: "M5 8h14l-1 12H6zM9 8a3 3 0 016 0",
  music: "M9 18V5l10-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0M19 16a3 3 0 11-6 0 3 3 0 016 0",
  check: "M4 4h16v16H4zM8 12l3 3 5-6",
  cup: "M4 8h12v6a5 5 0 01-5 5H9a5 5 0 01-5-5zM16 10h2a2 2 0 010 5h-2",
  box: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  calc: "M5 3h14v18H5zM8 7h8M8 12h2M14 12h2M8 16h2M14 16h2",
  user: "M12 12a4 4 0 100-8 4 4 0 000 8M4 21c0-4 4-6 8-6s8 2 8 6",
  web: "M12 3a9 9 0 100 18 9 9 0 000-18M3 12h18M12 3c4 5 4 13 0 18M12 3c-4 5-4 13 0 18",
  money: "M3 6h18v12H3zM12 15a3 3 0 100-6 3 3 0 000 6",
  chart: "M4 20V4M4 20h16M8 16v-4M13 16V8M18 16v-6",
  ok: "M12 3a9 9 0 100 18 9 9 0 000-18M8 12l3 3 5-6",
  team: "M9 11a3 3 0 100-6 3 3 0 000 6M3 20c0-4 3-6 6-6s6 2 6 6M16 5a3 3 0 010 6M17 14c3 0 4 3 4 6",
  clock: "M12 3a9 9 0 100 18 9 9 0 000-18M12 7v5l3 2",
  calendar: "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4",
  slip: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  home: "M3 11l9-7 9 7v9H3zM10 20v-6h4v6",
  bell: "M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4",
  gear: "M12 15a3 3 0 100-6 3 3 0 000 6M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  chevron: "M8 10l4 4 4-4",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14M16 16l5 5",
} as const;

export type NavIconName = keyof typeof PATHS;

export function NavIcon({ name, className = "h-5 w-5" }: { name: NavIconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "more" ? 3 : 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
