# FilterBench: An Experimental Study of Filtered Approximate Nearest-Neighbor Search

*Undergraduate experimental study. This report describes a benchmark we built and the measurements it produced. It does not propose a new algorithm.*

> **Status of this version:** this is the completed version of the report. The code, methodology, background and the tables in Section 9 are those of the original draft (the tables come from the benchmark CSV files, `data/raw/`). The three parts that the original left to the author - the findings sentences of the Abstract, Section 10.2 and the findings sentences of the Conclusion - and the additions to Section 11 and Section 13 were **drafted by an AI assistant from the measured tables** and have **not yet been reviewed by the author**. The verdicts on H1-H5 are interpretation, not measurement; the criteria used are stated at the start of Section 10.2. Every change relative to the original is listed in `report_changes.diff`.

---

## 0. Abstract

Vector search systems often need to answer queries such as "find the 10 items most similar to this query *that also satisfy a metadata condition*". Graph-based approximate nearest-neighbor (ANN) indexes such as HNSW are fast for unfiltered queries, but adding a filter can hurt either accuracy or speed, depending on how the filter is applied. We built **FilterBench**, a reproducible Python benchmark that compares three strategies on a synthetic 128-dimensional dataset: (1) exact *pre-filtering*, (2) HNSW *post-filtering* with configurable over-fetching, and (3) *inline filtering* using hnswlib's filter callback. We vary the filter selectivity from 0.1% to 50% and compare randomly assigned metadata against metadata that is spatially correlated with the vectors. We measure Recall@10, mean, median and 95th-percentile query latency, throughput and index build time.

On the full run (50,000 vectors, 128 dimensions, 200 queries, k = 10, random and cluster-correlated labels), exact pre-filtering had lower mean latency than inline filtering at selectivities up to 10% for both label types (0.017 ms against 36.6 ms at 0.1% with random labels) and higher latency from 25% (5.63 ms against 0.312 ms at 50%). Inline filtering kept Recall@10 at 0.994 or above in every setting, while post-filtering with over-fetch x10 had mean latencies of 0.178 to 0.489 ms but a Recall@10 of 0.011 at 0.1% selectivity with random labels and 0.393 at 10% with cluster-correlated labels (against 0.882 for random labels). These measurements come from a single run on one machine with one thread, using synthetic data and one HNSW configuration; they do not show how the methods behave on real embedding datasets.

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
* **hnswlib's `ef` constraint.** hnswlib requires `ef ≥` the number of requested results. Post-filtering therefore uses `ef = max(efSearch, k × over-fetch)`. This means larger over-fetch values also widen the graph search, and the two effects cannot be separated in Experiment 4. *[Added note: in the run reported here efSearch = 200, so effective_ef is 200 for over-fetch x1 to x20 and 500 only for x50. The x50 point therefore changes both over-fetch and search width; see Section 11.]* The value used is saved as `effective_ef`.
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

`effective_ef` = max(efSearch, k × over-fetch): larger over-fetch also widens the HNSW search. *[Added note: in the run reported here efSearch = 200, so effective_ef is 200 for over-fetch x1 to x20 and 500 only for x50. The x50 point therefore changes both over-fetch and search width; see Section 11.]*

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

*Measured results and interpretation are kept apart: under each hypothesis, "Measured" lists numbers from Section 9 and `per_query.csv`; "Interpretation" is our reading of them. This section was drafted by an AI assistant from the measured tables and needs the author's review.*

Verdict criteria used: **Supported**: the predicted pattern holds in every tested setting (label type x selectivity), apart from differences too small to distinguish at this sample size.; **Partially supported**: the prediction holds in part of the tested range, or only some clauses of the hypothesis hold.; **Not supported**: the prediction is contradicted in most tested settings.

**H1 - Supported.** Post-filtering recall falls as the filter gets stricter; larger over-fetch helps.

*Measured.*

