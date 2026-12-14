# FilterBench: An Experimental Study of Filtered Approximate Nearest-Neighbor Search

*Undergraduate experimental study. This report describes a benchmark we built and the measurements it produced. It does not propose a new algorithm.*

> **Status of this draft:** the code, methodology and background below are complete. The tables in Section 9 are inserted automatically from the benchmark's CSV files when `python main.py full` is run (see `README.md`). Until then Section 9 is empty, and Sections 0 (Abstract) and 10.2 (Observations) contain instructions for the author to complete **after** looking at the real results. Nothing in this report is a measured result unless it appears in Section 9.

---

## 0. Abstract

Vector search systems often need to answer queries such as "find the 10 items most similar to this query *that also satisfy a metadata condition*". Graph-based approximate nearest-neighbor (ANN) indexes such as HNSW are fast for unfiltered queries, but adding a filter can hurt either accuracy or speed, depending on how the filter is applied. We built **FilterBench**, a reproducible Python benchmark that compares three strategies on a synthetic 128-dimensional dataset: (1) exact *pre-filtering*, (2) HNSW *post-filtering* with configurable over-fetching, and (3) *inline filtering* using hnswlib's filter callback. We vary the filter selectivity from 0.1% to 50% and compare randomly assigned metadata against metadata that is spatially correlated with the vectors. We measure Recall@10, mean, median and 95th-percentile query latency, throughput and index build time.

**[AUTHOR TO COMPLETE AFTER THE FULL RUN: replace this bracket with 2-3 sentences stating your main measured findings, taken only from Section 9, for example which method kept the highest recall at the strictest selectivity and what it cost in latency.]**

## 1. Introduction

Modern applications (semantic search, recommendation, retrieval for language models) store items as high-dimensional vectors and find similar items by nearest-neighbor search. Exact search compares the query with every vector, which becomes slow for large collections, so systems use *approximate* nearest-neighbor (ANN) indexes that trade a small loss of accuracy for large speed-ups.

In practice, queries rarely ask for neighbors among *all* vectors. They carry conditions on metadata, such as a category, a date range or an access permission. This *filtered* (or *hybrid*) search is a known difficulty for ANN indexes, because the index structure is built without knowledge of the filter. Surveys of the area describe a range of strategies and open problems [6]. This project does not try to solve the problem. It measures, in a controlled setting, how three simple and widely used strategies behave.

## 2. Research motivation

* Which strategy to use for filtered search depends on how strict the filter is; a practitioner needs concrete numbers, not only intuition.
* Whether the metadata is *related to the vector geometry* (for example, product category is related to what an embedding looks like) may change how well each strategy works.
* Building and running the benchmark ourselves is a way to learn ANN search, experimental design and careful performance measurement.

## 3. Research question

> **How do filter selectivity and attribute-vector correlation affect the recall and query latency of different filtered vector-search strategies?**

Sub-questions, one per experiment:

1. How does filter selectivity affect Recall@10? *(Experiment 1)*
2. How does filter selectivity affect query latency? *(Experiment 2)*
3. How do random and cluster-correlated metadata distributions change retrieval? *(Experiment 3)*
4. How does post-filter over-fetching trade recall against latency? *(Experiment 4)*

## 4. Background on ANN search and HNSW

*This section summarizes established work; it is not our contribution.*

**Nearest-neighbor search and recall.** Given a query vector, find the *k* vectors with the smallest distance (here, Euclidean/L2). Exact search is a linear scan. Approximate indexes return *most* of the true neighbors much faster. **Recall@k** is the fraction of the true k nearest neighbors that the approximate search returns.

**HNSW.** Hierarchical Navigable Small World graphs [1] organize vectors as a multi-layer proximity graph. A search starts at a top layer with few nodes, greedily moves toward the query, and descends layer by layer; at the bottom layer it explores a neighborhood whose size is controlled by the parameter `ef`, keeping the best candidates found. Key parameters are `M` (links per node), `efConstruction` (search width while building) and `efSearch` (search width while querying). Larger values generally raise recall and cost time or memory. HNSW is implemented in the open-source library hnswlib [2] and is evaluated against other methods in ANN-Benchmarks [5].

