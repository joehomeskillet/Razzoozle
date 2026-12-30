# Theming

Open the **Design** tab in `/manager`. The editor previews changes on the projector and phone. Choose **Save** to apply the design to new games.

The [design manifesto](design/MANIFEST.md) explains which colours carry meaning across designs and which changes are planned for 10.4.

## What you can change

- **Logo.** Upload, replace or remove a PNG, JPG or WebP of up to 2 MB and 4096 pixels per side. With no custom logo, the preview shows the Razzoozle mark.
- **Main colour.** Choose a preset or a custom colour for primary buttons, selection, keyboard focus and the countdown bar's normal fill. The editor darkens colours that are too light for readable text. The landscape, answer tiles and countdown track keep their colours.
- **Sound.** Choose Off, Quiet or Normal for game sounds on the projector and phones.
- **Motion.** Choose Off, Calm or Normal for motion on the projector and phones. The device's reduced-motion preference still applies. Use **Test sound and motion** to try both settings in the preview.

## Back to original

Regular saves preserve additional settings from older designs. **Back to original** opens a confirmation and warns when those additional settings will also reset. Choose **Use original** to restore the default design in the draft. Choose **Save** to apply it. Custom CSS and JavaScript switches are managed separately in the developer settings.

## Local AI imagery

With the AI provider set to **local ComfyUI** (Z-Image), generate question and theme imagery on-device — no external service, keys stay server-side. Generated images are stored as WebP under the media volume.
