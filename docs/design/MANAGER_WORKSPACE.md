# Manager workspace (10.5)

**Quiz** is the menu label for `/manager/config/play`. It opens **My quizzes**,
the default Manager page when there is no saved tab. Select a quiz on the left
to prepare the next game on the right. On a narrow screen, use **Options** in
the bottom bar. Open **Cover image** in the question editor to choose a cover
or use **Automatic**. Raz is the app icon and the default Manager mark.

Running games, results, catalog, media, submissions and accounts put the
selected entry's details beside the list on desktop and in a bottom sheet on
narrow screens.

## README screenshot

Run `node scripts/readme-screenshots.mjs --help` from the checkout root that
contains `package.json` and `scripts/readme-screenshots.mjs`. In a worktree,
start there. Run `pnpm run i18n:check` and `pnpm exec oxlint --quiet` from the
same directory.

The capture writes `docs/screenshots/manager.webp` at 1280 × 800. It uses five
fictional quizzes visible only in the capture browser and selects the first
one to show the preparation panel.

## Component guide

Import the named components and their props from
`@razzoozle/web/features/manager/components/console/workspace`.
Keep one `ConsoleShell`. The page owns the active ID, filters, permissions and requests.
Pass translated labels and formatted values. Keep dialogs and drafts keyed to the original ID.
The test-only example lives in `src/__tests__/e2e/workspace.fixture.tsx` under the web package.

## Page and split

`WorkspacePage` renders one H1 and accepts one optional creation action.
`menu` takes existing `ListRowAction` items and a separate accessible name.
Set the action's `disabled` flag to lock both buttons. Give the main action
and the menu trigger separate `testId` values when tests address them.
Omit it for a single button. `shortLabel` replaces the label below 640 px and must be
a part of it. Set `secondary` when the page's main action stands in the details.
Pass the actual trigger to `openDetail` even on touch.
On desktop it does nothing. Up to 960 CSS px it opens the bottom sheet.
The desktop column stays beside the list and scrolls on its own. Do not contain
its overscroll: the wheel moves the page when the column has nothing to scroll.
Pass the ID of the shown entry as `detailKey`. A new ID puts the column and the
sheet back at the top.
Resizing never selects an item or opens a new dialog. Pass null for absent details.
Pass a loading indicator for pending details so the sheet opens on activation.

```tsx
<WorkspacePage id="games" title={heading} action={{
  label: createLabel, onClick: create, icon: Plus, disabled: bulkMode,
  testId: "quizz-create-btn",
  menu: { label: otherWays, actions: createActions },
}}>
  <WorkspaceSplit sheetTitle={detailsLabel} detail={details} detailKey={id}>
    {openDetail => (
      <WorkspaceList label={heading}>
        {visible.map(item => (
          <WorkspaceRow key={item.id} title={item.name} meta={item.date}
            cover={<CoverImage src={item.url} motif="classic" />}
            mark={<StatusMark>{item.status}</StatusMark>}
            selected={id === item.id} actions={actionsFor(item.id)}
            onSelect={trigger => { setId(item.id); openDetail(trigger) }} />
        ))}
      </WorkspaceList>
    )}
  </WorkspaceSplit>
</WorkspacePage>
```

For Quiz, select the ID only. Open options from the compact bar.
`mobileFooter` registers one `ActionFooter` with the shell only on small screens.
Set `actionFooter: "optional"` in the tab rule for this layout.
The caller controls when to mount expensive detail data. An unopened mobile sheet
does not mount its content. Close or unmount the split on scope changes.
Attach React event handlers to the controls that own the action. Handlers above
`WorkspaceSplit` can fire twice for events in the mobile detail portal.

```tsx
<WorkspaceSplit detail={options} detailKey={quizId} sheetTitle={optionsLabel}
  mobileFooter={open => ({
    context: summary,
    secondaryActions: <Button variant="secondary" onClick={e => open(e.currentTarget)}>{optionsLabel}</Button>,
    primaryAction: startButton,
  })}>
  {() => quizList}
</WorkspaceSplit>
```