**Why filters are hard.** The graph is built over *all* vectors using only distances. The filter condition says nothing about which graph edges are useful, so the filtered subset may be poorly connected inside the graph, and the true neighbors that satisfy the filter may be far from the query. Research systems address this with filter-aware indexes, for example Filtered-DiskANN [3] and ACORN [4]; those are outside the scope of this project, and **we do not implement or evaluate them.**

## 5. The three strategies compared

| Strategy | What it does | Expected cost profile (to be checked, see 10.1) |
|---|---|---|
| **Pre-filtering** | Apply the filter first, then exact search over the vectors that pass. Exact: Recall@10 = 1 by construction. | Cost grows with the number of vectors that pass the filter. |
| **Post-filtering** | Ask the global HNSW index for `k × over-fetch` candidates, drop those that fail the filter, keep the first *k*. | Fast, but may return fewer than *k* results when the filter is strict. |
| **Inline filtering** | Pass hnswlib a callback `allowed(id) -> bool`; hnswlib only admits allowed vectors into its result list while traversing the graph. | Accuracy is better than post-filtering on strict filters, but the traversal may have to visit many nodes, and each callback is a Python function call. |

**Important clarification.** hnswlib's filter callback is a feature of its normal search routine on its normal global index. It is **not** a new filter-aware index structure, and this project does not claim otherwise.

## 6. Methodology

* **Same inputs for all methods.** Every method answers the same query vectors on the same dataset with the same filter masks.
* **Ground truth.** For each (distribution, selectivity) pair, exact filtered nearest neighbors are computed by brute force. The pre-filter method uses the same exact routine (so its recall is 1 by construction); the routine itself is checked in the unit tests against a separate naive implementation.
* **Recall@10 per query** = (true neighbors returned) / (true neighbors that exist). The denominator is `min(10, number of matching vectors)`, so a method is not penalized for neighbors that do not exist. Empty result sets score 0.
* **Latency.** Each query is timed individually with a monotonic nanosecond clock, one query at a time on one thread, after 20 discarded warm-up queries. We report mean, median and 95th percentile in milliseconds. Throughput (QPS) is `1000 / mean latency`, which is single-thread throughput.
* **Index build time** is measured separately from query time.
* **What the timing of each method includes.** *Pre-filter*: scanning the metadata mask, gathering the matching vectors, computing distances and selecting the top *k*. *Post-filter*: the HNSW search for `k × over-fetch` candidates plus the filtering step. *Inline filter*: the HNSW search including all callback calls.
* **hnswlib's `ef` constraint.** hnswlib requires `ef ≥` the number of requested results. Post-filtering therefore uses `ef = max(efSearch, k × over-fetch)`. This means larger over-fetch values also widen the graph search, and the two effects cannot be separated in Experiment 4. The value used is saved as `effective_ef`.
* **Error handling.** If hnswlib cannot return the requested number of results it raises an error. Our wrapper then searches (by binary search) for the *largest* number of results hnswlib can return and keeps all of them: with 10 requested and 7 available it returns 7. The benchmark therefore never crashes and never discards available results, and any shortfall shows up honestly in recall and in the `n_short_results` column.
* **Recall details.** Only the first *k* returned ids are considered and an id counts once, so a method cannot gain recall by returning extra or repeated ids. Ties in distance are broken arbitrarily; with continuous random data exact ties are negligible.

## 7. Dataset generation

All randomness derives from one fixed seed (42), split into independent streams for vectors, queries and labels.

* **Vectors.** A Gaussian mixture: 50 cluster centers drawn from N(0, 1²) in 128 dimensions; each vector picks a random cluster and adds N(0, 0.6²) noise. Default size 50,000; the size is configurable. (A 100,000-vector run is a possible extension but is not part of the experiments reported here unless Section 9 states otherwise.)
* **Queries.** New points from the same mixture (not members of the dataset). They are independent of any filter.
* **Metadata.** One binary label per vector (1 = passes the filter), generated for each selectivity in {0.1%, 1%, 5%, 10%, 25%, 50%} with **exactly** `round(s × N)` matching vectors (at least 1):
  * **Random labels.** Take the first `round(s × N)` vectors of a random permutation.
  * **Cluster-correlated labels.** Choose one cluster center as an *anchor*; the `round(s × N)` vectors nearest to the anchor get label 1, so the matching vectors form one compact region of vector space.
  * Both families are nested (the 0.1% set is contained in the 1% set, and so on).
