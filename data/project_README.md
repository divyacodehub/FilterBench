# FilterBench

**An experimental study of filtered approximate nearest-neighbor (ANN) search.**

> Undergraduate research project. It benchmarks existing techniques; it does **not** propose a new algorithm.

**Research question:** How do filter selectivity and attribute-vector correlation affect the recall and query latency of different filtered vector-search strategies?

## What it compares

| Strategy | Idea |
|---|---|
| **Pre-filtering** | Apply the metadata filter first, then exact nearest-neighbor search over the matching vectors (the exact baseline). |
| **Post-filtering** | Search a global HNSW index for `k × over-fetch` candidates, then discard those that fail the filter. |
| **Inline filtering** | Use hnswlib's filter callback during HNSW search. (This is hnswlib's normal search with a callback, not a new filter-aware index.) |

Four experiments, all measured on the same dataset, queries and filters:

1. Effect of filter selectivity on **Recall@10**
2. Effect of filter selectivity on **query latency**
3. **Random vs cluster-correlated** metadata
4. Effect of post-filter **over-fetching** on recall and latency

Selectivities: 0.1%, 1%, 5%, 10%, 25%, 50%. Default data: 50,000 synthetic 128-dimensional vectors, fixed seed. The size is configurable (`--num-vectors`); 100,000 is the intended upper size, but only dataset generation is unit-tested at that size, and the search benchmark has not been run there.

## Install (Windows PowerShell)

```powershell
cd path\to\FilterBench
python --version                       # Python 3.10-3.12 is the safest choice
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
python main.py check
```

* If activation says "running scripts is disabled", run `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`, answer `Y`, and activate again.
* `hnswlib` is a C++ package and Windows often has to compile it. If `pip install` fails with *"Microsoft Visual C++ 14.0 or greater is required"*, install the **"Desktop development with C++"** workload from the Visual Studio Build Tools and run `pip install -r requirements.txt` again. (Using WSL/Linux also works.)
* `python main.py check` must print `hnswlib <version>: filter callback OK` before you continue.

On Linux/macOS use `python3 -m venv .venv` and `source .venv/bin/activate`.

## Run

```powershell
python -m unittest discover -s tests -v   # unit tests (4 of them need the real hnswlib and are skipped without it)
python main.py quick                      # small test run: 5,000 vectors, 100 queries
python main.py full                       # the real benchmark: 50,000 vectors, 200 queries
python main.py full --num-vectors 100000  # optional larger run (untested at this size; does not update the report)
```

Always run `quick` first. Its output goes to `results/quick_test/` so it can never be confused with real results. Only a plain `python main.py full` (default size and queries) fills in the results section of the report.

## Output

| Location | Contents |
|---|---|
| `results/raw/summary.csv` | One row per method/selectivity/label-type: Recall@10, mean/median/p95 latency, QPS, effective `ef`, number of short results |
| `results/raw/per_query.csv` | Raw latency and recall of every individual query |
| `results/raw/index_build.csv` | Index construction time (separate from query time) |
| `results/raw/dataset_validation.csv` | Exact selectivities and the label-homophily check of the correlation |
| `results/raw/exp1_…` to `exp4_…csv` | The four experiments |
| `results/raw/config_used.json` | All settings, software versions and machine info of the run |
| `results/plots/*.png` | Graphs generated from the CSV files |
| `results/results_tables.md` | Markdown tables generated from the CSV files |
| `report/research_report.md` | The research report; its Results section is filled automatically after a full run |
| `data/` | The generated dataset (regenerable from the seed; not committed to Git) |

## Project structure

```
FilterBench/
├── main.py                  command-line entry point (check / quick / full)
├── config.py                every setting in one place
├── verify_setup.py          standalone environment check
├── requirements.txt
├── src/
│   ├── data_generator.py    synthetic vectors, queries, random + correlated labels, validation
│   ├── ground_truth.py      exact filtered search (baseline and ground truth)
│   ├── index_builder.py     hnswlib loading, filter-callback check, index construction
│   ├── search_methods.py    pre-filter, post-filter, inline-filter
│   ├── metrics.py           recall and latency statistics
│   ├── experiments.py       benchmark grid, CSV export
│   ├── visualization.py     Matplotlib graphs
│   └── report_builder.py    result tables -> Markdown / report
├── tests/                   unit tests (+ a labelled brute-force test double of hnswlib)
├── data/  results/  report/
```

## Method in brief

* **Dataset:** Gaussian mixture (50 clusters). **Random labels:** a random subset with exactly `round(s·N)` matches. **Correlated labels:** the `round(s·N)` vectors nearest to one cluster centre. The correlation is validated by *label homophily* (how many of a matching vector's 10 nearest neighbours also match).
* **Recall@10** = true neighbours returned / true neighbours that exist (so a filter with only 5 matches can still score 1.0).
* **Fair timing:** one query at a time, one thread, 20 warm-up queries discarded, build time measured separately, identical queries and filters for every method.
* **Insufficient matches:** when fewer than `k` vectors match (for example 0.1% of 5,000), this is flagged in the CSV rather than silently changed.
* Full details, limitations and references are in `report/research_report.md`.

## Reproducibility

Seeds are fixed, so datasets, masks and recall values are identical on every run. Latency depends on your machine; the hardware and software versions are saved with each run.

## Known limitations

Synthetic data; queries are independent of the filter region; a single binary filter; one HNSW configuration; the inline filter calls a Python function per visited node; over-fetch and `ef` change together; no comparison with filter-aware indexes. See the report for discussion.

## References

See `report/research_report.md`, Section 13.
