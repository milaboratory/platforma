import { afterEach, describe, expect, it, vi } from "vitest";
import { HAPTICS_BRIDGE_KEY, installWebHapticsPolyfill } from "./index";

function setUserActivation(hasBeenActive: boolean) {
  Object.defineProperty(navigator, "userActivation", {
    configurable: true,
    value: { hasBeenActive },
  });
}

function installWithBridge() {
  const bridge = vi.fn();
  window[HAPTICS_BRIDGE_KEY] = bridge;
  installWebHapticsPolyfill();
  return bridge;
}

describe("installWebHapticsPolyfill", () => {
  afterEach(() => {
    Reflect.deleteProperty(Navigator.prototype, "playHaptics");
    Reflect.deleteProperty(navigator, "userActivation");
    Reflect.deleteProperty(window, HAPTICS_BRIDGE_KEY);
  });

  it("forwards the effect and the intensity after user activation", () => {
    const bridge = installWithBridge();
    setUserActivation(true);
    expect(navigator.playHaptics?.("align", 0.4)).toBeUndefined();
    expect(bridge).toHaveBeenCalledWith("align", 0.4);
  });

  it("defaults the intensity to 1", () => {
    const bridge = installWithBridge();
    setUserActivation(true);
    navigator.playHaptics?.("tick");
    expect(bridge).toHaveBeenCalledWith("tick", 1);
  });

  it("sends nothing before user activation", () => {
    const bridge = installWithBridge();
    setUserActivation(false);
    navigator.playHaptics?.("tick");
    expect(bridge).not.toHaveBeenCalled();
  });

  it("sends nothing and does not throw without navigator.userActivation", () => {
    const bridge = installWithBridge();
    expect(navigator.playHaptics?.("tick")).toBeUndefined();
    expect(bridge).not.toHaveBeenCalled();
  });

  it("swallows a bridge that throws", () => {
    const bridge = installWithBridge();
    bridge.mockImplementation(() => {
      throw new Error("could not be cloned");
    });
    setUserActivation(true);
    expect(navigator.playHaptics?.("tick")).toBeUndefined();
    expect(bridge).toHaveBeenCalled();
  });

  it("does not install without a bridge", () => {
    installWebHapticsPolyfill();
    expect("playHaptics" in navigator).toBe(false);
  });

  it("keeps a native playHaptics", () => {
    const native = vi.fn();
    Object.defineProperty(Navigator.prototype, "playHaptics", {
      configurable: true,
      value: native,
    });
    installWithBridge();
    expect(navigator.playHaptics).toBe(native);
  });

  it("defines a method like a WebIDL operation", () => {
    installWithBridge();
    expect(Object.getOwnPropertyDescriptor(Navigator.prototype, "playHaptics")).toMatchObject({
      configurable: true,
      enumerable: true,
      writable: true,
    });
    const playHaptics = navigator.playHaptics;
    expect(playHaptics?.name).toBe("playHaptics");
    expect(playHaptics?.length).toBe(1);
    expect(Object.hasOwn(playHaptics ?? {}, "prototype")).toBe(false);
  });
});
