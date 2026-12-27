# 風洞でたわむ翼を設計する · Swept Pazy wing S10

10°後退翼 S10 の公開実験を使い、同じ翼を地上で振動させたとき、風で大きくたわませたとき、振動が成長し始めたときを調べます。翼端のおもりが前縁側なら LE、後縁側なら TE です。桁の基準板厚は 2.25 mm。実験との比較はこの厚さに限ります。

[IAEA で開く](https://muratataturo.github.io/IAEA/examples/?study=s10&lang=ja) · [AircraftPlot で開く](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&lang=ja) · [English and reproduction](#english) · [実験データとライセンス](MOTION.txt)

## 設計を試す

| 試すこと | 見るところ |
| --- | --- |
| [固定荷重と連成を比較](https://muratataturo.github.io/IAEA/examples/?study=s10&s10=wind&trial=a10-v60&field=pressure&lang=ja) | 呼び迎角 10°、60 m/s。変形後の翼面で空気力を解き直すと、翼端のたわみ比は 67.01% から 41.58% に変わります。風洞では 40.74% でした。 |
| [翼の途中も確かめる](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&s10=wind&chart=markers&trial=a10-v60&origin=20&marker=26&lang=ja) | 同じ呼び迎角の 20 m/s を基準に、光学マーカーと計算の移動量を 3 軸で照合します。追跡品質の絞り込みを変えると、集計に使われた点が分かります。 |
| [地上振動とおもり](https://muratataturo.github.io/IAEA/examples/?study=s10&s10=ground&mass=LE&mode=3&lang=ja) | LE と TE を切り替え、周波数と振動形状の一致度を別々に確認します。 |
| [桁のひずみ](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&s10=strain&trial=a10-v60&field=axial&lang=ja) | 桁の両面を比較できます。計測位置の翼弦方向座標が未確定なので、計算値は同じスパン位置付近の範囲で示します。 |
| [周波数と増幅率](https://muratataturo.github.io/IAEA/examples/?study=s10&s10=vibration&trial=a7-v70&lang=ja) | 7°、70 m/s で、2 次の局所増幅率が正になる条件と、1 次周波数が実験から大きくずれる条件を確認します。 |
| [制約から桁を選ぶ](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&s10=design&bend=55&hz=4.3&stress=400&spar=2.25&lang=ja) | 35 条件すべてを満たす最軽量の板厚を選びます。さらに [3 モードの減衰を要求](https://muratataturo.github.io/IAEA/examples/?study=s10&s10=design&bend=55&hz=4.3&stress=400&spar=2.4&decay=1&lang=ja) すると、2.25 → 2.40 mm、翼質量は 363.6 → 377.4 g に変わります。 |
| [7°で必要な動圧を指定](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&s10=design&bend=55&hz=4.3&stress=400&spar=2.25&ramp=1&target=2900&lang=ja) | 目標 2,900 Pa に対して、構造減衰 0% の最軽量候補は 2.40 mm です。1% にすると 2.25 mm が残ります。実際の減衰比はこの例から決められません。 |
| [フラッター開始点](https://muratataturo.github.io/IAEA/examples/?study=s10&s10=onset&flutter=4035&lang=ja) | 試験 4035 の開始時刻から求めた動圧は 936.8 Pa、計算区間の中点は 842.8 Pa です。上端で減衰を 1% に変えたときに増幅率の符号を確認してください。 |
| [計器別のスペクトル](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&s10=signals&flutter=4030&instrument=camera&window=10&lang=ja) | 同じ試験のカメラ、ひずみ、角速度、加速度を切り替えます。区間の長さと時刻を変えると、ブラウザが周波数解析をやり直します。 |
| [試験 4307 の 3D 再生](https://muratataturo.github.io/IAEA/examples/?study=s10&s10=motion&point=17&frame=2867&match=3&lang=ja) | 240 Hz で実測された 2,972 フレームをコマ送りできます。振動数が近くても、振動の向きや位相には差が残ります。 |

## 結果の読み方

- [比較表](comparison.csv) は 7 板厚 × 35 条件です。基準翼での翼端たわみ比の平均絶対誤差は、固定荷重の線形解で 5.635 ポイント、幾何学的非線形を含む連成解で 0.901 ポイントです。翼端迎角の平均絶対誤差は 0.129° でした。最も大きくたわむ条件だけを選んだ値ではありません。
- [3 軸の変位差](optical.csv) は 29 条件、対応した根元以外の 798 点で比較しました。移動ベクトルの誤差の二乗平均平方根は連成で 4.93 mm、線形で 38.20 mm。カメラの急な飛びと繰り返しを除くと 792 点で連成 4.88 mm、節点からの延長も 15 mm 以内に絞ると 708 点で 4.63 mm です。
- 基準翼の 3 モードで実験周波数と照合できたのは 102 点です。3 次の欠測 3 点は集計から外しました。1、2、3 次の平均絶対誤差は順に 0.462、1.490、0.452 Hz。7°、70 m/s の 1 次は、公開図の 5.547 Hz に対し計算は 8.851 Hz です。この条件で後縁ひずみのスペクトルの最大ピークは 8.375 Hz ですが、その値を実験 1 次の代わりには使いません。
- [開始動圧の比較](crossings.csv) と動圧一定の 35 条件は別の試験です。開始動圧の絶対誤差率は 11 件平均 7.39% で、試験 4031 だけ計算値が高くなりました。区間幅 5 Pa 以下は数値探索の停止条件です。圧力の予測精度や安全余裕を示しません。3 モードを追えない場合は判定を保留します。
- [7°での板厚別の計算](pressure.csv) では、構造減衰比 0% と 1% で別々に動圧を探索しています。基準翼の開始区間はそれぞれ 2,869.15〜2,872.25 Pa と 2,980.72〜2,982.60 Pa。試験 4024 の約 3,386 Pa をどちらも下回ります。試験から減衰比を逆算して合わせ込んだ値ではありません。
- 板厚と動圧の組を 116 通り計算しました。2.70 mm では振動の成長が始まる区間が、構造減衰 0% で 4,593.49〜4,596.70 Pa、1% で 4,775.00〜4,778.52 Pa です。3.00 mm では、どちらも 5,000 Pa までの 11 点で 3 モードすべてが減衰しました。点の間と探索範囲の外は未確認です。
- 桁の相当応力はひずみから復元した目安で、板厚選択はこの翼と選んだ条件内での候補比較です。破壊、降伏、疲労、失速や飛行可能性を判定できません。3D 体積 CFD や弾塑性の事例は [全機解析](../../VOLUME.md) を参照してください。

## English

[Start with the large-deflection experiment](https://muratataturo.github.io/IAEA/examples/?study=s10&s10=wind&lang=en) or [select a spar thickness](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&s10=design&lang=en). The interface reads independently computed fields. It recalculates rankings, optical errors and instrument spectra locally. Use Python below to run the finite element and aerodynamic solvers at new conditions.

### What was measured

Bar Revivo and Daniella Raveh, Technion, [Experimental Data for the 10 Degree Swept Pazy Wing (S10)](https://doi.org/10.5281/zenodo.19114860), 19 March 2026, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Please cite their associated paper when using these experiments for validation. B. C. Revivo and D. E. Raveh, [Flutter, Post-Flutter, and Limit-Cycle Oscillations of Very Flexible Swept Wings](https://doi.org/10.2514/1.J066240), *AIAA Journal* 64(6), 3329–3340 (2026). See also the [Technion laboratory overview](https://aerospace.technion.ac.il/lab/aeroelasticity/research/aeroelastic-analysis-and-testing-of-a-very-flexible-swept-wing/).

The FE decks in the Python package are the original archive. We extracted numerical series from the authors’ MATLAB figures, computed statistics from the time series and re-encoded the results for the web. See [processing and credit](MOTION.txt). The comparisons, simulations and variant designs are independent work by this project. The authors and Technion do not endorse them.

* **Static wind.** The 35 TE runs have six nominal incidences (0°, 1°, 3°, 5°, 7°, 10°) and speeds from 20 through 70 m/s at 10 m/s intervals, ending at 60 m/s for 10°. Case IDs record the nominal settings. Calculations use mean measured incidence, pressure and speed. The tunnel pressure signal scaled by 98,100 agrees with the 35 figure abscissae to within 0.000001 Pa in the record mean. The file digest, run number, pressure variation, missing channels and frame counts remain available.
* **Ground vibration.** The measured frequencies and vertical mode shapes belong to the baseline LE and TE decks. We extend the nearest grid motion to each of 32 targets using a rigid arm. The dimensionless modal assurance criterion (MAC) is the squared inner product magnitude divided by both squared norms. It is insensitive to the overall scale and sign. The reduced set omits markers more than 15 mm from their nearest grid point. The dry TE first mode is 4.312 Hz versus 4.27 Hz measured. Check all three shapes, as close frequencies can conceal poor spatial agreement.
* **Optical motion between speeds.** Take the time mean of complete, moving tracks. Remove measured incidence and align the centroids of the three root markers. Match to the ground targets using chord coordinate and radial distance in the span–height plane. Require a unique nearest choice within 15 mm, with a gap over 5 mm to the runner-up. No deformation amplitude enters registration. Compare root-relative 3D increments at a common nominal angle. The reference defaults to 20 m/s. For each admissible point the error is the Euclidean norm of the difference between two displacement increments. RMS is over points with equal weight. Flags cover a step over 5 mm or more than 1% repeated samples at either speed. In the 3D overlay the start position comes from the coupled model, so absolute camera offsets cannot be assessed. IDs in [optical.csv](optical.csv) distinguish the optical tracks from the inferred targets.
* **Strain.** We treat the archived strain values as microstrain and preserve missing channels. The available span coordinates do not establish a complete set of gauge locations through the chord. The lower-face strip extends ±3.5 mm in span, with no fitted scale or interpolated gauge position. Separate Welch spectra use the mean of trailing-edge channels 3 through 8, a Hann window of 8 s and 50% overlap. A peak in this signal need not identify any particular mode.

### Coupled model

1. Each deck has 6,975 nodes, 6,710 quads, 168 triangles, 971 beams, 318 point-mass cards and 136 rigid links. The root constraint and elimination of the dependent coordinates leave 39,798 unknowns. The co-rotational elements use local linear material properties. Rigid offsets follow full rotations. The prescribed design change is the thickness of the aluminium spar (property 100003). Each variant has its own assembled mass, stiffness, dry modes, equilibria and linearized response. All other properties stay fixed.
2. A thin-plate spline transfers motion through 125 support nodes. Its transpose transfers the loads, with virtual-work and resultant checks. Incompressible vortex rings on the deformed surface, reflection at the root and a straight wake supply the loads. The coarse aerodynamic mesh has 24 × 4 panels, the main mesh 60 × 10. The reference linear result applies the loads from the undeformed wing once. Gravity, skin prestress, contact, plasticity, viscous separation, tunnel-wall interference and stall are outside this model.
3. The nonlinear iteration uses pressure continuation, the structural tangent and a GMRES correction including the change in aerodynamic loads. A temporary shift on film rotational **increments** helps convergence. Acceptance uses the unshifted tangent with positive pivots and the original reduced residual norm at most `max(5e-8, 1e-6 * norm(TᵀF))` using SI components. Both normalized force and moment imbalance must be below 0.000002. These are algebraic accuracy checks. The sign of structural pivots alone cannot establish aeroelastic stability.
4. At each of 1,733 spar element centres the rotated directors give two face maps. We report engineering strain along the 10° sweep. A separate plane-stress St Venant–Kirchhoff calculation on Green–Lagrange strain gives a von Mises proxy for design comparisons. It does not recover integration-point plasticity, fatigue, stress concentration or an allowable load.
5. For small harmonic motion about each equilibrium, use the loaded structural tangent, a frozen approximation to the mass in rotated nodal frames and the first 24 elastic modes. Linearize circulation, grid motion and loads on the deformed wing. Convect wake circulation with fixed wake geometry and include the unsteady pressure term. Solve three complex branches by the p–k method and check residuals against direct frequency evaluations. Positive real part σ in 1/s means local growth under these assumptions. Dry structural damping defaults to zero. We also check 12 retained modes and a longer, more densely integrated wake (3.2 → 6.4 m) for the baseline. For method background see [unsteady vortex lattice methods](https://doi.org/10.1016/j.paerosci.2012.06.001) and [linearization for aeroelastic analysis](https://doi.org/10.1016/j.jfluidstructs.2020.103146).
6. The design table sorts the seven discrete thicknesses by mass. It checks the maximum **absolute** tip ratio across the 35 runs, first dry TE frequency and maximum face stress proxy. With the decay filter on, all 105 roots must be resolved with σ < 0. This test can miss an instability between samples or in a mode outside the basis. The illustrative limits are editable and have no certification meaning.

### Pressure as an additional design condition

[Set a target of 2,900 Pa](https://muratataturo.github.io/IAEA/examples/?study=s10&s10=design&ramp=1&target=2900&bend=55&hz=4.3&stress=400&spar=2.25&lang=en) at a fixed TE incidence of 7°. This condition supplements the 35 recorded load cases. Two searches use uniform dry damping ratios 0 and 0.01. They share static states and harmonic operators only at identical pressures. Each chooses its own refinement points. Both sets of poles are available at the union of sampled pressures. A separate calculation checks the endpoints with the chosen damping.

The design screen uses the last decaying endpoint before the first bracketed crossing. If all sampled points decay through 5,000 Pa the screen uses that final point. It never extrapolates a crossing. Missing or inconsistent branches prevent selection. The display rounds the endpoint down to the nearest Pa, while the comparison uses full precision. The [table](pressure.csv) records which pressures each search actually requested. Switching the assumed damping affects this scan alone. The 35-case decay check still uses zero structural damping.

The seven gauges use 116 distinct combinations of thickness and pressure. For the 3.00 mm spar, all three roots decay at all 11 samples through 5,000 Pa under both damping assumptions. The crossing is unknown. The samples cannot rule out an unstable interval between them.

At 2.25 mm the predicted crossing moves from 2,869–2,872 Pa to 2,981–2,983 Pa when damping changes. At 2.40 mm the two intervals are 3,371–3,374 Pa and 3,499–3,503 Pa. These are sensitivities to assumptions. Only the 2.25 mm wing has the corresponding experiment.

### Oscillations in the tunnel

[Flutter annotations](https://muratataturo.github.io/IAEA/examples/?study=s10&s10=onset&lang=en) cover runs 4020–4024 (TE) and 4030–4035 (LE). We use the median of the camera, gyroscope and strain start times from `Run_Numbers.xlsx`. Average the 201 pressure observations in the inclusive ±0.1 s interval. This is a derived reference. The normalized points extracted from the published figure remain separate. For run 4024 the raw mass, file name and notes indicate TE while column F indicates LE.

The solver starts independently at 400 Pa, assumes the nominal incidence and density 1.225 kg/m³, and scans up to 5,000 Pa. When the maximum real part over three modes changes from negative to nonnegative, a safeguarded secant search narrows the interval to 5 Pa or less. Missing roots preclude a result. At the endpoints require complex 3D MAC ≥ 0.95 and relative frequency change ≤ 2.5% for the matched branch. Differences in [crossings.csv](crossings.csv) compare the midpoint to the derived reference. This sampling can miss narrow or earlier crossings. The upper-end checks each vary one setting at a single pressure. They do not re-estimate the entire boundary. For TE 0° the 600-panel solution gives σ = +0.052/s at the upper end. The longer, denser wake gives −0.014/s, the 96-panel model +1.58/s and 1% modal damping −1.68/s. A small change in the model can reverse the sign.

[Instrument spectra](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&s10=signals&flutter=4035&instrument=gyro&window=10&period=53&lang=en) include 98.9 s in eleven excerpts. The browser loads one family for one experiment at a time. Camera height is sampled at 240 Hz and strain at 1,000 Hz. Angular velocity and acceleration are linearly interpolated at 650 Hz using the two devices’ own clocks. Interpolation and aliasing can affect amplitudes. Flags for extreme readings use the original samples and only indicate possible clipping. Channels containing missing values or with no variation in the excerpt are listed separately. A worker removes a linear trend, applies a Hann window for 0.5, 1 or 2 s in 0.1 s steps and computes a one-sided FFT. We sum squared peak amplitudes across the selected channels, comparing 4–60 Hz within the selection. Padding to the next power of two changes the bin spacing without improving frequency resolution. Different instruments have different units. The full annotated-window peaks in the onset view use the native window length.

[Run 4307](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&s10=motion&lang=en) is a separate measured small-amplitude oscillation. The 2,972 processed frames match raw frames 17,999–20,970 (zero-based) after a single permutation and constant position offsets. See [MOTION.txt](MOTION.txt) for conflicting configuration labels and the difference between the raw and processed speeds. We follow the worksheet and processed LE metadata but keep the nominal LE deck. No stiffness or inertia correction was inferred for the thicker fuse. The nominal LE calculation uses mean incidence 9.984°, 961.80 Pa and the analyzed speed 41.08 m/s. The principal tip-angle bin is 29.475 Hz. The third calculated mode gives 29.515 Hz, yet its complex vertical MAC is 0.564 across 31 moving markers, or 0.584 across the 28 with no repeated samples. M03 stays fixed. We use the nominal angle and root centroid to align coordinates and match markers by geometry. The shape overlay uses one complex scale per mode. The local linear model cannot predict the finite-amplitude motion being replayed.

### Reproduce

Use Python 3.11 or newer with the project’s `s10` extra. From a clean checkout choose **one** package. Use `pkg=aircraftplot` in AircraftPlot or `pkg=iaea` in IAEA. Both contain the two original FE decks, summarized measurements and numerical solvers. No Nastran, MATLAB or external solver is required.

```sh
python -m pip install '.[s10]'
pkg=iaea
model="$pkg.creative.volume.s10"
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1

python -m "$model" out/ground --ground --configuration LE
python -m "$model" out/low --case a1-v20 --response
python -m "$model" out/high --case a10-v60 --response
python -m "$model" out/custom --pressure 450 --angle 3 --spar-mm 2.4 --response
python -m "$model.boundary" out/trace --configuration LE --angle 10
python -m "$model.boundary" out/te7 --configuration TE --angle 7 --spar-mm 2.4 --damping 0.01
```

Each run needs a new output directory except for a matching boundary checkpoint. Use `--all --response` for every recorded TE load at one gauge. Custom incidence is limited to ±12°, dynamic pressure to 5,000 Pa and spar thickness to 1.8–3.2 mm. Convergence depends on the inputs. Open `structure.vtk` in ParaView and apply Warp By Vector using `displacement_m` with scale 1. The panel mesh in `aero.vtk` and spar in `spar.vtk` already include displacement. Reports contain units in the field names, digests of accompanying files, solver histories in `steps.json` and the attribution. Ground results provide `modes.vtk`, `modes.npz` and `markers.csv`.

To rebuild the public data, use a disposable checkout and new output folders. Get `Analyzed_data.zip`, `raw_data.zip` and `Run_Numbers.xlsx` from the [original record](https://zenodo.org/records/19114860) in `original/`. The extraction scripts verify original archive digests. The web build only needs the committed, processed files. Full regeneration repeats hundreds of sparse nonlinear and modal solves and can take many hours.

```sh
python -m scripts.extract_s10 original out/measurements.json
cmp out/measurements.json "$pkg/creative/volume/s10/data/measurements.json"
python -m scripts.benchmark_s10 out/states
python -m scripts.package_s10 out/states out/checked
python -m scripts.s10_optical original/raw_data.zip out/checked/s10-t225.zip
python -m scripts.s10_recordings original out/records
python -m scripts.s10_signals original out/windows
cp out/windows/sensors.zip examples/s10/
python -m scripts.s10_crossings out/ramps --phase solve
python -m scripts.s10_crossings out/ramps --phase check
python -m scripts.s10_crossings out/ramps --phase compare --inputs out/records
python -m scripts.s10_crossings out/ramps --phase package --inputs out/records
python -m scripts.s10_design out/scans --phase solve
python -m scripts.s10_design out/scans --phase check
python -m scripts.s10_design out/scans --phase package
```

The benchmark can resume matching state files. Packaging replays the equilibria and checks the saved modal data. Numerical libraries and processor architectures can change last digits, mode signs and solver histories. Avoid mixing revisions. The website builder checks each field’s size and SHA-256 before publishing it.

### Files

The [IAEA release](https://github.com/muratataturo/IAEA/releases/tag/v1.12.0) and [AircraftPlot release](https://github.com/muratataturo/AircraftPlot/releases/tag/v1.12.0) include the following downloadable archives. Compare each file to `SHA256SUMS` in its own release.

| Archive | Contents |
| --- | --- |
| `s10-t195.zip` through `s10-t300.zip` | 35 TE calculations per thickness, including the VTK grids, CSV, double-precision states, histories and modes of the local response. The suffix is the thickness in hundredths of a millimetre. |
| `s10-pressure.zip` | Seven gauges at TE 7°, two independent onset searches per gauge, all pressure states, poles, complex mode shapes and CSV. |
| `s10-modes.zip` | 14 dry vibration calculations, LE and TE at the seven thicknesses. |
| `s10-dynamics.zip` | Pressure traces, endpoint checks, full checkpoint vectors, instrument annotations and the separate measured 4307 motion CSV. |
| `s10-instruments.zip` | Original sample windows for the four instrument groups with pressure, time stamps and channel metadata. |

The smaller archives here contain little-endian browser arrays. `pressure.json.gz` supplies the pressure scan section of the published `study.json`. `study.json.gz` indexes `geometry.zip` and `t*.zip`. `optical.json.gz` holds registration results. `motion.json.gz` indexes `motion.bin` with speed, two angles and 32 XYZ triples in camera order per frame. [motion.csv.gz](motion.csv.gz) retains the original numerical precision. `sensors.zip` contains 44 float32 signal arrays with channel IDs, time bounds and independent spectral checks in `sensors.json`. Archive IDs start at zero unless labelled otherwise in the CSV. The browser shows one-based point and channel labels.
