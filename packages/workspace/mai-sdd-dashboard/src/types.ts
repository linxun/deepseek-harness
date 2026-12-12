/** Read-only dashboard records shared by the generated Remote and the client. */
import type { Branded } from '@deepseek-ai/dsh-brand'

/** Project-relative Markdown path within mai-specs. */
export type SpecDocumentId = Branded<'MaiSddDocumentId'>

/** One Markdown file and its display path relative to its Feature. */
export interface SpecDocument {
  readonly id: SpecDocumentId
  readonly name: string
  readonly path: string
}

/** One Feature directory with a stable identity even when the number repeats. */
export interface SpecFeature {
  readonly id: string
  readonly number: string
  readonly title: string
  readonly documents: readonly SpecDocument[]
}

/** The matching fields and first plain-text excerpt for one search result. */
export type SpecHit =
  | { readonly kind: 'feature'; readonly featureId: string }
  | {
    readonly kind: 'document'
    readonly featureId: string
    readonly document: SpecDocument
    readonly nameMatch: boolean
    readonly excerpt?: string
  }

/** Catalog status and optional search coverage for the same scan. */
export type SpecCatalog =
  | { readonly kind: 'missing' }
  | {
    readonly kind: 'catalog'
    readonly features: readonly SpecFeature[]
    readonly incomplete: boolean
    readonly directoryLimited: boolean
    readonly canExpand: boolean
    readonly search?: { readonly hits: readonly SpecHit[]; readonly incomplete: boolean; readonly resultsLimited: boolean }
  }

/** One fully read and verified Markdown document. */
export interface SpecContent {
  readonly text: string
  readonly version: string
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    'mai-sdd/unsupported': Record<string, never>
    'mai-sdd/unreadable': Record<string, never>
    'mai-sdd/changed': Record<string, never>
  }
}
