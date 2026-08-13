# Git Tag Mapping

This document maps all version tags in the Razzoozle repository and identifies which tags point to the same commits.

## Tag Pairs Analysis

| Pair | Tag 1 | SHA 1 | Tag 2 | SHA 2 | Same Commit | Notes |
|------|-------|-------|-------|-------|-------------|-------|
| 1 | 1.0.0 | `91cc35656dc24287cfbb79419143f0620d951ed` | v1.0.0 | `9090da63ba43b1a7eb82d7a235c7e8c88ab2b769` | No | Different commits; 1.0.0 and v1.0.0 represent distinct release tags |
| 2 | 1.0.1 | `cf4ef8674d1c5a2423331a51ef12a9f61879df4b` | 1.0.0 | `91cc35656dc24287cfbb79419143f0620d951ed` | No | Patch release; points to later commit than base 1.0.0 |
| 3 | 1.0.2 | `be8300f77ae217b314527a3bb35e7c92ebb4feaf` | 1.0.0 | `91cc35656dc24287cfbb79419143f0620d951ed` | No | Patch release; points to later commit than base 1.0.0 |
| 4 | 1.1.0 | `c40b16966da3b4feb68489f85affe1cb31244808` | v1.1.0 | `958bdfb5aaffaa9a6d573f8f18a7dd0c82b051a3` | No | Different commits; 1.1.0 and v1.1.0 represent distinct release tags |
| 5 | 1.2.0 | `d5f58d9657161e4714218fc782edb72b6c65a3c2` | v1.2.0 | `bdea31a0a64a18c53ebbab9f93441f0eb25a0ce1` | No | Different commits; 1.2.0 and v1.2.0 represent distinct release tags |
| 6 | 2.0.0 | `133e1cc21ce631ecbb584cb35c9c2afa9611b533` | v2.0.0 | `12eaace4e31c8ef6daefbfe2639f15eb94695b5a` | No | Different commits; 2.0.0 and v2.0.0 represent distinct release tags |
| 7 | 2.0.1 | `ab4e9e8db9d0e529c3cad7681b8b526933ed40b4` | 2.0.0 | `133e1cc21ce631ecbb584cb35c9c2afa9611b533` | No | Patch release; points to later commit than base 2.0.0 |
| 8 | 3.0.0 | `f07a8ed0b0f5e513e6d3838024d81c676a1a8bc1` | v3.0.0 | `7219bb5357d36ec6f2a0edd245c80ce811c68c78` | No | Different commits; 3.0.0 and v3.0.0 represent distinct release tags |

## Summary

- **Total tag pairs analyzed:** 8
- **Pairs pointing to identical commits:** 0
- **Pairs with different commits:** 8

All versioned release tags (with and without `v` prefix) point to distinct commits. The repository maintains separate tag identities for each release variant.

## Reference: All Version Tags

### Unprefixed Tags
- `0.1.0`: `8f73241f34f1e03935817c9942ca277d644b8b5b`
- `1.0.0`: `91cc35656dc24287cfbb79419143f0620d951ed`
- `1.0.1`: `cf4ef8674d1c5a2423331a51ef12a9f61879df4b`
- `1.0.2`: `be8300f77ae217b314527a3bb35e7c92ebb4feaf`
- `1.1.0`: `c40b16966da3b4feb68489f85affe1cb31244808`
- `1.2.0`: `d5f58d9657161e4714218fc782edb72b6c65a3c2`
- `2.0.0`: `133e1cc21ce631ecbb584cb35c9c2afa9611b533`
- `2.0.1`: `ab4e9e8db9d0e529c3cad7681b8b526933ed40b4`
- `2.0.2`: `ba73178155937f1f920ef772a817cc9d006e2df2`
- `3.0.0`: `f07a8ed0b0f5e513e6d3838024d81c676a1a8bc1`

### v-Prefixed Tags
- `v1.0.0`: `9090da63ba43b1a7eb82d7a235c7e8c88ab2b769`
- `v1.1.0`: `958bdfb5aaffaa9a6d573f8f18a7dd0c82b051a3`
- `v1.2.0`: `bdea31a0a64a18c53ebbab9f93441f0eb25a0ce1`
- `v2.0.0`: `12eaace4e31c8ef6daefbfe2639f15eb94695b5a`
- `v3.0.0`: `7219bb5357d36ec6f2a0edd245c80ce811c68c78`
