# Releasing

GitHub Releases and Packages are empty until someone cuts a tag. Do not invent a 1.0.

## npm packages

Current pins (also in `docs/product-facts.json` where listed). Verify each dist-tag on
npmjs.com before tagging a release; this list is a starting point, not a substitute:

- `@fluxy-chat/sdk` 0.8.0
- `@fluxy-chat/react` 0.1.13
- `@fluxy-chat/vue` 0.1.8
- `@fluxy-chat/svelte` 0.1.6
- `@fluxy-chat/react-native-sdk` 1.2.0
- `@fluxy-chat/ui` 0.1.12 (bump when `packages/ui` changes)
- `@fluxy-chat/ui-kit` 0.1.13
- `@fluxy-chat/auth` 0.1.2
- `@fluxy-chat/agent` 0.2.3 (skip this cut unless the package changed)
- `@fluxy-chat/cloudflare-agents` 0.1.1
- `@fluxy-chat/chat-adapter-fluxychat` 0.1.1
- `@fluxy-chat/create-fluxy-chat` 0.5.29
- `@fluxy-chat/protocol` and `@fluxy-chat/core`: check the `latest` dist-tag on npmjs.com
  before each release (core depends on protocol; publish protocol first).

Tag from the package version you actually published, then paste the changelog from `packages/*/CHANGELOG.md`.

```bash
cd packages/sdk && pnpm run build && pnpm test
npm login && npm publish --access public
```

Pre-1.0: breaking changes can land without a major bump. Prefer a changelog note. `/agents` is the public HTTP path; `/bots` stays for old clients.

## Python SDK (PyPI)

Workflow: `.github/workflows/publish-python.yml`. Release by pushing a tag `python-v<version>`
matching `packages/python/pyproject.toml`. Publishing uses PyPI Trusted Publishing (OIDC):
the one-time setup on pypi.org (pending publisher for project `fluxychat`, owner
`AlessandroFare`, repository `fluxychat`, workflow `publish-python.yml`, environment `pypi`)
is a manual account step; there is no API token secret. Preparing the workflow does not mean
the package is published: check pypi.org/project/fluxychat before announcing it.

## .NET SDK (NuGet)

Workflow: `.github/workflows/publish-dotnet.yml`. Release by pushing a tag `dotnet-v<version>`
matching `packages/dotnet-sdk/FluxyChat.Sdk.csproj`. Required repository secret:
`NUGET_API_KEY`. The publish job fails loudly without it. Preparing the workflow does not mean
the package is published: check nuget.org/packages/FluxyChat.Sdk before announcing it.

## Kotlin Multiplatform SDK (Maven Central)

Workflow: `.github/workflows/publish-sdk-kmp.yml`. Release by pushing a tag `sdk-v<version>`.
Required secrets: `OSSRH_USER` / `OSSRH_PASS` (Sonatype Central Portal) and `GPG_KEY` / `GPG_PASS`
(signing). The iOS XCFramework is attached to the GitHub release for the same tag.

## Other ecosystems (source-only today)

Swift (`packages/swift-sdk`, SwiftPM from git), Go (`packages/sdk-go`, module from git), and
Flutter (`packages/flutter-sdk`, pub.dev not yet published) install from the repository source.
Do not announce registry availability for them until the registry page exists. Unity
(`packages/unity-sdk`) has no UPM package yet; treat it as source reference only.
