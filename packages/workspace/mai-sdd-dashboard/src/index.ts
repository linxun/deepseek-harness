/** Host owner of the MAI dashboard's two authenticated read-only Remotes. */
import { pathToFileURL } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remote-access'
import type {} from '@deepseek-ai/dsh-api-workspace-files'
import type {} from '@deepseek-ai/dsh-workspace'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { LocalFileSystem } from '@deepseek-ai/dsh-fs-local'
import z from '@deepseek-ai/schemastery'
import { principalOf, Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace/types'
import { scanCatalog, type CatalogLimits } from './catalog.ts'
import { documentSegments, ioCode, SpecReader } from './spec-reader.ts'
import type { SpecCatalog, SpecContent, SpecDocumentId } from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Authenticated read-only access to a workspace's MAI specifications. */
    maiSdd: MaiSddDashboard
  }
}

/** Host scan budgets for browsing, reading and search. */
export type Config = CatalogLimits

const Config: z<Config> = z.object({
  directoryEntries: z.number().step(1).min(1).max(100_000).default(2_000),
  maxDirectoryEntries: z.number().step(1).min(1).max(100_000).default(100_000),
  documentBytes: z.number().step(1).min(1).max(16 * 1024 * 1024).default(2 * 1024 * 1024),
  searchResults: z.number().step(1).min(1).max(10_000).default(512),
  searchBytes: z.number().step(1).min(1).max(1024 * 1024 * 1024).default(64 * 1024 * 1024),
  scanTimeoutMs: z.number().step(1).min(1).max(300_000).default(30_000),
})

/** Scan and read specifications in the authenticated Peer’s current workspace. */
export default class MaiSddDashboard extends TypertRemoteService {
  static inject = ['fs', 'workspaceFiles', 'workspaceRegistry', 'remoteAccess']
  static Config = Config

  /** @param ctx - Host context carrying the workspace and access services.
   * @param config - Deployment budgets validated by Cordis.
   */
  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'maiSdd')
  }

  /**
   * Discover Features and optionally search their permitted Markdown.
   * @param sessionId - Active Session from the browser, checked by the Gateway.
   * @param workspaceId - Selected registered workspace, checked by the Gateway.
   * @param query - Literal search text, or empty to browse.
   * @param expansion - Positive directory window multiplier.
   * @param signal - Request lifetime.
   * @returns One catalog with optional search results.
   */
  @Remote({ resources: { workspace: (_sessionId, workspaceId) => workspaceId } })
  async inspect(
    sessionId: SessionId, workspaceId: WorkspaceId, query: string, expansion: number, signal: AbortSignal,
  ): Promise<SpecCatalog> {
    if (!Number.isSafeInteger(expansion) || expansion < 1 || expansion > this.config.maxDirectoryEntries || query.length > 4096) {
      throw new RemoteError('gateway/bad-request', 'Invalid MAI search request', {})
    }
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(this.config.scanTimeoutMs)])
    try {
      const project = await this.authorize(sessionId, workspaceId, deadline)
      using reader = await SpecReader.open(project, deadline)
      if (reader === undefined) {
        await this.confirmAuthorization(project, sessionId, workspaceId, deadline)
        return { kind: 'missing' }
      }
      const result = await scanCatalog(reader, query, expansion, this.config, deadline)
      await reader.confirm()
      await this.confirmAuthorization(project, sessionId, workspaceId, deadline)
      return result
    } catch (error: unknown) {
      signal.throwIfAborted()
      throw this.failure(error)
    }
  }

  /**
   * Read a complete, verified UTF-8 Markdown document.
   * @param sessionId - Authorized Session identity.
   * @param workspaceId - Authorized workspace identity.
   * @param documentId - Relative MAI document identity.
   * @param signal - Request lifetime.
   * @returns Text and version from the authorized source.
   */
  @Remote({ resources: { workspace: (_sessionId, workspaceId) => workspaceId } })
  async read(sessionId: SessionId, workspaceId: WorkspaceId, documentId: SpecDocumentId, signal: AbortSignal): Promise<SpecContent> {
    const segments = documentSegments(documentId)
    try {
      const project = await this.authorize(sessionId, workspaceId, signal)
      using reader = await SpecReader.open(project, signal)
      if (reader === undefined) throw new RemoteError('mai-sdd/unreadable', 'Missing MAI specifications directory', {})
      const result = await reader.text(segments, this.config.documentBytes)
      await reader.confirm()
      await this.confirmAuthorization(project, sessionId, workspaceId, signal)
      return result
    } catch (error: unknown) {
      signal.throwIfAborted()
      throw this.failure(error)
    }
  }

  private async authorize(sessionId: SessionId, workspaceId: WorkspaceId, signal: AbortSignal): Promise<string> {
    signal.throwIfAborted()
    const ctx = this.ctx
    if (process.platform !== 'darwin' || process.arch !== 'arm64' || !(ctx.fs instanceof LocalFileSystem)) {
      throw new RemoteError('mai-sdd/unsupported', 'MAI specifications require a local macOS arm64 Host', {})
    }
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new RemoteError('workspace/not-found', 'Workspace is no longer registered', { workspaceId })
    const principal = principalOf(ctx.invocation)
    const scope = await ctx.workspaceFiles.scopeOf(sessionId, signal)
    if (scope === undefined) {
      throw new RemoteError('mai-sdd/unreadable', 'Workspace access is unavailable', {})
    }
    const target = await ctx.fs.resolve(scope.workspaceRoot, { signal })
    signal.throwIfAborted()
    if (ctx.fs.fileUrl(target) !== pathToFileURL(workspace.path).href) {
      throw new RemoteError('mai-sdd/unreadable', 'Session and registered workspace paths differ', {})
    }
    if (ctx.workspaceRegistry.get(workspaceId) !== workspace || !workspace.sessionIds.includes(sessionId) ||
        (principal !== undefined &&
          (!ctx.remoteAccess.allows({ kind: 'session', id: sessionId }) ||
           !ctx.remoteAccess.allows({ kind: 'workspace', id: workspaceId })))) {
      throw new RemoteError('mai-sdd/unreadable', 'Workspace access is unavailable', {})
    }
    return workspace.path
  }

  private async confirmAuthorization(project: string, sessionId: SessionId, workspaceId: WorkspaceId, signal: AbortSignal): Promise<void> {
    if (await this.authorize(sessionId, workspaceId, signal) !== project) {
      throw new RemoteError('mai-sdd/changed', 'Workspace changed during the read', {})
    }
    signal.throwIfAborted()
  }

  private failure(error: unknown): RemoteError {
    if (error instanceof RemoteError) return error
    const code = ioCode(error)
    if (code === 'MODULE_NOT_FOUND' || code === 'ERR_SCOPED_READ_UNSUPPORTED') {
      return new RemoteError('mai-sdd/unsupported', 'The macOS arm64 scoped reader is unavailable', {})
    }
    if (code === 'ESTALE') return new RemoteError('mai-sdd/changed', 'Specifications changed during the read', {})
    return new RemoteError('mai-sdd/unreadable', 'Could not read the selected specifications', {}, { cause: error })
  }
}
