# 素材索引 — 999

| 文件 | 类型 | 来源与原名 | 关键内容摘要 | 收集日期 | 派生自 |
|---|---|---|---|---|---|


## 关键发现

- 目标用户是使用 my-ai-infra 进行规格驱动开发的开发者，使用场景是在 DeepSeek Harness 内查找和阅读当前项目的规格文档。
- 自动扫描当前项目的 `mai-specs/`，识别其中的所有 Feature，提供 Feature 导航及其关联文档列表。
- 提供 Markdown 文档阅读与渲染。
- 在当前项目内全局搜索 Feature 名称、文档名称和文档正文。
- 首版采用只读模式，保持原有规格文档内容和目录结构。
- 最终以插件形式集成到当前 DeepSeek Harness 应用内。
- 上游 [my-ai-infra README](https://github.com/shanggqm/my-ai-infra#readme) 已记载独立的 `mai web` 工作台。本需求的目标场景是直接从 DeepSeek Harness 内访问当前项目的规格文档。

## 未来扩展方向

以下能力留待后续版本评估。首版按只读范围交付。

- Feature 开发进度可视化。
- 启动指定流程阶段。
- 展示验收结果。
- 检查 Specification 的完整性。
- 分析 Feature 之间的依赖关系。

## 开放问题

- 实际交付需覆盖哪些 DeepSeek Harness 客户端？工作台从应用的哪个入口打开？
- 首版需要兼容哪些 Feature 布局和关联文档范围？项目或规格文件变化后，何时刷新导航和搜索结果？
- 搜索匹配规则和结果展示需要满足哪些要求？
