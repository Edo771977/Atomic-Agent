# Run Atomic Agent on your own server

Status: current
Owner: scripts/, Dockerfile, compose.yaml

This template runs the existing authenticated `atag serve` on your own Linux Docker host. It keeps state in a dedicated volume and publishes the API on the host's loopback interface. Model/server and browser binaries are separate installations.

## Start

From a checkout, run `docker compose up -d --build`. The image runs as `node`, with state at `/data` and work at `/work`. A small image-only shim uses the existing serve-key helper to create or protect `/data/serve-api.key` and then execs the existing CLI with `--api-key-file`. Tini forwards shutdown signals and reaps children. No CLI/bootstrap policy is changed.

The owner credential is never supplied through Compose environment, dotenv, build arguments or command arguments. The argument contains only the protected file path. Do not set `ATOMIC_AGENT_API_KEY` for this image; the shim refuses it. Read the generated file privately using your operator access to the volume, and configure clients through their existing credential entry. Do not put its contents into commands or logs. Restarting with the same data volume reuses the key. Rotation follows the existing serve procedure: stop its users, remove that key file and restart.

`curl http://127.0.0.1:8787/health?llama=0` checks runtime liveness without contacting a model. API routes still require authentication. A successful health response does not prove that inference or channels are configured.

Named volumes `atomic-data` and `atomic-work` survive replacement/restart. Back them up privately before upgrades; state contains credentials, chats and memory. Do not copy an entire personal state directory into the build context or image. A custom bind mount must be writable by the image's node user (UID 1000); fix ownership deliberately on that dedicated directory rather than making it world-writable or running as root.

## Configure and connect

After authenticated connection, use the existing desktop/panel provider settings and validated config/credential writers. Provider credentials belong to their existing protected config, state dotenv or supported secret-store paths, not a Compose `env_file`. A host OS keychain is not automatically available in the container. `docker compose exec agent atag config list --describe model` inspects supported settings. Do not enable the same channel account in two runtimes.

The host binding stays `127.0.0.1:8787:8787`. Use an SSH tunnel (`ssh -L 8787:127.0.0.1:8787 you@server`) or an authenticated TLS proxy in front of loopback. A trusted LAN is not operator consent and is not a reason to publish the owner API on all host interfaces. The listener binds all interfaces inside the container for Docker forwarding; existing HTTP authentication, token scopes and folder egress rules still apply.

## Build and verification

The base is Node 25.7.0, matching the repository/CI pin, fixed to a verified multi-platform digest. Dependencies use the lockfile and the base image's bundled npm, with dependency lifecycle scripts disabled in both builder and production installs. TypeScript compilation and the repository's explicit starter-skill copy still run; native SQLite bindings are exercised by the real smoke. Runtime packages use a signed Debian archive snapshot with historical Valid-Until disabled only for that snapshot. Updating those pins requires a new build and smoke. Network registries are needed during build. This is not a claim of byte-for-byte reproducibility: no independent two-build comparison or every-architecture validation is implied.

The build context is denied by default, with explicit source/assets allowed and common state/credential names excluded. This does not make secrets committed into allowed source safe. The dedicated self-host smoke builds the actual image, exercises UID/tools/authentication, restart/persistence, signal handling, loopback publication and a network-disabled offline runtime with disposable resources. It uses no remote model or provider. See the W41.1 review record for the exact commands and observed limits.

## Limits

Docker is an operational boundary, not complete isolation against a process with the same user authority or access to the host Docker daemon. The runtime does not mount the Docker socket, host home or host PID namespace. Existing approval, read-scope, egress and tool-child controls remain required. This port does not resolve inherited-owner authorization (#235) or the remaining command-boundary limits (#266). It does not add a new owner endpoint, grant or consent mechanism.

Browser engines, model downloads, GPU passthrough, cloud providers and channels are not part of the offline smoke. `docker compose down` stops this project; do not remove its volumes when retaining state.

Behind a TLS-inspecting proxy, pass an already trusted public CA only as BuildKit secret `--secret id=npm_ca,src=/private/path/ca.pem`. TLS verification stays enabled. The optional CA is mounted for npm build steps and is not copied into runtime layers or environment.