* Post-filter (x10), random labels: Recall@10 = 0.011, 0.106, 0.507, 0.882, 0.999, 1.000 at selectivity 0.1%, 1%, 5%, 10%, 25%, 50%. Correlated labels: 0.025, 0.025, 0.223, 0.393, 0.739, 0.973.
* Recall@10 never decreased when the over-fetch factor increased (all 12 label-type x selectivity combinations). Example, random labels at 5%: 0.046 (x1), 0.507 (x10), 0.998 (x50).
* For random labels, Recall@10 was within 0.024 of (selectivity x over-fetch factor) in all 22 settings where that product is at most 0.6, for example 0.507 against 0.5 at 5% and x10.
* Recall@10 rose with selectivity at every over-fetch factor, except for dips of at most 0.0005 where recall is already close to 1.

*Interpretation.* Both parts of H1 hold in this run. The close match between recall and (selectivity x over-fetch) is what the report's argument predicts when the candidates are unrelated to the filter, which is the case for random labels; it is a description of these measurements, not a tested model for other datasets.

*Caveats.* Only one dataset and one HNSW configuration were measured.

**H2 - Partially supported.** Correlated labels change post-filtering strongly; it may do worse than with random labels at the same selectivity.

*Measured.*

* At x10, correlated labels gave lower post-filter Recall@10 than random labels at 1%, 5%, 10%, 25%, 50% (for example 0.393 against 0.882 at 10%; largest gap 0.488 at 10%).
* At 0.1% the order was reversed: 0.025 for correlated against 0.011 for random labels.
* The correlated value 0.025 at 0.1% and 1% equals 5 of 200 queries with Recall@10 = 1 and 195 queries with recall 0 at 0.1% (5 and 195 at 1%), according to per_query.csv.

*Interpretation.* H2 holds at 5 of 6 selectivities and the differences there are large, so it is partially supported rather than fully. At the strictest filter both recalls are close to zero, and the reversal amounts to a few queries. A plausible reading is that a handful of queries lie near the correlated label region, so that post-filtering finds all their neighbours while the other queries find none; this was not tested, because the distance of each query to the anchor was not analysed.

*Caveats.* The queries are independent of the label region by design (report, Section 11).

**H3 - Supported.** Inline filtering keeps higher recall than post-filtering on strict filters, at higher cost.

*Measured.*

* Inline filter Recall@10 was at least 0.994 in all 12 settings (lowest: correlated labels at 10%).
* At x10, post-filter Recall@10 was at most 0.882 for selectivities up to 10% (random: 0.011, 0.106, 0.507, 0.882; correlated: 0.025, 0.025, 0.223, 0.393).
* Inline mean latency divided by post-filter (x10) mean latency: random 160.6, 95.9, 24.6, 9.2, 3.3, 1.5; correlated 146.4, 103.6, 30.3, 9.0, 2.0, 1.8 (selectivity 0.1%, 1%, 5%, 10%, 25%, 50%).

*Interpretation.* H3 holds at the default over-fetch of x10 for both label types: inline filtering kept near-exact recall where post-filtering did not, and was slower at every selectivity, with the gap shrinking as the filter loosens. The comparison is not at equal recall: with larger over-fetch, post-filtering reached Recall@10 of at least 0.99 for random labels at 5% (x50: 0.998, 0.424 ms against 5.32 ms for inline) and at 10% (x20: 0.998, 0.202 ms against 2.15 ms).

*Caveats.* Inline filtering pays a Python function call per visited node, so part of its latency belongs to the Python binding (report, Section 11).

**H4 - Partially supported.** Pre-filtering latency grows with the number of matching vectors, while HNSW-based latency depends mainly on ef and the graph.

*Measured.*

* Pre-filter mean latency rose at every step as the number of matching vectors grew from 50 to 25,000: random 0.017, 0.043, 0.518, 1.16, 3.52, 5.63 ms; correlated 0.030, 0.067, 0.468, 1.01, 3.44, 5.79 ms.
* Post-filter (x10) mean latency stayed between 0.178 and 0.489 ms over all 12 settings (medians 0.155 to 0.256 ms).
* Inline filter mean latency moved in the opposite direction: random 36.6 ms at 0.1% falling to 0.312 ms at 50%; correlated 29.1 to 0.421 ms.