## Filters and rows

`WorkspaceTabs` owns the active panel. Left, Right, Home and End skip disabled tabs.
Use each tab's `disabled` flag to lock scope changes during bulk selection.
`onChange` reports a real change only, not a press on the active tab.
The list has one Tab stop. Up, Down, Home and End move between rows.
When entering the list, Tab lands on the selected row if one is available.
Left and Right reach sibling actions. Enter or Space activates the focused control.
Name icon actions with both the operation and the target. Pass only allowed actions.
`WorkspaceRow` puts `id`, `testId` and `ariaLabel` on the choice button.
Pass `menuName` when rows can share a title, and `person` for a row with an avatar.
For delete confirmations, use `useDeleteFocus` with the next surviving row's
button ID and the search or create control's ID as fallback. Call `release`
when the confirmed deletion removes the trigger.
A list built on `ListRow` directly can set `workspace.wrapTitle` to show the
whole title below 640 px, and `workspace.unselectedMark` to hint that an
unselected row opens something.
`CoverImage` takes a resolved URL or a world key. It is decorative.
Use `quizCoverUrl` for a quiz or an entry, `titleCoverUrl` where only the title is known.
The picture of a row never changes with the choice.
Use a separately described image for content that conveys information.

```tsx
<SearchField id="filter" value={query} onChange={setQuery} placeholder={searchLabel} />
<WorkspaceTabs label={scopeLabel} value={scope} onChange={setScope}
  tabs={[
    { key: "active", label: activeLabel, count },
    { key: "archive", label: archiveLabel, disabled: bulkMode, testId: "quiz-archive-tab" },
  ]}>
  {list}
</WorkspaceTabs>
<EmptyState headline={noHits} figure={duoCurious} action={{ label: resetLabel, onClick: reset }} />
```

## Details and bulk mode

Use a cover or a decorative figure in the header. Children hold domain content.
Pass an optional `eyebrow` for the line above the detail title.
In the desktop column the detail header stays visible while the rest scrolls.
The primary colour defaults to ink. Use yellow for play or approval.
Use `extraActions` for a custom control such as an export menu beside the
secondary actions. Confirm the destructive action in the existing alert dialog.
Non-modal menus in a mobile sheet must portal inside the sheet. `RejectMenu`
uses the enclosing workspace detail as its portal container.
The sheet ignores outside interactions on portalled menus and dialogs, even
when the menu and the sheet use different Radix versions. For a dialog opened
from the detail, pass `overlayOpen` while it owns dismissal.

```tsx
<WorkspaceDetail title={name} eyebrow={detailLabel} meta={date} figure={duoReady}
  facts={[{ label: playerLabel, value: players }]}
  primary={{ label: resumeLabel, onClick: resume, tone: "yellow" }}
  secondary={[{ label: copyLabel, onClick: copy }]}
  extraActions={exportMenu}
  danger={{ label: endLabel, onClick: confirmEnd }}>
  {summary}
</WorkspaceDetail>
```

Enter bulk mode explicitly. Use stable, unique, permitted IDs in both lists.
Reset on account or scope change. Keep filtered IDs until removed or disallowed.
Use `selection.deselect(succeeded)` on partial success.
In workspace mode pass `selection.hiddenCount` directly, including zero.
Set `emptyFocusId` to a focusable control that remains when the list is empty.

```tsx
const selection = useEntitySelection(visibleIds, existingIds)
<SelectionBar id="visible" label={bulkLabel} selectedCount={selection.selected.size}
  totalCount={visibleIds.length} hiddenCount={selection.hiddenCount} emptyFocusId="filter"
  allSelected={selection.allSelected} someSelected={selection.someSelected}
  onToggleAll={selection.toggleAll} onClear={selection.clear} actions={bulkActions} />
<WorkspaceRow multiple title={name} selected={selection.isSelected(id)}
  onSelect={() => selection.toggle(id)} />
```
