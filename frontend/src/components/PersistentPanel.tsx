import { useLayoutEffect, useRef } from "react";

export interface PanelSlotProps {
  /** Element the panel is rendered into; only one slot may be on screen at a time. */
  readonly host: HTMLElement;
}

/** Create the element once per app; pair it with `createPortal(panel, host)`. */
export function createPanelHost(): HTMLElement {
  const host = document.createElement("div");
  host.style.height = "100%";
  return host;
}

/**
 * Place where the panel appears. Switching between the phone drawer and the desktop panel only
 * moves the element, so the panel keeps its typed values and running requests.
 */
export function PanelSlot({ host }: PanelSlotProps) {
  const slotRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    slotRef.current?.append(host);
  }, [host]);
  return <div ref={slotRef} style={{ height: "100%" }} />;
}