*Interpretation.* The first claim (pre-filter latency grows with the number of matches) holds in both label types. The contrast clause holds for post-filtering, whose latency is nearly flat, but not for inline filtering, whose latency depends strongly on selectivity. H4 is therefore partially supported. The report's mechanism for pre-filtering (an exact scan of every surviving vector) was not measured separately; the growth in latency is consistent with it.

*Caveats.* The pre-filter baseline gathers the matching vectors on every query; an index partitioned by filter value would be faster (report, Section 11).

**H5 - Partially supported.** Over-fetching trades latency for recall with diminishing returns, and part of the latency increase comes from the wider graph search.

*Measured.*

* Recall@10 from x1 to x50: random 5%: 0.046 to 0.998; correlated 5%: 0.068 to 0.351; correlated 0.1% and 1%: at most 0.025 from x5 upwards (no further gain).
* Effective ef was 200 for x1 to x20 and 500 for x50 (post-filter rows: 60 at 200, 12 at 500). The k x over-fetch product is 10, 20, 50, 100, 200 and 500.
* For x1 to x20 (ef constant at 200) mean latency varied by at most 0.27 ms within a setting. At x50 the median latency was higher than at x10 in 12 of 12 settings (1.31 to 2.48 times the x10 median).

*Interpretation.* Recall did increase with over-fetch wherever the labels were within reach of the queries, but the returns were not uniformly diminishing: for random labels recall rises slowly at first, then steeply, then saturates near 1; for correlated labels at 1% and below there was no gain. The latency cost is visible mainly at x50, where the requested candidates and ef both change at once, so the measurements cannot say how much of that increase comes from the wider graph search. That is the confound the report anticipated, and it is narrower than the report's wording suggests: ef stayed at 200 for every factor up to x20. The x50 results must therefore not be attributed to over-fetch alone.

*Caveats.* Latency differences of a few hundredths of a millisecond in a single run of 200 queries should not be over-interpreted.

**Answers to the five questions.**

1. *At which selectivity does post-filtering with over-fetch 10 stop being acceptable?* This depends on the recall one requires, so three thresholds are given; the choice of 0.95 as the main one is ours, as a common informal bar (at most about one of ten true neighbours missed on average). Smallest tested selectivity at which mean Recall@10 reaches the threshold: 0.90: x10 first reaches it at 25% (random) and 50% (correlated); x50 at 5% and 25%; 0.95: x10 first reaches it at 25% (random) and 50% (correlated); x50 at 5% and 50%; 0.99: x10 first reaches it at 25% (random) and none of the tested selectivities (correlated); x50 at 5% and 50%. Below those selectivities post-filtering at the default x10 is below the threshold in this run.
2. *Where does pre-filtering beat the HNSW-based methods in latency, and why does that depend on the number of matching vectors?* Pre-filtering had lower mean latency than inline filtering at 0.1%, 1%, 5%, 10% for random labels and at 0.1%, 1%, 5%, 10% for correlated labels; inline filtering was faster at 25%, 50% (random) and 25%, 50% (correlated). Pre-filtering was also faster than post-filtering at x10 at 0.1%, 1%. The pattern follows the number of matches: pre-filter latency grows from 0.017 ms (50 matches) to 5.63 ms (25,000 matches) for random labels, while inline latency falls from 36.6 to 0.312 ms over the same range. At 25% and 50% inline filtering was 3.8 and 18.0 times faster than pre-filtering for random labels.
3. *What does the over-fetch sweep show about the recall/latency trade-off, given the effective_ef confound?* Recall never fell when the over-fetch factor increased, and rose wherever it was not already close to 1 (the exception is correlated labels at 0.1% and 1%, stuck at 0.025 at x10 and above). Mean latency barely moved from x1 to x20 (at most 0.27 ms within a setting), and was clearly higher only at x50, where effective ef is 500 instead of 200 (12 of 12 settings had a higher x50 median than x10). Because ef was already 200 for x1 to x20, only the x50 point mixes the two effects (more candidates and a wider search); this run cannot separate them, so the x50 results must not be attributed to over-fetch alone.
4. *Did correlated labels behave differently from random labels, and in which direction?* Yes for post-filtering: recall was lower with correlated labels at 1%, 5%, 10%, 25%, 50% (up to 0.488 lower at 10%) and higher at 0.1% (0.025 against 0.011, both close to zero). Inline filtering was little affected: Recall@10 differed by at most 0.0060 between label types and its mean latency under correlated labels was 0.79 to 1.35 times that under random labels. Pre-filter latency ratios (correlated over random) were 0.87 to 1.81.
5. *Any result that was surprising or could not be explained?* Three things. (1) The measured label homophily for correlated labels is not monotone in selectivity (0.406 at 0.1%, 0.947 at 1%, 0.636 at 5%, 0.569 at 10%, 0.706 at 25%, 0.787 at 50%); the report expects it to be far above the selectivity, which holds, but the shape is not explained here, and it was estimated from a sample of up to 200 matching vectors. (2) The recall plateau of exactly 0.025 for correlated labels at 0.1% and 1% (five queries) is described in H2 but its cause was not tested. (3) 2 configurations have a mean latency above their 95th percentile because of single slow queries (random, 1%, post-filter x2: slowest query 33.5 ms against median 0.207 ms; correlated, 25%, post-filter x10: slowest query 43.3 ms against median 0.191 ms); the cause (for example machine load) was not investigated.


