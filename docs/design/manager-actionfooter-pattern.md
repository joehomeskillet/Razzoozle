# Manager-Tab ActionFooter-Pattern (AF10–AF12)

**Context:** Owner-Programm #1022/#1024 · Gate: `scripts/check-manager-action-footer.sh` · Generator: `pnpm g:manager-tab`

## Requirements

- **EVERY manager tab** in `packages/web/src/features/manager/components/configurations/` MUST render a footer for consistent UX, even if empty.
- All `BUILTIN_TABS` entries in `index.tsx` MUST have `actionFooter: "required"`.
- Most manager tabs use `actionFooterVariant: "compact"` (icon-only bar); see existing tabs like `ConfigAchievements`, `ConfigSelectQuizz`, `ConfigCatalog` for reference.
- Import `ActionFooterCompact` from `@razzoozle/web/components/ui` and render it in the tab component.
- Each modified/new tab MUST have a `.test.tsx` following the `ConfigAchievements.test.tsx` pattern: SSR render, mock `react-i18next`, `useSocket`, `useConfig`, and `useActionFooterHostOptional`; verify footer markup includes `data-testid="action-footer-compact"`.
- Run `bash scripts/check-manager-action-footer.sh` before committing (gate checks: no old ActionFooter imports, no sticky footer hacks, only one ActionFooterCompact per tab).
