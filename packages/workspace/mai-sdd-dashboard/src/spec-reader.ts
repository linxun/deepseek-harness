/** Filesystem operations constrained to one registered workspace's MAI specification tree. */
import { ScopedDirectoryHandle } from '@deepseek-ai/node-addon-system/scoped-read'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'

const decoder = new TextDecoder('utf-8', { fatal: true })

/** Feature folder names accepted by my-create-feature. */
const featureName = /^\d{3}-[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/u

/** Fold only ASCII so query normalization preserves source offsets.
 * @param text - Candidate or query.
 * @returns ASCII case-folded text.
 */
export function fold(text: string): string {
  return text.replace(/[A-Z]/g, letter => letter.toLowerCase())
}

/** Recognize an initialized Feature folder.
 * @param name - A direct child name.
 * @returns Whether the name matches the MAI Feature convention.
 */
export function isFeature(name: string): boolean { return featureName.test(name) }

/** Recognize one safe native file name.
 * @param name - A single candidate segment.
 * @returns Whether it can be safely appended to an authorized path.
 */
export function safeSegment(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !/[\/\\:\x00-\x1f\x7f\uFFFD]/u.test(name)
}

/** Validate a wire-supplied document identity before issuing native IO.
 * @param value - Relative document identity.
 * @returns Validated path components.
 */
export function documentSegments(value: string): string[] {
  const names = value.split('/')
  const feature = names[0]
  const file = names.at(-1)
  if (names.length < 2 || feature === undefined || !isFeature(feature) || file === undefined ||
      !fold(file).endsWith('.md') || !names.every(safeSegment)) {
    throw new RemoteError('gateway/bad-request', 'Invalid MAI document path', {})
  }
  return names
}

/** Extract a filesystem or native-provider error code.
 * @param error - Failure caught from an IO operation.
 * @returns Structured string code when present.
 */
export function ioCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code : undefined
}

/** Pin the workspace and specification directory identities for one request. */
export class SpecReader implements Disposable {
  private constructor(
    private readonly project: string,
    private readonly workspace: ScopedDirectoryHandle,
    private readonly root: ScopedDirectoryHandle,
    private readonly signal: AbortSignal,
  ) {}

  /**
   * Open current workspace and specification directory identities.
   * @param project - Canonical path from the Host's workspace registry.
   * @param signal - Request lifetime.
   * @returns Scoped reader, or undefined if mai-specs does not exist.
   */
  static async open(project: string, signal: AbortSignal): Promise<SpecReader | undefined> {
    signal.throwIfAborted()
    const workspace = await ScopedDirectoryHandle.open(project)
    try {
      signal.throwIfAborted()
      const root = await workspace.openDirectory('mai-specs')
      if (signal.aborted) {
        root[Symbol.dispose]()
        signal.throwIfAborted()
      }
      return new SpecReader(project, workspace, root, signal)
    } catch (error: unknown) {
      workspace[Symbol.dispose]()
      signal.throwIfAborted()
      if (ioCode(error) === 'ENOENT') return undefined
      throw error
    }
  }

  /** List a bounded set of names and verify the directory version.
   * @param segments - Validated names below mai-specs.
   * @param limit - Maximum entries from one directory.
   * @returns Names and truncation state.
   */
  async list(segments: readonly string[], limit: number): Promise<{ entries: readonly string[]; truncated: boolean }> {
    this.signal.throwIfAborted()
    const listed = await this.root.list(segments.join('/'), limit)
    this.signal.throwIfAborted()
    const current = await this.root.directoryMetadata(segments.join('/'))
    if (listed.version !== current.version) throw new RemoteError('mai-sdd/changed', 'Specification directory changed', {})
    return listed
  }

  /** Verify that the target opens as a directory without following a symlink.
   * @param segments - Validated names below mai-specs.
   */
  async directory(segments: readonly string[]): Promise<void> {
    this.signal.throwIfAborted()
    await this.root.directoryMetadata(segments.join('/'))
    this.signal.throwIfAborted()
  }

  /** Check regular-file metadata without following symbolic links.
   * @param segments - Validated names below mai-specs.
   * @returns Whether the target is a readable regular file.
   */
  async file(segments: readonly string[]): Promise<boolean> {
    this.signal.throwIfAborted()
    try {
      await this.root.fileMetadata(segments.join('/'))
      return true
    } catch (error: unknown) {
      if (['ENOENT', 'EINVAL', 'ENOTDIR', 'ELOOP', 'EMLINK'].includes(ioCode(error) ?? '')) return false
      throw error
    }
  }

  /** Read complete UTF-8 text and verify the file version.
   * @param segments - Validated names below mai-specs.
   * @param limit - Maximum bytes in a single document.
   * @returns Complete verified UTF-8 text and file version.
   */
  async text(segments: readonly string[], limit: number): Promise<{ text: string; version: string }> {
    this.signal.throwIfAborted()
    const path = segments.join('/')
    const opened = await this.root.read(path, limit)
    this.signal.throwIfAborted()
    const current = await this.root.fileMetadata(path)
    if (opened.version !== current.version) throw new RemoteError('mai-sdd/changed', 'Specification file changed', {})
    const text = decoder.decode(opened.bytes)
    if (text.includes('\0')) throw new RemoteError('mai-sdd/unreadable', 'Specification is not text', {})
    return { text, version: opened.version }
  }

  /** Reject publication if the workspace or specification directory changed identities. */
  async confirm(): Promise<void> {
    this.signal.throwIfAborted()
    using workspace = await ScopedDirectoryHandle.open(this.project)
    const root = await workspace.directoryMetadata('mai-specs')
    this.signal.throwIfAborted()
    if (workspace.identity !== this.workspace.identity || root.identity !== this.root.identity) {
      throw new RemoteError('mai-sdd/changed', 'Specification root changed', {})
    }
  }

  /** Release both request-owned directory descriptors. */
  [Symbol.dispose](): void {
    this.root[Symbol.dispose]()
    this.workspace[Symbol.dispose]()
  }
}
