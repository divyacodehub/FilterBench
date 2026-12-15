# FilterBench: research website

An interactive site for the research project **FilterBench: An Experimental Study of Filtered Approximate Nearest-Neighbor Search**.
It is plain HTML, CSS and JavaScript. There is no build step, no backend and no paid service.

**Live Website:** https://divyacodehub.github.io/FilterBench/

**GitHub Repository:** https://github.com/divyacodehub/FilterBench

Every number on the site is read from the benchmark's own CSV files (`data/raw/`). Illustrations that are *not* measurements
(the hero point cloud, the 3-D search lab, the 2-D label schematic) are marked "conceptual" on the page.

## Website Screenshots

Captured from the running site (1440 px wide desktop viewport) with the real benchmark data.

### Homepage
![FilterBench homepage with the layered graph-search visualisation](assets/screenshots/homepage.png)

### Interactive search lab
![Interactive 3-D search lab with strategy and filter controls](assets/screenshots/search-lab.png)

### Methodology
![Experimental setup and run configuration](assets/screenshots/methodology.png)

### Results dashboard
![Recall and latency chart of the measured results](assets/screenshots/results-dashboard.png)

## Run it on your computer

Any static web server works. From this folder:

```powershell
python -m http.server 8000
```

Then open <http://localhost:8000>. (Opening `index.html` directly also works in most browsers.)

## Put it on GitHub Pages

1. Create a GitHub repository and upload everything in this folder (keep the folder structure; keep `.nojekyll`).
2. Open `site.config.js`, set `githubUrl` to the project repository address (it is empty because the address was not provided; author, affiliation and GitHub profile are already filled in; `contact` is left empty on purpose), and commit.
3. Either
   - **Settings > Pages > Source: Deploy from a branch**, pick `main` and `/ (root)`; or
   - **Settings > Pages > Source: GitHub Actions** and keep `.github/workflows/pages.yml`, which also checks that `js/data.generated.js` still matches the CSV files.
4. After a minute the site is live at `https://<your-name>.github.io/<repository>/`.

## What is where

| Path | Contents |
|---|---|
| `index.html`, `css/style.css` | Page structure and design |
| `js/hero.js`, `js/lab.js`, `js/surface3d.js`, `js/gl.js` | WebGL 2 layered-index hero, 3-D search lab, and the 3-D plot of measured post-filter data (no libraries) |
| `js/charts.js`, `js/results.js`, `js/sections.js`, `js/concepts.js`, `js/main.js` | Chart engine, results and findings, text sections, concept diagrams, page behavior |
| `js/data.generated.js` | All data and report text used by the page, generated from `data/` |
| `data/raw/` | Original CSV files and `config_used.json` from the full run, unchanged |
| `data/research_report.md`, `downloads/` | Original report, project ZIP, outputs ZIP, unchanged. `downloads/FilterBench_research_report_completed.md` and `downloads/report_changes.diff` are generated (see below) |
| `assets/plots/` | The original Matplotlib figures, unchanged |
| `tools/build_data.py` | Rebuilds `js/data.generated.js`, including 95% intervals and the interpretation (Python standard library only) |
| `tools/interpretation.py` | The written interpretation (hypothesis verdicts, answers to the report's questions, abstract and conclusion sentences). Every number in it is computed from `data/raw/`; the wording is drafted and should be reviewed |
| `tools/complete_report.py` | Writes the completed report and the change log from the original report |
| `tools/verify_site_data.py` | Independent check with pandas and NumPy (needs `pip install pandas numpy`) |

## If you change the data or the report

```powershell
python tools/build_data.py
python tools/complete_report.py
python tools/verify_site_data.py
```

## Design notes

- **No Three.js or Chart.js.** The build environment had no internet access, so the 3-D scenes use a small hand-written WebGL 2 renderer and the charts are hand-written SVG. This also means nothing to download and nothing that can break. If WebGL 2 is unavailable the page still works and shows a short message in place of the 3-D lab.
- **Fonts** (Source Serif 4, IBM Plex Sans and Mono) load from Google Fonts when online; the page falls back to Georgia and system fonts otherwise.
- **Motion.** The "Reduce motion" button and the operating system's reduced-motion setting stop the hero animation, the scroll reveals and the chart draw-in. Pages stay readable and usable.
- **Performance.** The hero lowers its point count automatically if frames are slow, and both 3-D views pause when off screen or when the tab is hidden.

## Things to know about the content

- The original report left three places unwritten (Abstract findings, Section 10.2, Conclusion). They were drafted from the measured tables by an AI assistant (`tools/interpretation.py`) and appear on the site and in `downloads/FilterBench_research_report_completed.md`. **The author should review them.** The verdicts (supported / partially supported) follow criteria stated on the page. The original report is untouched.
- The report says over-fetch widens `ef`. In this run `effective_ef` is 200 for over-fetch x1 to x20 and 500 only for x50 (because `efSearch` is 200). The site and the completed report state this instead of the general wording.
- Reference details were checked on 12 and 13 December 2026 against secondary records only (see the verification note in the report and on the site). Reference 3 was confirmed from the paper's first page. Reference 5's volume 87, article 101374 and year 2020 come from a citing paper and the ACM listing; its issue, pages and the 2019-versus-2020 date are unconfirmed. Publisher pages for references 1, 4 and 5 could not be opened.
- 95% intervals are normal approximations over the 200 queries of one run; they do not cover run-to-run variation.
- Only 50,000 vectors were benchmarked. A 100,000-vector run was not performed and is not claimed.
- `site.config.js` has an empty repository address (`githubUrl`) and empty `contact`; no repository URL or email was provided and none was invented.
- The benchmark was run once. Nothing was repeated here; the original report's statement that recall is identical across repeated runs was not re-tested.
