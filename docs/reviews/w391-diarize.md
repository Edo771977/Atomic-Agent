# W39.1 local speaker diarization

Status: current
Owner: src/tools/audio/

Upstream [#2114](https://github.com/AtomicBot-ai/atomic-agent/pull/2114) contributes commits `7fdc743442454109d05f1abc303354c2ec0edf28` and `c1804b930d9e2a03959b4cfa535ecaf24e7f8891`. The CLI import conflict kept both the fork's commands and the new operator command.

## Release verification

The six official v1.13.8 CPU archives cover x64 and arm64 for Linux, macOS and Windows. Each downloaded archive matched its pinned size and SHA-256. A streaming inspection selected regular engine and library members and hashed their uncompressed bytes. An independent pass using Windows system tar streamed the selected executable from each archive and matched all six member digests. The two model pins were checked against the publishers' metadata. The review used synthetic PCM and simulated native processes. No personal recordings were accessed, models fetched or vendor binaries executed. [Asset audit](https://github.com/Edo771977/Atomic-Agent/issues/233#issuecomment-7310499304).

[Archive and model pins](../../src/tools/audio/diarize-release.ts) include download locations, sizes and checksums. [Installed members](../../src/tools/audio/diarize-members.ts) lists exact filenames, lengths and SHA-256 for all 30 files. The installer streams each selected file from the verified archive to memory, verifies the member digest and writes that file into a private staging directory. Install, remove and run serialize on the same local lock. The operator owns the managed installation directory.

[Command usage and limits](../../src/tools/audio/README.md#speaker-diarization-ato-2514) describe input admission, cancellation, private snapshot lifetime and offline behavior. The test suite uses an inert transport and checks archive and member verification, protected paths, regular-file reads, WAV validation, environment filtering, bounded output and cancellation.
