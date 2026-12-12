# Feature 999 设计验证记录

> 2026-12-12 · `feat/mai-plugin` / `docs: specify MAI SDD Dashboard` · macOS arm64（Darwin 27.2.0）

[技术方案](TECH_DESIGN.md) · [评审与复评](../review/design_review.md)

## DR-01 空白工作区入口探针

**已执行，通过。** 在现有 Web 测试的 Loader、Gateway 与浏览器环境里装载临时 Cordis 插件。它在根作用域 `sidebar.footer.action` 注册按钮，使用 `sidebarRightTabs` 注册一个独立的右栏页签。按钮使用 `commandTarget(null)` 获得目标，并通过 `openTabFromTarget` 打开页签。工作区使用全新的 first-use 默认 Workspace，Web 采用仓库的 in-page 目录浏览覆盖。

- 测试命令为 `pnpm run test:web:built apps/web/tests/mai999-temporary-spike.e2e.ts`，临时用例执行 1 项、通过 1 项。它通过现有 [Web scaffold](../../../apps/web/tests/scaffold.ts) 装配探针，用 Chrome 断言首页可打开并看到临时页签正文、再次点击仍只有一个页签、关闭页签返回原首页。Session 数保持为 1，Session 中没有 `user/message`。
- 已执行场景使用 1320×850 的浏览器窗口。未选择工作区的提示、窄屏抽屉、真实插件权限及跨项目自动恢复仍归产品测试。探针使用本机 Node 24.14.0，运行时提示版本低于仓库声明的支持下限；正式验收使用仓库支持的 Node。
- 临时用例与插件未进入仓库。可复现入口验证所需的公开 API 与测试前置条件见 [代码设计 §4](CODE_DESIGN.md#4-client-世代与宿主入口)及[左侧栏页脚现有测试](../../../apps/web/tests/sidebar-drawer.e2e.ts)。

## DR-02 受限读取探针

**已执行，通过。** 使用 macOS arm64 本机 C 探针验证以 `O_NOFOLLOW_ANY` 打开完整路径，成功后从同一描述符做 `fstat` 和 `read`。`O_NONBLOCK` 与普通文件类型检查让探针拒绝 `.md` 命名的管道。

- 在临时目录准备项目内普通规格、项目外普通文件、文件链接和命名管道。普通规格读取内部内容，文件链接和管道被拒绝。
- 用 `fdopendir` 从受限打开的 Feature 目录描述符列出 `BRIEF.md`。
- 打开普通文件后，将其路径改成链接。新打开被拒绝，先前描述符仍读取原来的内容。
- 将已枚举的 Feature 目录替换成指向项目外的链接。重新打开该目录枚举和打开原相对位置上的规格均被拒绝。
- 命令为 `cc -Wall -Wextra -Werror /private/tmp/mai999-fs-spike.c -o /private/tmp/mai999-fs-spike`，随后用已准备的临时目录运行该可执行文件，以上 7 项检查全部通过。

探针验证了候选平台的打开与枚举原语。完整的 Native/Node 装配、Workspace 和目标身份的发布前检查、真实权限错误映射及取消清理仍需在产品实现中验证。Linux、Windows、SSH 和 Desktop profile 未执行。本次用临时文件模拟目录变化，未改动真实规格树。
