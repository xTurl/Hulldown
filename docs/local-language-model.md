# Should the coach use a local language model?

[Documentation](README.md) · [Coaching rules](insights.md) · [Development guide](development.md)

**Decision — retain the deterministic summary.** A model could vary sentence structure. The measurable value for a player is being able to identify a pattern, check a relevant game and choose the next action. Rewriting a sentence adds no new evidence and may delay that decision. There is no measured improvement in reading time, factual recall or return rate to offset the additional resource cost.

## What would the player gain?

Consider this fictional example, written by hand.

> You lost the E 50 M before 2:00 in 4 of 8 battles. In the previous 30, it happened 3 times. Before your next shot, choose a way back into cover.

Replacing the last sentence with “You pushed the wrong flank” would leave every number intact while making an unsupported claim. Even a perfectly formed [JSON response](https://docs.ollama.com/capabilities/structured-outputs) cannot establish that the wording follows from the facts. A safe experiment can select a prewritten rendering of fixed facts. The application can already do that locally. A model would need to demonstrate a benefit beyond stylistic variety.

## Observed locally

The Linux packages for Ollama and its ROCm support were both at version 0.40.24-1.1. Only tag names and declared layer sizes were checked in model manifests. No model files were opened, weights verified, process started, requests sent to a local service or game profile inspected. There was no live inference, quality benchmark or game frame-time measurement on either OS.

| Manifest tag | Sum of declared layers | Public reference and license |
|---|---:|---|
| `gpt-oss:latest` | 13,793,440,755 bytes (12.85 GiB) | The [registry tag](https://ollama.com/library/gpt-oss:latest) pointed to 20.9B parameters, MXFP4. Tags can move, so this does not identify a local revision. The [20B model card](https://huggingface.co/openai/gpt-oss-20b) lists Apache 2.0. |
| `qwen3-vl:4b-instruct` | 3,337,226,565 bytes (3.11 GiB) | The [registry tag](https://ollama.com/library/qwen3-vl:4b-instruct) includes a 4.02B Q4_K_M language model and a vision projector. The [model card](https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct) lists Apache 2.0. Vision adds no benefit to this text-only task. |

Both [Ollama](https://github.com/ollama/ollama/blob/main/LICENSE) and [llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/LICENSE) use MIT licenses. Shipping a runtime or weights would require a separate inventory of components and notices, including [Apache 2.0 redistribution terms](https://www.apache.org/licenses/LICENSE-2.0#redistribution) for the applicable weights. This decision adds no binaries, model downloads, paid API, shared service, credits, telemetry or inference cost to the desktop release. Users running their own inference still pay for hardware and energy.

## RAM, VRAM and game performance

The listed sizes are storage metadata. Peak runtime use also depends on the backend, context, compute buffers, precision, parallel requests and offload strategy. [Ollama's local FAQ](https://docs.ollama.com/faq) documents CPU, GPU and split placement. CPU execution competes for system memory, bandwidth and processor time. GPU execution competes with the game for VRAM and graphics resources. Hybrid execution may encounter both constraints. These are engineering risks, with no measured FPS penalty here.

- [Wargaming's PC requirements](https://www.wargaming.net/support/en/products/wot/article/10249/) specify 8 GB minimum RAM and recommend 16 GB or more. [OpenAI's release notes](https://openai.com/index/introducing-gpt-oss/) describe gpt-oss-20b operating on a 16 GB device. Neither figure establishes available headroom while WoT is open.
- As a sizing example, Qwen's language weights alone declare 2.33 GiB locally. A simple 16-bit key/value cache for one 1,024-token sequence adds about 144 MiB from the [published text configuration](https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct/raw/main/config.json). Multiply 36 layers by 8 KV heads, 128 elements, 2 tensors, 2 bytes and 1,024 positions. At 4,096 tokens that becomes 576 MiB. This estimate excludes all other buffers and optional vision components. It would already occupy a substantial share of a 4 GiB GPU if fully offloaded. [Context length](https://docs.ollama.com/context-length) changes memory demand.
- [Windows](https://docs.ollama.com/windows) supports a native background app with GPU and driver requirements. [Linux](https://docs.ollama.com/linux) supports standalone and service deployment, including optional ROCm. A user-installed GPU package alone does not establish hardware support, configuration or spare capacity under Steam/Proton.

## Test double

Run `node --test scripts/summary-contract.test.mjs` to check a deliberately narrow experiment outside the application. An in-memory double receives only two booleans. It can select which of two trusted sentences appears first. Malformed output, extra claims or numbers, weak evidence, cancellation, failure and timeout retain the standard order. The experiment found no need for a model to make this choice. This checks message handling only. It measures neither language quality nor real process isolation or game performance.

## Conditions for a future experiment

1. Keep the standard report visible immediately. Run only on an explicit post-battle request with no automatic retries. Keep any experiment out of the scan, IPC, renderer and packaged build until separately reviewed.
2. Never assume a loopback URL is enough. [Ollama allows cloud inference through the local API](https://docs.ollama.com/cloud). Its [local-only setting](https://docs.ollama.com/faq) requires cloud features to be disabled on the server, for example through `OLLAMA_NO_CLOUD=1`, with a restart. Default model residency is five minutes. `keep_alive: 0` requests unload after generation. Neither a client-side environment setting nor an HTTP timeout proves that a running service stopped work or blocked outbound traffic.
3. Prefer an isolated, application-controlled, one-shot runner using an already installed, verified model and a trusted executable, with outbound network access denied independently. The [llama.cpp CLI](https://github.com/ggml-org/llama.cpp/blob/master/tools/cli/README.md) exposes offline, thread, schema, context and output limits. Start with one request, a small context and CPU budget, no tools, no downloads and no persistent service. Refuse execution when isolation cannot be confirmed. On cancellation, timeout or account switch, stop the worker and discard any late result.
4. Send only allowlisted facts or tokens. Keep replay strings, paths, identifiers, credentials, player names and raw reports out of the request. Keep evidence, counts, direction of change, uncertainty, targets and drill scoring in trusted code. Reject additional claims, substitutions, malformed data and mismatched facts. Use the existing summary on any failure.
5. Test independently with synthetic inputs on Windows and Linux. Compare factual recall and time to the correct next action against the standard wording. Record cold and warm latency, peak RAM and VRAM, cancellation cleanup and game frame-time percentiles with and without inference. Verify zero outbound requests. A test double can check the contract only.
