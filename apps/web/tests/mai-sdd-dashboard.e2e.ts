/** Keyless Web acceptance of the installed MAI plugin on its local macOS arm64 Host. */
import { chmod, lstat, mkdir, readFile, readdir, readlink, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import type { RemoteAccessBinding } from '@deepseek-ai/dsh-api-remote-access'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { compareOrRefreshGolden, launchWebScaffold, watchConsole, webSnapshotMode } from './scaffold.ts'
import { newEnglishPage } from './support.ts'

const packageDir = fileURLToPath(new URL('../../../packages/workspace/mai-sdd-dashboard/', import.meta.url))
const picker = fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url))
const smallCatalog = fileURLToPath(new URL('./mai-sdd-dashboard.overlay.yml', import.meta.url))
const expectedReading = fileURLToPath(new URL('./expected/mai-sdd-dashboard/reading.expected.md', import.meta.url))

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap {
    /** A Web Gateway fixture Peer with mutable Workspace and Session grants. */
    'mai-acceptance': { readonly kind: 'mai-acceptance' }
  }
}

async function projectContents(project: string): Promise<unknown[]> {
  const entries = await readdir(project, { recursive: true })
  return Promise.all(entries.sort().map(async (name) => {
    const path = join(project, name)
    const metadata = await lstat(path)
    if (metadata.isSymbolicLink()) return [name, 'link', await readlink(path)]
    if (metadata.isDirectory()) return [name, 'directory']
    return [name, metadata.mode, metadata.mode & 0o400 ? await readFile(path, 'hex') : metadata.size]
  }))
}

