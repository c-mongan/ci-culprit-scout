# Benchmark Evidence Index

Evidence index for the canonical 89-case benchmark subset. Each benchmark case is linked back to the public runs, commits, or PRs that support its proven classification.

Generated from `evals/proven-benchmark.json` and `evals/proven-ground-truth.json`.

Benchmark cases indexed: **89**.

| Case | Repo | Class | Proof | Links |
|---|---|---|---|---|
| `deno-revert-nexttick` | `denoland/deno` | `CODE_BREAK` | `revert` | [failed run](https://github.com/denoland/deno/actions/runs/22676016914), [commit](https://github.com/denoland/deno/commit/91e84aeffcf4e3cd00ec90c93cdef1a4810da3c4), [original PR](https://github.com/denoland/deno/pull/32440), [revert PR](https://github.com/denoland/deno/pull/32462) |
| `deno-revert-nodetest-hooks` | `denoland/deno` | `CODE_BREAK` | `revert` | [failed run](https://github.com/denoland/deno/actions/runs/22435698421), [commit](https://github.com/denoland/deno/commit/9612761ee60df178b418ca756c181ff0757483dd), [original PR](https://github.com/denoland/deno/pull/32320), [revert PR](https://github.com/denoland/deno/pull/32340) |
| `deno-revert-shtnote` | `denoland/deno` | `CODE_BREAK` | `revert` | [failed run](https://github.com/denoland/deno/actions/runs/22016607411), [commit](https://github.com/denoland/deno/commit/f08c376cad1898753f400eba47be10b93632b1d7), [original PR](https://github.com/denoland/deno/pull/32102), [revert PR](https://github.com/denoland/deno/pull/32171) |
| `pydantic-revert-v1-comments` | `pydantic/pydantic` | `INFRA` | `revert` | [failed run](https://github.com/pydantic/pydantic/actions/runs/22435811777), [commit](https://github.com/pydantic/pydantic/commit/4f0ce4c7522824a78b867998bfe333e123fdf463), [revert PR](https://github.com/pydantic/pydantic/pull/12889) |
| `pydantic-revert-doc-ci-fix` | `pydantic/pydantic` | `CODE_BREAK` | `revert` | [failed run](https://github.com/pydantic/pydantic/actions/runs/20955972114), [commit](https://github.com/pydantic/pydantic/commit/2c0dcfc49d8b4d4f495f769a5491ebd79004a152) |
| `deno-retry-2de9e7fd` | `denoland/deno` | `INTERMITTENT` | `same_sha_retry` | [failed run](https://github.com/denoland/deno/actions/runs/23376740516) |
| `deno-retry-acc34cf3` | `denoland/deno` | `INTERMITTENT` | `same_sha_retry` | [failed run](https://github.com/denoland/deno/actions/runs/23376606691) |
| `deno-retry-81e6a1e4` | `denoland/deno` | `INTERMITTENT` | `same_sha_retry` | [failed run](https://github.com/denoland/deno/actions/runs/23376448044) |
| `deno-retry-5768e0c4` | `denoland/deno` | `INTERMITTENT` | `same_sha_retry` | [failed run](https://github.com/denoland/deno/actions/runs/23356430290) |
| `deno-retry-9d3ae5cd` | `denoland/deno` | `INTERMITTENT` | `same_sha_retry` | [failed run](https://github.com/denoland/deno/actions/runs/23351844660) |
| `deno-retry-1ebef1d7` | `denoland/deno` | `INTERMITTENT` | `same_sha_retry` | [failed run](https://github.com/denoland/deno/actions/runs/23349299210) |
| `deno-fix-flaky-threadcpu` | `denoland/deno` | `INTERMITTENT` | `fix_commit` | [fix run](https://github.com/denoland/deno/actions/runs/23377007156), [commit](https://github.com/denoland/deno/commit/8f17347a5d05ee27be9adef2349c56a88bd0f199) |
| `pydantic-fix-ci-release-chain` | `pydantic/pydantic` | `CODE_BREAK` | `fix_commit` | [failed run](https://github.com/pydantic/pydantic/actions/runs/22254487440), [commit](https://github.com/pydantic/pydantic/commit/9bd9d488808d801b051757c7dbb9d024e228d8e7) |
| `tokio-fix-ci-clippy` | `tokio-rs/tokio` | `CODE_BREAK` | `fix_commit` | [fix run](https://github.com/tokio-rs/tokio/actions/runs/22477351631), [commit](https://github.com/tokio-rs/tokio/commit/e35fd6d6b7d9a8ba37ee621835ef91372c2565cb), [fix PR](https://github.com/tokio-rs/tokio/pull/7935) |
| `nextjs-retry-1ee9d70e` | `vercel/next.js` | `INTERMITTENT` | `same_sha_retry` | [failed run](https://github.com/vercel/next.js/actions/runs/23361121915) |
| `nextjs-retry-432b3f96` | `vercel/next.js` | `INTERMITTENT` | `same_sha_retry` | [failed run](https://github.com/vercel/next.js/actions/runs/23360884572) |
| `nextjs-retry-450ed6f8` | `vercel/next.js` | `INTERMITTENT` | `same_sha_retry` | [failed run](https://github.com/vercel/next.js/actions/runs/23360809212) |
| `ruff-revert-noreturn-shortcut` | `astral-sh/ruff` | `CODE_BREAK` | `revert` | [failed run](https://github.com/astral-sh/ruff/actions/runs/23082931756), [commit](https://github.com/astral-sh/ruff/commit/85a8516e0b065e2bd1a859c9529877bd5b48953e), [original PR](https://github.com/astral-sh/ruff/pull/23378), [revert PR](https://github.com/astral-sh/ruff/pull/23955) |
| `pytorch-revert-inductor-defer` | `pytorch/pytorch` | `CODE_BREAK` | `revert` | [failed run](https://github.com/pytorch/pytorch/actions/runs/23374780519), [commit](https://github.com/pytorch/pytorch/commit/f0c3582ef2d1b1b7e5ce8a76c5b67e23b7757b37), [original PR](https://github.com/pytorch/pytorch/pull/177783) |
| `pytorch-revert-activation-checkpoint` | `pytorch/pytorch` | `CODE_BREAK` | `revert` | [failed run](https://github.com/pytorch/pytorch/actions/runs/23358608334), [commit](https://github.com/pytorch/pytorch/commit/eada6ed0daaadab0b166fe28b78318d3145ac876), [original PR](https://github.com/pytorch/pytorch/pull/177396) |
| `pytorch-revert-gpu-kernel-opaque` | `pytorch/pytorch` | `CODE_BREAK` | `revert` | [commit](https://github.com/pytorch/pytorch/commit/25908a74dff8da86557f8f3128df2f451b27f597), [original PR](https://github.com/pytorch/pytorch/pull/177796) |
| `tailwindcss-revert-node-version` | `tailwindlabs/tailwindcss` | `CODE_BREAK` | `revert` | [commit](https://github.com/tailwindlabs/tailwindcss/commit/1f9ac73daf07112a8efe43e140861fffe4468a99) |
| `grafana-fix-flaky-encryption` | `grafana/grafana` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/grafana/grafana/commit/082463316858956118652f54cd116b3dbf755f1d) |
| `grafana-fix-flaky-scopes` | `grafana/grafana` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/grafana/grafana/commit/88e22c79e215b977e1ffbba1ad625019f054d62b) |
| `grafana-fix-flaky-alerting` | `grafana/grafana` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/grafana/grafana/commit/0af1aa71e472e254d2f550f52c4a856b321079f7) |
| `grafana-disable-flaky-gitsync` | `grafana/grafana` | `ENVIRONMENT` | `fix_commit` | [failed run](https://github.com/grafana/grafana/actions/runs/23363573636), [commit](https://github.com/grafana/grafana/commit/9693e6b2781cc445969be28268873adffefea6b3) |
| `tauri-revert-time-dep` | `tauri-apps/tauri` | `CODE_BREAK` | `revert` | [commit](https://github.com/tauri-apps/tauri/commit/86c8c870c8bfa7259952af94ad70548e3d85653b) |
| `ansible-revert-sensitive-info` | `ansible/ansible` | `CODE_BREAK` | `revert` | [failed run](https://dev.azure.com/ansible/fc938e26-c865-4d62-b731-a77bbe8bf5c4/_build/results?buildId=142342), [commit](https://github.com/ansible/ansible/commit/19e9f3dae23e77bb59d934871d6d1e76b75bb0a2), [original PR](https://github.com/ansible/ansible/pull/84699), [revert PR](https://github.com/ansible/ansible/pull/84959) |
| `svelte-revert-derived-eval` | `sveltejs/svelte` | `CODE_BREAK` | `revert` | [commit](https://github.com/sveltejs/svelte/commit/e3f06f9fc7ea0703bc89f94fd82ae4b7855e7a0a), [original PR](https://github.com/sveltejs/svelte/pull/17852), [revert PR](https://github.com/sveltejs/svelte/pull/17869) |
| `svelte-fix-ci-prettier` | `sveltejs/svelte` | `CODE_BREAK` | `fix_commit` | [commit](https://github.com/sveltejs/svelte/commit/fa4f1c45f435193c00380bd836aa068eafa203b8) |
| `bun-revert-terminate-process` | `oven-sh/bun` | `CODE_BREAK` | `revert` | [commit](https://github.com/oven-sh/bun/commit/b2e657ec5183a5377c82c1ce1214a236383e8550), [original PR](https://github.com/oven-sh/bun/pull/27829) |
| `bun-revert-bytecode-import` | `oven-sh/bun` | `CODE_BREAK` | `revert` | [commit](https://github.com/oven-sh/bun/commit/87deb0e98e1cebb09a7531cd38d237aadd86284a), [original PR](https://github.com/oven-sh/bun/pull/27175) |
| `bun-deflake-serve-body-leak` | `oven-sh/bun` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/oven-sh/bun/commit/9e93bfa1b69a2f9b8c05acb15e02c5506dd4cbc8) |
| `bun-deflake-css-test` | `oven-sh/bun` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/oven-sh/bun/commit/89c9124fa36c3e6f9726d94ea0e5e68854238310) |
| `typescript-revert-matchall` | `microsoft/TypeScript` | `CODE_BREAK` | `revert` | [commit](https://github.com/microsoft/TypeScript/commit/c84cb947786735fcce3bf86c3c33acea71afc14c), [revert PR](https://github.com/microsoft/TypeScript/pull/62885) |
| `workers-sdk-revert-workflows` | `cloudflare/workers-sdk` | `CODE_BREAK` | `revert` | [failed run](https://github.com/cloudflare/workers-sdk/actions/runs/23015495128), [commit](https://github.com/cloudflare/workers-sdk/commit/8d4ef788efb10376ec1f91d6c846e65bb478e5d8), [original PR](https://github.com/cloudflare/workers-sdk/pull/12814), [revert PR](https://github.com/cloudflare/workers-sdk/pull/12872) |
| `oxc-revert-codspeed` | `oxc-project/oxc` | `CODE_BREAK` | `revert` | [commit](https://github.com/oxc-project/oxc/commit/09a11acd7d2f409d65304b15025446b166b79c54) |
| `django-fix-yearend-boundary` | `django/django` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/django/django/commit/37284896f08e120505c8c01918b9d6bba03c2204) |
| `sentry-fix-flaky-homepage` | `getsentry/sentry` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/getsentry/sentry/commit/825b67307c5afbfc5a9a2e8bfb0c5628728ae021) |
| `supabase-revert-incident-banner` | `supabase/supabase` | `CODE_BREAK` | `revert` | [commit](https://github.com/supabase/supabase/commit/d47fd243), [original PR](https://github.com/supabase/supabase/pull/43783), [revert PR](https://github.com/supabase/supabase/pull/43933) |
| `swc-fix-ci-branch` | `swc-project/swc` | `CODE_BREAK` | `fix_commit` | [commit](https://github.com/swc-project/swc/commit/4eab592b56525906a6b4cc626a80ee5b4e3735b6) |
| `nextjs-revert-node-stream-ci` | `vercel/next.js` | `CODE_BREAK` | `revert` | [commit](https://github.com/vercel/next.js/commit/058d950b15be9f6631703c53fd4f782ca5f859a9), [original PR](https://github.com/vercel/next.js/pull/89861) |
| `nextjs-fix-flaky-url-hash` | `vercel/next.js` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/vercel/next.js/commit/4693685be18ace1818d9c1ade1dae77902013a6f) |
| `nextjs-deflake-stale-time` | `vercel/next.js` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/vercel/next.js/commit/a060fbf9f7ba603bb32ab9cf9da48bfa9d3739d2) |
| `pydantic-fix-flaky-date` | `pydantic/pydantic` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/pydantic/pydantic/commit/3e3016046cec17e1be740f7c88d7e1fca86e6d5c) |
| `grafana-skip-flaky-library` | `grafana/grafana` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/grafana/grafana/commit/fa116a1fb8feaa118a86a410e4a1a633431a0b07) |
| `grafana-fix-flaky-commandpalette` | `grafana/grafana` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/grafana/grafana/commit/f90f42df218154de7d5b7319f05649229ff17c44) |
| `ruff-revert-bitcode` | `astral-sh/ruff` | `CODE_BREAK` | `revert` | [commit](https://github.com/astral-sh/ruff/commit/90f8843e5f8a78e1302605e3309c54eb77389535), [original PR](https://github.com/astral-sh/ruff/pull/23544), [revert PR](https://github.com/astral-sh/ruff/pull/23935) |
| `pytorch-revert-cubin-batch` | `pytorch/pytorch` | `CODE_BREAK` | `revert` | [commit](https://github.com/pytorch/pytorch/commit/64d0e4bf002700cfc855bfd3c84d510f43d8a78d), [original PR](https://github.com/pytorch/pytorch/pull/177864) |
| `pytorch-revert-host-cache` | `pytorch/pytorch` | `CODE_BREAK` | `revert` | [commit](https://github.com/pytorch/pytorch/commit/44326ea0f9a826189bbc271df60a17898a1a8c4e), [original PR](https://github.com/pytorch/pytorch/pull/171270) |
| `tailwindcss-revert-retry-integration` | `tailwindlabs/tailwindcss` | `CODE_BREAK` | `revert` | [commit](https://github.com/tailwindlabs/tailwindcss/commit/ffcb96a52365bb81462c86cac6f006619b05a3f6) |
| `ruff-revert-noreturn-ty` | `astral-sh/ruff` | `CODE_BREAK` | `revert` | [commit](https://github.com/astral-sh/ruff/commit/3bfdb1208392) |
| `flutter-revert-linux-reuse-sibling` | `flutter/flutter` | `CODE_BREAK` | `revert` | [commit](https://github.com/flutter/flutter/commit/685f469903a9) |
| `grafana-revert-iam-user-proxy` | `grafana/grafana` | `CODE_BREAK` | `revert` | [commit](https://github.com/grafana/grafana/commit/cb1b348d1aa6) |
| `deno-disable-flaky-wpt` | `denoland/deno` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/denoland/deno/commit/87827364fefc) |
| `deno-deflake-run-watch` | `denoland/deno` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/denoland/deno/commit/7545be7ce297) |
| `prisma-remove-flaky-benchmarks` | `prisma/prisma` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/prisma/prisma/commit/d4fe13da0122) |
| `react-revert-vardecl-location` | `facebook/react` | `CODE_BREAK` | `revert` | [failed run](https://github.com/facebook/react/actions/runs/20145098898), [commit](https://github.com/facebook/react/commit/d3eb566291ee5507b3912fe3c0cd6886167fe398), [original PR](https://github.com/facebook/react/pull/35129), [revert PR](https://github.com/facebook/react/pull/35346) |
| `spring-boot-revert-kotlin-upgrade` | `spring-projects/spring-boot` | `CODE_BREAK` | `revert` | [commit](https://github.com/spring-projects/spring-boot/commit/85c8432baf0609394ba3246e719254470609e612) |
| `spring-boot-revert-es-client` | `spring-projects/spring-boot` | `CODE_BREAK` | `revert` | [commit](https://github.com/spring-projects/spring-boot/commit/5d54a0a145c1fa411598619e42c9f6dc47bd7d6b) |
| `typescript-revert-jsx-scanning` | `microsoft/TypeScript` | `CODE_BREAK` | `revert` | [commit](https://github.com/microsoft/TypeScript/commit/02672d281c26e561708127da1d8d1a6cae45fee2), [original PR](https://github.com/microsoft/TypeScript/pull/61928), [revert PR](https://github.com/microsoft/TypeScript/pull/62423) |
| `typescript-retry-code-scanning-1` | `microsoft/TypeScript` | `ENVIRONMENT` | `approval_gate` | [failed run](https://github.com/microsoft/TypeScript/actions/runs/23339535772) |
| `typescript-retry-code-scanning-2` | `microsoft/TypeScript` | `ENVIRONMENT` | `approval_gate` | [failed run](https://github.com/microsoft/TypeScript/actions/runs/23034597781) |
| `nextjs-revert-partial-fallback` | `vercel/next.js` | `CODE_BREAK` | `revert` | [commit](https://github.com/vercel/next.js/commit/e341790630d98cad731cc05c7e1f803e88097975), [original PR](https://github.com/vercel/next.js/pull/91163), [revert PR](https://github.com/vercel/next.js/pull/91172) |
| `nextjs-revert-review-feedback` | `vercel/next.js` | `CODE_BREAK` | `revert` | [commit](https://github.com/vercel/next.js/commit/c83f475c1c76c2a23dd5cadd4f92809c979d688a), [original PR](https://github.com/vercel/next.js/pull/90813), [revert PR](https://github.com/vercel/next.js/pull/91159) |
| `nextjs-revert-ppr-removal` | `vercel/next.js` | `CODE_BREAK` | `revert` | [commit](https://github.com/vercel/next.js/commit/c2bba0ea269b42c3f5e47655a9daf41a3d4773e2), [revert PR](https://github.com/vercel/next.js/pull/90948) |
| `nextjs-unflake-rendering-indicator` | `vercel/next.js` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/vercel/next.js/commit/9f181bd11af5f532c529a6f168fe40505f0a4d75), [fix PR](https://github.com/vercel/next.js/pull/91650) |
| `nextjs-unflake-deterministic-build` | `vercel/next.js` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/vercel/next.js/commit/1e40c7c98727f0c5a30a73721a71b192afd6335e), [fix PR](https://github.com/vercel/next.js/pull/91646) |
| `nextjs-unflake-infinite-streaming` | `vercel/next.js` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/vercel/next.js/commit/88e21cf818786d0f716011bc19e0d0a6306ba569), [fix PR](https://github.com/vercel/next.js/pull/91645) |
| `nextjs-unflake-router-events` | `vercel/next.js` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/vercel/next.js/commit/649d30263535f97cc35907dc25a0d133b37d0ca7), [fix PR](https://github.com/vercel/next.js/pull/91589) |
| `grafana-disable-flaky-metadata` | `grafana/grafana` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/grafana/grafana/commit/c3f55798a08b69ac0623bb5e6b055a65ba8556b8), [fix PR](https://github.com/grafana/grafana/pull/120851) |
| `grafana-remove-flaky-perf` | `grafana/grafana` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/grafana/grafana/commit/6ba35cbef276ffb303cb232bbe105c2b97dfb230), [fix PR](https://github.com/grafana/grafana/pull/120720) |
| `grafana-fix-flaky-test-120711` | `grafana/grafana` | `INTERMITTENT` | `fix_commit` | [failed run](https://github.com/grafana/grafana/actions/runs/23303701072), [commit](https://github.com/grafana/grafana/commit/f395ff97fccef7de49f874a976486361e12b3418), [fix PR](https://github.com/grafana/grafana/pull/120711) |
| `biome-retry-pr-check` | `biomejs/biome` | `ENVIRONMENT` | `approval_gate` | [failed run](https://github.com/biomejs/biome/actions/runs/23388114355) |
| `docker-compose-retry-ci-1` | `docker/compose` | `INTERMITTENT` | `same_sha_retry` | [failed run](https://github.com/docker/compose/actions/runs/22681887275) |
| `docker-compose-retry-ci-2` | `docker/compose` | `INTERMITTENT` | `same_sha_retry` | [failed run](https://github.com/docker/compose/actions/runs/23344527954) |
| `svelte-retry-ci-1` | `sveltejs/svelte` | `ENVIRONMENT` | `approval_gate` | [failed run](https://github.com/sveltejs/svelte/actions/runs/23364314629) |
| `svelte-retry-ci-2` | `sveltejs/svelte` | `ENVIRONMENT` | `approval_gate` | [failed run](https://github.com/sveltejs/svelte/actions/runs/23306469813) |
| `svelte-retry-ci-3` | `sveltejs/svelte` | `ENVIRONMENT` | `approval_gate` | [failed run](https://github.com/sveltejs/svelte/actions/runs/23303294501) |
| `prisma-retry-ci-1` | `prisma/prisma` | `ENVIRONMENT` | `approval_gate` | [failed run](https://github.com/prisma/prisma/actions/runs/23195954271) |
| `prisma-retry-ci-2` | `prisma/prisma` | `ENVIRONMENT` | `approval_gate` | [failed run](https://github.com/prisma/prisma/actions/runs/23147325108) |
| `vscode-retry-code-oss-1` | `microsoft/vscode` | `ENVIRONMENT` | `approval_gate` | [failed run](https://github.com/microsoft/vscode/actions/runs/23390349600) |
| `vscode-retry-code-oss-2` | `microsoft/vscode` | `INTERMITTENT` | `same_sha_retry` | [failed run](https://github.com/microsoft/vscode/actions/runs/23386792023) |
| `pytorch-revert-diagonal-lowering` | `pytorch/pytorch` | `CODE_BREAK` | `revert` | [commit](https://github.com/pytorch/pytorch/commit/a151f8e8ec3669c3da832b07c9ebf56654461290), [original PR](https://github.com/pytorch/pytorch/pull/176930) |
| `pytorch-revert-leaf-function` | `pytorch/pytorch` | `CODE_BREAK` | `revert` | [commit](https://github.com/pytorch/pytorch/commit/2a665abfe3adb481aec93d27781242dd2d85c4ff), [original PR](https://github.com/pytorch/pytorch/pull/176641) |
| `pytorch-revert-decomp-fn` | `pytorch/pytorch` | `CODE_BREAK` | `revert` | [commit](https://github.com/pytorch/pytorch/commit/10462d07e2d10375396479a8dcce24047e7e6ae6), [original PR](https://github.com/pytorch/pytorch/pull/176811) |
| `pytorch-revert-fsdp2` | `pytorch/pytorch` | `CODE_BREAK` | `revert` | [commit](https://github.com/pytorch/pytorch/commit/ea18bd3ea3ea0e81468e501ae4acc643a2426cba), [original PR](https://github.com/pytorch/pytorch/pull/177948) |
| `bun-deflake-stdio` | `oven-sh/bun` | `INTERMITTENT` | `fix_commit` | [commit](https://github.com/oven-sh/bun/commit/11bc2d986c3ebc93ce8d66f14c4e4e9c0f122a73), [fix PR](https://github.com/oven-sh/bun/pull/27868) |
| `nodejs-retry-ci` | `nodejs/node` | `ENVIRONMENT` | `approval_gate` | [failed run](https://github.com/nodejs/node/actions/runs/23386864739) |

Use the JSON companion file `evals/proven-benchmark-evidence.json` when you need the full evidence text, notes, and run IDs programmatically.
