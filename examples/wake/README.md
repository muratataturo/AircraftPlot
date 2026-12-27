# ホバリングの3D流れ場と機体荷重 · Rotor wakes, loads and battery sizing

[3D流線を回す](https://muratataturo.github.io/IAEA/examples/?study=wake&air=1&slice=three&design=w79963777&station=0.5&x=0.35&y=0.35&lang=ja) · [ブラウザで解く](https://muratataturo.github.io/AircraftPlot/examples/?study=wake&wake=live&cell=standard&n=8&lang=ja) · [論文の図7と比較](https://muratataturo.github.io/IAEA/examples/?study=wake&wake=profiles&lang=ja) · [26件の設計入力](inputs/) · [English](#english)

## まず試す4例

1. **同じ機体でローター径を変える。** [Matrice 300 RTKの設計例](https://muratataturo.github.io/IAEA/examples/?study=wake&wake=live&design=w79963777&cell=standard&n=8&lang=ja)で「CFDからFEMまで実行」を押します。標準セルを選び、電力・最高温度・応力を記録したら、直径を0.5334 mから0.51 mに変えてもう一度解きます。軸間距離も概略形状から再計算されます。入力欄を離れるかEnterで確定します。小さい格子から始め、必要に応じて中断できます。
2. **風速を測る場所で結論が変わるかを見る。** [流れ場の中心](https://muratataturo.github.io/AircraftPlot/examples/?study=wake&jet=matrice300&x=0&y=0&station=3&slice=three&lang=ja)で、白い点を移動します。色付きの線は各円板上13点から両向きにたどった平均流の流線です。白い線は測定点を通ります。時間とともに動く粒子の軌跡や、羽根の先端渦を示すものではありません。ドラッグか矢印キーで回転し、Homeで初期視点に戻ります。
3. **機体荷重と熱変形を分ける。** [標準セルのFEM](https://muratataturo.github.io/IAEA/examples/?study=wake&wake=structure&design=w79963777&cell=standard&lang=ja)で「空気力」「熱膨張」「両方」を切り替えます。表示された温度履歴からホバリング終了時の温度を読み、同じ四面体格子で再計算します。[FlyCart 30の弾塑性例](https://muratataturo.github.io/AircraftPlot/examples/?study=wake&wake=structure&design=w81594769&cell=compact&plastic=1&yieldMpa=1&lang=ja)では降伏を観察するため、仮想材料の降伏応力を1 MPaに下げています。
4. **搭載できない例を残す。** [Neo](https://muratataturo.github.io/AircraftPlot/examples/?study=wake&wake=structure&design=w80798339&cell=standard&lang=ja)で70 gセルから10 gセルに切り替えます。条件を満たす電池がないとき、その構成の温度や変形の結果は作りません。

[Creative Modeで編集](https://muratataturo.github.io/IAEA/?creative=w79963777&lang=ja)した電動4軸機からも計算へ進めます。「入力を保存」で計算前の設計と材料を保存し、「設計JSONを開く」で読み直せます。保存した予測値は計算に使いません。画面上の共有リンクにも設定を残せます。計算した3DデータはJSON・VTKで手元に保存してください。負荷は実機の計測値と区別してください。

## 何が計算結果を変えるか

[前のホバリング比較](../rotor/)と同じ13機、2種類の仮想セル、5分間の運転と10分間の冷却を使いました。質量と推進系の損失の仮定を固定し、円板を通る空気の速度と機体にかかる下向きの反力から必要電力を見直しました。26条件中19条件で電池が選べ、そのうち12条件で必要セル数が変わりました。7条件は不成立です。

| 設計例 | 基準電力 → 後流を考慮した電力 | 標準セル | 小型セル | 標準セルの最高温度 |
| --- | ---: | ---: | ---: | ---: |
| [Matrice 300 RTK](inputs/w79963777/standard.json) | 569.72 → 715.07 W | 8 → 9 | 49 → 63 | 48.97 °C |
| [FlyCart 30](inputs/w81594769/standard.json) | 7,324.33 → 8,637.96 W | 92 → 110 | 624 → 735 | 49.02 °C |

Matrice 300 RTKの基準格子では、75.56 Nの推力から機体への下向きの力13.78 Nを引くと重量61.78 Nに一致します。標準セルを載せた機体の節点数は4,928、四面体数は16,338です。

| ホバリング終了時の荷重 | 最大変位 | 最大ミーゼス応力 |
| --- | ---: | ---: |
| 推力と空気力 | 8.99 µm | 0.895 MPa |
| 熱膨張・収縮 | 78.05 µm | 1.602 MPa |
| 同時負荷 | 78.74 µm | 1.607 MPa |

最大値が生じる位置は荷重ごとに異なります。両方を載せた状態で平衡を解き直しました。実際のフレームの材質、肉厚、結合部、モーターの発熱は特定していません。初期25 °C、周囲15 °Cのため、熱変形には冷却の影響も含みます。

[条件ごとの比較表](https://muratataturo.github.io/IAEA/examples/?study=wake&wake=grids&lang=ja)で、対角軸間距離あたり8、12、16、20セルと細かくすると、機体を入れた電力の値は706.07、715.07、722.33、725.84 Wです。細かい2条件の差は3.51 W。対して12セルで機体内の抵抗係数を30から120に変えると685.79から751.64 Wへ変化し、標準セル数も9から10に変わります。格子を細かくするだけでは、機体が流れを遮る強さに関する不確かさは減りません。

[機体と電池の比較CSV](https://muratataturo.github.io/IAEA/examples/wake/aircraft.csv) · [論文と同じ位置での比較CSV](https://muratataturo.github.io/IAEA/examples/wake/probes.csv) · [入力と集計ZIP](https://muratataturo.github.io/IAEA/examples/wake/examples.zip) · [Pythonで再計算](#reproduce)

## English

[Compute an edited design](https://muratataturo.github.io/AircraftPlot/examples/?study=wake&wake=live&design=w79963777&n=8&cell=standard&lang=en) · [Explore the 3D wake](https://muratataturo.github.io/IAEA/examples/?study=wake&air=1&slice=three&lang=en) · [Compare measured profiles](https://muratataturo.github.io/AircraftPlot/examples/?study=wake&wake=profiles&lang=en) · [Run finite-strain FEM](https://muratataturo.github.io/IAEA/examples/?study=wake&wake=structure&design=w81594769&cell=compact&lang=en)

The examples answer two different questions. How close can four ideal disks come to published velocity profiles? How sensitive are the power, battery choice and structural response to adding a schematic airframe? The comparisons use separate grids and different assumptions. Only the first uses the paper's operating points. The second uses [13 reference designs and two hypothetical cell formats](../rotor/). Neither predicts the performance or safety of a commercial product.

### Published measurements

L. Bauersfeld, K. Muller, D. Ziegler, F. Coletti and D. Scaramuzza, [Robotics meets Fluid Dynamics](https://arxiv.org/abs/2403.13321v3), IEEE Robotics and Automation Letters. This study uses the preprint revised on 12 December 2024, [arXiv DOI](https://doi.org/10.48550/arXiv.2403.13321). Table I lists six configurations. The comparison covers the four uncanted cases. A planar actuator cannot represent the inward or outward cant of Mavic 3E and Elios 3.

We transcribed the dimensions, mass and induced speed Uₕ. `scripts/import_wake.py` reads the marker coordinates and visible median vertices from the vector figures. The numbers in `measurements.json` are rounded to 0.001 in plot units. Line thickness, missing vertices and interpretation of the fits introduce additional uncertainty. The files contain no raw samples or figures.

- Figure 5 supplies 18 offsets. We fit two Gaussian components reflected about the centerline to speeds on a transverse cut. The offset measures the location of each component's center. The actual peak of their sum can lie elsewhere. Once the jets merge, estimating this offset becomes ill-conditioned.
- Figure 7 supplies 63 points across four radial profiles at s/ℓ = 3. At each radius we sample the staggered components by trilinear interpolation and take the median over 96 azimuths of the magnitude of the time-mean vector. The experimental speed probe cannot distinguish directions. The magnitude of a time mean and the time mean of a magnitude may differ, especially in unsteady shear layers.
- Figure 8 supplies 27 station pairs of half-width and centerline speed. We fit a round-jet profile to 121 radii out to 3ℓ or the domain edge. These center speeds are fit parameters. Use Figure 7 for the directly plotted axial value at 3ℓ. The depth-18ℓ runs provide the extended comparison. The error scores for center and width use common stations at s/ℓ ≥ 2.5. We leave points outside the CFD domain empty.

With S = s/ℓ, R = r/ℓ, the paper's fitted far-field formula used for S ≥ 2.5 is

```text
b = 0.07668 (S + 5.817)
U / Uₕ = 10.11 / (S + 5.817) / [1 + (√2 − 1) (R / b)²]²
```

This fit uses the experiment itself. It is an empirical reference for the separately computed profiles. The plot medians are also used for evaluation, so these scores cannot serve as independent flight validation.

| Table I case | Mass (kg) | D (m) | ℓ (m) | Uₕ (m/s) | CFD at axis, 3ℓ (m/s) | CFD MAE / Uₕ | Fitted jet MAE / Uₕ |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Kolibri | 0.230 | 0.0737 | 0.118 | 7.41 | 11.103 | 0.0846 | 0.0462 |
| Offboard 1 | 0.572 | 0.1295 | 0.266 | 6.66 | 7.620 | 0.0773 | 0.0844 |
| Offboard 2 | 1.207 | 0.1295 | 0.266 | 9.66 | 11.052 | 0.0346 | 0.0499 |
| Matrice 300 | 6.300 | 0.5334 | 0.894 | 5.36 | 7.653 | 0.0643 | 0.0857 |

These are n16 disk-only runs. The Offboard cases share D/ℓ and hence the nondimensional solve. Each has its own conversion to SI and its own observations. For the experimental comparison density is inferred from the tabulated hover speed. For the airframe example, ℓ comes from the generated model (0.895 m for the Matrice) and density is 1.225 kg/m³ at zero altitude.

For Matrice 300, the Figure 7 axial speed is approximately 6.593 m/s. Baseline n16 overshoots it by 1.060 m/s, with a radial MAE of 0.345 m/s over 16 points. At n12 doubling effective viscosity brings the axial value from 7.591 down to 6.587 m/s while increasing radial MAE from 0.337 to 0.361 m/s. At n20 the axial speed reaches 7.689 m/s and radial MAE is 0.349 m/s. Matching a single point can obscure profile error.

### Flow and transfer

Coordinates use motor diagonal ℓ, hover speed Uₕ, and time ℓ/Uₕ. In the solver x points aft, y to starboard and s down from the actuator plane. The structural grid and all VTK files use z up. The four hubs sit at (±1/√8, ±1/√8) in the plane. The solution starts from still air, ramps thrust over 0.5 time units and integrates the incompressible momentum equations.

- Each actuator has uniform normal thrust. Area fractions use 12 × 12 subcell samples. We spread the actuator force over three downstream faces with weights ¼, ½, ¼ and normalize to a combined nondimensional thrust of 2π(D/ℓ)². Blade motion, swirl, a rotor torque model, interaction between coaxial blades and the ground are omitted. Two stacked rotors share a single equivalent disk.
- A Cartesian MAC grid stores pressure at cell centers and normal velocities at faces. Shared fluxes on the dual volumes blend centered and upwind transport (15% upwind). The prescribed effective kinematic viscosity is 0.015 Uₕℓ. This is a mixing assumption, independent of local shear. Open faces use ambient gauge pressure and retain normal through-flow. The time scheme uses an Euler start and variable-step, two-level Adams–Bashforth followed by a pressure projection.
- Python solves the discrete Poisson equation by separable sine and cosine transforms. The full-domain browser solver uses two transverse sine transforms and a tridiagonal solve along s in WebAssembly. Time means weight each step by its overlap with the final averaging window. Symmetry planes in the lab runs reflect the transverse velocity normal to the plane with reversed sign. The aircraft runs have no imposed symmetry.
- At TET4 vertices the operator H interpolates each staggered component. The drag on the fluid is −λ Hᵀ V H u / h³ using lumped vertex volumes V, grid pitch h and baseline λ = 60 in solver units. The opposite force acts on the vertices. The interpolation and its transpose preserve net force, moment and work. This volume penalty leaves slip. At n12 the Matrice RMS slip is 1.695 m/s, so local wall stress and boundary layers remain unresolved.
- The airframe study rescales the mean solution until T − Dᵦ = mg, where Dᵦ denotes the downward reaction. The four mounts receive T/4 each through positive weights fitted to reproduce both transverse moments. Horizontal forces and pitching, rolling and yawing moments can remain. The solid uses six rigid-body inertia relief components. This does not establish trimmed flight.
- Disk work is the integral of the imposed source times local downward air speed. Electrical input is `(diskPowerW + idealPowerW × (1/FM − 1)) / η`. The ideal term uses mg and the total disk area. We hold the assumed extra shaft loss fixed while replacing the induced term. FM = 0.72 and η = 0.80 for these designs. The split is a sensitivity assumption. Do not add the reported body dissipation again.

| Case family | Baseline domain in ℓ | Cells per ℓ | End / mean duration | Pressure cells in solve |
| --- | --- | ---: | ---: | ---: |
| Disk-only quarter | x,y ∈ [0,3], s ∈ [−2,8] | 16 | 32 / 4 | 368,640 |
| Long quarter | x,y ∈ [0,4], s ∈ [−2,18] | 8 | 76 / 6 | 163,840 |
| With airframe | x,y ∈ [−1.75,1.75], s ∈ [−1.5,4.5] | 12 | 18 / 3 | 127,008 |

There are 19 disk-only and 19 airframe flow fields including sensitivity runs. In the interactive 3D view, fourth-order Runge–Kutta steps of 0.025ℓ trace the normalized time-mean velocity in both directions. Traces end at the view boundary, speed below 0.003 Uₕ, or 6ℓ of arc length each way. The rotatable surface depicts the design loft. The force calculation uses its discretized solid. Close-up camera and probe controls do not change the simulation.

### Thermal and structural modules

1. At fixed gross mass, screen pack series/parallel choices for the specified bus voltage, current, capacity, remaining charge, mass and volume. Try distinct cell counts in ascending mass order. Equal-count stacks share the simplified loss calculation. Use the first passing stack under a 50 °C cell limit. These are assumptions for a design exercise. Read the actual inputs in [standard](inputs/w79963777/standard.json) and [compact](inputs/w79963777/compact.json).
2. Couple one battery temperature to a spatial TET4 heat equation. The hover cases start at 25 °C, use ambient 15 °C at sea level, conductivity 150 W/(m K), external convection 25 W/(m² K), and contact conductance scaled by cell count. Losses act for 300 s, followed by 600 s of cooling. The field uses 5 s output intervals. Convection remains prescribed even as the computed flow changes. The solver does not infer local cooling coefficients from the velocity field.
3. Transfer motor thrust and immersed reactions directly to vertices in the original tetrahedral order. The thermal and mechanical steps verify the mesh digest. Solve a static finite-strain equilibrium at 300 s with mechanical loads alone, thermal strain alone and both together. The baseline is a homogeneous compressible neo-Hookean solid, E = 70 GPa and expansion coefficient 23 µm/(m K). Heat-only means free thermal strain with rigid modes removed. The nonlinear result is obtained separately for each load combination.
4. To explore yielding, switch to the finite-strain J2 model in the browser. The illustrative 1 MPa yield stress and 1 GPa hardening modulus can trigger local plastic strain. This is a quasi-static ramp to one thermal state. It omits load cycling, fatigue, damage history and feedback of displacements to the flow.

At baseline, 19 of 26 pack studies passed, leading to 57 separate solid equilibria. The cell count changed in 12 of the 19 relative to the [earlier hover power model](../rotor/). In the Matrice example, 9 standard cells reach 48.968 °C. Combined displacement is 78.74 µm and peak von Mises stress is 1.607 MPa. The [sensitivity table](https://muratataturo.github.io/IAEA/examples/?study=wake&wake=grids&lang=en) shows an input of 725.84 W at n20 versus 715.07 W at n12. Changing λ from 30 to 120 at n12 moves the estimate from 685.79 W to 751.64 W. This makes the resistance assumption important to the pack choice.

### Reproduce

From the project root with Python 3.11 or later, choose a fresh output directory for each run. Replace `iaea` with `aircraftplot` in the module names when using AircraftPlot. The new `wake` extra includes SciPy, NumPy and Wasmtime. These cases do not require an external SU2 installation.

```sh
python -m pip install -e '.[wake]'
python -m iaea.creative.volume.wake paper --case matrice300 --grid 16
python -m iaea.creative.volume.wake frame --id w79963777
python -m iaea.creative.volume.wake copy --input examples/wake/inputs/w79963777/standard.json --reuse frame/field
python -m iaea.creative.volume.wake alternate --id w79963777 --grid 8 --penalty 120
python -m iaea.creative.volume.wake plastic --id w79963777 --reuse frame/field --law finiteJ2 --young 70 --alpha-micro 23 --yield-mpa 1
```

Both `--id` and `--input` generate both cell studies and use the design's mass, geometry, propulsion efficiencies, altitude and hover duration. They rebuild the electrical profile with the calculated power. An `aero-live-wake/1` section saved in the browser restores grid resolution, viscosity, resistance and the solid material controls. Use **Save inputs** before a solve or save the results JSON afterwards. **Load design JSON** restores the controls and ignores the previous predictions. The command line evaluates all three load combinations for each feasible cell format. Command-line settings take precedence. The Python airframe default is n12. The browser starts at n6 for interactive work. Use the same resolution for numerical comparisons. The full airframe is required for load transfer. Replaying a matching field skips the flow solve, recalculates dimensional forces and sizes the packs again. A geometry or grid mismatch stops the replay.

To reproduce the complete dataset in a source checkout, use the development dependencies. Computing all 38 fields may take hours. The scripts reject existing case directories. The optional `scripts.import_wake` step requires a local copy of [the v3 paper](https://arxiv.org/pdf/2403.13321v3) and Poppler `pdftocairo` 25.12.0. The importer checks the PDF digest before extracting values.

```sh
python -m pip install -e '.[dev]'
python -m scripts.import_wake paper-v3.pdf readings.json
python -m pytest -q tests/test_wake.py
python -m scripts.benchmark_wake results
python -m scripts.prepare_wake results publication
python -m scripts.package_wake results publication/wake.json wake.zip --group laboratory
python -m scripts.package_wake results publication/wake.json hover-frame.zip --group frames
```

Use `--cases matrice300-n16 w79963777-n12` on the benchmark command for just the two baseline examples. The preparation and packaging commands above expect the complete results directory. The published binary archives are [disk fields](https://github.com/muratataturo/IAEA/releases/download/v1.11.0/wake.zip) and [airframe fields](https://github.com/muratataturo/IAEA/releases/download/v1.11.0/hover-frame.zip). Verify their [SHA256SUMS](https://github.com/muratataturo/IAEA/releases/download/v1.11.0/SHA256SUMS) and the manifests inside the archives. The same data work with both packages.

### Files and checks

| File | Interpretation |
| --- | --- |
| `field/field.json`, `field/staggered.npz` | Nondimensional grid, settings, summary, time-mean staggered velocity, mean pressure, source and final velocity. Read with `creative.volume.wake.storage.read`. |
| `history.csv`, `checks.json` | Time samples and recomputed conservation checks. The time coordinate uses ℓ/Uₕ. |
| `experiment.json`, `probes.csv` | Paper configuration, profile errors and paired nondimensional points. Offboard 1 includes both Offboard datasets. |
| `airframe.json` | Plan, geometry digest, pressure-grid size, impulse history summary, power budget, forces and battery trials. Read `flow.pressureCells` for the actual MAC solve. The mesh pair metadata in the thermal exports describe the solid generator. |
| `air.vtk` and laboratory `*.vtk` | Mean velocity (m/s), gauge pressure (Pa) and, in the Python archives, imposed force densities on the fluid (N/m³). Cell-center samples, x varying fastest, legacy binary VTK, big-endian float32. |
| `loads.csv`, `loads.bin` | Original vertex positions (m), airframe reaction and mount thrust (N). The binary stores the combined loads as consecutive little-endian float64 triples in `loads.tet` order. |
| `standard/`, `compact/` | Selection and, on success, pack results, thermal history, mesh, separate `mechanical`, `thermal` and `combined` JSON and VTK files for baseline studies. |
| `wake.json`, `*.bin.gz` in this directory | Browser index, checks and comparison data. Display arrays use per-component int16 quantization in u, v, downstream, pressure order. Load arrays keep float64 values. |

The site serves [individual probe rows](https://muratataturo.github.io/AircraftPlot/examples/wake/probes.csv), [26 design comparisons](https://muratataturo.github.io/IAEA/examples/wake/aircraft.csv) and [all editable inputs with the index](https://muratataturo.github.io/IAEA/examples/wake/examples.zip). The selected baseline archives include VTK fields. The sensitivity cases retain staggered fields for resampling and pack summaries.

`scripts/verify_wake.py` checks mass flux, integrated thrust, impulse, force, moment and work. The baseline structural checks reconstruct strains, Cauchy stress and nodal balance from exported data. For all 57 equilibria the largest relative nodal imbalance was below 7.6 × 10⁻⁸ and every element retained a positive volume ratio. Independent variable-step SciPy BDF integration across the same thermal network agreed at segment boundaries to within 0.00050 K for solid nodes and 0.00011 K for the battery. These are numerical consistency tests. They do not measure the uncertainty of the physical assumptions.

To compare the two flow implementations, extract the airframe archive, build the web application and install the Playwright Chromium browser. In `web/` run

```sh
WAKE_AUDIT=/path/to/w79963777-n12 npx playwright test tests/wake.spec.ts -g 'replays the release aircraft'
```

The test compares all 381,024 exported velocity components and 127,008 pressures, the mesh digest, step count, required thrust, power, peak temperature, maximum displacement and von Mises stress. On the reference run all VTK velocity and pressure samples agreed at float32 output precision.
