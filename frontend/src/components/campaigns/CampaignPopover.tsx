import { CSSProperties, ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Small anchored popover with outside-click and ESC handling.
 * `portal` renders the panel on document.body with fixed positioning so it is not
 * clipped by scrolling containers (table rows, drawers).
 */
export default function CampaignPopover({
  trigger,
  children,
  align = "end",
  className = "",
  panelClassName = "",
  open: controlledOpen,
  onOpenChange,
  portal = false
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: "start" | "end";
  className?: string;
  panelClassName?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  portal?: boolean;
}) {
  const [innerOpen, setInnerOpen] = useState(false);
  const open = controlledOpen ?? innerOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setInnerOpen(next);
    onOpenChange?.(next);
  };
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: "hidden" });

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (ref.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        setOpen(false);
      }
    };
    const onScroll = (event: Event) => {
      if (panelRef.current?.contains(event.target as Node)) return;
      if (portal) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  });

  useLayoutEffect(() => {
    if (!open || !portal || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const panel = panelRef.current;
    const height = panel?.offsetHeight ?? 0;
    const width = panel?.offsetWidth ?? 0;
    const rtl = document.documentElement.dir === "rtl";
    const alignRight = (align === "end") !== rtl;
    const below = rect.bottom + 6;
    const top = below + height > window.innerHeight - 8 && rect.top - height - 6 > 8 ? rect.top - height - 6 : below;
    let left = alignRight ? rect.right - width : rect.left;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    setStyle({ position: "fixed", top: Math.max(8, top), left, visibility: "visible" });
  }, [open, portal, align]);

  useEffect(() => {
    if (!open) setStyle({ visibility: "hidden" });
  }, [open]);

  const close = () => setOpen(false);
  const content = typeof children === "function" ? children(close) : children;
  const panel = open ? (
    <div
      ref={panelRef}
      className={`cmp-popover-panel${portal ? " is-portal" : ` align-${align}`} ${panelClassName}`.trim()}
      role="dialog"
      style={portal ? style : undefined}
    >
      {content}
    </div>
  ) : null;

  return (
    <div className={`cmp-popover ${className}`.trim()} ref={ref}>
      {trigger({ open, toggle: () => setOpen(!open) })}
      {portal && panel
        ? createPortal(
            <div className="cmp-dashboard cmp-portal" dir={document.documentElement.dir || undefined}>
              {panel}
            </div>,
            document.body
          )
        : panel}
    </div>
  );
}
