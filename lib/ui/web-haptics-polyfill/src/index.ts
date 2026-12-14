/** Web Haptics proposal effects: https://github.com/WICG/web-haptics */
export type HapticEffect = "hint" | "edge" | "tick" | "align" | "success" | "error";

/** Global key under which a host exposes its `HapticsBridge` to the page. */
export const HAPTICS_BRIDGE_KEY = "platformaHaptics";

/** Host function that plays one effect; the host validates both arguments. */
export type HapticsBridge = (effect: string, intensity: number) => void;

declare global {
  interface Navigator {
    /** WICG Web Haptics `playHaptics`; absent where the host cannot play haptics. */
    playHaptics?(effect: HapticEffect, intensity?: number): void;
  }

  interface Window {
    [HAPTICS_BRIDGE_KEY]?: HapticsBridge;
  }
}

/** Defines `navigator.playHaptics` over the host bridge, unless the browser has it or the host has no bridge. */
export function installWebHapticsPolyfill(): void {
  const bridge = window[HAPTICS_BRIDGE_KEY];
  if ("playHaptics" in navigator || typeof bridge !== "function") {
    return;
  }
  Object.defineProperty(Navigator.prototype, "playHaptics", {
    configurable: true,
    enumerable: true,
    writable: true,
    // A method, not a function expression: it keeps its name and is no constructor, as WebIDL operations are.
    value: {
      playHaptics(effect: HapticEffect, intensity = 1): void {
        try {
          if (navigator.userActivation.hasBeenActive) {
            bridge(effect, intensity);
          }
        } catch {}
      },
    }.playHaptics,
  });
}
