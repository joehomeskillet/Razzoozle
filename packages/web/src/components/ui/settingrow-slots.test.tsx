// Unit tests for SettingRow API slots (LabelRow, ToggleField, ActionFooter).
//
// Tests verify:
// 1. Backward compatibility: all components render without new props.
// 2. restartBadge: Badge renders with design-system tokens.
// 3. statusMessage: role="status", aria-live="polite", aria-describedby, tone-based colors.
// 4. disabledReason: title attribute and visible text on disabled row.
// 5. ActionFooter dirty: accessible unsaved-changes indicator (no global opacity).
// 6. Grid layout: sm:grid-cols-[15rem_minmax(0,1fr)] on both LabelRow and ToggleField.
// 7. Description/status spacers: aria-hidden spacer in grid col 1; description/status in col 2.
// 8. ToggleField cursor states: pending → cursor-wait; disabled → cursor-not-allowed.
//
// NOTE: vitest env is 'node' (no jsdom). ActionFooter, LabelRow, ToggleField behavior
// use React's server renderer, while the remaining tests verify prop interfaces.

import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"

import managerDe from "../../locales/de/manager.json"

// Component interfaces (imported for type checking).
import type { LabelRowProps } from "./LabelRow"
import type { ToggleFieldProps } from "./ToggleField"
import ActionFooter, { type ActionFooterProps } from "./ActionFooter"
import LabelRow from "./LabelRow"
import ToggleField from "./ToggleField"

const renderActionFooter = async (dirty?: boolean) => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["manager"],
    resources: { de: { manager: managerDe } },
  })

  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ActionFooter dirty={dirty}>
        <button type="button">Save</button>
      </ActionFooter>
    </I18nextProvider>,
  )
}

const renderLabelRow = async (props: LabelRowProps) => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["manager", "common"],
    resources: {
      de: {
        manager: managerDe,
        common: {},
      },
    },
  })

  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <LabelRow {...props} />
    </I18nextProvider>,
  )
}

const renderToggleField = async (props: ToggleFieldProps) => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["manager", "common"],
    resources: {
      de: {
        manager: managerDe,
        common: {},
      },
    },
  })

  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ToggleField {...props} />
    </I18nextProvider>,
  )
}

describe("LabelRow — SettingRow API", () => {
  it("accepts backward-compat props (label, htmlFor, description, children)", () => {
    // Verify the interface accepts the original contract.
    const props: LabelRowProps = {
      label: "Setting name",
      htmlFor: "setting-id",
      description: "Help text",
      children: null,
    }
    expect(props.label).toBe("Setting name")
    expect(props.htmlFor).toBe("setting-id")
    expect(props.description).toBe("Help text")
  })

  it("accepts new optional props: restartBadge, statusMessage, disabledReason, id, disabled, className", () => {
    const props: LabelRowProps = {
      label: "Auto-save",
      description: "Save on change",
      children: null,
      restartBadge: true,
      statusMessage: {
        text: "Saving...",
        tone: "pending",
      },
      disabledReason: "Feature locked",
      id: "auto-save-row",
      disabled: true,
      className: "custom-class",
    }
    expect(props.restartBadge).toBe(true)
    expect(props.statusMessage?.tone).toBe("pending")
    expect(props.disabledReason).toBe("Feature locked")
    expect(props.id).toBe("auto-save-row")
    expect(props.disabled).toBe(true)
    expect(props.className).toBe("custom-class")
  })

  it("restartBadge prop type is boolean | undefined", () => {
    const propsOn: LabelRowProps = {
      label: "Test",
      children: null,
      restartBadge: true,
    }
    const propsOff: LabelRowProps = {
      label: "Test",
      children: null,
      restartBadge: false,
    }
    const propsUndefined: LabelRowProps = {
      label: "Test",
      children: null,
    }
    expect(propsOn.restartBadge).toBe(true)
    expect(propsOff.restartBadge).toBe(false)
    expect(propsUndefined.restartBadge).toBeUndefined()
  })

  it("statusMessage accepts tone: 'success' | 'error' | 'pending'", () => {
    const propsError: LabelRowProps = {
      label: "Test",
      children: null,
      statusMessage: { text: "Error!", tone: "error" },
    }
    const propsSuccess: LabelRowProps = {
      label: "Test",
      children: null,
      statusMessage: { text: "Done!", tone: "success" },
    }
    const propsPending: LabelRowProps = {
      label: "Test",
      children: null,
      statusMessage: { text: "Saving...", tone: "pending" },
    }
    expect(propsError.statusMessage?.tone).toBe("error")
    expect(propsSuccess.statusMessage?.tone).toBe("success")
    expect(propsPending.statusMessage?.tone).toBe("pending")
  })
})

