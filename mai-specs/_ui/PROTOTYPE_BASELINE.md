# DeepSeek Harness 静态原型基线

本目录的 CSS 供 PRD 静态原型使用。产品实现使用宿主组件及语义变量。

- 入口放在每个 PRD 同目录的 `prototype/index.html`。按默认 Feature 布局引用 `<link rel="stylesheet" href="../../../_ui/base.css">`。本地打开即可走查。
- 主题参考 [Web 样式](../../docs/web-styling.md)、[主题字体与圆角](../../packages/client/ui-theme/src/styles/base.css)及[浅色与深色色板](../../packages/client/ui-theme/src/styles/design-platform.css)。沿用系统字体、13px 操作和路径文字、8px 控件圆角、12px 行圆角与细分隔线。
- 宿主外壳取样 [右侧栏页签](../../packages/client/ui-sidebar-right/src/client/shell/SidebarRight.tsx)，代表页面取样[文件页](../../packages/client/ui-sidebar-files/README.zh.md)及[树行样式](../../packages/client/ui-sidebar-files/src/client/FileTree.module.css)，正文取样 [Markdown 阅读区](../../packages/client/ui-sidebar-documentpreview/src/client/markdown/MarkdownBody.module.css)。路径和空态沿用「工作区」「文档」「重试」等宿主术语。
- 页签、导航与正文从上到下分层，同行共享文本对齐线。用细分隔线区分相邻区域。标题与操作按钮按含义保留，异常说明和路径支持折行。窄空间提供返回导航的操作。
- 模拟数据与状态工具放在业务区域外。保留系统主题，并通过 `data-theme="light"` 或 `data-theme="dark"` 切换评审。静态交互与宿主集成分别验证。

```html
<section class="host-shell" aria-labelledby="view-title">
  <header class="host-tabs"><span id="view-title" aria-current="page">页签名称</span></header>
  <main><!-- 页面导航与正文 --></main>
</section>
<aside class="prototype-controls" aria-label="原型控制">
  <span>静态原型 · 样例数据</span>
  <label>场景 <select><!-- 列出本次交互状态 --></select></label>
</aside>
```

首个参考实例见 [Feature 999](../999-mai-sdd-dashboard/spec/prototype/index.html)。
