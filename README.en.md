# PolarisView — Polarization Analysis and Transparent Preprocessing Workspace

[中文说明](README.md)

PolarisView is a Chrome extension for previewing, transparently preprocessing, analysing, fitting, and reporting half-wave-plate rotation polarization measurements.

## What is new in 10.0

- Top horizontal workspace navigation across all seven workspaces, with a collapsible and resizable left parameter sidebar and an expanded central scientific canvas.
- First launch opens directly into Raman / PL with an empty drop zone; subsequent launches restore the last active workspace.
- Press `Ctrl+K` to search tools and workspaces, `Alt+1`–`Alt+7` to switch workspaces, and `Ctrl+Z` / `Ctrl+Shift+Z` to undo or redo processing recipes.
- Isolated v10 storage (`PolarisViewProjectArchiveDB.v10`, `pv10.*` preferences) and strict v10 schema validation; legacy 9.x projects, settings, and recipes are rejected without modifying existing files or databases.
- Background Web Workers for large Raman/PL matrix parsing and Data Processing matrix compute with cancellation support.
- See [Architecture, Format Specification, and Verification Report](docs/PolarisView-10.md) for details.

## Workspaces

All top-level workspaces pair streamlined controls with an interactive scientific canvas or reference workbench: Experiment Tools (eight calculators, including bidirectional Stokes/Anti-Stokes Raman shift with Si temperature chips, grating dispersion/pixel-resolution, and non-linear FWHM converters), Polarization Optics (HWP Simulation, Waveplate State with a docked stage slider bar, and Optics Lab), Single-Channel Polarization (with multi-batch pinned curve comparison), Raman / PL Matrix Studio (with 2D polarization heatmap, offline `.polaris.json` project snapshots, and 1-click peak jump to SpectraLab), Data Processing (generic XY and spectral matrix mapping, undoable despiking/baseline/smoothing pipelines, angular profile slicing, common-domain alignment, and batch workbook exports), the 36-section Knowledge Base (including instrument dispersion & IRF calibration), and the dedicated Spectral Ruler & Redshift/Blueshift Workbench (`spectralab.html`, labeled **光谱标尺**, with multi-marker spectral reference overlay).

Send ideal HWP sampling settings from Waveplate State to HWP Simulation. Send HWP intensity series or a Raman/PL peak window to Single Channel, with a direct micrograph-overlay action available for Raman/PL. Existing target data requires confirmation. Series arrive at 1× in optical degrees. Transferred simulation and spectral extraction sources retain their provenance in the analysis and export.

## Use cases

PolarisView is designed for polarization-optics workflows such as rotating-HWP/analyzer intensity scans. It is especially useful for:

- Quickly comparing repeated angular scans for agreement in peak position, amplitude, and periodicity.
- Making detector background, baseline processing, and clipping decisions visible instead of presenting only a processed curve.
- Splitting a continuous scan into non-overlapping 360° independent cycles and calculating mean, SD, SE, RSD, a modulation proxy, and extinction ratio.
- Producing data, figures, and HTML/PDF reports for manuscripts, group meetings, OriginPro plotting, and experimental records.

## Key features

### Data import and quality gate

- Paste text or select or drop `.xlsx`, `.txt`, `.csv`, `.tsv`, and `.dat` files. Text import tries UTF-8 and GBK. One-column intensity and two-column angle–intensity sequences open in the single-channel workspace. Multi-column spectral matrices open in the Raman/PL workspace.
- Select or drop multiple WITec text files from either import area. If a spectral matrix has a missing intensity, the import reports the affected row and column and keeps the current dataset available.
- Audits point count, angular coverage, duplicate x values, ordering, cycle coherence, reused source points, clipping, phase alignment, and fit-matrix stability.
- Hiding a data group from the legend also excludes it from mean, SD/SE, smoothing, and harmonic fitting; showing it again immediately restores it to analysis.
- Independent cycles count each source point once.
- A `blocked` quality state suppresses reportable KPIs and physical parameters while preserving raw-data diagnostic export.
- Opens with an empty workspace. The shipped `Pol.txt` is an optional example, preventing confusion between sample and user measurements.

### Transparent preprocessing

The safe default is raw pass-through with no inferred baseline and no negative clipping. Optional models include constant offset, AsLS, airPLS, SNIP, rubberband, polynomial, linear drift, and moving minimum. Exports retain:

1. Raw intensity (`Raw_Y`)
2. Estimated baseline (`Baseline_Y`)
3. Unclamped net intensity (`Unclamped_Subtracted_Y`)
4. Displayed and analysed net intensity (`Displayed_Subtracted_Y`)

### Calibration provenance, matrix baselines, and dual θmax

- **Temperature-aware Silicon wavenumber calibration**: Built-in sub-pixel parabolic Si targets for `1.65 K / 4.2 K` (`524.84 cm⁻¹`), `77 K` (`523.86 cm⁻¹`), `300 K` (`520.70 cm⁻¹`), and custom shift offsets with FWHM and SNR checks. Prominent calibration banners and full operation logs appear in Excel (`Acquisition_Metadata` / `Processing_Notes` as the first worksheet), Single-Channel CSV exports, and HTML/PDF reports.
- **Zero-angle calibration and dual θmax**: Interactive `Δθ` (`-180° ~ +180°`) and 1-click major-axis zeroing across Single Channel and Raman/PL; UI cards, exports, and academic reports highlight the harmonic-fit `θmax` as the primary result alongside the discrete measured extremum for reference.
- **Matrix baseline 3-curve comparison overlay**: Supports five non-destructive matrix baseline modes (`custom_const`, `min_const`, `percentile_const`, `linear_ends`, `poly2_iter`); when enabled in Raman/PL, Spectrum Overview overlays the pre-baseline spectrum, subtracted baseline mean, and net spectrum simultaneously.
- **Crop-range sync and OriginPro heatmap sheets**: Linked min/max crop bounds export either the full or cropped spectral matrix to Excel/CSV with pure-numeric `0°–360°` `Angle_deg` column labels and `Group_1..3` / `Groups_Mean_Matrix` sheets.

