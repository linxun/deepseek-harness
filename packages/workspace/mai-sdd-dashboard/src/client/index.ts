/** Host-shell registration for the optional MAI SDD dashboard. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-api-remote-access/client'
import type {} from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import remote from '@deepseek-ai/dsh-mai-sdd-dashboard/remote'
import { useSyncExternalStore } from 'react'
import { Dashboard, Entry } from './view.tsx'
import { en, namespace, zh } from './locales.ts'

const packageId = '@deepseek-ai/dsh-mai-sdd-dashboard'
const kind = 'mai-sdd-dashboard'

/** Services that provide slots, navigation, locales and the generated Remote. */
export const inject = ['remote', 'remoteAccess', 'slots', 'sidebarRight', 'sidebarRightTabs', 'workspaces', 'locale']

/**
 * Register the footer launcher, guide and keyed tab body for the same lifetime.
 * @param ctx - Active client plugin context.
 * @returns Disposer that releases all UI before removing the Remote contribution.
 */
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const disposeRemote = await ctx.remote.$mount(remote)
  const shell = ctx.inject(['remote.maiSdd'], (scope) => {
    const t = scope.locale.bind(namespace)
    const mounted = scope.sidebarRight.mounted
    const workspaces = scope.workspaces.list
    const subscribeWorkspaces = workspaces.subscribe.bind(workspaces)
    const readWorkspaces = workspaces.getSnapshot.bind(workspaces)
    let openWorkspace: string | undefined
    let navigationTicket = 0
    const workspaceFor = (sessionId: ReturnType<typeof mounted.getSnapshot>) =>
      sessionId === undefined ? undefined : workspaces.getSnapshot().items.find(item => item.sessionIds.includes(sessionId))
    const show = (): 'ok' | 'chooseWorkspace' | 'waitingWorkspace' => {
      const target = scope.sidebarRight.commandTarget(null)
      if (target === undefined) return mounted.getSnapshot() === undefined ? 'chooseWorkspace' : 'waitingWorkspace'
      const workspace = workspaceFor(target.sessionId)
      if (workspace === undefined) return 'chooseWorkspace'
      openWorkspace = workspace.workspaceId
      scope.sidebarRight.openTabFromTarget(kind, target)
      return 'ok'
    }

    scope.effect(() => scope.locale.register(namespace, { zh, en }))
    scope.effect(() => scope.sidebarRightTabs.register({
      id: packageId, kind,
      title: () => t('title'),
      guide: [{ id: 'specifications', order: 50, title: () => t('title') }],
    }))
    scope.effect(() => scope.sidebarRight.registerCloseHandler(kind, () => { openWorkspace = undefined; navigationTicket += 1 }))
    scope.effect(() => {
      const onNavigation = (): void => {
        const ticket = ++navigationTicket
        if (openWorkspace === undefined) return
        const current = workspaceFor(mounted.getSnapshot())
        if (current === undefined || current.workspaceId === openWorkspace) return
        // The surface store is adopted by the arriving render, after mounted publishes.
        requestAnimationFrame(() => {
          if (ticket === navigationTicket && openWorkspace !== undefined) show()
        })
      }
      const unmount = mounted.subscribe(onNavigation)
      const unlink = workspaces.subscribe(onNavigation)
      return () => { navigationTicket += 1; unmount(); unlink() }
    })
    scope.effect(() => scope.slots.inject('sidebar.footer.action', () => scope.slots.register({
      name: 'sidebar.footer.action', id: kind, locale: namespace, inject: () => ({ show }),
    }, Entry)))
    scope.effect(() => scope.slots.inject('sidebar.right.pane.tab', () => scope.slots.register({
      name: 'sidebar.right.pane.tab', key: packageId, locale: namespace,
      inject: () => ({
        remote: scope.remote.maiSdd,
        useWorkspace: () => {
          const session = useSyncExternalStore(mounted.subscribe, mounted.getSnapshot)
          const state = useSyncExternalStore(subscribeWorkspaces, readWorkspaces)
          const workspace = session === undefined ? undefined : state.items.find(item => item.sessionIds.includes(session))
          if (session === undefined || workspace === undefined) return undefined
          return { session, workspaceId: workspace.workspaceId, name: workspace.title }
        },
        useAccess: (session: NonNullable<ReturnType<typeof mounted.getSnapshot>>, workspace: NonNullable<ReturnType<typeof workspaceFor>>['workspaceId']) => {
          const inspectSession = scope.remoteAccess.source('session', session, 'maiSdd/inspect')
          const inspectWorkspace = scope.remoteAccess.source('workspace', workspace, 'maiSdd/inspect')
          const readSession = scope.remoteAccess.source('session', session, 'maiSdd/read')
          const readWorkspace = scope.remoteAccess.source('workspace', workspace, 'maiSdd/read')
          const canInspectSession = useSyncExternalStore(inspectSession.subscribe, inspectSession.getSnapshot)
          const canInspectWorkspace = useSyncExternalStore(inspectWorkspace.subscribe, inspectWorkspace.getSnapshot)
          const canReadSession = useSyncExternalStore(readSession.subscribe, readSession.getSnapshot)
          const canReadWorkspace = useSyncExternalStore(readWorkspace.subscribe, readWorkspace.getSnapshot)
          return { inspect: canInspectSession && canInspectWorkspace, read: canReadSession && canReadWorkspace }
        },
      }),
    }, Dashboard)))
  })
  return async () => { await shell.dispose(); await disposeRemote() }
}
