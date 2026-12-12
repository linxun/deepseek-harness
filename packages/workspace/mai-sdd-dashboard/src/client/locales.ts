/** Localized workbench controls, statuses and Markdown chrome. */
export const namespace = 'maiSdd'

/** English is the locale fallback for this optional plugin. */
export const en = {
  title: 'MAI SDD Dashboard', workspace: 'Workspace', search: 'Search specifications', clear: 'Clear search',
  features: 'Features', documents: 'Related documents', refresh: 'Refresh specifications', retry: 'Retry',
  back: 'Back to documents', backSearch: 'Back to search results', chooseWorkspace: 'Choose a workspace first',
  waitingWorkspace: 'The workspace is opening', loading: 'Reading specifications', reading: 'Reading document',
  missing: 'This project has no mai-specs directory', empty: 'This project has no Features',
  emptyDocs: 'This Feature has no Markdown documents', noResults: 'No matching specifications',
  results: '{count} results', filename: 'File name', body: 'Content',
  unavailable: 'Could not read the specifications', documentError: 'Could not read this document',
  forbidden: 'You do not have permission to read these specifications',
  unsupported: 'This dashboard requires a local macOS arm64 Host with the scoped reader',
  partial: 'Some documents could not be read. Results may be incomplete',
  limited: 'Only the first matches are shown', directoryLimited: 'Some directories have more entries than shown',
  more: 'Scan more directory entries', stale: 'Refresh failed. Showing the last available contents',
  copy: 'Copy', copied: 'Copied', code: 'Code', wrap: 'Wrap', unwrap: 'Unwrap', footnotes: 'Footnotes',
}

/** Simplified Chinese copy for the workbench. */
export const zh: typeof en = {
  title: 'MAI SDD Dashboard', workspace: '工作区', search: '搜索规格', clear: '清空搜索',
  features: 'Feature', documents: '关联文档', refresh: '刷新规格', retry: '重试',
  back: '返回文档列表', backSearch: '返回搜索结果', chooseWorkspace: '请先选择工作区',
  waitingWorkspace: '工作区正在打开', loading: '正在读取规格', reading: '正在读取文档',
  missing: '当前项目没有 mai-specs 目录', empty: '当前项目没有 Feature', emptyDocs: '此 Feature 没有 Markdown 文档',
  noResults: '未找到匹配的规格', results: '{count} 个结果', filename: '文件名', body: '正文',
  unavailable: '无法读取规格', documentError: '无法读取此文档', forbidden: '没有读取此规格的权限',
  unsupported: '工作台需要具备受限读取能力的 macOS arm64 本地 Host',
  partial: '部分文档无法读取，搜索结果可能不完整', limited: '仅显示前若干条结果',
  directoryLimited: '部分目录仍有未显示的文件', more: '扫描更多目录条目',
  stale: '刷新失败，仍显示上次读取的内容', copy: '复制', copied: '已复制', code: '代码',
  wrap: '自动换行', unwrap: '取消换行', footnotes: '脚注',
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    maiSdd: keyof typeof en
  }
}
