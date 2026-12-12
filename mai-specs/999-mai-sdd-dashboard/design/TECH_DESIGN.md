# MAI SDD Dashboard 技术方案

> Feature 999 · Profile `standard` · 状态：有条件通过 · 代码基线：`feat/mai-plugin` 的 `docs: specify MAI SDD Dashboard` · 2026-12-12

[需求简报](../BRIEF.md) · [有效 PRD 与 AC-01～AC-09](../spec/PRD.md#9-验收标准) · [项目技术方案模板](../../_templates/TECH_DESIGN.tmpl.md) · [代码设计](CODE_DESIGN.md) · [HTML 审阅版](TECH_DESIGN.html)

## 需求依据与验收

产品范围和验收由 [PRD](../spec/PRD.md) 维护。方案采用已确认的首发组合：Harness Web 客户端、macOS arm64 本地 Host、左侧导航页脚主入口与右侧栏工作台。项目布局、刷新与字面搜索按 PRD 的适用规则实现。阶段保持 `draft`。

## 1. 方案概述

### 1.1 推荐实现

引入一个拥有 Host 和 Client 两个编译面的 Cordis 插件。Host 负责受限文件发现、正文读取、搜索和结果完整性。Client 在根作用域的 `sidebar.footer.action` 注册可见入口，向既有右侧栏注册 MAI SDD Dashboard 页签与快捷引导项，用共享 Markdown 组件渲染 Host 返回的正文。用户通过 Harness 的工作区选择进入现有 Session，由 Session 关联的工作区决定本次读取范围。

部署采用显式启用的 Web profile 插件行。插件负责挂载自己的 Typert Remote，启用和停用时与对应的页签注册同步。搜索在 Host 按请求读规格文件，客户端接收目录、命中摘要与当前打开的正文。首版无需磁盘索引、文件 watcher、模型调用或独立应用进程。

### 1.2 现有实现与新职责

| 部分 | 已核验代码事实 | 本次设计 |
|---|---|---|
| 工作区与入口 | [工作区导航](../../../packages/client/ui-workspace/src/client/navigation.ts)的 `openWorkspace` 创建或复用已有 blank Session 后选中它。[右侧栏](../../../packages/client/ui-sidebar-right/README.md)以 Session 为作用域，无 Session 的首页无右侧栏。 | 复用工作区选择路径。blank Session 的首页没有展开按钮。使用已存在的左侧导航页脚入口，点击后直接为当前 Session 打开或聚焦右侧栏页签，用户无需发送消息。插件自身不创建 Session。切换到其他工作区时由新 Session 的侧栏承载页面，见 §2.3 的恢复行为。 |
| 文件访问 | [WorkspaceFiles](../../../packages/api/workspace-files/src/index.ts)提供 `workspaceFileScope` Session lookup。通用 `list` 允许部分越出工作区的链接，通用 `read` 遵循后端权限并允许读取工作区外文件。通用 `search` 以名称和路径为主。 | 复用 lookup、工作区注册表、Host 授权与文件后端。Feature 范围、正文搜索、无链接路径和错误语义由插件拥有。 |
| 页面与阅读 | [标签页注册](../../../packages/client/ui-sidebar-files/src/client/index.ts)通过 `sidebarRightTabs` 与 keyed slot；[Markdown 原语](../../../packages/client/ui-primitives/src/client/markdown/MarkdownText.tsx)支持 GFM、语义 DOM 与链接委托。 | 同类页签注册，使用宿主主题和 locale 字典。用 `MarkdownText` 渲染当前文档，不走通用文件预览读取路径。 |
| 插件装配 | [Rewind 插件](../../../packages/experimental/client-ui-rewind/package.json)提供一个包的 Host、Client、Typert 及 profile patch 入口，[其 Client 装配](../../../packages/experimental/client-ui-rewind/src/client/mount.ts)挂载自有 Remote。 | 复用该装配方式，拟放在 `packages/workspace/mai-sdd-dashboard/`。该包承载当前产品能力，首次以显式 profile overlay 集成。运行测试 overlay 加载同一插件入口。 |

### 1.3 关键取舍

| 决策 | 推荐与理由 | 代价 / 评审点 |
|---|---|---|
| D1 复用会话侧栏 | 工作区选择本身已建立 blank Session，直接使用现有布局、标签生命周期与权限。 | 入口受 Session 承载。首发入口从依赖会话头部的引导页改为左侧导航页脚。复用 `commandTarget(null)` 与 `openTabFromTarget`，使空白首页与普通会话共用一条打开路径。未选工作区使用同位置的提示或工作区选择操作。 |
| D2 独立的规格文件读取 | 浏览、搜索、Markdown 内部链接共享同一份 Host 校验，避免多个路径产生不同读权限。 | 默认后端缺少受限打开。先用已验证的 Darwin `O_NOFOLLOW_ANY` 和已打开描述符实现本地只读能力，复用现有 native/system 打包路径。未验证平台不注册该能力，界面给出明确的当前环境限制。 |
| D3 Host 按查询搜索 | 共享一次枚举和确定性命中规则，减少文件全文跨 RPC 搬运，无持久索引清理成本。 | 每次查询读取可读正文，须测量真实项目扫描规模。若实测不能支撑交互，设计复评后再做仅在 Host 持有、按授权和工作区隔离的内存索引。 |
| D4 复用 Markdown 原语 | 保留宿主排版、GFM 与代码块，不借用允许更宽文件访问的通用预览。 | `MarkdownText` 目前会直接加载 HTTP(S) 图片。增加可选图片策略且保留现有消费者默认行为。Dashboard 禁止自动加载图片，链接由用户触发，文档中相对 Markdown 链接仍需过 Host 校验。 |

## 2. 详细设计

### 2.1 模块和 RPC

| 模块 / 计划文件 | 职责 |
|---|---|
| `src/index.ts`、`src/types.ts` | `maiSdd` 两个 Typert 能力、带品牌的相对文档标识、结构化失败，以及经 Schema 校验的 Host 预算。 |
| `src/spec-reader.ts` | 以授权工作区为根的只读句柄，将规格树的目录枚举、普通文本读取与稳定性校验绑定到相同文件身份上。 |
| `src/catalog.ts`、`src/search.ts` | Feature 识别、排序、标题提取、命中分组与截断提示。导航和搜索使用同一目录枚举器。 |
| `src/client/index.ts`、`src/client/mount.ts` | 通过 Cordis 生命周期挂载 Remote、locale、引导页定义和 keyed slot；处置时先卸载入口与内容，再卸载 Remote。 |
| `src/client/dashboard-state.ts`、`DashboardTab.tsx`、`locales.ts` | 连接会话、工作区与页签，管理世代与取消，渲染目录、搜索、阅读、重试和键盘流转。 |

**`inspect(scope, workspaceId, query?, signal)`** 返回缺目录或同一轮枚举得到的目录、覆盖状态与可选命中项。无搜索词时只读取可用的简报标题。有搜索词时逐个检查枚举候选文件，返回命中类型和有界纯文本片段。Feature 列表和命中来自同一轮枚举；已有但无 Feature 通过空列表表达。中途读不到某个候选文件仍返回可读结果，并标明不完整。根不可访问、后端失败或无法验证文件范围时使用结构化失败。

**`read(scope, workspaceId, documentId, signal)`** 返回所选 Markdown 的全文与文件版本。路径来自对应的文档标识，仍重新经过授权和目录约束。读取期变动、失效、受限或不支持的文件分别分类，前端按 PRD 状态进入相应恢复路径。RPC 不接受绝对路径、宿主目录或客户端申报的权限。响应仅传相对路径和显示所需的内容；Client 从生成的 `./remote` 读取类型。评审签名及不变量见[代码设计](CODE_DESIGN.md#1-host-能力与只读句柄)。

### 2.2 授权、目录与读取配额

1. Gateway 授权 `workspaceFileScope` 携带的 Session 和显式 `workspaceId`。Host 用请求中的 Workspace ID 查询 registry，以注册表路径为项目候选，校验 Session 是其成员且 lookup 的根在当前文件后端与注册路径指向同一位置。失败不降级到该 Session 的默认目录。每次请求验证，在异步结果发布前重新检查成员与授权。
2. 由 Host 用真实登记的工作区绝对路径和经过校验的相对段拼出候选路径。对于 macOS arm64 本地 Web Host，拟由 `native/system` 暴露经 `O_NOFOLLOW_ANY` 打开目录或常规文件的只读操作。系统调用覆盖完整路径的每个分量，文件类型和版本从同一描述符读取，不用路径二次打开正文。目录枚举只提供候选名称，每次列子目录和打开文档仍从固定的注册路径做全路径受限打开。请求开始与发布前比对 Workspace 根、`mai-specs` 和目标的身份，发现变化时丢弃受影响结果。目录级拒绝继续区分缺失、权限、链接、变化与不支持。详见[代码设计](CODE_DESIGN.md#2-路径准入与读取稳定性)。
3. 单文件 UTF-8 正文按字节预算读完并严格解码；出现二进制内容、截断、权限错误或读取过程中版本变化时，该文件不产生正文命中。匹配次序按 PRD BR-03 决定，命中片段限长并由 Client 当作文本呈现。Host 的请求时间、枚举量、单文件字节与结果量由插件 Config 验证，预算触发时返回相应的不完整状态。参数默认值在实施第一步用代表仓库和最慢首发后端测定。结果预算可影响展示条数，但不得把未读部分算作已经查完。配额与失败用例须能通过小型合成项目验证。

### 2.3 客户端状态、刷新与导航

页面状态以 `workspaceId + sessionId + tabId` 关联。每次更换上下文、刷新、关闭页签或插件卸载，撤销该上下文尚未完成的请求并推进世代。搜索额外拥有查询序号，预览额外拥有文档序号。仅当上下文与该通道当前请求都匹配时才提交结果。AbortSignal 避免继续做工作，身份复核负责屏蔽无法及时中止的响应。

- **打开与跨项目。** 根作用域页脚动作在点击时确认选中的工作区、当前会话和已装载的侧栏目标，再调用 `openTabFromTarget`。未选择工作区时展示提示，工作区已选但 Session 尚未装载时等待下一次有效点击并给出状态。保留引导页入口作为使用中快捷路径。同一个 Pane 的重复打开沿用宿主去重。第一次打开立即扫描。工作台开启时切换到属于另一工作区的 Session，使用公开导航状态与标准 open/reveal 请求在新 Session 打开或聚焦工作台，并重新扫描。仅主动关闭工作台会结束该恢复意图，普通切换或旧 Session 保留不应阻断。用内存保存这一意图，不写 Session 历史。切换期间立即隐藏旧项目的目录、查询、正文。重复打开和会话恢复范围见[代码设计](CODE_DESIGN.md#4-client-世代与宿主入口)。
- **浏览与查询。** 保存进入搜索前的导航选择。非空查询经过短延迟合并后发起 `inspect`。发请求期间仍可导航，结果状态明确对应正在查询的文字。Feature 名称结果打开关联文档列表；文档命中进入读取，返回时保留查询。主动清空恢复浏览选择。用同一轮目录恢复仍存在的选择。
- **手动刷新。** 推进世代并将当前查询随新 `inspect` 发送。成功后校验所选文档并重新读取。文档删除退到 Feature，Feature 删除退到项目列表。全局权限拒绝、工作区消失或文档明确不可读时清空相应旧数据。暂时扫描失败可保留当前授权下的上一轮目录/结果并标记「刷新失败」。目录只读范围一旦无法确认，清空相关内容。
- **渲染。** 使用 `MarkdownText` 的安全默认解析及实例级图片策略。用专属 `MarkdownDelegateProvider` 处理允许的相对 Markdown 跳转，交给同一 `read`；仅用户激活的 HTTP(S) 外链交给宿主。用现有主题、按钮、焦点、反馈组件和项目 locale。窄容器在列表和阅读之间单面展示，成功时聚焦标题、返回时聚焦触发项；搜索输入焦点不随异步更新移动。图文对照见[交互原型](../spec/prototype/index.html)。

### 2.4 安装与兼容性

拟新增插件自有 `package.json`、Host/Client leaf tsconfig、solution root、`tsdown.config.ts` 和 `cordis.patch.yml`，注册 Host 与 Client artifacts。具体 Typert 入口和命名按现存双面插件与生成器配置验证；同一包单行安装，不让 Client 依赖 Host 运行时代码。Web 使用 `dsh web` profile 加载。先针对 macOS arm64 本地 Host 实现并验证原生读取，使用现有系统包预编译产物，不在安装时编译。首发装配覆盖 Web 与 macOS arm64 本地 Host。其他平台或部署组合按后续版本分别验证提供方与客户端装配。

仅增加新的 namespace、tab 类型与可选 Markdown 图片策略。现有通用文件搜索、文档读取与对外 API 语义不受影响。页签记录只携带宿主需要的类型和身份，不把路径、查询或正文写入 Session 与布局数据；检查停用插件后开启过的页签如何随宿主现有缺失类型处理回收。无 Session 格式变更或数据迁移。首版不注册 Agent tool，也无需产生模型可见输入。

## 3. 实施任务与证据

| 任务 | 实施文件或现有归属 | 依赖 | 退出证据 |
|---|---|---|---|
| T1 固化入口与受限打开 | 使用 `sidebar.footer.action` 和既有右栏 API；Darwin 本地文件后端通过 `native/system` 暴露只读打开 | 已确认的首发范围 | 把设计探针纳入真实插件测试。覆盖未发消息打开与关闭、无工作区提示、常规文件、链接拒绝、路径替换及资源关闭。AC-01、AC-05、AC-08 |
| T2 实现 Host | 新包 `src/index.ts`、`types.ts`、`spec-reader.ts`、`catalog.ts`、`search.ts`；按 T1 结果确定文件后端的最小增量 | T1 | 目录识别、标题和重复名、三类命中和稳定排序。测试缺目录、权限、变化、拒绝链接、预算与取消。AC-02、AC-04、AC-05、AC-06、AC-07、AC-08 |
| T3 实现 Client 与装配 | 新包 Client 文件、manifest、两面构建与 profile patch；共享 Markdown 原语增加实例级媒体策略 | T1、T2 | 验证应用入口、Markdown 渲染与链接安全、浏览和搜索状态、焦点、工作区隔离、卸载、浅色和深色主题及窄布局。AC-01、AC-02、AC-03、AC-04、AC-05、AC-06、AC-07、AC-09 |
| T4 组装验收 | `apps/web/tests/mai-sdd-dashboard.e2e.ts`、测试 overlay、涉及人可见内容的录制 Session 用例及其规格文件 fixture；插件 README 与包索引 | T2、T3 | 在 Loader profile 真正加载插件，并用实际临时工作区覆盖 AC-01～AC-09。快照回放使用真实右侧栏，快照相关 fixture 仅作为输入。 |

**分层验证。** Host 单测/集成检查同一 Workspace 的 Session 被允许、跨 Workspace 的请求被拒绝、授权回收时旧数据不发布、链接与文件改名并发、访问拒绝、合成额度溢出、无写入。Client 单测模拟迟到的扫描、查询和文档响应，验证焦点、保留合法旧结果和权限制止。产品验证用 profile overlay 走真实 Gateway、浏览器和文件系统，针对 Web 覆盖实际发布路径。Desktop 装配建入后续版本的验收矩阵。功能适用 keyless 组装测试、浏览器和录制回放。开发阶段再执行包构建检查与产品验收。

**验证与待决。** [验证记录](VALIDATION.md)区分入口装配探针、Darwin 原生探针与产品验收。两个探针覆盖已确认首发组合的设计选型。实际插件的 Host 权限、状态恢复、基准和发布验证仍由 T1 至 T4 交付。