* **Validating the correlation.** For a sample of up to 200 matching vectors we compute *label homophily*: the fraction of their 10 nearest neighbors (in the full dataset) that also match. For random labels this should be close to the selectivity; for correlated labels it should be much higher. Both values are reported in Section 9 and stored in `dataset_validation.csv`.
* **A selectivity caveat.** At 0.1%, a dataset of 50,000 vectors has 50 matching vectors, which is enough to evaluate Recall@10 but a very small target. In the small quick-test mode (5,000 vectors) 0.1% gives only 5 matching vectors, fewer than *k* = 10. Such cases are not altered: they are flagged (`insufficient_matches`) and handled by the recall definition above.

## 8. Experimental setup

* **Software:** Python 3, NumPy, Pandas, Matplotlib, hnswlib. Versions, hardware and all settings are recorded automatically in `results/raw/config_used.json` and shown in Section 9.
* **HNSW parameters:** `M = 16`, `efConstruction = 200`, `efSearch = 200`, L2 distance, single-threaded build for a deterministic graph.
* **Search:** *k* = 10, 200 query vectors (configurable), over-fetch factors {1, 2, 5, 10, 20, 50}; post-filtering in Experiments 1-3 uses a factor of 10.
* **Experiments:** one benchmark grid is run (2 label types × 6 selectivities × [pre-filter, inline filter, post-filter at 6 factors]); the four experiments are views of this grid, which guarantees identical indexes, queries and filters across all comparisons.
* **Reproducibility:** fixed seeds; recall values are identical across repeated runs (latency values vary with machine load); raw per-query measurements are saved.

## 9. Results

<!-- RESULTS:START -->

_Tables below were generated automatically from `results/raw/*.csv` (run on 2026-12-10T16:18:51+00:00 UTC, mode: **full**)._

### Run configuration

| setting | value |
|---|---|
| vectors / dimension | 50,000 / 128 |
| queries | 200 |
| k | 10 |
| HNSW M / efConstruction / efSearch | 16 / 200 / 200 |
| random seed | 42 |
| hnswlib / Python / NumPy | 0.8.0 / 3.13.15 / 2.5.5 |
| machine | Windows-11-10.0.26300-SP0 (Intel64 Family 6 Model 170 Stepping 4, GenuineIntel) |

### Index construction (reported separately from query time)

Building the HNSW index over 50,000 vectors took **8.61 s** (1 thread).

### Dataset validation (label homophily)

Fraction of a matching vector's 10 nearest neighbours that also match (see methodology).

| distribution | selectivity | n_match_observed | homophily_observed | homophily_if_labels_were_random |
|---|---|---|---|---|
| random | 0.1% | 50 | 0.000 | 0.0010 |
| random | 1% | 500 | 0.009 | 0.0100 |
| random | 5% | 2500 | 0.054 | 0.0500 |
| random | 10% | 5000 | 0.087 | 0.1000 |
| random | 25% | 12500 | 0.245 | 0.2500 |
| random | 50% | 25000 | 0.510 | 0.5000 |
| correlated | 0.1% | 50 | 0.406 | 0.0010 |
| correlated | 1% | 500 | 0.947 | 0.0100 |
| correlated | 5% | 2500 | 0.636 | 0.0500 |
| correlated | 10% | 5000 | 0.569 | 0.1000 |
| correlated | 25% | 12500 | 0.706 | 0.2500 |
| correlated | 50% | 25000 | 0.787 | 0.5000 |

### Experiments 1 and 2: selectivity (random labels)

