---
description: "Optional read-only MAI specification browser for Harness Web on a local macOS arm64 Host."
kind: "package-bundle"
---

# MAI SDD Dashboard

English | [中文](README.zh.md)

## Summary

This optional plugin adds a read-only browser for my-ai-infra specifications to DeepSeek Harness Web. The initial release supports a local macOS arm64 Host. Choose a workspace and open **MAI SDD Dashboard** from the left navigation footer. The right sidebar shows Feature folders, Markdown documents and matches across Feature names, file names and file contents. Refresh the dashboard to pick up changes made by another application.

## Table of Contents

- [Enable the plugin](#enable-the-plugin)
- [Read access](#read-access)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

## Enable the plugin

From a checkout with built Harness artifacts and a freshly built macOS arm64 system addon, add this package to the Web profile and launch Harness.

```sh
dsh plugin --profile web add ./packages/workspace/mai-sdd-dashboard
dsh web
```

Run `dsh plugin --profile web remove @deepseek-ai/dsh-mai-sdd-dashboard` and restart to remove the footer action. This package contributes one Loader row in its exported `cordis.patch.yml`.

## Read access

Both RPC methods require access to the supplied Workspace and Session. The Host checks their membership and canonical workspace identity. Each request retains descriptors for the workspace and `mai-specs/`. Listings and regular-file reads resolve from the retained specification directory and refuse symlinks in every component. The Host rechecks directory identity and access before returning results and releases both descriptors when the request finishes. A workspace with no `mai-specs/` shows an empty state. Unsupported Hosts report that the scoped reader is unavailable.

A document is read as bounded UTF-8 and rendered using Harness Markdown components. Local Markdown links can open listed specifications. Only HTTP and HTTPS external links are active, and document images remain alternate text. Directory and search budgets are configured on the plugin row. A truncated directory listing offers to scan more entries up to the deployment cap, and incomplete search output shows its coverage status. The plugin does not write repository files or send their contents to a model.


A catalog request returns a `SpecCatalog` with Features, documents and search results. The client supplies a `SpecDocumentId` relative to the specification root to read one document. The returned `SpecContent` includes the document text.

## Model Experience

### Browsing specifications

#### What the model sees

The Web client uses `ctx.maiSdd` on the Host for browsing and search. Specification content stays out of model requests.

#### Token effect

Browsing adds zero tokens per request.

#### KV Cache effect

Browsing leaves the request prefix and cache reuse unchanged.

## Known Limitations and Deferred Work

- Scoped reads require the locally built macOS arm64 native module. Other platforms cannot read specifications.

### Dev Note

Rebuild the native module before testing from source so that it exposes `scoped-read`.
