# Vendored TENON Generator Host SDK

These packages are copied from
<https://github.com/mode777/tenon-generator-host> at commit
`ed2d057bb971158c808333f3a6e725bed38f911f`:

- `@tenon/protocol` — protocol types and validators.
- `@tenon/output-validator` — GLB output validation.
- `@tenon/sdk` — typed iframe client and session helpers.

They are built artifacts (`dist/`) plus their package manifests. Keep them byte-compatible
with the pinned commit unless the host is deliberately updated. Do not edit them locally.

The live reference host is
`https://mode777.github.io/tenon-generator-host/v1/embed.html`. It uses the non-production
GitHub Pages demo profile; a production deployment needs a dedicated origin with response
headers and an embedder allowlist. The host is CDN-import-map driven: the generator supplies
its `generator.imports` map and the host serves no local three runtime.