### Polar plots, fitting, and statistics

- Produces polar, Cartesian, baseline, residual, and combined views.
- Draws pale `Imin` / `Imax` reference rings only when the quality gate allows reporting; these references are not fit data.
- Offers Gaussian, Savitzky–Golay, Fourier, and moving-average display smoothing plus periodic spline curves.
- Uses an empirical harmonic least-squares model with rank and condition checks; reports degrees of freedom, R², RMSE, coefficient uncertainty, 95% CIs for θ₀ and the modulation proxy, residuals, and outlier flags.
- Calculates per-angle mean, SD, SE, RSD, extinction ratio, and modulation across independent cycles; a single cycle does not receive a fabricated SE.

## Export and collaboration

| Output | Contents |
|---|---|
| PNG / SVG | Publication-ready image of the current view |
| Single-channel CSV | Choose a flat point table matching Raw_Preprocessing, or a sectioned report with processing notes and repeat statistics. |
| Raman/PL CSV | Skip the first provenance comment before reading the table. Matrix files include an Angle_deg row. Multi-peak files append signed values before negative protection. |
| Data workspace | CSV contains the processed table. XLSX also records step configuration time, status, affected count type and input/output units. |
| Excel (`.xlsx`) | Single Channel: `Processing_Notes` (first sheet, with calibration banner), `OriginPro_Data`, `Raw_Preprocessing`, `Analysis_Recipe`; Raman/PL matrix: `Acquisition_Metadata` (first sheet), `Processed_Spectrum_Matrix`, `Group_1..3`, `Groups_Mean_Matrix`, `Mean_Spectrum` (numeric `Angle_deg` row, no embedded charts) |
| HTML / PDF | Self-contained academic report with 300 DPI plots, zero-angle calibration banner, dual θmax metrics, and Section 6 full processing provenance |

In `OriginPro_Data`, column A is angle, B–D are up to three independent-cycle slots, and E–I are mean, uncertainty, and sample-count fields. Exports record the Analysis ID, app version, source SHA-256, parser diagnostics, experimental metadata, processing recipe, group participation, and quality state.

## Installation and quick start

1. Unzip the extension package or build the source with `npm ci` and `npm run build`. Version 10 has separate storage. Reimport original measurements. Earlier projects, settings and recipes are unsupported.
2. Open `chrome://extensions` in Chrome and enable **Developer mode**.
3. Click **Load unpacked** and select the unpacked package directory containing manifest.json.
4. Open the workspace and import data. Confirm the angle multiplier and independent-cycle grouping, then enable baseline processing only when supported by experimental evidence.
5. Review the **Data quality and claim boundaries** card. If cycle coherence is low, check x values, acquisition order, angular zero, and instrument state before averaging.

## Scientific interpretation boundaries

This tool provides transparent processing and model-consistency evidence; it does not replace instrument calibration or a complete polarimetric measurement. In particular:

- Using `min(y)` as a constant offset is a data-driven display reference, not an independent dark-field measurement.
- Negative-value clipping can inflate processed DoLP or extinction ratio; inspect the unclamped values as well.
- Automatic phase locking is for visualization only, not mechanical-zero calibration or repeatability assessment.
- A single intensity scan plus an empirical harmonic fit cannot independently calibrate retardance or a full Stokes vector. Robust conclusions need dark/blank measurements, known input states, analyser-zero calibration, and repeats.

## Project layout

```text
index.html                              Main multi-workspace UI
spectralab.html                         Dedicated 4-axis spectral ruler & redshift/blueshift workbench
manual.html                             36-section offline quantum optics Knowledge Base
experiment-tools.html                   Experiment designer & bidirectional Raman/Si calculators
data-workspace.html                     Generic XY / matrix processing & polarization linkage workspace
background.js                           MV3 service worker with wake-safe dashboard tab reuse
js/app.js                               Single-channel orchestrator
js/ui/single-calibration.js             Single-channel polarization zero-angle calibration controller
js/ui/single-overlay-controller.js      Micrograph overlay, HUD, rotation & shortcut controller
js/ui/single-export.js                  Single-channel CSV/Excel/recipe/report exporter
js/ui/report-engine.js                  HTML/PDF report & calibration declaration engine
js/raman/                               Raman/PL engine, Si calibration, IO, peak windows & 3-curve baseline charts
js/manual/spectralab-kb.js              SpectraLab CODATA 2022 4-axis ruler & redshift/blueshift engine
js/core/                                Parser, quality gate, polarization physics, Excel writer & router
Pol.txt                                 Optional measured example
```

## Version

Version 10.1 uses Givens QR. RMSE uses N, while residual standard error uses N minus the parameter count. Recheck earlier results that depend on local backgrounds, negative-area handling or weak signals. Missing numeric values are blank. Read appended columns by header. The optional signed local integration mode keeps negative areas. A Si candidate still requires independent identification.

Current extension version **v10.1.0**. See [CHANGELOG.md](CHANGELOG.md) and [docs/PolarisView-10.md](docs/PolarisView-10.md).

Raman / PL and Data Processing share a unified v10 project processing recipe JSON. Both workspaces preflight before coordinated application, roll back atomically on validation errors, and support joint undo/redo. Recipes exclude raw spectra, calibration records, and instrument acquisition settings.
