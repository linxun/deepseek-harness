# DeepSeek Harness

English | [中文](README.zh.md)

DeepSeek Harness (`dsh`) is an open-source agent harness developed by [DeepSeek AI](https://deepseek.com).

It is built on an **everything-is-a-plugin** architecture and powered by [Cordis](https://github.com/cordiverse/cordis), whose design is described in [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512).

Documentation: [https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

## Developer preview

DeepSeek Harness is in _developer preview_ and iterating rapidly. **THERE WILL BE COMPATIBILITY-BREAKING CHANGES.**

Review the [safety notice](SAFETY.md) before running the project.

## Run

<a id="run-from-source"></a>

### MAI SDD Dashboard

This branch includes [MAI SDD Dashboard](packages/workspace/mai-sdd-dashboard/README.md), a read-only specification browser for DeepSeek Harness Web. It scans the current workspace’s `mai-specs/` directory, groups Markdown files by Feature and searches Feature titles, filenames and document text. Browsing and search work without an API key or a chat message.

**Prepare the environment.** Use a local Host on an Apple silicon Mac with Xcode Command Line Tools and native arm64 Node.js. Use Node.js 26.15.0 and the pnpm version pinned in the root `package.json`. Run them from the root of this branch’s checkout containing `packages/workspace/mai-sdd-dashboard/`. The build produces the plugin and its native macOS reader.

```sh
node -p "process.version + ' ' + process.platform + ' ' + process.arch"
pnpm --version
xcode-select -p
pnpm install --frozen-lockfile
pnpm run build:artifacts
pnpm run build:check
```

**Configure and start.** Check that the first command printed `darwin arm64`. Link the local plugin to the Web profile once. The configuration check should print `- id: mai-sdd-dashboard`. Open the full local URL printed by the server.

```sh
pnpm dsh plugin --profile web add ./packages/workspace/mai-sdd-dashboard
pnpm dsh web --dump-config | grep 'id: mai-sdd-dashboard'
pnpm dsh web --no-open
```

For later starts in the same checkout, run `pnpm dsh web --no-open`. If the default port 3080 is in use (`EADDRINUSE`), run `pnpm dsh web --port 3081 --no-open` and open the URL from that launch. Stop the server with Ctrl+C. Rebuild after editing the plugin and restart the server.

**Verify with this repository.**

1. On first launch, read the preview notice and continue. Click **Add workspace** and select this repository’s root, the directory containing `mai-specs/`.
2. Open **MAI SDD Dashboard** from the left navigation footer. Find **999 MAI SDD Dashboard** in the right sidebar.
3. Search for `PRD.md`, open `spec/PRD.md` and check for the heading “PRD：MAI SDD Dashboard”. Search for `AC-08` to see text excerpts. Clear the search to return to the catalog. Click **Refresh specifications** after external edits.

**Run the automated checks.** On a Mac with Google Chrome installed, run the following command. The two cases cover scoped reads through the Gateway and browser interactions.

```sh
DSH_MAI_TEST_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/mai-sdd-dashboard.e2e.ts
```

**Feature 999 SDD documents** live in `mai-specs/999-mai-sdd-dashboard/`.

- [Brief](mai-specs/999-mai-sdd-dashboard/BRIEF.md) · [PRD](mai-specs/999-mai-sdd-dashboard/spec/PRD.md) · [Prototype](mai-specs/999-mai-sdd-dashboard/spec/prototype/index.html)
- [Technical design](mai-specs/999-mai-sdd-dashboard/design/TECH_DESIGN.md) · [Code design](mai-specs/999-mai-sdd-dashboard/design/CODE_DESIGN.md) · [Validation](mai-specs/999-mai-sdd-dashboard/design/VALIDATION.md)
- [Design review](mai-specs/999-mai-sdd-dashboard/review/design_review.md) · [Test plan and results](mai-specs/999-mai-sdd-dashboard/test/TEST_PLAN.md) · [Code review and follow-up](mai-specs/999-mai-sdd-dashboard/review/code_review.md)


## Citation

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## License

[MIT](LICENSE)

Third-party dependencies and their licenses are disclosed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
