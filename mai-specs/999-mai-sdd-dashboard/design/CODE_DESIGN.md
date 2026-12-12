# MAI SDD Dashboard 关键代码设计

[返回技术方案](TECH_DESIGN.md)。以下是拟议 TypeScript 结构与伪代码，供核对 API、权限、失败和生命周期。此处没有已实现的插件代码。

## 1. Host 能力与只读句柄

拟新增 `packages/workspace/mai-sdd-dashboard/src/index.ts`、`types.ts` 和 `spec-reader.ts`。使用现有 `WorkspaceFileScope` lookup、`WorkspaceId` 与 Cordis 生命周期，插件不声明第二套 Session lookup。复查生成描述符确认同时包含 Session 和 Workspace 资源，未获得相应权限的调用不会进入文件操作。Client 类型从生成的 `./remote` 取得。

```ts ignore-check
type SpecDocumentId = Branded<'MaiSddDocumentId'>
type SpecFeatureId = Branded<'MaiSddFeatureId'>

interface SpecDocument {
  readonly id: SpecDocumentId  // relative to mai-specs, includes Feature directory
  readonly name: string
  readonly featureRelativePath: string
}

interface SpecFeature {
  readonly id: SpecFeatureId  // full directory name, even when a number is duplicated
  readonly number: string
  readonly title: string
  readonly documents: readonly SpecDocument[]
}

type Coverage =
  | { readonly kind: 'complete' }
  | { readonly kind: 'partial'; readonly reasons: readonly CoverageReason[] }

type CoverageReason = 'unreadable' | 'changed' | 'budget' | 'results-limited'

type SpecHit =
  | { readonly kind: 'feature'; readonly featureId: SpecFeatureId }
  | {
      readonly kind: 'document'
      readonly featureId: SpecFeatureId
      readonly documentId: SpecDocumentId
      readonly nameMatched: boolean
      readonly bodyMatch?: { readonly excerpt: string; readonly start: number; readonly end: number }
    }

type InspectResult =
  | { readonly kind: 'missing-spec-directory' }
  | {
      readonly kind: 'catalog'
      readonly features: readonly SpecFeature[]
      readonly catalogCoverage: Coverage
      readonly search?: { readonly hits: readonly SpecHit[]; readonly coverage: Coverage }
    }

interface ReadResult {
  readonly documentId: SpecDocumentId
  readonly text: string
  readonly version: FsVersion
}

class MaiSdd extends TypertRemoteService {
  // The existing workspaceFileScope lookup also declares the Session resource.
  @Remote({ resources: { workspace: (_scope, workspaceId) => workspaceId } })
  async inspect(
    workspaceFileScope: WorkspaceFileScope,
    workspaceId: WorkspaceId,
    query: string | undefined,
    signal: AbortSignal,
  ): Promise<InspectResult> {
    const scope = await this.authorize(workspaceFileScope, workspaceId, signal)
    const result = await this.inspectAuthorizedScope(scope, query, signal)
    await this.confirmCurrent(scope, signal)
    return result
  }

  @Remote({ resources: { workspace: (_scope, workspaceId) => workspaceId } })
  async read(
    workspaceFileScope: WorkspaceFileScope,
    workspaceId: WorkspaceId,
    documentId: SpecDocumentId,
    signal: AbortSignal,
  ): Promise<ReadResult> {
    const scope = await this.authorize(workspaceFileScope, workspaceId, signal)
    const segments = parseMarkdownDocumentId(documentId)
    const file = await scope.reader.readMarkdown(segments, signal)
    await this.confirmCurrent(scope, signal)
    return { documentId, text: file.text, version: file.version }
  }
}
```