| selectivity | n_match | method | recall_mean | latency_mean_ms | latency_median_ms | latency_p95_ms | qps |
|---|---|---|---|---|---|---|---|
| 0.1% | 50 | inline filter | 1.000 | 36.618 | 35.801 | 49.070 | 27.30872314897105 |
| 0.1% | 50 | post-filter (×10) | 0.011 | 0.228 | 0.204 | 0.351 | 4384.772561847217 |
| 0.1% | 50 | pre-filter | 1.000 | 0.017 | 0.017 | 0.017 | 59557.48786516185 |
| 1% | 500 | inline filter | 1.000 | 20.705 | 20.495 | 26.714 | 48.298557727788555 |
| 1% | 500 | post-filter (×10) | 0.106 | 0.216 | 0.185 | 0.368 | 4632.707377354863 |
| 1% | 500 | pre-filter | 1.000 | 0.043 | 0.033 | 0.086 | 23311.653495582443 |
| 5% | 2500 | inline filter | 1.000 | 5.322 | 5.101 | 8.101 | 187.8981738458331 |
| 5% | 2500 | post-filter (×10) | 0.507 | 0.217 | 0.182 | 0.357 | 4615.121908445212 |
| 5% | 2500 | pre-filter | 1.000 | 0.518 | 0.475 | 0.787 | 1930.6920179399904 |
| 10% | 5000 | inline filter | 1.000 | 2.147 | 1.944 | 3.433 | 465.72670598021034 |
| 10% | 5000 | post-filter (×10) | 0.882 | 0.232 | 0.195 | 0.390 | 4307.903063565263 |
| 10% | 5000 | pre-filter | 1.000 | 1.158 | 0.965 | 2.096 | 863.7256807238022 |
| 25% | 12500 | inline filter | 1.000 | 0.929 | 0.471 | 1.524 | 1076.4923143831213 |
| 25% | 12500 | post-filter (×10) | 0.999 | 0.284 | 0.256 | 0.478 | 3523.434361941271 |
| 25% | 12500 | pre-filter | 1.000 | 3.516 | 3.144 | 5.371 | 284.406826901473 |
| 50% | 25000 | inline filter | 1.000 | 0.312 | 0.291 | 0.466 | 3203.582887100934 |
| 50% | 25000 | post-filter (×10) | 1.000 | 0.212 | 0.189 | 0.354 | 4722.672843922746 |
| 50% | 25000 | pre-filter | 1.000 | 5.630 | 5.558 | 7.289 | 177.6105554663556 |

Latency in milliseconds per query; QPS = single-thread queries per second.

![Recall vs selectivity](../results/plots/exp1_recall_vs_selectivity.png)

![Latency vs selectivity](../results/plots/exp2_latency_vs_selectivity.png)

### Experiment 3: random vs cluster-correlated labels

| selectivity | distribution | method | recall_mean | latency_mean_ms |
|---|---|---|---|---|
| 0.1% | correlated | inline filter | 1.000 | 29.079 |
| 0.1% | random | inline filter | 1.000 | 36.618 |
| 0.1% | correlated | post-filter (×10) | 0.025 | 0.199 |
| 0.1% | random | post-filter (×10) | 0.011 | 0.228 |
| 1% | correlated | inline filter | 1.000 | 26.640 |
| 1% | random | inline filter | 1.000 | 20.705 |
| 1% | correlated | post-filter (×10) | 0.025 | 0.257 |
| 1% | random | post-filter (×10) | 0.106 | 0.216 |
| 5% | correlated | inline filter | 0.998 | 5.399 |
| 5% | random | inline filter | 1.000 | 5.322 |
| 5% | correlated | post-filter (×10) | 0.223 | 0.178 |
| 5% | random | post-filter (×10) | 0.507 | 0.217 |
| 10% | correlated | inline filter | 0.994 | 2.402 |
| 10% | random | inline filter | 1.000 | 2.147 |
| 10% | correlated | post-filter (×10) | 0.393 | 0.266 |
| 10% | random | post-filter (×10) | 0.882 | 0.232 |
| 25% | correlated | inline filter | 0.998 | 0.970 |
| 25% | random | inline filter | 1.000 | 0.929 |
| 25% | correlated | post-filter (×10) | 0.739 | 0.489 |
| 25% | random | post-filter (×10) | 0.999 | 0.284 |
| 50% | correlated | inline filter | 1.000 | 0.421 |
| 50% | random | inline filter | 1.000 | 0.312 |
| 50% | correlated | post-filter (×10) | 0.973 | 0.233 |
| 50% | random | post-filter (×10) | 1.000 | 0.212 |

![Random vs correlated](../results/plots/exp3_random_vs_correlated.png)

### Experiment 4: post-filter over-fetching

