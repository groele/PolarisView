# PolarisView v3.2.0 Release Notes

**Release Date:** 2026-12-05

## Highlights

### Native Raman Multi-Peak Matrix Studio
PolarisView v3.2.0 deeply integrates a **Raman Multi-Peak Polarization Matrix** mode directly inside the main extension workbench, eliminating the need to pre-extract Raman peaks in external scripts before polarization verification.

- **Zero-Dependency Local Import**: Drag-and-drop `.xlsx`, `.csv`, `.tsv`, or `.txt` spectral matrices (automatically handling descending wavenumber exports and space-containing headers), paste directly from Excel/Origin (`Ctrl+V`), or load the built-in 3-peak polarized Raman demo.
- **Interactive Multi-Window Peak & Slit Extraction**:
  - Auto peak detection with Rayleigh-line masking and Stokes-region filtering.
  - Direct on-spectrum dragging: drag the center of any shaded band to shift `ω₀`, or drag left/right edges to resize slit width `±Δω`, plus brush-box selection, peak-top snapping, 1-click slit-width sync, window preset save/load, custom peak label preservation, and keyboard shortcuts (`←`/`→`, `[`/`]`, `1`–`9`).
  - Keep current peak windows across new files for rapid multi-spot batch inspection.
- **3-Group Cycle Slicing & Repeatability Diagnostics**:
  - Supports Group 1 (`0°~360°`), Group 2 (`360°~720°`), Group 3 (`180°~540°` cross-cycle), Independent Mean, 3-Group Mean, and All-Group Overlay without `0°`/`360°` endpoint double-counting.
  - Computes 5-parameter harmonic fits (2-lobe and 4-lobe), `θmax`, `θmin`, Extinction Ratio, DoLP, `R²`, RMSE, Cycle 1–2 Pearson coherence `r`, and `Decay_G2_G1_percent`.
  - Click any scatter point on a Polar or Line plot to inspect that exact single-angle Raman spectrum.
- **Publication-Ready Exports**:
  - 4-sheet closed `0°–360°` Excel workbook (`Fit_Summary`, `Polar_Mean_And_Fit` with `Group1`–`Group3`/`Mean`/`SD`/exact analytical `Fitted`, `Raw_Angle_Series`, `Acquisition_Metadata`).
  - Multi-peak composite montage PNG, 4× single-card PNG, multi-peak CSV, 1-click Origin-ready clipboard copy, and 1-click handoff to the Single-Channel PolarisView workbench.
