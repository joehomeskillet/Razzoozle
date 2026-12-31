// Only bundled by workspaceBounds.spec.ts. No server or production route.
import "@fontsource-variable/rubik/wght.css"
import "@razzoozle/web/index.css"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import { duoCurious, duoReady } from "@razzoozle/web/features/characters/art/duo"
import { RejectMenu } from "@razzoozle/web/features/manager/components/configurations/submissions/RejectMenu"
import ConsoleShell from "@razzoozle/web/features/manager/components/console/ConsoleShell"
import {
  CoverImage, EmptyState, SearchField, SelectionBar, StatusMark, useEntitySelection,
  WorkspaceDetail, WorkspaceList, WorkspacePage, WorkspaceRow, WorkspaceSplit, WorkspaceTabs,
} from "@razzoozle/web/features/manager/components/console/workspace"
import de from "@razzoozle/web/locales/de/manager.json"
import fr from "@razzoozle/web/locales/fr/manager.json"
import zh from "@razzoozle/web/locales/zh/manager.json"
import commonDe from "@razzoozle/web/locales/de/common.json"
import commonFr from "@razzoozle/web/locales/fr/common.json"
import commonZh from "@razzoozle/web/locales/zh/common.json"
import { createInstance } from "i18next"
import { FileUp, Pencil, Play, Plus, Trash2 } from "lucide-react"
import { useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { I18nextProvider, initReactI18next } from "react-i18next"

const params = new URLSearchParams(location.search)
const lang = params.get("lang") === "zh" ? "zh" : params.get("lang") === "fr" ? "fr" : "de"
const title = {
  de: "Gewässerökosysteme und ihre aussergewöhnlichen Bewohner in der Schweiz",
  fr: "À la découverte des écosystèmes aquatiques et de leurs habitants extraordinaires",
  zh: "探索瑞士山区各类水生生态系统中的奇妙生物和它们赖以生存的自然环境",
}[lang].repeat(2)
const ids = Array.from({ length: Number(params.get("count") ?? 3) }, (_, i) => i + 1)
const quiz = params.has("quiz")
const bulk = params.has("bulk")
const strings = { de, fr, zh }[lang].quizz
const name = (id: number) => `${id} · ${title}`
const heading = { de: "Meine Quiz", fr: "Mes quiz", zh: "我的测验" }[lang]

let mounts = 0
function Draft() {
  const [instance] = useState(() => ++mounts)
  return <Input id="draft" data-instance={instance} aria-label={strings.edit} />
}

function Fixture() {
  const [query, setQuery] = useState("")
  const [scope, setScope] = useState("active")
  const [id, setId] = useState<number>()
  const [last, setLast] = useState("")
  const [customReason, setCustomReason] = useState(false)
  const rejectTrigger = useRef<HTMLButtonElement | null>(null)
  const visible = scope === "active" ? ids.filter(item => name(item).includes(query)) : []
  const selection = useEntitySelection(visible, ids)
  const edit = (key: number) => ({
    key: "edit", testId: `row-edit-${key}`, label: strings.edit.replace("{{name}}", String(key)), icon: Pencil, onClick: () => setLast(String(key)),
  })
  const remove = { key: "delete", label: strings.delete, icon: Trash2, destructive: true, onClick: () => setLast("delete") }
  const primary = { label: strings.openLobby, icon: Play, onClick: () => setLast("play") }
  return (
    <div className="flex h-svh flex-col overflow-hidden font-display">
      <ConsoleShell brand="R" title={heading} nav={[{ key: "play", icon: Play, label: heading }]}
        activeKey="play" onSelect={() => {}}>
        <WorkspacePage id="workspace-heading" title={heading} action={{
          label: strings.create, icon: Plus, testId: "quizz-create-btn", disabled: bulk, onClick: () => setLast("create"),
          menu: { label: strings.moreActions, testId: "create-options", actions: [
            { key: "import", label: strings.import, icon: FileUp, onClick: () => setLast("import") },
          ] },
        }}>
          <WorkspaceSplit sheetTitle={strings.startGame} detailKey={id} detail={id && (
            <WorkspaceDetail title={name(id)} eyebrow={strings.startGame} figure={duoReady}
              facts={[{ label: "ID", value: "x".repeat(90) }]}
              primary={{ ...primary, testId: "quizz-start-btn", tone: "yellow" }}
              secondary={[{ ...edit(id), testId: "detail-edit" }]}
              extraActions={<Button type="button" variant="ghost" className="text-sm underline decoration-2 underline-offset-4"
                onClick={() => setLast("import")}>{strings.import}</Button>}
              danger={{ ...remove, testId: "detail-delete" }}>
              <Draft />
              {params.has("reject") && (
                <RejectMenu label={de.submissions.rejectMenu} disabled={false}
                  onOpen={trigger => { rejectTrigger.current = trigger }}
                  onReject={reason => setLast(reason ?? "reject")} onOther={() => setCustomReason(true)} />
              )}
            </WorkspaceDetail>
          )} mobileFooter={quiz ? open => ({
            context: <span className="truncate">{id ? name(id) : strings.pleaseSelect}</span>,
            secondaryActions: <Button disabled={!id} variant="secondary" onClick={e => open(e.currentTarget)}>{strings.moreActions}</Button>,
            primaryAction: <Button disabled={!id} onClick={primary.onClick}>{primary.label}</Button>,
          }) : undefined}>
            {open => (
              <>
                <SearchField id="query" value={query} onChange={setQuery} placeholder={strings.searchPlaceholder} />
                <WorkspaceTabs label={heading} value={scope} onChange={setScope}
                  tabs={[
                    { key: "active", label: heading, count: ids.length, testId: "active-scope" },
                    { key: "archive", label: strings.archivedSection, count: 0, testId: "archive-scope", disabled: bulk },
                  ]}
                  actions={params.has("restore") && (
                    <Button type="button" onClick={() => setId(3)}>{strings.pleaseSelect}</Button>
                  )}>
                  {bulk && <SelectionBar id="all" emptyFocusId="workspace-heading" label={heading} totalCount={visible.length}
                    selectedCount={selection.selected.size} hiddenCount={selection.hiddenCount}
                    someSelected={selection.someSelected} allSelected={selection.allSelected}
                    onToggleAll={selection.toggleAll} onClear={selection.clear} actions={[remove]} />}
                  {visible.length ? (
                    <WorkspaceList label={heading}>
                      {visible.map(key => (
                        <WorkspaceRow key={key} title={name(key)} meta={`ID ${key}`}
                          id={`choice-${key}`} testId={`quizz-row-${key}`} ariaLabel={`ID ${key} · ${name(key)}`}
                          cover={<CoverImage src={key === 2 ? "/media/karte.svg" : undefined} motif="classic" />}
                          mark={<StatusMark>{strings.archived}</StatusMark>}
                          multiple={bulk} selected={bulk ? selection.isSelected(key) : id === key}
                          actions={bulk ? undefined : [edit(key), remove]} shortcut
                          onSelect={trigger => {
                            if (bulk) return selection.toggle(key)
                            setId(key)
                            if (!quiz) open(trigger)
                          }} />
                      ))}
                    </WorkspaceList>
                  ) : <EmptyState figure={duoCurious} headline={strings.noResults} />}
                </WorkspaceTabs>
              </>
            )}
          </WorkspaceSplit>
          {customReason && (
            <RejectMenu custom subtitle={id ? name(id) : ""} disabled={false}
              onReject={reason => setLast(reason ?? "reject")} onClose={() => setCustomReason(false)}
              onDismiss={event => { event.preventDefault(); rejectTrigger.current?.focus() }} />
          )}
          <output>{last}</output>
        </WorkspacePage>
      </ConsoleShell>
    </div>
  )
}

document.documentElement.lang = lang
const i18n = createInstance()
void i18n.use(initReactI18next).init({
  lng: lang, defaultNS: "common", resources: {
    de: { manager: de, common: commonDe }, fr: { manager: fr, common: commonFr }, zh: { manager: zh, common: commonZh },
  },
}).then(() => createRoot(document.getElementById("root")!).render(
  <I18nextProvider i18n={i18n}><Fixture /></I18nextProvider>,
))
