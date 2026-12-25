# Manager-Tab ActionFooter-Pattern (AF10–AF12)

**Context:** Owner-Programm #1022/#1024 · Gate: `scripts/check-manager-action-footer.sh` · Generator: `pnpm g:manager-tab`

## Requirements

- Tabs with page/footer actions in `packages/web/src/features/manager/components/configurations/` use `actionFooter: "required"` in `BUILTIN_TABS` (`index.tsx`) and render `ActionFooterCompact`.
- Action-free tabs (`results`, `game-mode`, `running-games`) declare `actionFooter: "none"` with `actionFooterReason` in `BUILTIN_TABS` (`index.tsx:67-75,172-231`), matching `design.md` AF-14/AF-15.
- Most manager tabs use `actionFooterVariant: "compact"` (icon-only bar); see existing tabs like `ConfigAchievements`, `ConfigSelectQuizz`, `ConfigCatalog` for reference.
- Import `ActionFooterCompact` from `@razzoozle/web/components/ui` and render it in the tab component.
- Each modified/new tab MUST have a `.test.tsx` following the `ConfigAchievements.test.tsx` pattern: SSR render, mock `react-i18next`, `useSocket`, `useConfig`, and `useActionFooterHostOptional`; verify footer markup includes `data-testid="action-footer-compact"`.
- Run `bash scripts/check-manager-action-footer.sh` before committing (gate checks: no old ActionFooter imports, no sticky footer hacks, only one ActionFooterCompact per tab).
