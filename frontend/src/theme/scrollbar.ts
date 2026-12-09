/**
 * Hide an element's scroll bar while it still scrolls by wheel, touch, trackpad and keyboard.
 * Firefox reads `scrollbarWidth`; Chrome and Safari need the WebKit pseudo-element.
 */
export const hiddenScrollbarSx = {
  scrollbarWidth: "none",
  "&::-webkit-scrollbar": { display: "none" },
} as const;
