# @milaboratories/web-haptics-polyfill

Polyfill of the imperative part of [WICG Web Haptics](https://github.com/WICG/web-haptics): `navigator.playHaptics(effect, intensity?)`.

`@platforma-sdk/ui-vue` installs it when a block app starts, so block code needs no import:

```ts
navigator.playHaptics?.("align");
```

The method exists only where the host exposes the bridge (the Platforma desktop app on macOS, once it ships the bridge), so the optional call is the feature check. Elsewhere `navigator.playHaptics` stays `undefined`.

## Behavior

- Effects: `hint`, `edge`, `tick`, `align`, `success`, `error`. Intensity is 0.0 to 1.0, default 1.0; a host may ignore it.
- Returns `undefined` and never throws. Nothing plays before the page has had user activation (`navigator.userActivation.hasBeenActive`).
- A native `navigator.playHaptics` is left as it is.

## Host contract

The host exposes a `HapticsBridge` function under `window[HAPTICS_BRIDGE_KEY]` before page scripts run, for example with Electron's `contextBridge.exposeInMainWorld`, and only where it can play haptics. The page can call the bridge directly, past the polyfill's checks, so the host validates both arguments, checks user activation, and throttles.
