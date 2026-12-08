# DOMPurify 3.5.0 dependency and source-archive review

The workspace dependency update moves DOMPurify from 3.4.18 to 3.5.0. The retained CAD source archive still contains the exact 3.4.18 standalone npm lock. The source producer therefore needs one additional reviewed transition: **3.4.18 → 3.5.0**. Its previous **3.4.17 → 3.4.18** transition remains available. No version range or direct 3.4.17 → 3.5.0 transition is accepted.

## Registry and original-grant evidence

The [machine-readable record](./dompurify-3.5.0.json) records the actual downloads from the official npm registry:

- [DOMPurify 3.4.18 tarball](https://registry.npmjs.org/dompurify/-/dompurify-3.4.18.tgz)
- [DOMPurify 3.5.0 tarball](https://registry.npmjs.org/dompurify/-/dompurify-3.5.0.tgz)

Both downloaded tarballs matched their recorded SHA-512 integrity values. The earlier integrity matches the retained standalone lock; the later integrity matches the reviewed workspace lock. The package manifest still declares `(MPL-2.0 OR Apache-2.0)`, has no mandatory or peer dependencies or engine requirement, and retains the optional `@types/trusted-types: ^2.0.7` dependency. The existing locked trusted-types version does not change.

The complete original [Apache grant](./dompurify-LICENSE) and [MPL grant](./dompurify-LICENSE-MPL) are retained without editing. Both files were compared byte for byte across the official tarballs:

| Original file | Bytes | SHA-256 in both versions |
| --- | ---: | --- |
| `LICENSE` | 11,358 | `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30` |
| `LICENSE-MPL` | 16,726 | `fab3dd6bdab226f1c08630b1dd917e11fcb4ec5e1e020e2c16f83a0a13863e85` |

## Bounded standalone-lock update

The producer requires the complete previous DOMPurify lock entry to match its approved version, registry URL, integrity, declared license and optional dependencies. It changes only the standalone root/core pins and the DOMPurify package entry. All other external package entries and all retained original legal text remain unchanged. The transformation is recorded as `reviewed-core-dependency` in the generated source manifest.

The regression tests retain the historical transition and check the new exact transition, unapproved versions/ranges, altered registry URLs, integrity, license, dependency metadata, and inconsistent root/core pins. They also compare both retained grant files with their recorded hashes and with the actual installed 3.5.0 files:

```sh
node --test packages/build-support/cad-source-producer.test.mjs
```

## Spreadsheet Worker notice

The generated Spreadsheet Worker notice changes only its DOMPurify heading from `dompurify@3.4.18` to `dompurify@3.5.0`. Reversing that single heading change reproduces the entire previously pinned notice SHA-256 and byte count. The JSON record binds both notices. The complete license text and the other four package entries are unchanged; the shared-asset verifier continues checking the exact reviewed notice bytes.

## Remaining source qualification

This review authorizes the precise dependency transformation. It does not replace the producer's committed-source, original-grant, pinned-toolchain, exclusive-output or two-build reproduction checks. It does not promote a source snapshot, change any existing immutable public-source proof, or establish equivalence with the actual Full runtime. Normal source publication, immutable read-back, cold build, and actual-runtime qualification remain separate required steps.
