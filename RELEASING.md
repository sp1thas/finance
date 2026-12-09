# Releasing

A release is one signed tag pushed by the owner. Everything else (tests, audit, images, signatures, provenance, SBOM, release notes) is done by `.github/workflows/release.yml`, and nothing is published unless every check before it passed.

## Before tagging

All of this lands on `main` through a normal pull request:

1. `package.json` and `package-lock.json` carry the new version (`npm version --no-git-tag-version 0.9.0-beta.1`).
2. `CHANGELOG.md` has a `## [<version>] - <date>` section with the release's changes and a fresh, empty `## [Unreleased]` above it. That section becomes the release notes word for word.
3. `docker-compose.yml` points at the new image tag.
4. CI, CodeQL, Docker and arm64 are green on `main`.

The workflow refuses a tag that does not equal `v` + the `package.json` version, or whose CHANGELOG section is missing or empty.

## Tagging (owner)

Tags must be **signed and annotated** with a key GitHub knows as a *signing key* (GPG, or SSH added under Settings → SSH and GPG keys → New SSH key → Key type: Signing key). The workflow asks the GitHub API (`git/ref/tags/<tag>`, then the tag object's `verification.verified`) and stops on a lightweight or unverified tag.

```bash
git switch main
git pull --ff-only
git log -1 --oneline                     # the release commit, CI green
git tag -s v0.9.0-beta.1 -m "Pennyloom 0.9.0-beta.1"
git tag -v v0.9.0-beta.1                 # check the signature locally
git push origin v0.9.0-beta.1
```

Then follow the run: `gh run watch --repo sp1thas/pennyloom $(gh run list --repo sp1thas/pennyloom --workflow release.yml --limit 1 --json databaseId --jq '.[0].databaseId')`.

What the run does, in order:

| job | what |
| --- | --- |
| verify | signed annotated tag verified by GitHub; tag equals `package.json` and `package-lock.json`; CHANGELOG section exists |
| test | `npm ci`, typecheck, `npm run test:coverage` (coverage gate), `npm run build`, `npm audit --audit-level=high` (fails on high or critical) |
| build | amd64 and arm64 images on native runners, each smoke-tested read-only (`scripts/docker-smoke.sh`) |
| publish | multi-arch image to `ghcr.io/sp1thas/pennyloom:<version>` (plus `X.Y` and `latest` for final versions only), signed with cosign keyless (Sigstore, GitHub OIDC), build provenance attestation pushed to the registry, signature verified |
| release | GitHub Release titled `Pennyloom <version>`, notes from the CHANGELOG section plus the image digest and verify commands, CycloneDX SBOM (`pennyloom-<version>.cdx.json`, production npm dependencies) attached; marked pre-release when the version has a `-` part |

## Verifying a release

```bash
cosign verify ghcr.io/sp1thas/pennyloom:0.9.0-beta.1 \
  --certificate-identity-regexp '^https://github.com/sp1thas/pennyloom/\.github/workflows/release\.yml@refs/tags/v' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com

gh attestation verify oci://ghcr.io/sp1thas/pennyloom:0.9.0-beta.1 --repo sp1thas/pennyloom

gh release view v0.9.0-beta.1 --repo sp1thas/pennyloom      # notes, pre-release flag, SBOM asset
gh release download v0.9.0-beta.1 --repo sp1thas/pennyloom --pattern '*.cdx.json'
```

`cosign verify` must print the verified claims and exit 0; the certificate identity proves the image was signed by this repository's release workflow on a tag, not by a person or another workflow.

## After the first push: GHCR visibility

A new container package on GHCR may start **private**, which makes `docker compose pull` fail for everyone else. After the first release:

```bash
gh api /users/sp1thas/packages/container/pennyloom --jq '{visibility, repository: .repository.full_name}'
```

If `visibility` is `private`, open `https://github.com/users/sp1thas/packages/container/pennyloom/settings` → Danger Zone → **Change visibility** → Public, and check that the package is linked to `sp1thas/pennyloom` (Manage Actions access lists the repository with Write). Then confirm an anonymous pull works:

```bash
docker logout ghcr.io
docker pull ghcr.io/sp1thas/pennyloom:0.9.0-beta.1
```

This is a one-time step; later releases reuse the package and its visibility.

## If the run fails

- **verify or test fails:** nothing was published. Fix on `main` through a pull request, then delete the tag (`git push origin :refs/tags/v0.9.0-beta.1` and `git tag -d v0.9.0-beta.1`) and tag the fixed commit again.
- **A runner hiccup** (network, registry timeout): re-run the failed jobs from the Actions page; every step is safe to repeat except `gh release create`, which fails if the release already exists.
- **Failure after `publish`:** the image is already public under that version. Do not move the tag; ship the fix as the next version (`0.9.0-beta.2`).
