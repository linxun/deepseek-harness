---
description: "适用于 macOS arm64 本地 Host 的 Harness Web 可选只读 MAI 规格浏览器。"
kind: "package-bundle"
---

# MAI SDD Dashboard

[English](README.md) | 中文

## 概述

此可选插件为 DeepSeek Harness Web 提供只读的 my-ai-infra 规格浏览器。首版支持 macOS arm64 本地 Host。选择工作区后，从左侧导航页脚打开 **MAI SDD Dashboard**。右侧栏展示 Feature 目录、Markdown 文档及 Feature 名称、文件名和正文的搜索结果。使用刷新读取其他应用做出的更改。

## 目录

- [启用插件](#enable-the-plugin)
- [读取权限](#read-access)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)

<a id="enable-the-plugin"></a>

## 启用插件

在已构建 Harness 产物和新版 macOS arm64 本地系统扩展的工作副本中，将此软件包加入 Web profile，再启动 Harness。

```sh
dsh plugin --profile web add ./packages/workspace/mai-sdd-dashboard
dsh web
```

运行 `dsh plugin --profile web remove @deepseek-ai/dsh-mai-sdd-dashboard` 并重启可移除页脚入口。插件通过导出的 `cordis.patch.yml` 提供一条 Loader 配置。

<a id="read-access"></a>

## 读取权限

两项 RPC 都要求访问对应的 Workspace 和 Session。Host 校验成员关系及规范化工作区身份。每次请求保留工作区和 `mai-specs/` 的目录描述符。目录枚举和普通文件读取相对于保留的规格目录进行，并拒绝各层级的符号链接。Host 返回结果前复核目录身份和访问权限，并在请求结束时释放两个描述符。没有 `mai-specs/` 时显示空态。不支持的 Host 会提示受限读取不可用。

文档按配置的字节上限以 UTF-8 读取，由 Harness Markdown 组件渲染。相对 Markdown 链接可打开列表中的规格。外部链接支持 HTTP 和 HTTPS，图片显示替代文字。插件配置控制目录与搜索预算。目录显示不全时可继续扫描到部署上限，搜索覆盖不完整时会给出状态。插件不会写入项目文件或将其内容发送给模型。


目录查询返回 `SpecCatalog`，其中列出 Feature、文档及搜索结果。客户端使用相对于规格根目录的 `SpecDocumentId` 请求单篇文档，返回的 `SpecContent` 包含正文。

<a id="model-experience"></a>

## 模型体验

### 浏览规格

#### 模型看到的内容

Web 客户端通过 Host 的 `ctx.maiSdd` 浏览和搜索，规格内容不会进入模型请求。

#### Token 影响

每次请求增加 0 个 token。

#### KV 缓存影响

浏览不会改变请求前缀或缓存复用。

<a id="known-limitations-and-deferred-work"></a>

## 已知限制与延期工作

- 受限读取需要本地构建的 macOS arm64 原生模块。其他平台无法读取规格。

### 开发备注

从源码测试时，请先重新构建原生模块，确保它提供 `scoped-read` 导出。
