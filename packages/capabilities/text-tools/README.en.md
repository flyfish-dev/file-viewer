# @file-viewer/capability-text-tools

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/capabilities/text-tools/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/capabilities/text-tools/README.zh-CN.md)

Import this package to compare `.patch` files side by side and inspect commits, trees and files in Git `.bundle` and `.bdl` archives. The inflater loads only when you open a Git bundle.

Preview reads up to 2,500 objects and limits the combined size of decoded objects and reconstructed deltas to 256 MiB. SHA-1 and SHA-256 repositories are supported. Incremental bundles can only show content whose base objects are available locally in the bundle.
