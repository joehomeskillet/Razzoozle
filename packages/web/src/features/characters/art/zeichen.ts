export const zeichenArt = Object.fromEntries(Object.entries(
  import.meta.glob<string>("../../../assets/rz/zeichen/*.svg", { eager: true, import: "default" }),
).map(([file, src]) => [file.replace(/^.*\/rz-zeichen-|\.svg$/gu, ""), src]))
