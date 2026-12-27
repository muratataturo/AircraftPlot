# 主翼の振動が減衰から増幅に変わる動圧を調べる

[IAEAで板厚を変える](https://muratataturo.github.io/IAEA/examples/?study=flutter&lang=ja) · [AircraftPlotで境界の直前を表示](https://muratataturo.github.io/AircraftPlot/examples/?study=flutter&wing=sweep&branch=2&point=133&lang=ja) · [圧力分布](https://muratataturo.github.io/IAEA/examples/?study=flutter&wing=pressure&lang=ja) · [English](#english)

NASA Common Research Model V15の**右主翼**で、空気力と翼箱の振動を同時に計算します。動圧を増やすと、無風時の2次モードから追った振動が約 **54.88 kPa（7.960 psi）、5.000 Hz** で増幅に転じました。これは指定したモデルで検出した境界です。飛行限界や認証値には使えません。

## 試す順番

1. **設計を変える** で [薄い板と重い前後縁](https://muratataturo.github.io/IAEA/examples/?study=flutter&wing=design&shellA=90&shellB=90&edge=110&lang=ja) と [厚い板と軽い前後縁](https://muratataturo.github.io/AircraftPlot/examples/?study=flutter&wing=design&shellA=110&shellB=110&edge=90&lang=ja) を比べます。材料を変えずに板厚と質量を動かせます。表示値はそれぞれ6.708 psi、9.433 psiです。さらに各モードの構造減衰比を0〜2%で変えられます。条件はURLに、計算結果と複素モード座標はJSONに残ります。
2. **動圧を追う** は基準設計の履歴です。「境界の直前」「境界の直後」で増幅率の符号と周波数を比べます。増幅率は1秒あたりの対数振幅の変化で、正なら増幅、負なら減衰です。位相の再生時は大きさを一定にしています。4次は145番目の動圧まで追跡でき、先は欠測です。
3. **圧力分布** は基準設計の境界で再計算した上下面の圧力差です。各節点の振動は楕円を描き得ます。全節点・全位相での最大変位を1 mmにそろえました。実際の振幅は線形固有値問題では決まりません。
4. **精度を確かめる** で元の構造から再計算した8案と照合します。画面の縮約値との相対差は動圧で最大0.115%、振動数で最大0.074%です。この差は近似法同士の比較です。

## モデルの区別

[NASA入力の説明](https://commonresearchmodel.larc.nasa.gov/fem-file/wingbox-fem-files/)で配布されている圧縮ファイルの中に、静的荷重の入力と、別の動解析用入力があります。後者の `V15_Wingbox_Flutterdeck_1.zip` から節点、要素、支持、質量、空力パネルと周波数表を読みます。外側の静的入力は要素の名称のみに使います。この例にエンジン質量、ナセル空気力、燃料、胴体、尾翼はありません。

構造の計算はシェルと梁の有限要素、空気力は線形のダブレット・ラティス法です。左右対称を仮定しています。速度289.25012 m/sとマッハ数0.85を固定し、密度だけを変えます。実際の高度変化とは異なります。衝撃波、剝離、大変形、失速、非線形の振幅飽和を扱いません。[全幅の粘性CFDと非線形FEM](../prisms/)と[電動機の過渡応答](../prisms/#pulse)は別の実験です。

## English

[Design controls](https://muratataturo.github.io/IAEA/examples/?study=flutter&lang=en) · [Pressure sweep](https://muratataturo.github.io/AircraftPlot/examples/?study=flutter&wing=sweep&branch=2&point=134&lang=en) · [Pressure field](https://muratataturo.github.io/AircraftPlot/examples/?study=flutter&wing=pressure&lang=en)

The second dry branch changes from decay to growth around **54,881 Pa at 5.000 Hz** in the symmetric right-wing model. The pressure sweep and panel field always use the reference structure. The design sliders solve the same local crossing again after changing the structure. Any other crossings require a new scan. The limits above apply in both applications.

### Reproduce the study

Use Python 3.11 or later in a clean environment. From a checkout of IAEA use the commands below. Replace `iaea.creative` with `aircraftplot.creative` in AircraftPlot. Supply the original [NASA V15 outer ZIP](https://commonresearchmodel.larc.nasa.gov/wp-content/uploads/sites/7/2014/01/CRM_V15wingbox_1_noHM.zip) unchanged. All output directories must be new.

~~~sh
python -m pip install ".[flutter]"
python -m iaea.creative.volume.flutter CRM_V15wingbox_1_noHM.zip reference --compare
python -m iaea.creative.volume.flutter CRM_V15wingbox_1_noHM.zip damped \
  --table reference/table.npz --count 12 --damping .01
python -m iaea.creative.volume.flutter CRM_V15wingbox_1_noHM.zip thinner \
  --shell-a .9 --shell-b .9 --mass 1.1 --extended
~~~

For a quick replay use `reference/table.npz` in the research archive and add `--no-direct`. This reuses the elastic modes and tabulated forces, then runs the neutral search and the pressure continuation. A new gauge or mass distribution needs fresh modes and force tables in this CLI. The `--count` flag can truncate a saved basis. Use trusted tables from your own run or the verified release.

[IAEA results ZIP](https://github.com/muratataturo/IAEA/releases/download/v1.9.0/flutter.zip) · [AircraftPlot results ZIP](https://github.com/muratataturo/AircraftPlot/releases/download/v1.9.0/flutter.zip) · [Summary](study.json) · [Branch histories](tracks.csv.gz)

To rebuild the complete benchmark or check the extracted research archive folder `published`, use a checkout with the development dependencies. The second command is a full rebuild and can take several minutes. The last command checks the stored reference calculation independently of the root search. Omitting `--source` skips the independent dense panel check.

~~~sh
python -m pip install ".[dev]"
python -m scripts.benchmark_flutter CRM_V15wingbox_1_noHM.zip rebuilt --zip rebuilt.zip
python -m scripts.verify_flutter published --source CRM_V15wingbox_1_noHM.zip
~~~

Neither the NASA input nor a proprietary solver is bundled. The importer checks the nested input and label file by SHA-256 and reads only the supported records. It never follows INCLUDE paths or executes deck contents. The software versions used to generate the results and the expected source hashes are in [study.json](study.json).


### Structure and air loads

* The dynamic model has 10,936 independent grid points with six degrees of freedom each. The source SPC1 set holds 588 translations. The elastic system has 65,028 free coordinates. It includes 12,469 quads, 6 triangles, 14,134 beams and 20 scalar edge masses. The reference semi-wing weighs 17,413.51 kg including 4,200.14 kg at the edges. The deck's WTMASS = 0.00259 applies to structural weights only.
* The unloaded stiffness comes from [pyfe3d](https://github.com/saullocastro/pyfe3d) with offsets. We integrate a consistent shell mass with through-thickness rotary inertia and a cubic bending field for the beams. The RBE3 interpretation fits local rigid motion by weighted least squares. Selected rotations carry the square of the mean attachment distance as a weight, following the [rotational weighting convention](https://2025.help.altair.com/2025.1/hwsolvers/os/topics/solvers/os/rbe3_bulk_r.htm). The translation-only variant gives 8.128 psi. Removing the 20 edge masses raises the first dry frequency from 1.265 to 1.713 Hz. No crossing was detected for that variant in this scan.
* Mass-normalized modes are obtained by shift-invert generalized eigensolution. There are 27 zero diagonal mass entries at free drilling directions. No fictitious inertia was added. The first four frequencies are 1.26488, 3.76917, 5.70867 and 8.38855 Hz.
* The DLM uses [DLR PanelAero](https://github.com/DLR-AE/PanelAero) with parabolic integration. The steady limit uses VLM. We mirror the three CAERO1 patches across the symmetry plane and reverse the reflected bound vortex. There are 50 spanwise strips and 10 chordwise panels per strip on the reference side. Pairwise kernel evaluation is tiled to limit working memory. The pressure solve retains interactions between all panels.
* A thin-plate spline for each SET1 group (175, 200 and 160 points) transfers displacement normal to its patch and the chordwise slope. Normal velocity and slope are evaluated at three-quarter chord. The work-conjugate load transfer uses the transpose of the quarter-chord motion map and panel areas. With the `exp(iωt)` convention and positive heave, the right side of the influence solve is `dh/dx + i(ω/V)h`. The kernel receives ω/V in inverse metres, while the tabulated reduced frequency is k = ωb/V with b = 7.4396473/2 m. See [PanelAero's unsteady example](https://dlr-ae.github.io/PanelAero/tutorials/simplewing/simplewing_unsteady.html).
* Neither the engine nor fuel mass is included. Aerodynamic symmetry excludes antisymmetric modes. At M = 0.85 a linear potential model can miss important transonic effects. No shock, separated-flow, gust or nonlinear limit-cycle analysis follows from this calculation.

### Frequencies, pressures and complex modes

Let Ω denote the diagonal dry angular frequency matrix, C = 2ζΩ, and Q(k) the generalized force per pascal. Harmonic equilibrium at neutral stability reduces to

~~~text
[Ω² − ω² I + iω C] u = q Q(k) u .
~~~

At each k we solve for complex pressures. Adjacent eigenvectors are paired by the squared normalized complex inner product (MAC). We bracket sign changes of Im(q) and keep real positive pressures within the 250 source samples' range, up to 102,502.59 Pa. Static divergence is checked separately at k = 0. A tangency, clustered poles or a narrow interval can escape this search. Scans with increments 0.004, 0.002, 0.001 and 0.0005 gave the same crossing to three decimals in psi. The 57-point reference force table includes the source frequencies and extends to k = 5. Extended tables contain 68 points up to k = 8.

Away from the crossing we solve the real-state [p-k equations](https://ntrs.nasa.gov/api/citations/19780005094/downloads/19780005094.pdf) at each pressure. With s = σ + iω the equation used is

~~~text
[s² I + s C + Ω²] u = q [Re Q(k) + (s/ω) Im Q(k)] u ,  k = Im(s) b/V .
~~~

The frequency iteration must match Im(s) to the trial frequency. The growth rate in the CSV is σ in inverse seconds, and the damping ratio is −σ/|s|. A failed continuation is left incomplete. Of 5,020 possible records including zero pressure, 4,915 were retained. The fourth branch stops after sample 145. For the crossing of branch 2 between samples 133 and 134, continuing from the neutral solution in both directions reproduced all 251 poles within 1.2 × 10⁻⁸ s⁻¹. The growth rates at 99% and 101% of the crossing pressure were −0.1553 and +0.1459 s⁻¹. The dry labels track branch history. At the crossing about 89.36% of the squared mass-normalized coordinates lies in dry mode 1.

The browser evaluates the reference basis after projecting the perturbed stiffness and inertia onto its 20 modes. PSHELL 16–21 vary together (skins, ribs and other panels), PSHELL 22–27 cover spars, and the 20 edge masses vary together. The two shell contributions are assembled separately at ±5% and ±10%. Each projected matrix increment is interpolated with degree four and a zero intercept. A fresh assembly at +6.3% and −4.3% gave relative matrix differences below 10⁻¹¹ in that basis. The browser re-diagonalizes the two matrices, builds the modal damping operator, evaluates the complex cubic force spline and solves the real and imaginary parts of the remaining equation after eliminating 19 coordinates. The result must pass residual, mode overlap and growth-slope checks. These sliders follow one local crossing only. The eight complete reassemblies provide the comparison with re-solved dry modes and fresh aerodynamic coupling.

### Sensitivity and data format

| Right-side panels | Pressure, psi | Frequency, Hz |
| ---: | ---: | ---: |
| 125 | 7.71908 | 5.12402 |
| 500 | 7.95976 | 5.00039 |
| 1,125 | 8.00472 | 4.96402 |
| 2,000 | 8.02202 | 4.94757 |

Each row is a direct iteration of the same candidate using newly assembled pressure operators. Only the reference grid was scanned for all crossings. The 500-panel result changes by about 0.024 Pa when the cubic interpolation is replaced by the direct solve. The complete two-wing inverse gives a relative pressure discrepancy below 10⁻¹². Truncation matters more. No neutral point was detected with 2, 3 or 4 modes, while 8, 20 and 32 modes give 7.901, 7.960 and 8.012 psi. The last two panel grids differ by about 0.22% in pressure. None of these checks establishes grid independence.

The red marker in [NASA's wingbox description, Figure 5](https://commonresearchmodel.larc.nasa.gov/wp-content/uploads/sites/7/2014/02/CRM_wingboxFEM_description_1.pdf#page=4) appears near **7.4 psi and 4.9 Hz**. These are approximate readings of a published calculation. The source does not provide a measurement of this model's flutter boundary. Different shell, inertia, spline and aerodynamic formulations can change the crossing. We did not tune the result to that figure.

* `reference/table.npz` stores SI modal angular frequencies, six-component mode shapes, summary, k grid and complex force matrices. `tables/` contains the independently rebuilt variants. `reference/coefficients.npz` stores complex mode coordinates in the same branch-major order as `reference/tracks.csv`, with phase aligned between adjacent records.
* `reference/neutral-1-structure.vtk` and `reference/neutral-1-pressure.vtk` provide real and imaginary displacement in metres and upper/lower pressure jump in pascals. At phase θ use Re(U) cos θ − Im(U) sin θ. The four `resolution/grid-*.npz` files also contain the panel corners and the jump in pressure coefficient. The normalized maximum nodal excursion is exactly 1 mm over all phases.
* The browser reads derived little-endian data from `web/`. The float32 field file holds coordinates, uint32 triangular faces, translations by mode, complex coordinates by CSV row, neutral motion, panel corners and complex pressure jumps. The float64 design file holds the projected matrix increments, edge inertia, complex force matrices and first derivatives at the knots in `study.json`. Complex values alternate real and imaginary parts. Hashes are checked on the uncompressed files.