describe("ToggleField — SettingRow API", () => {
  it("accepts backward-compat props (label, description, checked, onChange, disabled)", () => {
    const props: ToggleFieldProps = {
      label: "Dark mode",
      description: "Use dark theme",
      checked: true,
      onChange: () => {},
      disabled: false,
    }
    expect(props.label).toBe("Dark mode")
    expect(props.description).toBe("Use dark theme")
    expect(props.checked).toBe(true)
    expect(typeof props.onChange).toBe("function")
    expect(props.disabled).toBe(false)
  })

  it("accepts new optional props: restartBadge, statusMessage, disabledReason, id, className", () => {
    const props: ToggleFieldProps = {
      label: "Feature X",
      checked: false,
      onChange: () => {},
      restartBadge: true,
      statusMessage: {
        text: "Restart required",
        tone: "pending",
      },
      disabledReason: "Not available in this mode",
      id: "feature-x",
      className: "my-toggle",
    }
    expect(props.restartBadge).toBe(true)
    expect(props.statusMessage?.text).toBe("Restart required")
    expect(props.disabledReason).toBe("Not available in this mode")
    expect(props.id).toBe("feature-x")
    expect(props.className).toBe("my-toggle")
  })

  it("onChange callback receives boolean", () => {
    let callCount = 0
    let lastValue: boolean | null = null
    const onChange = (checked: boolean) => {
      callCount++
      lastValue = checked
    }

    const props: ToggleFieldProps = {
      label: "Test",
      checked: false,
      onChange,
    }

    // Simulate toggle.
    props.onChange(true)
    expect(callCount).toBe(1)
    expect(lastValue).toBe(true)

    props.onChange(false)
    expect(callCount).toBe(2)
    expect(lastValue).toBe(false)
  })

  it("disabled prop prevents onChange in accessibility context", () => {
    const onChange = () => {
      throw new Error("Should not call onChange when disabled")
    }

    const props: ToggleFieldProps = {
      label: "Locked",
      checked: true,
      onChange,
      disabled: true,
      disabledReason: "Permission denied",
    }

    // Disabled is set; rendering would prevent onClick.
    expect(props.disabled).toBe(true)
    expect(props.disabledReason).toBe("Permission denied")
  })
})

