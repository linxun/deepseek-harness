/** Lazy, read-only macOS arm64 file operations that refuse symlinks in every path component. */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { getSystemErrorName } from 'node:util'

/** Metadata captured from the opened object. */
export interface ScopedMetadata {
  readonly identity: string
  readonly version: string
}

/** Entries collected from an opened directory, without following child links. */
export interface ScopedDirectory extends ScopedMetadata {
  readonly entries: readonly string[]
  readonly truncated: boolean
}

/** Bounded bytes read from a single opened regular file. */
export interface ScopedBytes extends ScopedMetadata {
  readonly bytes: Uint8Array
}

type NativeHandle = object
type NativeResult<T> = T & { errno: number }

interface OpenDirectory extends ScopedMetadata {
  readonly handle: NativeHandle
}

interface ScopedBinding {
  scopedRead(path: string, operation: 0 | 3, limit: number, root: NativeHandle): Promise<NativeResult<ScopedMetadata>>
  scopedRead(path: string, operation: 1, limit: number, root: NativeHandle): Promise<NativeResult<ScopedDirectory>>
  scopedRead(path: string, operation: 2, limit: number, root: NativeHandle): Promise<NativeResult<ScopedBytes>>
  scopedRead(path: string, operation: 4, limit: number, root?: NativeHandle): Promise<NativeResult<OpenDirectory>>
  scopedClose(root: NativeHandle): void
}

let binding: ScopedBinding | undefined

function loadBinding(): ScopedBinding {
  if (binding !== undefined) return binding
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    throw Object.assign(new Error('Scoped reads require macOS arm64'), { code: 'ERR_SCOPED_READ_UNSUPPORTED' })
  }
  const load = createRequire(import.meta.url)
  const manifest = load.resolve('@deepseek-ai/node-addon-system-darwin-arm64/package.json')
  const addon = load(join(dirname(manifest), 'bin/system.node')) as Partial<ScopedBinding>
  if (typeof addon.scopedRead !== 'function' || typeof addon.scopedClose !== 'function') {
    throw Object.assign(new Error('The system addon lacks scoped reads'), { code: 'ERR_SCOPED_READ_UNSUPPORTED' })
  }
  binding = { scopedRead: addon.scopedRead, scopedClose: addon.scopedClose }
  return binding
}

function check<Result extends ScopedMetadata>(result: Result & { errno: number }): Result {
  if (result.errno === 0) return result
  const code = getSystemErrorName(-result.errno)
  throw Object.assign(new Error(`${code}: scoped read failed`), { code, syscall: 'scopedRead' })
}

function ensureLimit(limit: number): void {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit >= 2 ** 32) {
    throw new RangeError('Scoped read limit must be a positive uint32')
  }
}

/** A retained macOS directory. Relative operations resolve from this descriptor.
 * Dispose promptly when a request finishes. An in-flight operation owns its
 * own reference until native work completes.
 */
export class ScopedDirectoryHandle implements Disposable {
  /** Device and inode of the opened directory. */
  readonly identity: string

  private constructor(private readonly opened: OpenDirectory) {
    this.identity = opened.identity
  }

  /**
   * Open the absolute authority root without following links in any component.
   * @param path - Absolute directory path.
   * @returns A retained directory to dispose when finished.
   */
  static async open(path: string): Promise<ScopedDirectoryHandle> {
    return new ScopedDirectoryHandle(check(await loadBinding().scopedRead(path, 4, 1)))
  }

  /**
   * Open a directory beneath this descriptor without following links.
   * @param path - Relative child path.
   * @returns An independently owned directory.
   */
  async openDirectory(path: string): Promise<ScopedDirectoryHandle> {
    return new ScopedDirectoryHandle(check(await loadBinding().scopedRead(path, 4, 1, this.opened.handle)))
  }

  /**
   * Inspect a directory beneath this descriptor.
   * @param path - Relative path, or empty for this directory.
   * @returns Identity and version of the directory.
   */
  async directoryMetadata(path: string): Promise<ScopedMetadata> {
    return check(await loadBinding().scopedRead(path, 0, 1, this.opened.handle))
  }

  /**
   * Read entries from an opened directory.
   * @param path - Relative path, or empty for this directory.
   * @param limit - Maximum count of names.
   * @returns Metadata, names and whether the result was cut.
   */
  async list(path: string, limit: number): Promise<ScopedDirectory> {
    ensureLimit(limit)
    return check(await loadBinding().scopedRead(path, 1, limit, this.opened.handle))
  }

  /**
   * Inspect an opened regular file.
   * @param path - Relative file path.
   * @returns Identity and version of the file.
   */
  async fileMetadata(path: string): Promise<ScopedMetadata> {
    return check(await loadBinding().scopedRead(path, 3, 1, this.opened.handle))
  }

  /**
   * Read a bounded regular file, refusing links, special files and concurrent writes.
   * @param path - Relative file path.
   * @param limit - Maximum file size in bytes.
   * @returns Metadata and complete file content.
   */
  async read(path: string, limit: number): Promise<ScopedBytes> {
    ensureLimit(limit)
    return check(await loadBinding().scopedRead(path, 2, limit, this.opened.handle))
  }

  /** Close this directory. In-flight operations release their own references. */
  [Symbol.dispose](): void {
    loadBinding().scopedClose(this.opened.handle)
  }
}