| distribution | selectivity | overfetch | effective_ef | recall_mean | latency_mean_ms | latency_p95_ms |
|---|---|---|---|---|---|---|
| correlated | 0.1% | 1 | 200.0 | 0.009 | 0.179 | 0.269 |
| correlated | 0.1% | 2 | 200.0 | 0.014 | 0.256 | 0.367 |
| correlated | 0.1% | 5 | 200.0 | 0.023 | 0.243 | 0.367 |
| correlated | 0.1% | 10 | 200.0 | 0.025 | 0.199 | 0.326 |
| correlated | 0.1% | 20 | 200.0 | 0.025 | 0.228 | 0.327 |
| correlated | 0.1% | 50 | 500.0 | 0.025 | 0.359 | 0.478 |
| correlated | 1% | 1 | 200.0 | 0.025 | 0.251 | 0.362 |
| correlated | 1% | 2 | 200.0 | 0.025 | 0.335 | 0.504 |
| correlated | 1% | 5 | 200.0 | 0.025 | 0.248 | 0.384 |
| correlated | 1% | 10 | 200.0 | 0.025 | 0.257 | 0.372 |
| correlated | 1% | 20 | 200.0 | 0.025 | 0.248 | 0.355 |
| correlated | 1% | 50 | 500.0 | 0.025 | 0.336 | 0.489 |
| correlated | 5% | 1 | 200.0 | 0.068 | 0.247 | 0.404 |
| correlated | 5% | 2 | 200.0 | 0.100 | 0.256 | 0.401 |
| correlated | 5% | 5 | 200.0 | 0.159 | 0.231 | 0.386 |
| correlated | 5% | 10 | 200.0 | 0.223 | 0.178 | 0.258 |
| correlated | 5% | 20 | 200.0 | 0.280 | 0.188 | 0.322 |
| correlated | 5% | 50 | 500.0 | 0.351 | 0.369 | 0.503 |
| correlated | 10% | 1 | 200.0 | 0.121 | 0.238 | 0.421 |
| correlated | 10% | 2 | 200.0 | 0.198 | 0.247 | 0.397 |
| correlated | 10% | 5 | 200.0 | 0.320 | 0.282 | 0.491 |
| correlated | 10% | 10 | 200.0 | 0.393 | 0.266 | 0.507 |
| correlated | 10% | 20 | 200.0 | 0.475 | 0.283 | 0.590 |
| correlated | 10% | 50 | 500.0 | 0.579 | 0.348 | 0.522 |
| correlated | 25% | 1 | 200.0 | 0.311 | 0.239 | 0.386 |
| correlated | 25% | 2 | 200.0 | 0.461 | 0.225 | 0.376 |
| correlated | 25% | 5 | 200.0 | 0.625 | 0.267 | 0.395 |
| correlated | 25% | 10 | 200.0 | 0.739 | 0.489 | 0.342 |
| correlated | 25% | 20 | 200.0 | 0.838 | 0.224 | 0.329 |
| correlated | 25% | 50 | 500.0 | 0.919 | 0.295 | 0.461 |
| correlated | 50% | 1 | 200.0 | 0.591 | 0.233 | 0.431 |
| correlated | 50% | 2 | 200.0 | 0.799 | 0.187 | 0.211 |
| correlated | 50% | 5 | 200.0 | 0.931 | 0.219 | 0.334 |
| correlated | 50% | 10 | 200.0 | 0.973 | 0.233 | 0.382 |
| correlated | 50% | 20 | 200.0 | 0.986 | 0.217 | 0.334 |
| correlated | 50% | 50 | 500.0 | 0.997 | 0.390 | 0.547 |
| random | 0.1% | 1 | 200.0 | 0.001 | 0.240 | 0.400 |
| random | 0.1% | 2 | 200.0 | 0.002 | 0.237 | 0.409 |
| random | 0.1% | 5 | 200.0 | 0.004 | 0.213 | 0.340 |
| random | 0.1% | 10 | 200.0 | 0.011 | 0.228 | 0.351 |
| random | 0.1% | 20 | 200.0 | 0.017 | 0.230 | 0.373 |
| random | 0.1% | 50 | 500.0 | 0.046 | 0.338 | 0.611 |
| random | 1% | 1 | 200.0 | 0.009 | 0.269 | 0.541 |
| random | 1% | 2 | 200.0 | 0.019 | 0.455 | 0.418 |
| random | 1% | 5 | 200.0 | 0.052 | 0.193 | 0.295 |
| random | 1% | 10 | 200.0 | 0.106 | 0.216 | 0.368 |
| random | 1% | 20 | 200.0 | 0.196 | 0.315 | 0.532 |
| random | 1% | 50 | 500.0 | 0.497 | 0.432 | 0.794 |
| random | 5% | 1 | 200.0 | 0.046 | 0.180 | 0.302 |
| random | 5% | 2 | 200.0 | 0.089 | 0.243 | 0.447 |
| random | 5% | 5 | 200.0 | 0.239 | 0.210 | 0.349 |
| random | 5% | 10 | 200.0 | 0.507 | 0.217 | 0.357 |
| random | 5% | 20 | 200.0 | 0.891 | 0.319 | 0.501 |
| random | 5% | 50 | 500.0 | 0.998 | 0.424 | 0.677 |
| random | 10% | 1 | 200.0 | 0.086 | 0.236 | 0.373 |
| random | 10% | 2 | 200.0 | 0.184 | 0.234 | 0.428 |
| random | 10% | 5 | 200.0 | 0.485 | 0.239 | 0.394 |
| random | 10% | 10 | 200.0 | 0.882 | 0.232 | 0.390 |
| random | 10% | 20 | 200.0 | 0.998 | 0.202 | 0.367 |
| random | 10% | 50 | 500.0 | 1.000 | 0.385 | 0.841 |
| random | 25% | 1 | 200.0 | 0.226 | 0.273 | 0.415 |
| random | 25% | 2 | 200.0 | 0.480 | 0.298 | 0.454 |
| random | 25% | 5 | 200.0 | 0.968 | 0.232 | 0.362 |
| random | 25% | 10 | 200.0 | 0.999 | 0.284 | 0.478 |
| random | 25% | 20 | 200.0 | 0.999 | 0.254 | 0.476 |
| random | 25% | 50 | 500.0 | 1.000 | 0.446 | 0.654 |
| random | 50% | 1 | 200.0 | 0.480 | 0.183 | 0.329 |
| random | 50% | 2 | 200.0 | 0.907 | 0.192 | 0.288 |
| random | 50% | 5 | 200.0 | 1.000 | 0.186 | 0.275 |
| random | 50% | 10 | 200.0 | 1.000 | 0.212 | 0.354 |
| random | 50% | 20 | 200.0 | 1.000 | 0.264 | 0.404 |
| random | 50% | 50 | 500.0 | 1.000 | 0.398 | 0.533 |

