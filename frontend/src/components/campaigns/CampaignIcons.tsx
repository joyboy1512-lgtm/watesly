const PATHS = {
  megaphone: "M3 11v2a1 1 0 0 0 1 1h2l4 4V6L6 10H4a1 1 0 0 0-1 1Zm11-5 6-3v18l-6-3M7 14l1 5h2",
  plus: "M12 5v14M5 12h14",
  report: "M4 20V4m0 16h16M8 16v-5m4 5V8m4 8v-3",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  users: "M8 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm8 0a3 3 0 1 0 0-6M2 20v-1a6 6 0 0 1 12 0v1m2-6a5 5 0 0 1 6 5v1",
  send: "m21 3-9 18-2-8-8-2 19-8Zm-11 10 4-4",
  check: "m5 12 4 4 10-10",
  checks: "m2 12 4 4 9-9m-2 9 1 1 9-9",
  reply: "M21 12a8 8 0 0 1-11.8 7L4 20l1.1-4.6A8 8 0 1 1 21 12ZM8 12h.01M12 12h.01M16 12h.01",
  search: "m21 21-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z",
  calendar: "M4 6h16v14H4V6Zm0 4h16M8 3v5m8-5v5",
  table: "M3 5h18v14H3V5Zm0 5h18M3 15h18M9 5v14",
  chevronDown: "m6 9 6 6 6-6",
  chevronLeft: "m15 6-6 6 6 6",
  chevronRight: "m9 6 6 6-6 6",
  chevronUp: "m6 15 6-6 6 6",
  filter: "M4 5h16l-6 8v5l-4 2v-7L4 5Z",
  columns: "M4 4h6v16H4V4Zm10 0h6v16h-6V4Z",
  download: "M12 4v11m0 0 4-4m-4 4-4-4M4 20h16",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  copy: "M9 9h11v11H9V9ZM5 15H4V4h11v1",
  edit: "M4 20h4L19 9l-4-4L4 16v4Zm9-13 4 4",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3 2",
  pause: "M9 5v14m6-14v14",
  play: "M7 4v16l13-8L7 4Z",
  cancel: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9 9l6 6m0-6-6 6",
  trash: "M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3",
  archive: "M3 5h18v4H3V5Zm2 4v11h14V9M10 13h4",
  restore: "M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5",
  alert: "M12 3 2 20h20L12 3Zm0 6v5m0 3h.01",
  refresh: "M20 11a8 8 0 0 0-14.9-3M4 4v4h4m-4 5a8 8 0 0 0 14.9 3M20 20v-4h-4",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-5v-5m0-3h.01",
  open: "M14 4h6v6m0-6-9 9M18 14v6H4V6h6",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0",
  file: "M6 3h9l4 4v14H6V3Zm8 0v5h5M9 13h7m-7 4h5",
  x: "m6 6 12 12M18 6 6 18",
  flag: "M5 21V4m0 0h11l-2 4 2 4H5",
  reset: "M4 4v6h6M20 20v-6h-6M5 15a7 7 0 0 0 12 3M19 9A7 7 0 0 0 7 6",
  drag: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  layers: "m12 2 10 5-10 5L2 7l10-5Zm-10 10 10 5 10-5M2 17l10 5 10-5",
  upload: "M12 20V9m0 0-4 4m4-4 4 4M4 4h16",
  image: "M4 4h16v16H4V4Zm4.5 6a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM20 15l-5-5L5 20",
  phoneOff: "M3 3l18 18M8.6 4H5a1 1 0 0 0-1 1 16 16 0 0 0 4.7 10.3m2.1 1.9a16 16 0 0 0 7.2 2.8 1 1 0 0 0 1-1v-3.4l-4.5-1.5-1.7 1.7",
  bellOff: "M3 3l18 18M18 14v-4a6 6 0 0 0-9.2-5M6.3 7.6A6 6 0 0 0 6 10v4l-2 3h12m-6 3a2 2 0 0 0 4 0",
  snow: "M12 2v20M2 12h20M5 5l14 14M19 5 5 19",
  flask: "M9 3h6m-5 0v6L4 20h16L14 9V3",
  cart: "M3 4h2l2.4 11h10.4L20 8H6.2M9 20h.01M17 20h.01"
} as const;

export type CampaignIconName = keyof typeof PATHS;

export function CIcon({ name, size = 18, className }: { name: CampaignIconName; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

export function WhatsAppGlyph({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#25d366"
        d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Z"
      />
      <path
        fill="#fff"
        d="M17.3 14.4c-.3-.1-1.7-.8-1.9-.9-.3-.1-.5-.1-.7.1l-.9 1.1c-.2.2-.3.2-.6.1a7.6 7.6 0 0 1-3.7-3.3c-.3-.5.3-.4.8-1.4.1-.2 0-.3 0-.5l-.9-2.1c-.2-.6-.5-.5-.7-.5h-.6a1.1 1.1 0 0 0-.8.4 3.4 3.4 0 0 0-1 2.5 5.9 5.9 0 0 0 1.2 3.1 13.4 13.4 0 0 0 5.2 4.6c1.9.8 2.7.9 3.6.7a3 3 0 0 0 2-1.4 2.4 2.4 0 0 0 .2-1.4c-.1-.1-.3-.2-.6-.3Z"
      />
    </svg>
  );
}
