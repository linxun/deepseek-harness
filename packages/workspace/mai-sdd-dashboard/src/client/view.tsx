/** Workbench presentation scoped to one visible sidebar tab and workspace. */
import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace/types'
import type { TypertClientRemote } from '@deepseek-ai/dsh-typert-protocol'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { UseSidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { FileTypeIcon, MarkdownDelegateProvider, MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SpecCatalog, SpecContent, SpecDocument, SpecDocumentId } from '../types.ts'
import type {} from './locales.ts'
import css from './view.module.css'

type Locale = PropsLocale<'maiSdd'>
type DashboardRemote = TypertClientRemote['maiSdd']
type Workspace = { session: SessionId; workspaceId: WorkspaceId; name: string }
type Access = { inspect: boolean; read: boolean }
type Catalog = Extract<SpecCatalog, { kind: 'catalog' }>
type Failure = 'unsupported' | 'forbidden' | 'unavailable'
type Selection = { featureId: string; document: SpecDocument | null }
type CatalogState = { value?: SpecCatalog; loading: boolean; error?: Failure }

/**
 * Launch or reveal the workbench from the global left footer.
 * @param props - Live host action and localized footer copy.
 * @returns Footer launcher.
 */
export function Entry({ show, t, wide }: Locale & {
  wide: boolean
  show: () => 'ok' | 'chooseWorkspace' | 'waitingWorkspace'
}): ReactNode {
  const [status, setStatus] = useState<'ok' | 'chooseWorkspace' | 'waitingWorkspace'>('ok')
  return <div className={css.entry}>
    <button className={css.action} type="button" title={t('title')} aria-label={t('title')} onClick={() => { setStatus(show()) }}>
      <FileTypeIcon kind="markdown" />
      {wide && t('title')}
    </button>
    {status !== 'ok' && <span className={css.entryNotice} role="status">{t(status)}</span>}
  </div>
}

function failure(code: string): Failure {
  if (code === 'mai-sdd/unsupported') return 'unsupported'
  if (code === 'remote-access/denied' || code === 'workspace/not-found') return 'forbidden'
  return 'unavailable'
}

/** The keyed tab body; hiding or replacing its workspace releases the reading state.
 * @param props - Slot hooks, bound Remote and locale.
 * @returns A workspace-specific dashboard or a message asking for a workspace.
 */
export function Dashboard(props: Locale & {
  remote: DashboardRemote
  useTabInfo: UseSidebarRightTabInfo
  useWorkspace: () => Workspace | undefined
  useAccess: (session: SessionId, workspace: WorkspaceId) => Access
}): ReactNode {
  const workspace = props.useWorkspace()
  const { tab } = props.useTabInfo()
  if (workspace === undefined) return <p className={css.notice} role="status">{props.t('chooseWorkspace')}</p>
  if (!tab.visible) return null
  return <AuthorizedDashboard key={`${workspace.session}/${workspace.workspaceId}/${tab.id}`} {...props} workspace={workspace} tabSignal={tab.signal} />
}

function AuthorizedDashboard({ workspace, useAccess, t, ...props }: Locale & {
  workspace: Workspace
  remote: DashboardRemote
  tabSignal: AbortSignal
  useAccess: (session: SessionId, workspace: WorkspaceId) => Access
}): ReactNode {
  const access = useAccess(workspace.session, workspace.workspaceId)
  if (!access.inspect) return <p className={css.notice} role="status">{t('forbidden')}</p>
  return <Workbench key={String(access.read)} {...props} t={t} workspace={workspace} mayRead={access.read} />
}

function fallbackSelection(catalog: Catalog): Selection | undefined {
  const feature = catalog.features[0]
  if (feature === undefined) return undefined
  return { featureId: feature.id, document: feature.documents.find(doc => doc.path === 'BRIEF.md') ?? null }
}

function retainedSelection(catalog: Catalog, selection: Selection | undefined): Selection | undefined {
  if (selection === undefined) return fallbackSelection(catalog)
  const feature = catalog.features.find(entry => entry.id === selection.featureId)
  if (feature === undefined) return fallbackSelection(catalog)
  return { featureId: feature.id, document: feature.documents.find(doc => doc.id === selection.document?.id) ?? null }
}

function resolveLinkedDoc(current: SpecDocument, path: string): string | undefined {
  if (path.startsWith('/') || /[\\:\x00-\x1f]/u.test(path)) return undefined
  const parts = current.id.split('/').slice(0, -1)
  for (const segment of path.split('/')) {
    if (segment === '..') {
      if (parts.length === 0) return undefined
      parts.pop()
    } else if (segment !== '.' && segment !== '') parts.push(segment)
  }
  return parts.join('/')
}

function allowExternalLink(href: string): boolean {
  return /^https?:/iu.test(href)
}

function Workbench({ t, remote, workspace, tabSignal, mayRead }: Locale & {
  remote: DashboardRemote
  workspace: Workspace
  tabSignal: AbortSignal
  mayRead: boolean
}): ReactNode {
  const { session, workspaceId } = workspace
  const [query, setQuery] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [expand, setExpand] = useState(1)
  const [selection, setSelection] = useState<Selection>()
  const [catalogState, setCatalogState] = useState<CatalogState>({ loading: true })
  const [opened, setOpened] = useState(false)
  const [text, setText] = useState<{ id: SpecDocumentId; refresh: number; content?: SpecContent; failed?: true }>()
  const lastTrigger = useRef<HTMLButtonElement | null>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const focusReading = useRef(false)
  const navigationBeforeSearch = useRef<Selection | undefined>(undefined)
  const navigationId = useId()
  const labels = useMemo(() => ({
    footnotes: t('footnotes'),
    code: { copyLabel: t('copy'), copiedLabel: t('copied'),
      toolbarLabels: { codeLabel: t('code'), wrapLabel: t('wrap'), unwrapLabel: t('unwrap') } },
  }), [t])

  useEffect(() => {
    const task = new AbortController()
    const signal = AbortSignal.any([tabSignal, task.signal])
    const timer = setTimeout(() => {
      setCatalogState(current => ({ ...current, loading: true }))
      void remote.inspect(session, workspaceId, query, expand, signal).then((result) => {
        if (signal.aborted) return
        if (!result.ok) {
          const error = failure(result.error.code)
          setCatalogState(current => ({ loading: false, error,
            ...(error === 'unavailable' && result.error.code !== 'mai-sdd/unreadable' && current.value !== undefined
              ? { value: current.value } : {}) }))
          return
        }
        const value = result.value
        setCatalogState({ loading: false, value })
        setSelection(current => value.kind === 'catalog' ? retainedSelection(value, current) : undefined)
      }, () => {
        if (!signal.aborted) setCatalogState({ loading: false, error: 'unavailable' })
      })
    }, query.trim() === '' ? 0 : 120)
    return () => { clearTimeout(timer); task.abort() }
  }, [remote, session, workspaceId, query, expand, refresh, tabSignal])

  const activeDocument = selection?.document ?? undefined
  const readId = mayRead ? activeDocument?.id : undefined
  const catalogReadable = catalogState.value?.kind === 'catalog'
  useEffect(() => {
    if (readId === undefined || !catalogReadable) return
    const task = new AbortController()
    const signal = AbortSignal.any([tabSignal, task.signal])
    void remote.read(session, workspaceId, readId, signal).then((result) => {
      if (signal.aborted) return
      setText(result.ok ? { id: readId, refresh, content: result.value } : { id: readId, refresh, failed: true })
    }, () => {
      if (!signal.aborted) setText({ id: readId, refresh, failed: true })
    })
    return () => { task.abort() }
  }, [remote, session, workspaceId, readId, refresh, tabSignal, catalogReadable])

  useEffect(() => {
    if (opened && focusReading.current) {
      heading.current?.focus()
      focusReading.current = false
    }
  }, [opened, readId])

  const value = catalogState.value
  const catalog = value?.kind === 'catalog' ? value : undefined
  const feature = catalog?.features.find(entry => entry.id === selection?.featureId)
  const currentText = text?.id === readId && text?.refresh === refresh ? text : undefined
  const searching = query.trim() !== ''
  const search = searching ? catalog?.search : undefined

  function changeQuery(next: string): void {
    if (!searching && next.trim() !== '') navigationBeforeSearch.current = selection
    if (searching && next.trim() === '' && catalog !== undefined) {
      setSelection(retainedSelection(catalog, navigationBeforeSearch.current))
      navigationBeforeSearch.current = undefined
    }
    setOpened(false)
    setQuery(next)
    setCatalogState(current => ({ ...current, loading: true }))
  }

  const selectDocument = useCallback((featureId: string, document: SpecDocument, trigger?: HTMLButtonElement): void => {
    if (trigger !== undefined) lastTrigger.current = trigger
    focusReading.current = true
    setText(current => current?.id === document.id ? current : undefined)
    setSelection({ featureId, document })
    setOpened(true)
  }, [])

  const linkedDocument = useCallback((path: string): { featureId: string; document: SpecDocument } | undefined => {
    if (catalog === undefined || activeDocument === undefined) return undefined
    const id = resolveLinkedDoc(activeDocument, path)
    for (const item of catalog.features) {
      const document = item.documents.find(entry => entry.id === id)
      if (document !== undefined) return { featureId: item.id, document }
    }
    return undefined
  }, [activeDocument, catalog])

  const allowFileLink = useCallback((path: string): boolean => {
    return linkedDocument(path) !== undefined
  }, [linkedDocument])

  const openFile = useCallback((path: string): void => {
    const linked = linkedDocument(path)
    if (linked !== undefined) selectDocument(linked.featureId, linked.document)
  }, [linkedDocument, selectDocument])

  function goBack(): void {
    setOpened(false)
    requestAnimationFrame(() => {
      if (lastTrigger.current?.isConnected === true) lastTrigger.current.focus()
      else searchInput.current?.focus()
    })
  }

  function reload(): void {
    setCatalogState(current => ({ ...current, loading: true }))
    setRefresh(current => current + 1)
  }

  return <section className={css.dashboard} aria-label={t('title')}>
    <header className={css.toolbar}>
      <span className={css.workspace}>{t('workspace')} · {workspace.name}</span>
      <input ref={searchInput} className={css.query} type="search" aria-label={t('search')} placeholder={t('search')}
        value={query} onChange={(event) => { changeQuery(event.currentTarget.value) }} />
      {query !== '' && <button className={css.action} type="button" onClick={() => { changeQuery(''); searchInput.current?.focus() }}>{t('clear')}</button>}
      <button className={css.action} type="button" disabled={catalogState.loading} onClick={reload}>{t('refresh')}</button>
    </header>
    {catalogState.loading && <p className={css.notice} role="status">{t('loading')}</p>}
    {catalogState.error !== undefined && <p className={css.notice} role="status">
      {t(value === undefined ? catalogState.error : 'stale')}{' '}
      <button className={css.action} type="button" disabled={catalogState.loading} onClick={reload}>{t('retry')}</button>
    </p>}
    {value?.kind === 'missing' && <p className={css.notice} role="status">{t('missing')}</p>}
    {catalog?.features.length === 0 && <p className={css.notice} role="status">{t('empty')}</p>}
    {catalog !== undefined && (catalog.incomplete || search?.incomplete === true) &&
      <p className={css.notice} role="status">{t('partial')}</p>}
    {catalog?.directoryLimited === true && <p className={css.notice} role="status">
      {t('directoryLimited')}{' '}
      {catalog.canExpand && <button className={css.action} type="button" disabled={catalogState.loading}
        onClick={() => { setCatalogState(current => ({ ...current, loading: true })); setExpand(current => current + 1) }}>{t('more')}</button>}
    </p>}
    {search?.resultsLimited === true && <p className={css.notice} role="status">{t('limited')}</p>}
    {catalog !== undefined && catalog.features.length > 0 && <div className={css.panes} data-reading={opened}>
      <nav className={css.navigation} id={navigationId} aria-label={t('features')}>
        {searching ? <>
          {search !== undefined && !catalogState.loading && <p className={css.caption} role="status">
            {search.hits.length === 0 ? t('noResults') : t('results', { count: search.hits.length })}
          </p>}
          {!catalogState.loading && search?.hits.map((hit) => {
            const item = catalog.features.find(entry => entry.id === hit.featureId)
            if (item === undefined) return null
            if (hit.kind === 'feature') return <button key={item.id} className={css.row} type="button" onClick={() => {
              setQuery(''); setSelection({ featureId: item.id, document: null }); navigationBeforeSearch.current = undefined
            }}>{item.number} {item.title}</button>
            return <button key={hit.document.id} className={css.row} type="button"
              onClick={(event) => { selectDocument(item.id, hit.document, event.currentTarget) }}>
              <span>{hit.document.name}</span>
              <small>{item.number} {item.title} / {hit.document.path}</small>
              <small>{[hit.nameMatch ? t('filename') : '', hit.excerpt !== undefined ? t('body') : ''].filter(Boolean).join(' · ')}</small>
              {hit.excerpt !== undefined && <small>{hit.excerpt}</small>}
            </button>
          })}
        </> : catalog.features.map(item => <div key={item.id}>
          <button type="button" className={css.row} aria-expanded={item.id === feature?.id} onClick={() => {
            setSelection({ featureId: item.id, document: item.documents.find(doc => doc.path === 'BRIEF.md') ?? null })
          }}>{item.number} {item.title}</button>
          {item.id === feature?.id && <div className={css.documents} aria-label={t('documents')}>
            {item.documents.length === 0 && <p className={css.caption}>{t('emptyDocs')}</p>}
            {item.documents.map(doc => <button key={doc.id} type="button" className={css.row}
              aria-current={activeDocument?.id === doc.id ? 'true' : undefined}
              onClick={(event) => { selectDocument(item.id, doc, event.currentTarget) }}>
              <span>{doc.name}</span>{doc.path !== doc.name && <small>{doc.path}</small>}
            </button>)}
          </div>}
        </div>)}
      </nav>
      <article className={css.document} aria-label={t('documents')}>
        <button type="button" className={css.back} aria-controls={navigationId} onClick={goBack}>{t(searching ? 'backSearch' : 'back')}</button>
        {activeDocument !== undefined && <>
          <h2 ref={heading} className={css.path} tabIndex={-1}>{feature?.title} / {activeDocument.path}</h2>
          {!mayRead && <p role="status">{t('forbidden')}</p>}
          {mayRead && currentText === undefined && <p role="status">{t('reading')}</p>}
          {mayRead && currentText?.failed === true && <p role="status">
            {t('documentError')}{' '}<button className={css.action} type="button" onClick={reload}>{t('retry')}</button>
          </p>}
          {mayRead && currentText?.content !== undefined &&
            <MarkdownDelegateProvider omitImages allowExternalLink={allowExternalLink}
              allowFileLink={allowFileLink} openFile={openFile}>
              <MarkdownText text={currentText.content.text} labels={labels} omitHtml />
            </MarkdownDelegateProvider>}
        </>}
      </article>
    </div>}
  </section>
}
