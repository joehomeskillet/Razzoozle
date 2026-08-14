# Git Object Inventory Analysis

## Summary

**Repository:** Razzoozle (Rust + Web monorepo)  
**Analysis Date:** 2026-08-14  
**Total Size:** 677 MiB (28 MiB loose + 648.78 MiB packed)  
**Object Count:** 96,158 total (5,052 loose + 91,106 packed)

## Key Findings

### Critical Issue: Bloated History
**Top 30 objects consume 659.09 MiB (97% of total repo size).**

The vast majority of repository size is occupied by:
1. **Rust build artifacts** (target/debug, target/release): Binary compiler outputs, .rlib, .rmeta files
2. **Incremental compilation caches**: dep-graph.bin, query-cache.bin files
3. **Generated binaries**: razzoozle_server, razzoozle_protocol, razzoozle_engine binaries

These files:
- **Should never be version-controlled** — they are build outputs, not source
- **Likely committed due to missing .gitignore** or accidental `git add .`
- **Massively bloat repository clones** for all developers (677 MiB → cloning impact)
- **Accumulate over time** as builds are re-run and committed

### Top 30 Largest Objects (sorted by size)

| Size | Type | Object Hash | Path |
|------|------|-------------|------|
| 62.9 MiB | blob | daeeae0b8d24324bd7b9a9fee33e400878e4d444 | rust/target/debug/deps/razzoozle_server-464080d7a7c60c61 |
| 56.3 MiB | blob | 265cfde6b19a0523b1bfd5f35a676e3e589640e1 | rust/target/debug/deps/razzoozle_server-464080d7a7c60c61 |
| 56.2 MiB | blob | 628e889824b087d028758f146a8cab37a529cc7c | rust/target/debug/deps/razzoozle_server-2b1b32f8e1b96c41 |
| 43.3 MiB | blob | f7506c529d9010a970b45a975bc09ab6a59456d4 | rust/target/debug/incremental/razzoozle_protocol-1as0o68pwlc80/s-hk3q57n357-1t3df5g-7fd4r2b6ro1854vtro225n2kh/dep-graph.bin |
| 41.1 MiB | blob | 9c822ef988fdb962262d64bb79e3b8a9a15c783e | rust/target/debug/deps/razzoozle_protocol-0635718a9712e9fc |
| 30.1 MiB | blob | 289e12f6f0365df0bb60829f15ceda327504ceec | rust/target/debug/incremental/razzoozle_protocol-1azonb6grwx47/s-hk3py74kxp-16iac6y-1umkgkqpz8a88k70peaxduu4a/dep-graph.bin |
| 30.0 MiB | blob | 042832a19deec8767733a8f8b085deedc8e89514 | rust/target/debug/incremental/razzoozle_protocol-217hn2ikc7034/s-hk3q4hr7qc-0toszom-8xdcvhwizvjttws2f7fp6rqw0/dep-graph.bin |
| 29.1 MiB | blob | 82c33cbf92bfde2e0484923d280827eb01a8d5d9 | rust/target/debug/deps/libtokio-7f8e31e1dc871926.rlib |
| 22.0 MiB | blob | f47ffb58de809e8a74b52e8f227291a89e9ac2d0 | rust/target/debug/deps/razzoozle_server-8172e47c4bac32f6 |
| 19.4 MiB | blob | 222784d3448cda8c371a95c45d5c748f66ef8542 | rust/target/debug/incremental/razzoozle_server-2h6bzq177ybn3/s-hk3qbdnaup-0kyq23h-6cyhctomchku9gpq8ffifhk63/dep-graph.bin |
| 18.9 MiB | blob | dbbf175d0dbe4e0212170804aea30b9156d0d906 | rust/target/debug/incremental/razzoozle_protocol-1as0o68pwlc80/s-hk3q57n357-1t3df5g-7fd4r2b6ro1854vtro225n2kh/query-cache.bin |
| 18.6 MiB | blob | dedeb5682e335fb7e615212001435d471b58b5d5 | rust/target/debug/incremental/razzoozle_protocol-1azonb6grwx47/s-hk3py74kxp-16iac6y-1umkgkqpz8a88k70peaxduu4a/query-cache.bin |
| 18.6 MiB | blob | 1959ecc172d4fd8b661cd4dda340fc5631d46a82 | rust/target/debug/incremental/razzoozle_protocol-217hn2ikc7034/s-hk3q4hr7qc-0toszom-8xdcvhwizvjttws2f7fp6rqw0/query-cache.bin |
| 15.7 MiB | blob | d80e1681c308ea2d15310091f56e642b9319c575 | rust/target/debug/deps/libregex_automata-aef6c5bc3c5a496b.rlib |
| 15.7 MiB | blob | 9c7b8d340aa15399f0b7cdaf6ab05f6165eaf33a | rust/target/debug/incremental/razzoozle_server-2h6bzq177ybn3/s-hk3q4n2gni-0c3swfm-6w73vu4x7nz5gaop1w9ohch7t/dep-graph.bin |
| 15.7 MiB | blob | 7d882ed74d2237d568c95d288d766e37e47441c3 | rust/target/debug/incremental/razzoozle_server-08jb3papu4haf/s-hk3pya1ezt-1ft2de2-5rzqfk6lh1wt49483llzbl6eg/dep-graph.bin |
| 14.2 MiB | blob | 8b620ee071f35a6e4716a0a752f8b34a0c65c0b7 | rust/target/release/deps/libzerocopy-6e85b4496b435680.rlib |
| 14.2 MiB | blob | 0df793fd947996b5088bcc8e129bd56baad57e42 | rust/target/release/deps/libzerocopy-6e85b4496b435680.rmeta |
| 13.4 MiB | blob | 50c03df9ea28d399dba117cf153e60aac9e5a0c2 | rust/target/debug/deps/libzerocopy-07b8d1c1d4ec31d9.rlib |
| 13.1 MiB | blob | 8a8ac44a673a15804d9e7425372f233cf02c326d | rust/target/debug/deps/libzerocopy-07b8d1c1d4ec31d9.rmeta |
| 12.7 MiB | blob | 1c97096ed6c983f93178b830e65a99cd545c17e2 | rust/target/debug/deps/razzoozle_engine-5485f104d08712a8 |
| 12.7 MiB | blob | 16e4b6ff7deb2c677a92762f5749ce6aeca971e0 | rust/target/debug/deps/razzoozle_engine-905aa9916edbfa2c |
| 11.7 MiB | blob | 564d27427ebdb2ab050d610abe051b2bf5165e81 | rust/target/debug/deps/libzerocopy-ca4247cf7c48115b.rmeta |
| 11.0 MiB | blob | 5501181fc7ba109ccf9e7580386a32d41a6f2aaa | rust/target/release/deps/libtokio-378dd04cf8692804.rlib |
| 10.9 MiB | blob | d656c61b6604a3a9798071b9728926bfa855a0e3 | rust/target/debug/deps/libsyn-d55d0768eb04b76a.rlib |
| 10.7 MiB | blob | b000993042f8e369161109d6fec7b6e6e3bedf2c | rust/target/release/deps/libsyn-a7d66f3aa483e30e.rlib |
| 10.6 MiB | blob | ee401ed62f6ef4b1306d4cc8b582cf7f4524e18a | rust/target/debug/deps/libtracing_subscriber-2c2772208beb30c5.rlib |
| 10.5 MiB | blob | 1430292340d14e16398d84d1c5efac53125ba851 | rust/target/debug/deps/libsyn-b960bba205f95969.rlib |
| 10.1 MiB | blob | 3ec1b378dbd8ce8628e8f0ebe866eb074b403fff | packages/web/src/experiences/flower-battle/__tests__/visual-output/fb-hud3/1920-1080-dpr-4.png |
| 9.8 MiB | blob | dc8d242de3ca8bc8d3eac75615035a8a733e5fea | rust/target/debug/deps/librazzoozle_protocol-688c1f3c33344750.rlib |

**Top 30 Total: 659.09 MiB (97% of repo size)**

## Cleanup Recommendation (see `history-cleanup-decision.md`)

These build artifacts should **not** be in version control. If removed via history rewrite (BFG/filter-repo):
- **Potential savings:** 659 MiB (97% of current size)  
- **New size:** ~18 MiB (current loose objects: 28 MiB with overhead)
- **Impact:** All clones become 37× smaller  
- **Risks:** Requires coordinated force-push to all mirrors (see GOV-002)

---

*Generated for governance task #775 (GOV-001 Git Object Inventory)*
