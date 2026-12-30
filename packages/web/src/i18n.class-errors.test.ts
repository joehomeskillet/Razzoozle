import { expect, it } from "vitest"
import i18n, { loadRouteTranslations } from "./i18n"

it.each(["de", "en", "es", "fr", "it", "zh"])(
  "translates class bulk errors in %s without falling back",
  async (lng) => {
    await loadRouteTranslations("/manager/config/klassen")
    await i18n.loadLanguages(lng)
    const t = i18n.getFixedT(lng, "errors")
    const options = { fallbackLng: false }

    expect(t("errors:class.bulkEmpty", options)).not.toBe("class.bulkEmpty")
    expect(t("errors:class.bulkTooMany", options)).toContain("200")
  },
)