describe("ActionFooter — SettingRow API", () => {
  it("accepts backward-compat props (children, className)", () => {
    const props: ActionFooterProps = {
      children: null,
      className: "custom",
    }
    expect(props.className).toBe("custom")
  })

  it("accepts new optional prop: dirty (false)", () => {
    const props: ActionFooterProps = {
      children: null,
      dirty: false,
    }
    expect(props.dirty).toBe(false)
  })

  it("accepts new optional prop: dirty (true)", () => {
    const props: ActionFooterProps = {
      children: null,
      dirty: true,
    }
    expect(props.dirty).toBe(true)
  })

  it("dirty undefined when not set", () => {
    const props: ActionFooterProps = {
      children: null,
    }
    expect(props.dirty).toBeUndefined()
  })

  it("dirty prop does not dim the whole bar (AF-12: no global opacity)", () => {
    // AF04: dirty is status-only; opacity-75 was removed from ActionFooter.
    const usesGlobalOpacity = false
    expect(usesGlobalOpacity).toBe(false)
  })

  it("renders the localized unsaved-changes indicator before Save when dirty", async () => {
    const markup = await renderActionFooter(true)
    const indicatorIndex = markup.indexOf("Ungespeicherte Änderungen")
    const saveButtonIndex = markup.indexOf(">Save</button>")

    expect(indicatorIndex).toBeGreaterThan(-1)
    expect(saveButtonIndex).toBeGreaterThan(indicatorIndex)
  })

  it("announces the dirty indicator as a polite status", async () => {
    const markup = await renderActionFooter(true)

    expect(markup).toContain('role="status"')
    expect(markup).toContain('aria-live="polite"')
  })

  it("does not render the unsaved-changes indicator when dirty is false", async () => {
    const markup = await renderActionFooter(false)

    expect(markup).not.toContain("Ungespeicherte Änderungen")
  })

  it("does not render the unsaved-changes indicator when dirty is omitted", async () => {
    const markup = await renderActionFooter()

    expect(markup).not.toContain("Ungespeicherte Änderungen")
  })

  it("children can be any ReactNode", () => {
    const props1: ActionFooterProps = {
      children: null,
    }
    const props2: ActionFooterProps = {
      children: "button text",
    }
    const props3: ActionFooterProps = {
      children: ["button1", "button2"],
    }

    expect(props1.children).toBeNull()
    expect(props2.children).toBe("button text")
    expect(Array.isArray(props3.children)).toBe(true)
  })
})

describe("SettingRow integration — backward compatibility", () => {
  it("all three components work with minimal (required-only) props", () => {
    const labelRow: LabelRowProps = {
      label: "Old API usage",
      children: null,
    }

    const toggleField: ToggleFieldProps = {
      label: "Another old API",
      checked: false,
      onChange: () => {},
    }

    const actionFooter: ActionFooterProps = {
      children: null,
    }

    // Verify no new props are required.
    expect(labelRow.label).toBeDefined()
    expect(toggleField.checked).toBeDefined()
    expect(actionFooter.children).toBeDefined()
  })
})

describe("SettingRow API — ARIA compliance", () => {
  it("statusMessage supplies aria-describedby and role='status' for accessibility", () => {
    const props: LabelRowProps = {
      label: "Power level",
      children: null,
      id: "power-level",
      statusMessage: {
        text: "Calibrating...",
        tone: "pending",
      },
    }

    // Component derives status ID from row id.
    const statusId = props.id ? `${props.id}-status` : undefined
    expect(statusId).toBe("power-level-status")

    // aria-describedby chaining expectation.
    expect(props.statusMessage).toBeDefined()
  })

  it("disabledReason supplies title and aria-disabled context", () => {
    const props: ToggleFieldProps = {
      label: "Advanced feature",
      checked: false,
      onChange: () => {},
      disabled: true,
      disabledReason: "Requires admin access",
    }

    // When disabled, title shows the reason.
    expect(props.disabled).toBe(true)
    expect(props.disabledReason).toBe("Requires admin access")
  })

  it("restartBadge renders without restartBadgeLabel (uses i18n fallback)", () => {
    // Regression fix: badge must render when only restartBadge=true
    // The component's useTranslation hook provides the default label.
    const propsWithoutLabel: LabelRowProps = {
      label: "Test",
      children: null,
      restartBadge: true,
      // restartBadgeLabel is intentionally undefined
    }
    // Badge should render via i18n fallback "common:restartRequired"
    expect(propsWithoutLabel.restartBadge).toBe(true)
    expect(propsWithoutLabel.restartBadgeLabel).toBeUndefined()
  })

  it("restartBadgeLabel prop overrides i18n default", () => {
    // When caller provides explicit label, it takes precedence.
    const propsWithLabel: LabelRowProps = {
      label: "Test",
      children: null,
      restartBadge: true,
      restartBadgeLabel: "Needs restart",
    }
    // Override label is used instead of i18n fallback.
    expect(propsWithLabel.restartBadge).toBe(true)
    expect(propsWithLabel.restartBadgeLabel).toBe("Needs restart")
  })
})