装饰器的 Workspace 参数读法按 [Typert 资源声明](../../../docs/defensive-patterns/remote-and-api.md#remote-marks-capability-methods)落实。检查生成后的描述符和 Gateway 拒绝场景，不在代码片段中假定具体装饰器参数已通过类型检查。`authorize` 从调用上下文取得身份，以现有 lookup 和授权资源为准。它查 Workspace、核验 Session 成员关系、比对两者的后端标识，然后按预期项目打开受限目录。`confirmCurrent` 比较当前 Workspace 路径标识、成员关系与授权；调用已取消时抛弃结果。Mapper 对不存在、拒绝访问、超限、格式不适用与版本变化使用独立类型，内部错误日志不返回 Host 绝对路径。

## 2. 路径准入与读取稳定性

首发提供方是 macOS arm64 的本地 Host。拟沿用 [native/system](../../../native/system/README.md) 的现有预编译分发，从本地文件后端调用新增的受限只读操作。`fs-sandbox` 继承本地读路径，采用该能力时不改变通用读取语义，也无需让 SSH 或其他 provider 回退到分步检查。没有可用能力时，MAI Remote 将环境限制返回给客户端，不继续枚举或读取。

```text
openSpecCandidate(workspace, relativeSegments, kind, signal)
  resolve the authorized workspace from the Host registry
  validate the stored canonical workspace root and capture its identity
  validate each input as one path segment, rejecting empty components,
    dot or parent segments, separators, absolute spellings and control characters
  build an absolute path from the verified registry root, "mai-specs",
    the feature directory name, and the verified relative child segments
  open the complete absolute pathname with no-follow on every path component:
    directory: O_RDONLY | O_CLOEXEC | O_DIRECTORY | O_NOFOLLOW_ANY
    file: O_RDONLY | O_CLOEXEC | O_NONBLOCK | O_NOFOLLOW_ANY
  take identity and kind from fstat on the opened descriptor
  reject non-directories / non-regular files before enumeration or reading
  obtain directory entries from the opened directory descriptor,
    or bounded-read complete UTF-8 from the opened regular file descriptor
  before publishing, recheck current Workspace and specs root identity,
    and confirm that the target still names the opened object
  compare metadata before and after a file read; discard changes and partial bytes
  release descriptors on success, failure or cancellation
```

选定的路径规则保证调用者提供的相对标识只能拼到登记路径的 `mai-specs/` 下，Darwin 在实际打开时拒绝任意路径分量出现的符号链接。目录枚举提供名称，后续打开不沿用枚举记录推断当前目标类型。为约束普通目录重命名和文件更新，开始时记录根身份，发布前用同样的受限打开检查根、规格根和目标，发生失配时不发布；正文由其同一已打开描述符读出。局部批次是可变文件树上的读取结果，未提供文件系统事务或跨多个文件的原子快照。后端测试须覆盖已打开后路径被替换、枚举后中间项改为链接、失败释放描述符和超限。当前探针证据与未测项见[验证记录](VALIDATION.md#dr-02-受限读取探针)。

## 3. 目录枚举与搜索

```text
inspectAuthorizedScope(scope, rawQuery, signal)
  query := trim and ASCII case-fold rawQuery
  features := enumerate verified direct child directories under mai-specs
              sorted by numeric prefix descending, then full directory name
  for each feature, enumerate regular Markdown documents under it
    use the full directory name as the Feature identity
    use the path rooted at mai-specs as the document identity
    sort BRIEF.md first, then compare relative paths deterministically
    use the BRIEF.md first valid level-one heading, else the directory name
    remove numeric prefix only when it identifies this Feature
    accumulate coverage failures for skipped unreadable or changing entries

  if query is empty, return catalog with no search result

  in the same authorized enumeration:
    add one Feature hit per matching Feature title
    visit documents in navigation order
      match literal filename
      read permitted text through scoped reader, reusing BRIEF bytes within this invocation
      if that read fails, keep any proven filename match and record partial body coverage
      find first matching UTF-16 location in text using same ASCII-folded needle
      for at least one match, append exactly one document hit with both flags as applicable
    return feature-hit bucket, filename-hit bucket, body-only bucket in that order
    clamp result count with results-limited coverage
```

标题规则识别 Markdown 一级标题，忽略 fenced 代码中的伪标题。片段以原文计算、限长并维持 Unicode 字符边界，命中偏移以该片段为基准。搜索字面匹配 Markdown 源正文，中文保留字面匹配规则，英文 ASCII 大小写折叠保持索引位置一致。筛选后的 `Coverage` 区分扫描内容不全与展示结果超限；任何中断都不产生完全覆盖信号。根目录无法访问的错误在目录级处理；已建立的枚举中某个条目故障仅影响该条目与覆盖状态。命中与借用读取缓冲按请求释放，超时、并行上限和取消均沿调用传到文件操作。大目录测试需检查实际读取数量、取消后剩余任务与额度告警，避免只验证界面提示。

## 4. Client 世代与宿主入口

安装后用 `sidebarRightTabs.register` 提供 `kind: 'mai-sdd'` 和 `guide`，并在根作用域 [`sidebar.footer.action`](../../../packages/client/ui-sidebar/src/client/index.ts) 注册主按钮。页脚由左侧导航壳承载，打开窄屏抽屉后提供同一个带可访问名称的按钮。通过当前 Session 的 Workspace 关联数据定位项目；尚未选择工作区和已选择但还没装载 Session 是两个可区分状态。普通打开与项目切换都走 [SidebarRight Controller](../../../packages/client/ui-sidebar-right/README.md#ctxsidebarright) 的 `commandTarget(null)` 与 `openTabFromTarget`，同一 Pane 由宿主去重。在已确认的 Session 变更上等目标侧栏 store 可用，仅处理最新切换意图。

```ts ignore-check
type ContextIdentity = {
  readonly workspaceId: WorkspaceId
  readonly sessionId: SessionId
  readonly tabId: TabId
}
type Channel = 'catalog' | 'query' | 'document'

function accept(current: ViewIdentity, ticket: RequestTicket): boolean {
  return current.visible
    && sameContext(current.context, ticket.context)
    && current.generation === ticket.generation
    && current.latest[ticket.channel] === ticket.sequence
    && !ticket.signal.aborted
}
```

```text
on footer click:
  read workspace and the Session selected at click time
  if no workspace, show "请先选择工作区" and leave navigation unchanged
  if there is no ready command target for the selected Session, show pending state
  otherwise openTabFromTarget("mai-sdd", commandTarget(null))
  never start a Session or send a model message from this action

on mount, explicit refresh, or context replacement:
  advance generation and cancel all previous requests
  if context changes, clear contents and the previous query before next paint
  if refresh, submit the current query in one scan; do not commit an older scan
  after accepting the catalog, read selected document if still listed

on search input:
  advance query sequence, cancel or replace its timer and in-flight query
  abort/invalidate any old catalog request whose completion would replace the new query
  queue only the newest nonblank query in this generation
  on clear restore the pre-search navigation; if no catalog has arrived, request one without a query
  commit catalog and search from the same response, without replacing an unrelated document
  if access was revoked, discard the previous catalog and document immediately

on document selection:
  advance document sequence, cancel previous read, clear stale preview
  apply response only if the selected document identity also matches the ticket

on Workspace change while Dashboard was intentionally open:
  old visible dashboard cancels and releases state for its now inactive context
  after new Session sidebar store is adopted, invoke the same opener once if still current
  reject late navigation commits using the captured Workspace and Session
  close the Dashboard on explicit close; switching Views alone preserves the open intent

on unmount/disable:
  cancel this occurrence and detach timers, body and close handlers before unmounting Remote
```

评审重点为无需首条消息的入口、普通切换与显式关闭的区别、查询与基础目录同时在途时的提交顺序、刷新后权限变化、本地相对链接与路径约束共用一套读取、窄面板的键盘焦点。全程使用 locale 负责用户文案；失配或迟到响应不触发全局错误 Toast。