## 11. Limitations

* **Synthetic data.** A Gaussian mixture is not real embedding data; conclusions may not transfer to real datasets, which have different geometry.
* **Query-filter independence.** Queries are drawn independently of the filter region, so for correlated labels most queries are far from the matching region. Other query-filter relationships (queries near the region, or a mix) are not tested.
* **One kind of filter.** A single binary attribute with exact selectivities; no range filters, multi-attribute filters or filters that change per query.
* **One index and one parameter set.** One HNSW configuration (`M`, `efConstruction`, `efSearch`); results may change with other settings. `ef` is not tuned per method.
* **Python filter callback.** Inline filtering pays Python-call overhead per visited node, so its latency partly reflects the Python binding, not only the algorithm.
* **Over-fetch confound.** Over-fetch and `ef` change together (Section 6) - but only for the largest factor in this run: because `effective_ef = max(efSearch, k × over-fetch)` and `efSearch` = 200, the effective `ef` was 200 for over-fetch ×1 to ×20 and 500 for ×50 (see the `effective_ef` column of Section 9). Only the ×50 point therefore mixes more candidates with a wider graph search.
* **Single machine, single thread, small query set.** Latencies depend on hardware and load; 200 queries limit the precision of the 95th percentile. The tables in Section 9 report no confidence intervals; the website adds 95% normal-approximation intervals over the 200 queries, which capture query sampling only and not run-to-run or machine variation.
* **Pre-filter baseline design.** The pre-filter implementation gathers the matching vectors on every query; an index partitioned by filter value would be faster. The comparison is with this simple baseline only.
* **Dataset size.** Experiments use the dataset size stated in Section 9 (50,000 vectors by default). Larger sizes (up to 100,000) are configurable, but the search benchmark has not been run at those sizes.
* **No comparison with filter-aware indexes** [3, 4].
* **Single benchmark run.** All results come from one run (seed 42); nothing was repeated. The report states that recall values are identical across repeated runs with the same seed, but that was not re-tested here. Each latency value is one realisation on one machine and one thread and could change on repetition; two configurations show means above their 95th percentile because of single slow queries. The 95% intervals shown on the website are normal approximations over the 200 queries of this one run (query sampling only); they are not run-to-run confidence intervals and do not include machine or load variation.
* **No claim of generalisation.** The experiment uses 50,000 synthetic vectors of 128 dimensions, 200 queries, k = 10, one HNSW configuration, and one machine. The measurements are not evidence that the same trends hold for real embedding datasets or other parameter settings.
* **Strategies are compared at fixed parameters, not at equal recall.** Post-filtering is shown at its default x10 and inline filtering at efSearch = 200, so latency comparisons between methods partly reflect different recall levels. The over-fetch sweep and the 'fastest configuration at a given recall' table on the website give a recall-matched view for the measured configurations only.
* **Label homophily was estimated from a sample.** Homophily was computed for up to 200 matching vectors per setting. For correlated labels it is far above the selectivity at every level but is not monotone in selectivity, which is not explained here.