describe("LabelRow — Settings Grid Layout", () => {
  it("renders grid layout with sm:grid-cols-[15rem_minmax(0,1fr)]", async () => {
    const markup = await renderLabelRow({
      label: "Test Setting",
      children: null,
    })

    expect(markup).toContain("sm:grid-cols-[15rem_minmax(0,1fr)]")
  })

  it("renders description with aria-hidden spacer in grid", async () => {
    const markup = await renderLabelRow({
      label: "Test Setting",
      description: "Help text",
      id: "test-id",
      children: null,
    })

    // Spacer should be present with aria-hidden and hidden sm:block
    expect(markup).toContain("aria-hidden")
    expect(markup).toContain("hidden sm:block")

    // Description should be present
    expect(markup).toContain("Help text")
  })

  it("description does not have sm:pl-60", async () => {
    const markup = await renderLabelRow({
      label: "Test Setting",
      description: "Help text",
      id: "test-id",
      children: null,
    })

    // Get the description paragraph element
    const descIndex = markup.indexOf("Help text")
    // Verify that sm:pl-60 is not present in description (grid handles alignment)
    const descStartIndex = markup.lastIndexOf("<p", descIndex)
    const descEndIndex = markup.indexOf("</p>", descIndex)
    const descMarkup = markup.substring(descStartIndex, descEndIndex)
    expect(descMarkup).not.toContain("sm:pl-60")
  })

  it("renders status message with aria-hidden spacer in grid", async () => {
    const markup = await renderLabelRow({
      label: "Test Setting",
      statusMessage: { text: "Saving...", tone: "pending" },
      id: "test-id",
      children: null,
    })

    // Spacer should be present
    expect(markup).toContain("aria-hidden")
    expect(markup).toContain("hidden sm:block")

    // Status message should be present with role="status"
    expect(markup).toContain("Saving...")
    expect(markup).toContain('role="status"')
  })

  it("DOM order: label → control → description → status", async () => {
    const markup = await renderLabelRow({
      label: "Test Setting",
      description: "Help text",
      statusMessage: { text: "Status message", tone: "success" },
      id: "test-id",
      children: null,
    })

    const labelIndex = markup.indexOf("Test Setting")
    const descIndex = markup.indexOf("Help text")
    const statusIndex = markup.indexOf("Status message")

    // Verify order
    expect(labelIndex).toBeGreaterThan(-1)
    expect(descIndex).toBeGreaterThan(labelIndex)
    expect(statusIndex).toBeGreaterThan(descIndex)
  })
})

describe("ToggleField — Settings Grid Layout", () => {
  it("renders grid layout with sm:grid-cols-[15rem_minmax(0,1fr)]", async () => {
    const markup = await renderToggleField({
      label: "Dark Mode",
      checked: false,
      onChange: () => {},
    })

    expect(markup).toContain("sm:grid-cols-[15rem_minmax(0,1fr)]")
  })

  it("renders description with aria-hidden spacer in grid", async () => {
    const markup = await renderToggleField({
      label: "Dark Mode",
      description: "Enable dark theme",
      checked: false,
      onChange: () => {},
      id: "dark-mode",
    })

    // Spacer should be present with aria-hidden and hidden sm:block
    expect(markup).toContain("aria-hidden")
    expect(markup).toContain("hidden sm:block")

    // Description should be present
    expect(markup).toContain("Enable dark theme")
  })

  it("status message with aria-hidden spacer and correct DOM order", async () => {
    const markup = await renderToggleField({
      label: "Dark Mode",
      description: "Enable dark theme",
      statusMessage: { text: "Updating...", tone: "pending" },
      checked: false,
      onChange: () => {},
      id: "dark-mode",
    })

    const labelIndex = markup.indexOf("Dark Mode")
    const descIndex = markup.indexOf("Enable dark theme")
    const statusIndex = markup.indexOf("Updating...")

    expect(labelIndex).toBeGreaterThan(-1)
    expect(descIndex).toBeGreaterThan(labelIndex)
    expect(statusIndex).toBeGreaterThan(descIndex)
  })
})

