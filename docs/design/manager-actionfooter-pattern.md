# Manager-Tab ActionFooter-Pattern (AF10–AF12)

**Context:** Owner-Programm #1022/#1024 · Gate: `scripts/check-manager-action-footer.sh` · Generator: `pnpm g:manager-tab`

## Requirements

- Declare the footer policy in `TAB_VIEWS` in `packages/web/src/features/manager/components/configurations/index.tsx`.
- Use `actionFooter: "required"` for pages with a persistent footer, such as Design and Achievements.
- Quiz (`play`) uses `actionFooter: "optional"`. Its start action is in the desktop detail column and the mobile action bar comes from `WorkspaceSplit`. See the [workspace guide](MANAGER_WORKSPACE.md).
- Use `actionFooter: "none"` with an `actionFooterReason` when actions are in the header, list or details, as in Catalog, Media and Results. Game defaults also uses `none` because each control saves its own change.
- Tabs with `actionFooter: "required"` import `ActionFooterCompact` from `@razzoozle/web/components/ui` and render it in the tab component.
- Each modified/new tab MUST have a `.test.tsx` following the `ConfigAchievements.test.tsx` pattern (SSR render, mock `react-i18next`, `useSocket`, `useConfig`, and `useActionFooterHostOptional`) with assertions bound to its declared `actionFooter` policy: `required` tabs assert `data-testid="action-footer-compact"`, while `none` tabs must register no footer (`configurations-footer-variants.test.tsx:608-690`).
- Run `bash scripts/check-manager-action-footer.sh` before committing (gate checks: no old ActionFooter imports, no sticky footer hacks, only one ActionFooterCompact per tab).