## 12. Conclusion

FilterBench provides a reproducible way to compare exact pre-filtering, HNSW post-filtering and hnswlib inline filtering while controlling filter selectivity and the relation between metadata and vector space. In this synthetic benchmark (50,000 vectors, 128 dimensions, 200 queries, one HNSW configuration), the preferable strategy depended on selectivity: exact pre-filtering was faster than inline filtering up to 10% selectivity and slower from 25%, inline filtering kept Recall@10 at 0.994 or above but had up to 161 times the mean latency of post-filtering at x10 (at the strictest filters), and post-filtering at x10 was fast but lost recall as the filter tightened, more sharply for cluster-correlated labels. The most important limitation is that every number comes from a single run on one machine (one thread) with synthetic data and a fixed index configuration, so the stability of the latency values and the generality of these trends to real embedding datasets remain untested. Natural next steps are real embedding datasets, query-filter correlation, multi-attribute filters, other index types and filter-aware methods.

## 13. References

1. Y. A. Malkov and D. A. Yashunin, "Efficient and Robust Approximate Nearest Neighbor Search Using Hierarchical Navigable Small World Graphs," *IEEE Transactions on Pattern Analysis and Machine Intelligence*, 42(4), 824-836, 2020. DOI 10.1109/TPAMI.2018.2889473. (arXiv:1603.09320)
2. hnswlib: header-only C++/Python library for approximate nearest-neighbor search. https://github.com/nmslib/hnswlib
3. S. Gollapudi et al., "Filtered-DiskANN: Graph Algorithms for Approximate Nearest Neighbor Search with Filters," *Proceedings of the ACM Web Conference 2023 (WWW '23)*, 3406-3416. DOI 10.1145/3543507.3583552.
4. L. Patel, P. Kraft, C. Guestrin and M. Zaharia, "ACORN: Performant and Predicate-Agnostic Search Over Vector Embeddings and Structured Data," *Proceedings of the ACM on Management of Data (SIGMOD)*, 2(3), 2024. DOI 10.1145/3654923.
5. M. Aumüller, E. Bernhardsson and A. Faithfull, "ANN-Benchmarks: A Benchmarking Tool for Approximate Nearest Neighbor Algorithms," *Information Systems*, 87, article 101374, 2020. DOI 10.1016/j.is.2019.02.006. (arXiv:1807.05614; conference version: SISAP 2017, DOI 10.1007/978-3-319-68474-1_3)
6. Yannis Chronis, Helena Caminal, Yannis Papakonstantinou, Fatma Özcan and Anastasia Ailamaki, "Filtered Vector Search: State-of-the-Art and Research Opportunities," *PVLDB*, 18(12), 5488-5492, 2025.

*Reference verification (12-13 December 2026).* Reference 6 was checked against the first page of the paper itself, and reference 3 against the first page of an author-copy PDF of the paper (Proceedings of the ACM Web Conference 2023, printed pages 3406-3416, DOI 10.1145/3543507.3583552). For [1], title and authors were checked on arXiv and the journal details (IEEE TPAMI 42(4), pp. 824-836, 1 April 2020, DOI 10.1109/TPAMI.2018.2889473) on a library-catalogue record; the IEEE page itself could not be read. For [2] the hnswlib README was read (header-only C++ library with Python bindings; `knn_query` has a `filter` argument). For [4] the authors in this order, Proceedings of the ACM on Management of Data 2(3), pp. 1-27, 29 May 2024 and DOI 10.1145/3654923 come from an OpenAlex record; the arXiv preprint (2403.04871) lists the authors in a different order. For [5] the title and authors were checked on arXiv. The details "Information Systems, 87, article 101374, 2020" come from the reference list of a citing paper (arXiv:2404.19284), and the DOI and "Vol 87" from the ACM Digital Library listing; the ScienceDirect, ACM and IEEE pages themselves could not be opened, and an institutional repository record dates the article 2019 (probably the online-first date, not confirmed). Publisher pages should be checked before submission. The issue number and page range of [5] were not found and are not given.