describe.skipIf(process.platform !== 'darwin' || process.arch !== 'arm64')('MAI SDD Dashboard', () => {
  it('pins directory and document reads through the Web Gateway and closes handles on denial and cancellation', async () => {
    const host = await launchWebScaffold({ profile: { packages: [{ dir: packageDir, enabled: true }] } })
    onTestFinished(() => host.close())
    const project = join(host.workspaceCwd, 'authority')
    const specs = join(project, 'mai-specs')
    const alternate = join(host.workspaceCwd, 'alternate')
    const saved = join(host.workspaceCwd, 'saved')
    for (const [tree, feature, marker] of [[specs, '111-original', 'original marker'], [alternate, '111-original', 'replacement marker'],
      [alternate, '222-replacement', 'replacement only']] as const) {
      const folder = join(tree, feature)
      await mkdir(folder, { recursive: true })
      await writeFile(join(folder, 'BRIEF.md'), `# ${marker}\n`)
    }
    const workspace = await host.ctx.workspaceRegistry.create(project)
    const { sessionId } = await host.ctx.sessionController.create({ cwd: project })
    await workspace.attachSession(sessionId)
    const principal = { kind: 'mai-acceptance' } as const
    const peer = host.ctx.connection.createPeer({ principal })
    onTestFinished(() => peer.dispose())
    const actions = ['maiSdd/inspect', 'maiSdd/read'] as const
    const grants: readonly RemoteAccessBinding[] = [
      { role: { name: 'mai-test-session', resource: 'session', actions }, resource: { kind: 'session', id: sessionId } },
      { role: { name: 'mai-test-workspace', resource: 'workspace', actions }, resource: { kind: 'workspace', id: workspace.id } },
    ]
    let authorized: readonly RemoteAccessBinding[] = grants
    const unregister = host.ctx.remoteAccess.registerPolicy(principal.kind, { bindings: () => authorized })
    onTestFinished(unregister)
    const gateway = host.ctx.connection.createSharedFetchHandler('/api')
    let rpcId = 0
    const call = async (method: 'inspect' | 'read', extra: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> => {
      const endpoint = `maiSdd/${method}`
      const response = await gateway.fetch(new Request(new URL(`/api/${endpoint}`, host.authenticatedUrl), {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          type: 'client-request', rpcId: `mai-authority-${++rpcId}`, method: endpoint,
          payload: { args: { workspaceId: workspace.id, sessionId, ...extra } },
        }), ...(signal === undefined ? {} : { signal }),
      }), peer)
      return response.json()
    }

    async function withReplacement<Result>(read: () => Promise<Result>): Promise<Result> {
      await rename(specs, saved)
      await rename(alternate, specs)
      try {
        return await read()
      } finally {
        await rename(specs, alternate)
        await rename(saved, specs)
      }
    }

    const { ScopedDirectoryHandle } = createRequire(join(packageDir, 'package.json'))('@deepseek-ai/node-addon-system/scoped-read') as
      typeof import('@deepseek-ai/node-addon-system/scoped-read')
    const handles = ScopedDirectoryHandle.prototype
    const nativeList = handles.list
    const nativeRead = handles.read
    const nativeOpen = ScopedDirectoryHandle.open
    const list = vi.spyOn(handles, 'list')
    const read = vi.spyOn(handles, 'read')
    const opened: (typeof handles)[] = []
    const open = vi.spyOn(ScopedDirectoryHandle, 'open').mockImplementation(async (path) => {
      const handle = await nativeOpen.call(ScopedDirectoryHandle, path)
      opened.push(handle)
      return handle
    })
    onTestFinished(() => { list.mockRestore(); read.mockRestore(); open.mockRestore() })
    list.mockImplementationOnce(async function (this: typeof handles, path, limit) {
      return withReplacement(async () => {
        const page = await nativeList.call(this, path, limit)
        expect(page.entries).toContain('111-original')
        expect(page.entries).not.toContain('222-replacement')
        return page
      })
    })
    // Renaming the root invalidates the version captured by the native listing.
    const catalog = await call('inspect', { query: '', expansion: 1 })
    expect(catalog).toMatchObject({ result: { ok: false, error: { code: 'mai-sdd/changed' } } })
    expect(await call('inspect', { query: '', expansion: 1 })).toMatchObject({
      result: { ok: true, value: { features: [{ id: '111-original', title: 'original marker' }] } },
    })
    read.mockImplementationOnce(function (this: typeof handles, path, limit) {
      return withReplacement(() => nativeRead.call(this, path, limit))
    })
    const documentId = '111-original/BRIEF.md'
    const documentArgs = { documentId }
    expect(await call('read', documentArgs)).toMatchObject({ result: { ok: true, value: { text: '# original marker\n' } } })
    read.mockImplementationOnce(function (this: typeof handles, path, limit) {
      return withReplacement(() => nativeRead.call(this, path, limit))
    })
    const search = await call('inspect', { query: 'replacement marker', expansion: 1 })
    expect(search).toMatchObject({ result: { ok: true, value: { search: { hits: [] } } } })

    for (const reason of ['revocation', 'cancellation'] as const) {
      const start = opened.length
      const ready = Promise.withResolvers<typeof handles>()
      const resume = Promise.withResolvers<undefined>()
      const controller = new AbortController()
      read.mockImplementationOnce(async function (this: typeof handles, path, limit) {
        const pending = nativeRead.call(this, path, limit)
        ready.resolve(this)
        await resume.promise
        return pending
      })
      const response = call('read', documentArgs, controller.signal)
      try {
        const root = await Promise.race([ready.promise, response.then((result) => {
          throw new Error(`The Gateway completed before the pinned read: ${JSON.stringify(result)}`)
        })])
        if (reason === 'revocation') {
          authorized = grants.filter(({ resource }) => resource.kind !== 'workspace')
          host.ctx.remoteAccess.invalidate(principal)
        } else {
          controller.abort()
        }
        resume.resolve(undefined)
        expect(await response).toMatchObject({
          result: { ok: false, error: { code: reason === 'revocation' ? 'mai-sdd/unreadable' : 'gateway/cancelled' } },
        })
        await expect(root.directoryMetadata('')).rejects.toThrow('Expected an open scoped directory handle')
        const requestHandles = opened.slice(start)
        expect(requestHandles.length).toBeGreaterThan(0)
        for (const handle of requestHandles) {
          await expect(handle.directoryMetadata('')).rejects.toThrow('Expected an open scoped directory handle')
        }
      } finally {
        resume.resolve(undefined)
        authorized = grants
        host.ctx.remoteAccess.invalidate(principal)
      }
    }
    expect(await call('read', documentArgs)).toMatchObject({ result: { ok: true, value: { text: '# original marker\n' } } })
    using directory = await nativeOpen.call(ScopedDirectoryHandle, specs)
    const queued = nativeRead.call(directory, documentId, 128)
    directory[Symbol.dispose]()
    expect(Buffer.from((await queued).bytes).toString()).toBe('# original marker\n')
    await expect(directory.directoryMetadata('')).rejects.toThrow('Expected an open scoped directory handle')
  })

  it('opens from a blank session, searches and reads only authorized specifications, and returns to the workspace', async () => {
    const host = await launchWebScaffold({
      firstUse: true, extraOverlayPath: [picker, smallCatalog], profile: { packages: [{ dir: packageDir, enabled: true }] },
    })
    onTestFinished(() => host.close())
    const browser = await chromium.launch({
      ...(process.env.DSH_MAI_TEST_CHROME === undefined ? {} : { executablePath: process.env.DSH_MAI_TEST_CHROME }),
    })
    try {
      const project = join(host.workspaceCwd, 'project')
      const specs = join(project, 'mai-specs')
      const feature = join(specs, '999-scope')
      await mkdir(join(feature, 'design'), { recursive: true })
      await mkdir(join(feature, 'spec'))
      await mkdir(join(specs, '998-paths'))
      await mkdir(join(specs, '_templates'))
      await writeFile(join(feature, 'BRIEF.md'), '# 999: 字面验收范围\n')
      await writeFile(join(feature, 'design', 'Scope.md'), '# Design marker\n')
      const document = join(feature, 'spec', 'Scope.md')
      const body = [
        '# Product marker', 'Unique scope. [Design](../design/Scope.md).',
        '- list item', '> quoted text', '| Column |\n| --- |\n| Value |', '```text\ncode sample\n```',
        '![external fixture](https://example.invalid/image.png)',
        '[Outside](../../../outside.md) [Website](https://example.invalid/page) [Mail](mailto:mai@example.invalid)',
        '<script>document.body.dataset.maiExecuted = "yes"</script>',
      ].join('\n\n')
      await writeFile(document, body)
      await writeFile(join(feature, 'spec', 'intro.md'), 'Another scope entry.')
      await writeFile(join(feature, 'excluded.txt'), 'non-markdown')
      await writeFile(join(specs, '998-paths', 'NOTE.MD'), 'Uppercase extension')
      await writeFile(join(specs, '_templates', 'secret.md'), 'outsideFeature')
      await writeFile(join(project, 'outside.md'), 'outsideFixture')
      await symlink(join(project, 'outside.md'), join(feature, 'outside.md'))
      const denied = join(feature, 'denied.md')
      await writeFile(denied, 'deniedFixture')
      await chmod(denied, 0o000)
      const original = await projectContents(project)
      const secondary = join(host.workspaceCwd, 'secondary')
      const secondaryFeature = join(secondary, 'mai-specs', '997-secondary')
      await mkdir(secondaryFeature, { recursive: true })
      await writeFile(join(secondaryFeature, 'BRIEF.md'), '# 997: Secondary specifications\n')
      await writeFile(join(secondaryFeature, 'beta.md'), '# Secondary marker\n\nbeta-new')
      await writeFile(join(secondaryFeature, 'old.md'), '# Superseded marker\n\nbeta-old')
      const emptyProject = join(host.workspaceCwd, 'empty')
      await mkdir(emptyProject)
      const page = await newEnglishPage(browser)
      const tripwire = watchConsole(page)
      const heldQueries = new Map(['字面验收范围', 'beta-old'].map(query => [query, {
        reached: Promise.withResolvers<undefined>(),
        release: Promise.withResolvers<undefined>(),
        delivered: Promise.withResolvers<undefined>(),
      }]))
      await page.route('**/api/maiSdd/inspect', async (route) => {
        const request = JSON.parse(route.request().postData() ?? '{}') as { payload?: { args?: { query?: string } } }
        const query = request.payload?.args?.query
        const hold = query === undefined ? undefined : heldQueries.get(query)
        if (hold === undefined) return route.continue()
        const response = await route.fetch()
        hold.reached.resolve(undefined)
        await hold.release.promise
        try {
          await route.fulfill({ response })
        } finally {
          hold.delivered.resolve(undefined)
          await response.dispose()
        }
      })
      onTestFinished(() => { for (const hold of heldQueries.values()) hold.release.resolve(undefined) })
      const externalImageRequests: string[] = []
      page.on('request', (request) => {
        if (request.url() === 'https://example.invalid/image.png') externalImageRequests.push(request.url())
      })
      const crashedSlots: string[] = []
      page.on('console', (event) => {
        if (event.type() === 'error' && /slot.*crash/u.test(event.text())) crashedSlots.push(event.text())
      })
      page.setDefaultTimeout(10_000)
      await page.goto(host.authenticatedUrl)
      const chooser = page.getByRole('button', { name: 'Choose workspace', exact: true })
      const launcher = page.getByRole('button', { name: 'MAI SDD Dashboard', exact: true })
      await launcher.press('Enter')
      await page.getByText('Choose a workspace first', { exact: true }).waitFor()
      const workspaceA = await host.ctx.workspaceRegistry.create(project, 'MAI fixture')
      const workspaceB = await host.ctx.workspaceRegistry.create(secondary, 'MAI secondary')
      await host.ctx.workspaceRegistry.create(emptyProject, 'MAI empty')
      await chooser.click()
      await page.getByRole('menuitem', { name: 'MAI fixture', exact: true }).click()
      await launcher.press('Enter')
      const dashboard = page.getByRole('region', { name: 'MAI SDD Dashboard' })
      const featureRow = dashboard.getByRole('button', { name: '999 字面验收范围', exact: true })
      try {
        await dashboard.getByRole('button', { name: 'Scan more directory entries', exact: true }).click()
        await featureRow.waitFor()
      } catch (error: unknown) {
        const status = await page.getByRole('status').allTextContents()
        const sidebar = await page.locator('[data-rightbar-col]').allTextContents()
        throw new Error(`MAI fixture failed to open: ${JSON.stringify({ status, sidebar, errors: tripwire.pageErrors, crashedSlots })}`, { cause: error })
      }
      await launcher.click()
      expect(await dashboard.count()).toBe(1)
      await dashboard.getByRole('button', { name: '998 998-paths', exact: true }).click()
      await dashboard.getByRole('button', { name: 'NOTE.MD', exact: true }).waitFor()
      expect(await dashboard.getByText('_templates', { exact: true }).count()).toBe(0)
      const query = dashboard.getByRole('searchbox', { name: 'Search specifications' })
      await query.fill('  SCOPE  ')
      await dashboard.getByText('3 results', { exact: true }).waitFor()
      const dual = dashboard.getByRole('button', { name: /Scope\.md.*spec\/Scope\.md.*File name.*Content/u })
      await dual.press('Enter')
      await dashboard.getByRole('heading', { name: 'Product marker', exact: true }).waitFor()
      await dashboard.getByRole('table').getByText('Value', { exact: true }).waitFor()
      await dashboard.getByRole('listitem').getByText('list item', { exact: true }).waitFor()
      await dashboard.locator('blockquote').getByText('quoted text', { exact: true }).waitFor()
      await dashboard.locator('pre').getByText('code sample', { exact: true }).waitFor()
      expect(await dashboard.getByRole('link', { name: 'Website' }).getAttribute('href')).toBe('https://example.invalid/page')
      expect(await dashboard.getByRole('link', { name: /Outside|Mail/u }).count()).toBe(0)
      expect(await dashboard.getByRole('img', { name: 'external fixture' }).count()).toBe(0)
      expect(externalImageRequests).toEqual([])
      expect(await page.locator('body').getAttribute('data-mai-executed')).toBeNull()
      await compareOrRefreshGolden(expectedReading, await dashboard.ariaSnapshot(), webSnapshotMode())
      await page.emulateMedia({ colorScheme: 'dark' })
      await expect.poll(() => page.locator('body').getAttribute('data-ds-dark-theme')).not.toBeNull()
      await dashboard.getByRole('heading', { name: 'Product marker', exact: true }).waitFor()
      await page.emulateMedia({ colorScheme: 'light' })
      await expect.poll(() => page.locator('body').getAttribute('data-ds-dark-theme')).toBeNull()
      await dashboard.getByRole('button', { name: 'Design', exact: true }).click()
      await dashboard.getByRole('heading', { name: 'Design marker', exact: true }).waitFor()
      await query.fill('outsideFixture')
      await dashboard.getByText('No matching specifications', { exact: true }).waitFor()
      await query.fill('deniedFixture')
      await dashboard.getByText('Some documents could not be read. Results may be incomplete', { exact: true }).waitFor()
      await dashboard.getByText('No matching specifications', { exact: true }).waitFor()
      expect(await projectContents(project)).toEqual(original)
      await dashboard.getByRole('button', { name: 'Clear search', exact: true }).click()
      await dashboard.getByRole('button', { name: 'NOTE.MD', exact: true }).waitFor()
      await query.fill('  字面验收范围  ')
      await dashboard.getByRole('button', { name: '999 字面验收范围', exact: true }).click()
      expect(await query.inputValue()).toBe('')
      await dashboard.getByRole('button', { name: 'Scope.md spec/Scope.md', exact: true }).waitFor()
      await query.fill('scope')
      await dual.click()
      await dashboard.getByRole('heading', { name: 'Product marker', exact: true }).waitFor()

      await writeFile(document, '# Updated marker\n\nupdatedFixture')
      await dashboard.getByRole('button', { name: 'Refresh specifications', exact: true }).click()
      await query.fill('updatedFixture')
      await dashboard.getByText('1 results', { exact: true }).waitFor()
      await dashboard.getByRole('button', { name: /spec\/Scope\.md/u }).click()
      await dashboard.getByRole('heading', { name: 'Updated marker', exact: true }).waitFor()
      await writeFile(document, Buffer.from([0xff]))
      const refresh = dashboard.getByRole('button', { name: 'Refresh specifications', exact: true })
      await refresh.click()
      await dashboard.getByText('Could not read this document', { exact: false }).waitFor()
      await writeFile(document, '# Updated marker\n\nupdatedFixture')
      await dashboard.getByRole('article').getByRole('button', { name: 'Retry', exact: true }).click()
      await dashboard.getByRole('heading', { name: 'Updated marker', exact: true }).waitFor()
      await rm(document)
      await refresh.click()
      await dashboard.getByText('No matching specifications', { exact: true }).waitFor()

      const priorWorkspace = heldQueries.get('字面验收范围')!
      await query.fill('字面验收范围')
      await priorWorkspace.reached.promise
      await chooser.click()
      await page.getByRole('menuitem', { name: 'MAI secondary', exact: true }).click()
      await dashboard.getByRole('button', { name: '997 Secondary specifications', exact: true }).waitFor()
      expect(await dashboard.getByText('字面验收范围').count()).toBe(0)
      expect(await query.inputValue()).toBe('')
      await page.setViewportSize({ width: 450, height: 900 })
      const priorQuery = heldQueries.get('beta-old')!
      await query.fill('beta-old')
      await priorQuery.reached.promise
      await query.fill('beta-new')
      await dashboard.getByRole('button', { name: /beta\.md/u }).click()
      await dashboard.getByRole('heading', { name: 'Secondary marker', exact: true }).waitFor()
      priorWorkspace.release.resolve(undefined)
      priorQuery.release.resolve(undefined)
      await Promise.all([priorWorkspace.delivered.promise, priorQuery.delivered.promise])
      expect(await dashboard.getByText(/Superseded marker|字面验收范围/u).count()).toBe(0)
      const sessionB = workspaceB.sessionIds[0]
      expect(sessionB).toBeDefined()
      const response = await page.request.post(new URL('/api/maiSdd/read', host.authenticatedUrl).href, {
        data: {
          type: 'client-request', rpcId: 'mai-cross-workspace', method: 'maiSdd/read',
          payload: { args: { sessionId: sessionB, workspaceId: workspaceA.id, documentId: '999-scope/BRIEF.md' } },
        },
      })
      expect(await response.json()).toMatchObject({ result: { ok: false, error: { code: 'mai-sdd/unreadable' } } })
      await dashboard.getByRole('button', { name: 'Back to search results', exact: true }).click()
      await expect.poll(() => page.locator(':focus').textContent()).toContain('beta.md')
      await page.setViewportSize({ width: 1440, height: 900 })

      await chooser.click()
      await page.getByRole('menuitem', { name: 'MAI empty', exact: true }).click()
      await dashboard.getByText('This project has no mai-specs directory', { exact: true }).waitFor()
      const emptySpecs = join(emptyProject, 'mai-specs')
      await mkdir(emptySpecs)
      await refresh.click()
      await dashboard.getByText('This project has no Features', { exact: true }).waitFor()
      await mkdir(join(emptySpecs, '001-empty'))
      await writeFile(join(emptySpecs, '001-empty', 'example.txt'), 'plain text')
      await refresh.click()
      await dashboard.getByText('This Feature has no Markdown documents', { exact: true }).waitFor()
      await Promise.all(Array.from({ length: 8 }, (_, index) =>
        writeFile(join(emptySpecs, '001-empty', `spec-${index}.md`), '# Budget fixture')))
      await refresh.click()
      const more = dashboard.getByRole('button', { name: 'Scan more directory entries', exact: true })
      await more.click()
      await more.waitFor({ state: 'hidden' })
      await dashboard.getByText('Some directories have more entries than shown', { exact: true }).waitFor()

      const tab = page.locator('[data-dockkit-tab]').filter({ hasText: 'MAI SDD Dashboard' })
      await tab.hover()
      await tab.locator('[data-dockkit-tab-close]').click()
      await dashboard.waitFor({ state: 'hidden' })
      await chooser.waitFor()
      for (const session of host.ctx.sessions.list()) {
        expect(session.snapshotEvents().some(event => event.type === 'user/message')).toBe(false)
      }
      expect(tripwire.pageErrors).toEqual([])
      expect(crashedSlots).toEqual([])
    } finally {
      await browser.close()
    }
  })
})
