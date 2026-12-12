# Feature 999 · MAI SDD Dashboard 代码评审

## CR-01 复评

**2026-12-12（Asia/Shanghai）。CR-01 已修复，复评通过。** Host 以请求持有的工作区描述符打开 `mai-specs/`，从后者逐层执行 `openat`。正文字节、目录枚举和目标版本复核都使用该描述符。对已替换绝对路径的最终身份复核仅参与是否允许返回的判断。Host 在返回前再次检查 Session 和 Workspace 授权，请求结束释放两个句柄。排队的原生操作持有自己的描述符引用，完成后释放。见[原生相对打开](../../../native/system/packages/entry/src/scoped-read.c#L124)、[请求持有的描述符](../../../packages/workspace/mai-sdd-dashboard/src/spec-reader.ts#L71)和[返回前授权复核](../../../packages/workspace/mai-sdd-dashboard/src/index.ts#L87)。

在 macOS arm64、Node 26.15.0 的隔离 Harness Web profile 内，通过实际 Connection HTTP 请求处理器进入 Gateway，使用独立的非 owner Peer 和可撤销授权。测试钩子只控制文件系统操作的时序，目录和文档读取由实际原生扩展完成。

| 场景 | 实际结果 |
|---|---|
| 读取期间临时替换规格根，随后恢复 | 原生列表来自原目录。根版本变化使该次目录响应返回 `mai-sdd/changed`，恢复后可重新扫描。直接读取返回原文档，搜索未返回替换目录中的标记。 |
| 原生读取已发起，Host 返回前撤销 Workspace 授权 | Gateway 返回 `mai-sdd/unreadable`，响应无正文；规格根及工作区句柄关闭。重新授权后同一文档可读。 |
| 原生读取已发起，Host 返回前取消 HTTP 请求 | Gateway 返回 `gateway/cancelled`，响应无正文；规格根及工作区句柄关闭。另验证关闭原句柄后，已排队的原生读取仍能用其独立引用正常完成。 |

最新代码在支持的 Node 版本上通过构建 9 项、聚合类型检查 2 项和 Web 2 项。复评基于[新增 Gateway 回归及既有 Chrome 用例](../../../apps/web/tests/mai-sdd-dashboard.e2e.ts#L36)。下文保留首轮记录。整体合并结论仍受 CR-02 至 CR-04 影响，安装包验证由 CR-02 跟踪。撤权证据覆盖在途 Gateway 读取，浏览器已呈现内容的撤权清理仍待独立验收。

## 首轮结论

**修改后重新审查。** 空白会话入口、只读浏览与常规搜索通过真实 Web 回归。受限读取在规格根目录被暂时替换时可以返回替换目录的正文，阻断合并。另有独立的发布依赖阻断，以及两个已在浏览器复现的状态问题。

## 范围与依据

- 2026-12-12（Asia/Shanghai），工作区基线 `docs: specify MAI SDD Dashboard`。暂存区为空。审查纳入 Feature 999 的未暂存修改和新增文件，包括插件、原生读取、共享 Markdown 变更、构建接入及 Web 验收。根 `package.json` 的既有修改和 `pnpm-lock.yaml` 中与本需求无关的内容不计入 Feature。锁文件通过实施前快照核实，Feature 仅添加插件 importer。
- Profile 为 `standard`。需求依据为 [PRD AC-01 至 AC-09](../spec/PRD.md#9-验收标准)，首发范围为 Web、macOS arm64 本地 Host、左侧导航页脚。设计与验收输入见[技术方案](../design/TECH_DESIGN.md)、[设计复评](design_review.md)及[业务测试计划](../test/TEST_PLAN.md#实施后执行结果)。项目缺省布局采用 [Skill 随包路径映射](../../../.agents/skills/my-create-feature/template/FEATURE_LAYOUT.json)，无单独的代码评审模板。
- 实现快照 43 项（含锁文件 importer）SHA-256 为 `d8469880e8c1abbe2e74ade4794ed981c1d400db20fc553716a2771fe01f65a2`。Feature 的相关变更输入 9 项 SHA-256 为 `1961ddb312d5e28c2a9f9197bd2ac7e0836518bf45b3cd9dea059167ff484135`。两份指纹均按路径排序，将路径、NUL、该内容的十六进制 SHA-256、换行依次拼接后取 SHA-256。新增评审文件独立于快照。

## 发现

### CR-01 · P0 · 临时替换规格根目录可越过已确认的目录身份（复评关闭）

**本次新增，原生读取链路已复现，阻断合并。** `SpecReader.open()` 只保存工作区和规格根的设备号与 inode。随后每次读文件或列目录都会用绝对路径重新打开。原生 `O_NOFOLLOW_ANY` 会拒绝链接，允许当时在该路径上的真实目录。文件版本复核验证的仍是替换目录里的文件。请求末尾只比较此时的根目录身份。因此，原根在读取前被普通目录替换、又在末次复核前恢复时，`confirm()` 会通过，正文或正文片段可能来自请求未绑定的规格树。要求绑定已确认的目录身份来自 DR-02、技术方案 §2.2 和 AC-08。见 [SpecReader 的根身份](../../../packages/workspace/mai-sdd-dashboard/src/spec-reader.ts#L72)、[文件读取与根复核](../../../packages/workspace/mai-sdd-dashboard/src/spec-reader.ts#L126)、[原生打开](../../../native/system/packages/entry/src/scoped-read.c#L94)及 [Host 发布前检查](../../../packages/workspace/mai-sdd-dashboard/src/index.ts#L83)。

**复现。** 在临时目录中建立两个普通规格树，以实际 `SpecReader` 和已构建的原生扩展取得原树身份。控制替换发生在读取前，恢复发生在复核前。退出码 0，输出 `{"confirm":"accepted","text":"alternate fixture"}`。探针确定性覆盖 Reader 的操作顺序，未注入实际 HTTP 请求的调度。Host 实现使用同样的打开、读取、复核和返回顺序。

**修复与复验。** 以授权的目录描述符作为遍历起点，将目录枚举和文件打开绑定到该根。逐层拒绝链接并验证目标类型，延续原有工作区和 Peer 授权复核。使用两个普通目录及受控时序，在真实 Gateway 分别测试目录枚举、正文与搜索，断言替换树的数据不会通过，取消后描述符得到释放。

### CR-02 · P1 · 插件构建产物需要当前原生发行版没有的导出

**本次新增，消费端解析失败已复现，阻断按安装包交付。** 插件 Host 产物静态导入 `@deepseek-ai/node-addon-system/scoped-read`。插件原生依赖是 `workspace:~`，本次原生 entry 仍为 `0.1.2`。现有 `0.1.2` 发布版本的 exports 缺少此子路径，加载会在进入受限读取的错误处理前失败。用该版本的 package manifest 建立隔离 Node 消费端，子路径导入返回 `ERR_PACKAGE_PATH_NOT_EXPORTED`，复现脚本退出 0。工作区构建和 CLI 链接验证用的是本地新增导出与新二进制。见 [读取层导入](../../../packages/workspace/mai-sdd-dashboard/src/spec-reader.ts#L3)、[插件依赖](../../../packages/workspace/mai-sdd-dashboard/package.json#L82)、[原生版本与导出](../../../native/system/packages/entry/package.json#L3)及[独立发布工作流](../../../.github/workflows/node-addon-system-release.yml#L1)。

**修复与复验。** 按原生包独立发布约定，先发布或为交付准备同版本的 entry 与 Darwin arm64 二进制，再让插件依赖解析到包含该能力的版本。在仓库支持的 Node 上，从实际 tarball 做离线安装并确认工作区外加载、页脚出现和真实读取。把 `scoped-read` 加到该发行路径的功能探针。

### CR-03 · P1 · 新查询失败后仍可打开上一次查询的命中

**本次新增，真实浏览器已复现，阻断 AC-07。** 输入从 `alpha` 改为 `beta-miss` 后，让新查询收到暂时性 Gateway 错误。界面显示失败状态，但 `alpha.md` 重新出现在当前结果中，仍可点击。失败分支复用上一个目录响应，而响应没有关联生成它的查询。渲染只看当前输入是否为空，导致同一工作区内旧查询结果被用作新查询的结果。现有回归覆盖旧请求迟到和新请求成功的组合。见 [请求失败保留逻辑](../../../packages/workspace/mai-sdd-dashboard/src/client/view.tsx#L123)及[搜索渲染](../../../packages/workspace/mai-sdd-dashboard/src/client/view.tsx#L242)。

**修复与复验。** 记录每份结果对应的规范化查询。失败后只允许展示本次查询自身的旧结果，并明确其版本。新查询失败时可保留可用目录，命中列表应清空。用真实 Gateway 错误或传输层注入复现 A 成功、B 失败和 B 重试成功，分别检查结果与点击目标。

### CR-04 · P1 · 窄栏中删除当前文件后没有返回文档列表

**本次新增，真实浏览器已复现，需修复 AC-06。** 在 450 px 的窗口中打开 `alpha.md`，外部删除文件，再用空查询刷新。已删除的标题消失，Feature 导航仍隐藏。目录刷新把所选文档置空，却保留阅读模式，窄栏继续隐藏导航。现有回归仅在搜索场景验证删除后无匹配。见[选择恢复](../../../packages/workspace/mai-sdd-dashboard/src/client/view.tsx#L81)、[目录更新](../../../packages/workspace/mai-sdd-dashboard/src/client/view.tsx#L137)及[窄栏样式](../../../packages/workspace/mai-sdd-dashboard/src/client/view.module.css#L25)。

**修复与复验。** 所选文档失效时退出阅读模式，保留仍存在的 Feature。Feature 同时消失时返回项目 Feature 列表。补测空查询窄栏删除文档、删除 Feature，以及焦点返回。

### CR-05 · P2 · 简报中的下划线式一级标题会被跳过

**本次新增，实际目录扫描已复现，非独立合并阻断。** 当简报以等号下划线标记一级标题 `First heading`，其后再写 `# Later heading`，工作台显示后者；搜索 `First heading` 仅出现简报正文命中，缺少 Feature 名称命中。标题抽取器只找行首的井号标题。用实际 `scanCatalog` 和原生 Reader 扫描临时项目，探针退出 0 并得到上述结果。见[标题抽取](../../../packages/workspace/mai-sdd-dashboard/src/catalog.ts#L16)和[名称命中生成](../../../packages/workspace/mai-sdd-dashboard/src/catalog.ts#L121)。

**修复与复验。** 使用项目已有的 Markdown 解析能力找首个合法一级标题。覆盖等号下划线标题、代码围栏内的伪标题和编号前缀移除，并验证 Feature 名称搜索。

## 验收覆盖与验证记录

| 验收范围 | 本轮评审证据与缺口 |
|---|---|
| AC-01、AC-05 | 真实 profile 复跑覆盖空白会话入口、重复聚焦、关闭、无项目与目录空态、续扫和上限。发布包加载与卸载后已有页签仍待验证。 |
| AC-02、AC-03、AC-04 | 回归覆盖标题和目录名回退、同名文档、三类搜索命中、Markdown 格式、链接和图片限制。CR-05 增补标题语法缺口。 |
| AC-06、AC-07 | 正常改写、重试、跨工作区及迟到查询回归通过。CR-03 和 CR-04 覆盖此前用例未断言的两个反例。单独延迟目录与正文仍待验证。 |
| AC-08 | 跨工作区读取拒绝、不可读文件、链接排除及项目文件树一致性回归通过。CR-01 暴露根身份缺口；受限 Peer 撤权及取消后的资源释放仍待验证。 |
| AC-09 | 浅深主题、窄栏键盘返回和焦点回归通过。长标题及长路径组合与 CR-04 的刷新后焦点仍待验证。 |

- 在仓库根目录运行 `node_modules/.bin/vitest run --config vitest.web.config.ts apps/web/tests/mai-sdd-dashboard.e2e.ts`，将 `DSH_MAI_TEST_CHROME` 指向本机 Chrome，退出 0，1 项通过。该次运行使用 macOS arm64、Node 24.14.0。
- CR-01 和 CR-05 通过 `node --import tsx/esm --input-type=module -` 调用工作区实现，使用临时本地目录和本次构建的原生扩展。CR-02 用 `git show` 提取历史 manifest，再以 `node --input-type=module` 在临时消费端验证包子路径解析。
- CR-03 和 CR-04 使用临时配置运行 `node_modules/.bin/vitest run --config /private/tmp/mai-review-web-wst1r8_r/vitest.config.ts`，退出 0，1 项通过。该探针断言两个问题现象存在。CR-03 在浏览器传输层注入失败，CR-04 使用真实 Host 和文件删除。仓库内测试未改动。
- `git diff --check` 通过。前一阶段的构建 9 项、聚合类型检查 2 项与宿主 Markdown 回归 145 项记于[测试计划](../test/TEST_PLAN.md#实施后执行结果)。本轮未重复运行这些组。

## 首轮复审条件

优先修复 CR-01 并复验目录身份和资源释放，再修复 CR-03、CR-04。发布前完成 CR-02 的安装包验证，并在仓库支持的 Node 版本上复跑。动态撤权复验应使用实际允许访问插件的受限 Peer，核对撤权后目录、正文和在途结果一并失效。