`effective_ef` = max(efSearch, k × over-fetch): larger over-fetch also widens the HNSW search.

![Over-fetch, random](../results/plots/exp4_overfetch_random.png)

![Over-fetch, correlated](../results/plots/exp4_overfetch_correlated.png)

### Data-quality notes (automatic)

- Configurations where some queries returned fewer results than exist: **62** of 96 (see `n_short_results` in `summary.csv`).
- Selectivity levels with fewer than k=10 matching vectors: **none**.


<!-- RESULTS:END -->

## 10. Discussion

### 10.1 Expected behavior from how the algorithms work (hypotheses, **not** measurements)

These are reasons to expect certain patterns; they are written *before* seeing the results and may turn out to be wrong. Section 10.2 must confront them with the data.

* **H1 - Post-filtering recall falls as the filter gets stricter.** If a fraction *s* of vectors pass the filter and the candidates are unrelated to the filter, about `s × k × over-fetch` candidates survive, which is fewer than *k* when *s* is small. Larger over-fetch should help.
* **H2 - Correlated labels change post-filtering strongly.** Because the queries are independent of the filter region, the nearest candidates of a typical query lie in a different part of the space than the matching vectors, so post-filtering may do *worse* with correlated labels than with random ones, at the same selectivity.
* **H3 - Inline filtering keeps higher recall than post-filtering on strict filters, at higher cost.** The callback lets the search keep exploring until it finds allowed vectors, which may require visiting a large part of the graph (and a Python function call per visited node).
* **H4 - Pre-filtering latency grows with the number of matching vectors**, because exact search scans every survivor, while HNSW-based latency depends mainly on `ef` and the graph.
* **H5 - Over-fetching trades latency for recall with diminishing returns**, and because hnswlib forces `ef ≥ k × over-fetch`, part of the latency increase comes from the wider graph search itself.

