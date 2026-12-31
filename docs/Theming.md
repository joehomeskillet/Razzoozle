# Theming

In Manager, open **Administration** and choose **Design**. The editor previews changes on the projector and phone. Choose **Save** to apply the design to new games.

The [design manifesto](design/MANIFEST.md) explains the colours, shapes and figures.

## What you can change

- **Logo.** Upload, replace or remove a PNG, JPG or WebP of up to 2 MB and 4096 pixels per side. With no custom logo, the preview shows the Razzoozle mark.
- **Main colour.** Choose a preset or a custom colour for primary buttons, selection, keyboard focus and the countdown bar's normal fill. The editor darkens colours that are too light for readable text. Raz and Zoo, the answer tiles and the countdown track keep their colours.
- **Sound.** Choose Off, Quiet or Normal for game sounds on the projector and phones.
- **Motion.** Choose Off, Calm or Normal for motion on the projector and phones. The device's reduced-motion preference still applies. Use **Test sound and motion** to try both settings in the preview.
- **Characters.** Choose Full for figures and gestures where the view has room, Reduced for still figures on screens such as entry, lobby and pause, or Off. With a custom logo or app name, the default is Off. Previously chosen player avatars remain visible.

## Back to original

Regular saves preserve additional settings from older designs. **Back to original** opens a confirmation and warns when those additional settings will also reset. Choose **Use original** to restore the default design in the draft. Choose **Save** to apply it. Custom CSS and JavaScript switches are managed separately in the developer settings.

## Local AI imagery

With the AI provider set to **local ComfyUI** (Z-Image), generate question and theme imagery on-device — no external service, keys stay server-side. Generated images are stored as WebP under the media volume.
