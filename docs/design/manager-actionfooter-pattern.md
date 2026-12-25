# Manager-Tab ActionFooter-Pattern (AF10–AF12)

**Context:** Owner-Programm #1022/#1024 · Gate: `scripts/check-manager-action-footer.sh` · Generator: `pnpm g:manager-tab`

## Requirements

- Tabs with page/footer actions in `packages/web/src/features/manager/components/configurations/` use `actionFooter: "required"` in `BUILTIN_TABS` (`index.tsx`) and render `ActionFooterCompact`.
- Tabs without footer actions (`results`, `gamemode`, `running`) declare `actionFooter: "none"` with `actionFooterReason` in `BUILTIN_TABS` (`index.tsx:67-75,168-227`), matching `design.md` AF-14/AF-15. `none` means **no footer bar** (the tab may still provide inline/row/bulk actions directly on the page, e.g. delete and share in `ConfigResults.tsx:151-212`).
- Most manager tabs use `actionFooterVariant: "compact"` (icon-only bar); see existing tabs like `ConfigAchievements`, `ConfigSelectQuizz`, `ConfigCatalog` for reference.
- Tabs with `actionFooter: "required"` import `ActionFooterCompact` from `@razzoozle/web/components/ui` and render it in the tab component.
- Each modified/new tab MUST have a `.test.tsx` following the `ConfigAchievements.test.tsx` pattern (SSR render, mock `react-i18next`, `useSocket`, `useConfig`, and `useActionFooterHostOptional`) with assertions bound to its declared `actionFooter` policy: `required` tabs assert `data-testid="action-footer-compact"`, while `none` tabs must register no footer (`configurations-footer-variants.test.tsx:608-690`).
- Run `bash scripts/check-manager-action-footer.sh` before committing (gate checks: no old ActionFooter imports, no sticky footer hacks, only one ActionFooterCompact per tab).
