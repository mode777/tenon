# Vendored TENON Generator Host SDK

These packages are copied from
<https://github.com/mode777/tenon-generator-host> at commit
`35e23219dcc39174611eac3379f0d67f516c7bd7`:

- `@tenon/protocol` — protocol types and validators.
- `@tenon/output-validator` — GLB output validation.
- `@tenon/sdk` — typed iframe client and session helpers.

They are built artifacts (`dist/`) plus their package manifests. Keep them byte-compatible
with the pinned commit unless the host is deliberately updated. Do not edit them locally.

The live reference host is
`https://mode777.github.io/tenon-generator-host/v1/embed.html`. It uses the non-production
GitHub Pages demo profile; a production deployment needs a dedicated origin with response
headers and an embedder allowlist.