### 10.2 Observations from our measurements

**[AUTHOR TO WRITE AFTER THE FULL RUN. Use only numbers from Section 9.]** For each of H1-H5 state whether the data supports, contradicts or only partly supports it, quoting the measured values. Also address:

1. At which selectivity does post-filtering with over-fetch 10 stop being acceptable (choose and justify a recall threshold)?
2. Where, if anywhere, does pre-filtering beat the HNSW-based methods in latency, and why does that depend on the number of matching vectors?
3. What does the over-fetch sweep show about the recall/latency trade-off, keeping in mind the `effective_ef` confound?
4. Did correlated labels behave differently from random labels, and in which direction?
5. Any result that surprised you or that you could not explain (say so plainly).

## 11. Limitations

* **Synthetic data.** A Gaussian mixture is not real embedding data; conclusions may not transfer to real datasets, which have different geometry.
* **Query-filter independence.** Queries are drawn independently of the filter region, so for correlated labels most queries are far from the matching region. Other query-filter relationships (queries near the region, or a mix) are not tested.
* **One kind of filter.** A single binary attribute with exact selectivities; no range filters, multi-attribute filters or filters that change per query.
* **One index and one parameter set.** One HNSW configuration (`M`, `efConstruction`, `efSearch`); results may change with other settings. `ef` is not tuned per method.
* **Python filter callback.** Inline filtering pays Python-call overhead per visited node, so its latency partly reflects the Python binding, not only the algorithm.
* **Over-fetch confound.** Over-fetch and `ef` change together (Section 6).
* **Single machine, single thread, small query set.** Latencies depend on hardware and load; 200 queries limit the precision of the 95th percentile. We do not report confidence intervals.
* **Pre-filter baseline design.** The pre-filter implementation gathers the matching vectors on every query; an index partitioned by filter value would be faster. The comparison is with this simple baseline only.
* **Dataset size.** Experiments use the dataset size stated in Section 9 (50,000 vectors by default). Larger sizes (up to 100,000) are configurable, but the search benchmark has not been run at those sizes.
* **No comparison with filter-aware indexes** [3, 4].

## 12. Conclusion

FilterBench provides a reproducible way to compare exact pre-filtering, HNSW post-filtering and hnswlib inline filtering while controlling filter selectivity and the relation between metadata and vector space. **[AUTHOR TO COMPLETE AFTER THE FULL RUN: two sentences summarizing the measured conclusions and the most important limitation, consistent with Sections 9-11. Do not claim novelty.]** Natural next steps are real embedding datasets, query-filter correlation, multi-attribute filters, other index types and filter-aware methods.

## 13. References

1. Y. A. Malkov and D. A. Yashunin, "Efficient and Robust Approximate Nearest Neighbor Search Using Hierarchical Navigable Small World Graphs," *IEEE Transactions on Pattern Analysis and Machine Intelligence*, 42(4), 2020. (arXiv:1603.09320)
2. hnswlib: header-only C++/Python library for approximate nearest-neighbor search. https://github.com/nmslib/hnswlib
3. S. Gollapudi et al., "Filtered-DiskANN: Graph Algorithms for Approximate Nearest Neighbor Search with Filters," *Proceedings of The Web Conference (WWW)*, 2023.
4. L. Patel, P. Kraft, C. Guestrin and M. Zaharia, "ACORN: Performant and Predicate-Agnostic Search Over Vector Embeddings and Structured Data," *Proceedings of the ACM on Management of Data (SIGMOD)*, 2024.
5. M. Aumüller, E. Bernhardsson and A. Faithfull, "ANN-Benchmarks: A Benchmarking Tool for Approximate Nearest Neighbor Algorithms," *Information Systems*, 87, 2020.
6. Yannis Chronis, Helena Caminal, Yannis Papakonstantinou, Fatma Özcan and Anastasia Ailamaki, "Filtered Vector Search: State-of-the-Art and Research Opportunities," *PVLDB*, 18(12), 5488-5492, 2025.

*Reference 6 was checked against the first page of the paper itself. References 1-5 were written from memory and have not been checked against the original sources; verify their authors, years and venues before submitting.*
