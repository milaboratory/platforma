# @milaboratories/web-haptics-polyfill

## 0.1.0

### Minor Changes

- 0db8cea: Block UIs can play trackpad haptics with `navigator.playHaptics?.(effect, intensity)`, the imperative API of the WICG Web Haptics proposal. Effects: `hint`, `edge`, `tick`, `align`, `success`, `error`. Intensity is 0.0 to 1.0 (default 1.0); a host may ignore it.

  - The new `@milaboratories/web-haptics-polyfill` package defines `navigator.playHaptics` over a bridge function that the host exposes under `window[HAPTICS_BRIDGE_KEY]`, and types it on `Navigator`.
  - `defineAppV3` installs the polyfill. The method exists only where the host exposes the bridge (the desktop app on macOS, once it ships the bridge), so the optional call is the feature check.
  - The method returns `undefined` and never throws. Nothing plays before the page has had user activation.
  - `@platforma-sdk/ui-vue` exports the `HapticEffect` type.