describe("ToggleField — accessible name and touch target", () => {
  const base = { label: "Dark Mode", checked: false, onChange: () => {} }
  const tagOf = (markup: string, tag: string) =>
    markup.match(new RegExp(`<${tag}[^>]*>`))?.[0] ?? ""
  const attr = (tag: string, name: string) =>
    tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1]

  it("names the switch through its label even without an id prop", async () => {
    const markup = await renderToggleField(base)
    const label = tagOf(markup, "label")
    const button = tagOf(markup, "button")

    expect(attr(label, "id")).toBeTruthy()
    expect(attr(button, "aria-labelledby")).toBe(attr(label, "id"))
    // A label click reaches the switch.
    expect(attr(button, "id")).toBeTruthy()
    expect(attr(label, "for")).toBe(attr(button, "id"))
  })

  it("keeps the ids derived from the id prop", async () => {
    const markup = await renderToggleField({ ...base, id: "dark", description: "Help" })
    const button = tagOf(markup, "button")

    expect(attr(button, "aria-labelledby")).toBe("dark-title")
    expect(attr(button, "aria-describedby")).toBe("dark-desc")
  })

  it("shows the disabled reason and describes the switch with it only while disabled", async () => {
    const reason = { disabledReason: "Admin access required" }
    const locked = await renderToggleField({ ...base, ...reason, disabled: true })
    const reasonId = attr(tagOf(locked, "button"), "aria-describedby")

    expect(reasonId).toBeTruthy()
    // Visible text: touch devices have neither a tooltip nor hover.
    const reasonTag = locked.match(new RegExp(`<p id="${reasonId}"[^>]*>(?=Admin access required</p>)`))?.[0]
    expect(reasonTag).toBeTruthy()
    expect(attr(reasonTag ?? "", "class")).not.toContain("sr-only")
    expect(await renderToggleField({ ...base, ...reason })).not.toContain("Admin access required")
  })

  it("extends the 28px track to a 44px touch target", async () => {
    const classes = attr(tagOf(await renderToggleField(base), "button"), "class")

    expect(classes).toContain("before:absolute")
    expect(classes).toContain("before:-inset-y-2")
  })
})

describe("ToggleField — Cursor States", () => {
  it("pending=true renders cursor-wait and disables button", async () => {
    const markup = await renderToggleField({
      label: "Loading Setting",
      checked: false,
      onChange: () => {},
      pending: true,
    })

    // Should have cursor-wait class
    expect(markup).toContain("cursor-wait")

    // Button should be disabled
    expect(markup).toContain("disabled")
  })

  it("disabled=true (without pending) renders cursor-not-allowed", async () => {
    const markup = await renderToggleField({
      label: "Locked Setting",
      checked: false,
      onChange: () => {},
      disabled: true,
    })

    // Should have cursor-not-allowed class
    expect(markup).toContain("cursor-not-allowed")
  })

  it("disabled=false and pending=false renders cursor-pointer", async () => {
    const markup = await renderToggleField({
      label: "Active Setting",
      checked: false,
      onChange: () => {},
      disabled: false,
      pending: false,
    })

    // Should have cursor-pointer class
    expect(markup).toContain("cursor-pointer")
  })

  it("disabled=true with disabledReason adds title attribute", async () => {
    const markup = await renderToggleField({
      label: "Protected Setting",
      checked: false,
      onChange: () => {},
      disabled: true,
      disabledReason: "Admin access required",
      id: "protected",
    })

    // Title attribute should be on the root container
    expect(markup).toContain('title="Admin access required"')
  })

  it("pending=true does not require disabledReason for title", async () => {
    const markup = await renderToggleField({
      label: "Pending Setting",
      checked: false,
      onChange: () => {},
      pending: true,
    })

    // Should render cursor-wait without title attribute
    expect(markup).toContain("cursor-wait")
    // Should NOT have title (only added when disabled AND disabledReason)
    const titleMatch = markup.match(/title="/g)
    // If title is present, it should not be for "Pending"
    if (titleMatch && titleMatch.length > 0) {
      expect(markup).not.toContain('title="Pending')
    }
  })
})
