import type { Resource, ResourceLanguage } from "i18next"

const files = import.meta.glob<ResourceLanguage[string]>("../../../locales/*/{common,game,submit}.json", { eager: true, import: "default" })

/** The texts of all six languages, for i18n.init. */
export const resources: Resource = {}
for (const [path, texts] of Object.entries(files)) {
  const [lang, name] = path.split("/").slice(-2)
  resources[lang] = { ...resources[lang], [name.replace(".json", "")]: texts }
}
