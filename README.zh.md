# DeepSeek Harness with MAI SDD Dashboard

[English](README.md) | 中文

DeepSeek Harness（`dsh`）是由 [DeepSeek AI](https://deepseek.com) 开发的开源 agent harness（智能体框架）。

它构建于**一切皆插件**的架构之上，由 [Cordis](https://github.com/cordiverse/cordis) 驱动，其设计参见论文 [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512)。

文档：[https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

## 开发者预览

DeepSeek Harness 处于 _开发者预览_ 阶段，正在快速迭代。**未来将出现破坏兼容性的变更。**

运行本项目前，请阅读[安全说明](SAFETY.zh.md)。

<a id="run"></a>

## 运行

<a id="mai-sdd-dashboard"></a>

<a id="run-from-source"></a>

### 使用 MAI SDD Dashboard

本分支的 [MAI SDD Dashboard](packages/workspace/mai-sdd-dashboard/README.zh.md) 是 DeepSeek Harness Web 的只读规格工作台。它扫描当前工作区的 `mai-specs/`，按 Feature 组织 Markdown 文档，支持按 Feature 标题、文件名和正文搜索。浏览和搜索无需 API Key，也无需发送聊天消息。

**准备环境。** 在 Apple 芯片 Mac 上使用本地 Host、Xcode 命令行工具和原生 arm64 Node.js。请使用 Node.js 26.15.0 和根目录 `package.json` 中指定的 pnpm 版本。请从包含 `packages/workspace/mai-sdd-dashboard/` 的本分支仓库根目录执行。构建会生成插件和配套的 macOS 原生读取扩展。

```sh
node -p "process.version + ' ' + process.platform + ' ' + process.arch"
pnpm --version
xcode-select -p
pnpm install --frozen-lockfile
pnpm run build:artifacts
pnpm run build:check
```

**配置并启动。** 确认第一条命令输出包含 `darwin arm64`。首次使用时把本地插件链接到 Web profile。配置检查应输出 `- id: mai-sdd-dashboard`。启动后打开终端打印的完整本机链接。

```sh
pnpm dsh plugin --profile web add ./packages/workspace/mai-sdd-dashboard
pnpm dsh web --dump-config | grep 'id: mai-sdd-dashboard'
pnpm dsh web --no-open
```

以后在同一仓库启动只需执行 `pnpm dsh web --no-open`。如果默认端口 3080 已被占用（`EADDRINUSE`），改用 `pnpm dsh web --port 3081 --no-open`，打开这次启动打印的链接。按 Ctrl+C 停止服务。修改插件源码后重新构建再启动。

**用本仓库验证。**

1. 首次进入时阅读预览提示并继续。点击「添加工作区」，选择本仓库根目录，即包含 `mai-specs/` 的上一级目录。
2. 从左侧导航页脚打开 **MAI SDD Dashboard**，在右侧栏找到 **999 MAI SDD Dashboard**。
3. 搜索 `PRD.md`，打开 `spec/PRD.md`，确认阅读区显示「PRD：MAI SDD Dashboard」。再搜索 `AC-08` 查看正文片段。清空搜索可返回目录，外部文件更新后点击「刷新规格」。

**自动验证。** 在装有 Google Chrome 的 Mac 上运行以下命令。两个用例分别验证 Gateway 受限读取和浏览器操作。

```sh
DSH_MAI_TEST_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/mai-sdd-dashboard.e2e.ts
```

**Feature 999 的 SDD 文档** 位于 `mai-specs/999-mai-sdd-dashboard/`。

- [需求简报](mai-specs/999-mai-sdd-dashboard/BRIEF.md) · [产品规格](mai-specs/999-mai-sdd-dashboard/spec/PRD.md) · [交互原型](mai-specs/999-mai-sdd-dashboard/spec/prototype/index.html)
- [技术方案](mai-specs/999-mai-sdd-dashboard/design/TECH_DESIGN.md) · [代码设计](mai-specs/999-mai-sdd-dashboard/design/CODE_DESIGN.md) · [验证记录](mai-specs/999-mai-sdd-dashboard/design/VALIDATION.md)
- [设计评审](mai-specs/999-mai-sdd-dashboard/review/design_review.md) · [测试计划与执行结果](mai-specs/999-mai-sdd-dashboard/test/TEST_PLAN.md) · [代码评审与复评](mai-specs/999-mai-sdd-dashboard/review/code_review.md)


## 引用

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## 许可证

[MIT](LICENSE)

第三方依赖及其许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
