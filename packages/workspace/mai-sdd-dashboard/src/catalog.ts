/** Feature discovery and deterministic literal search over authorized MAI Markdown. */
import { brandString } from '@deepseek-ai/dsh-brand'
import { fold, ioCode, isFeature, safeSegment, type SpecReader } from './spec-reader.ts'
import type { SpecCatalog, SpecDocumentId, SpecFeature, SpecHit } from './types.ts'

/** Request budgets resolved by the owning plugin configuration. */
export interface CatalogLimits {
  /** Additional entries per directory at each expansion. */
  readonly directoryEntries: number
  /** Maximum entries inspected per directory. */
  readonly maxDirectoryEntries: number
  /** Maximum bytes allowed in one document. */
  readonly documentBytes: number
  /** Maximum matches returned per search. */
  readonly searchResults: number
  /** Total document bytes available for one content search. */
  readonly searchBytes: number
  /** Time allowed for a scan in milliseconds. */
  readonly scanTimeoutMs: number
}

function titleOf(text: string, id: string): string {
  let fence: { token: string; length: number } | undefined
  for (const line of text.split(/\r?\n/u)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1]
    if (marker !== undefined) {
      if (fence === undefined) fence = { token: marker.charAt(0), length: marker.length }
      else if (marker[0] === fence.token && marker.length >= fence.length && line.trim() === marker) fence = undefined
      continue
    }
    if (fence !== undefined) continue
    const header = /^ {0,3}#[\t ]+(.+?)\s*#*\s*$/u.exec(line)?.[1]
    if (header === undefined) continue
    return header.replace(new RegExp(`^${id.slice(0, 3)}\\s*[:：]\\s*`, 'u'), '').trim() || id
  }
  return id
}

function excerpt(text: string, offset: number, length: number): string {
  const start = Math.max(0, offset - 36)
  const end = Math.min(text.length, offset + Math.min(length, 110) + 48)
  const adjustedStart = /[\uDC00-\uDFFF]/u.test(text.charAt(start)) ? start + 1 : start
  const adjustedEnd = /[\uDC00-\uDFFF]/u.test(text.charAt(end)) ? end - 1 : end
  return [start > 0 ? '…' : '', text.slice(adjustedStart, adjustedEnd).replace(/\s+/gu, ' '), end < text.length ? '…' : ''].join('')
}

/**
 * Scan one authorized specification tree and optionally search the same records.
 * @param reader - Scoped IO for the current request.
 * @param query - Raw text entered in the search control.
 * @param depth - Requested expansion of the per-directory result window.
 * @param limits - Deployment budgets.
 * @param signal - Caller or server scan deadline.
 * @returns Catalog plus matching excerpts when the query is nonblank.
 */
export async function scanCatalog(
  reader: SpecReader, query: string, depth: number, limits: CatalogLimits, signal: AbortSignal,
): Promise<SpecCatalog> {
  const limit = Math.min(limits.maxDirectoryEntries, depth * limits.directoryEntries)
  const needle = fold(query.trim())
  const features: SpecFeature[] = []
  const titles: SpecHit[] = []
  const names: SpecHit[] = []
  const bodies: SpecHit[] = []
  let directoryLimited = false
  let incomplete = false
  let completeBody = true
  let searchBytes = limits.searchBytes
  let matchCount = 0

  const list = async (parts: string[]): Promise<readonly string[]> => {
    signal.throwIfAborted()
    try {
      const page = await reader.list(parts, limit)
      directoryLimited ||= page.truncated
      return page.entries.filter(safeSegment)
    } catch (error: unknown) {
      signal.throwIfAborted()
      if (parts.length === 0) throw error
      if (!['ENOTDIR', 'ELOOP', 'EMLINK'].includes(ioCode(error) ?? '')) incomplete = true
      return []
    }
  }

  const root = [...await list([])].filter(isFeature).sort((a, b) =>
    Number(b.slice(0, 3)) - Number(a.slice(0, 3)) || (a < b ? -1 : Number(a > b)))
  for (const id of root) {
    signal.throwIfAborted()
    // Verify Feature directories before adding them; a file or link named NNN-slug is not a Feature.
    try {
      await reader.directory([id])
    } catch (error: unknown) {
      signal.throwIfAborted()
      if (!['ENOTDIR', 'ELOOP', 'EMLINK'].includes(ioCode(error) ?? '')) incomplete = true
      continue
    }
    const directories = [[id]]
    const documents: SpecFeature['documents'][number][] = []
    for (const parts of directories) {
      for (const name of await list(parts)) {
        const path = [...parts, name]
        if (fold(name).endsWith('.md')) {
          try {
            if (await reader.file(path)) {
              documents.push({ id: brandString<SpecDocumentId>(path.join('/')), name, path: path.slice(1).join('/') })
              continue
            }
          } catch (_error: unknown) {
            signal.throwIfAborted()
            incomplete = true
            continue
          }
        }
        // Checking directory metadata avoids walking ordinary non-Markdown files.
        try {
          await reader.directory(path)
          directories.push(path)
        } catch (error: unknown) {
          signal.throwIfAborted()
          if (!['ENOTDIR', 'ELOOP', 'EMLINK'].includes(ioCode(error) ?? '')) incomplete = true
        }
      }
    }
    documents.sort((a, b) => Number(b.path === 'BRIEF.md') - Number(a.path === 'BRIEF.md') ||
      (a.path < b.path ? -1 : Number(a.path > b.path)))

    let title = id
    let briefText: string | undefined
    const brief = documents.find(doc => doc.path === 'BRIEF.md')
    if (brief !== undefined) {
      try {
        briefText = (await reader.text(brief.id.split('/'), limits.documentBytes)).text
        title = titleOf(briefText, id)
      } catch (_error: unknown) {
        signal.throwIfAborted()
        incomplete = true
      }
    }
    features.push({ id, number: id.slice(0, 3), title, documents })
    if (needle === '') continue
    if (fold(title).includes(needle)) {
      matchCount += 1
      if (titles.length < limits.searchResults) titles.push({ kind: 'feature', featureId: id })
    }

    for (const document of documents) {
      const nameMatch = fold(document.name).includes(needle)
      let matchedExcerpt: string | undefined
      if (searchBytes > 0) {
        try {
          const text = document === brief && briefText !== undefined
            ? briefText : (await reader.text(document.id.split('/'), Math.min(limits.documentBytes, searchBytes))).text
          const bytes = Buffer.byteLength(text, 'utf8')
          if (bytes > searchBytes) {
            completeBody = false
            searchBytes = 0
          } else {
            searchBytes -= bytes
            const offset = fold(text).indexOf(needle)
            if (offset !== -1) matchedExcerpt = excerpt(text, offset, needle.length)
          }
        } catch (_error: unknown) {
          signal.throwIfAborted()
          completeBody = false
        }
      } else {
        completeBody = false
      }
      if (!nameMatch && matchedExcerpt === undefined) continue
      matchCount += 1
      const bucket = nameMatch ? names : bodies
      if (bucket.length < limits.searchResults) {
        bucket.push({ kind: 'document', featureId: id, document, nameMatch,
          ...(matchedExcerpt === undefined ? {} : { excerpt: matchedExcerpt }) })
      }
    }
  }
  return {
    kind: 'catalog', features, incomplete, directoryLimited,
    canExpand: directoryLimited && limit < limits.maxDirectoryEntries,
    ...(needle === '' ? {} : {
      search: {
        hits: [...titles, ...names, ...bodies].slice(0, limits.searchResults),
        incomplete: !completeBody || incomplete || directoryLimited,
        resultsLimited: matchCount > limits.searchResults,
      },
    }),
  }
}
