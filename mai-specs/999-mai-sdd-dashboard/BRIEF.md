# 999: MAI SDD Dashboard

| 项 | 值 |
|---|---|
| Phase | draft |
| Profile | standard |
| 优先级 | P1 |
| 负责人 | Rex |
| 目标日期 | 待填 |
| 涉及子系统 | DeepSeek Harness 插件集成、当前项目规格文档浏览与搜索 |

## 一句话描述

为使用 my-ai-infra 的开发者提供集成于 DeepSeek Harness 的只读 SDD 工作台，支持当前项目的 Feature 导航、Markdown 阅读和全局搜索。

## 背景

使用 [my-ai-infra](https://github.com/shanggqm/my-ai-infra) 进行规格驱动开发时，项目迭代会持续增加 Feature 和规格文档。开发者需要频繁查找、阅读和浏览这些文档，希望在 DeepSeek Harness 内集中访问当前项目的规格。

## 关键决策

待补充。

## 上下文索引

- [素材索引](context/_INDEX.md)

## 产品规格

- [PRD（待评审）](spec/PRD.md) 维护首版产品需求与验收标准。
- [静态交互原型](spec/prototype/index.html) 展示从左侧导航页脚进入工作台后的浏览、阅读和搜索。

## 技术方案

- [技术方案](design/TECH_DESIGN.md) 依据 PRD 的 AC-01 至 AC-09，记录插件装配、受限读取、搜索、状态与验证任务。
- [代码设计](design/CODE_DESIGN.md) · [HTML 审阅版](design/TECH_DESIGN.html) · [验证记录](design/VALIDATION.md)
- [复评报告](review/design_review.md) 记录正式首发组合与仍需验证的实现条件。

## 业务测试

- [测试计划与执行记录](test/TEST_PLAN.md) 覆盖 AC-01 至 AC-09，并记录原型、入口探针、原生读取探针及正式产品的待验范围。
