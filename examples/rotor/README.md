# ホバリングと電池選定 · Hover time and pack selection

[IAEAで開く](https://muratataturo.github.io/IAEA/examples/?study=rotor&design=w78723066&lang=ja) · [AircraftPlotで開く](https://muratataturo.github.io/AircraftPlot/examples/?study=rotor&design=w78723066&lang=ja) · [26件の入力・結果・CSV](https://muratataturo.github.io/IAEA/examples/rotor/examples.zip) · [English](#english)

## 最初に試す3例

1. [Inspire 3](https://muratataturo.github.io/IAEA/examples/?study=rotor&design=w78723066&lang=ja)は、カメラと2個の電池を含む3.995 kgの構成です。公表時間は25分。定格197.6 Whを使い切り、FMを0.72、駆動効率を0.80に固定すると31.4分になります。ほかの9機から推定した値は22.0分です。
2. [Neoと搭載スペース](https://muratataturo.github.io/IAEA/examples/?study=rotor&design=w80798339&rotor=battery&cell=standard&lang=ja)で70 gセルを10 gに変えます。質量上限61 gに対し、最低350 gだった候補が50 gに収まります。5分間のホバリングと10分間の冷却を計算し、温度曲線の好きな時刻から3D構造を解き直せます。
3. [Matrice 300 RTKの温度制約](https://muratataturo.github.io/AircraftPlot/examples/?study=rotor&design=w79963777&rotor=battery&cell=standard&step=60&lang=ja)では、電気条件を満たす最軽量案が7セルで50.33 ℃になります。3D熱解析まで含めると8セル、43.64 ℃が最初の合格です。同様に[FlyCart 30](https://muratataturo.github.io/IAEA/examples/?study=rotor&design=w81594769&rotor=battery&cell=standard&step=60&lang=ja)は90セルから92セルに変わります。

公表されたホバリング時間の比較と、仮想セルを使った5分の設計例は別々の計算です。温度上限50 ℃と電圧・搭載枠は本例の設計条件です。実機への搭載可否、運航時間、安全性の判定には使えません。

## 構成と出典 · Configurations

機種名はメーカー資料へのリンクです。標準電池を使用し、2個の場合は両方のエネルギーを加算します。249 g未満の2機は計算上249 gに置きました。前進時の飛行時間は比較対象から除外しています。空欄の機体は比較と回帰の対象外です。

| Model | ID | kg | Prop · Ø mm | Batteries × Wh each | Hover min |
| --- | --- | ---: | --- | ---: | ---: |
| [DJI Phantom 4 Pro V2.0](https://www.dji.com/support/product/phantom-4-pro-v2) | `w45706322` | 1.375 | 9455S · 240 | 1 × 89.2 | — |
| [DJI Mavic 3E](https://enterprise.dji.com/mavic-3-enterprise/specs?set_region=US) | `w51917900` | 0.915 | 9453F · 238.8 | 1 × 77 | 38 |
| [DJI Air 3S](https://www.dji.com/air-3s/specs) | `w78383081` | 0.724 | 8747F · 221 | 1 × 62.5 | 41 |
| [DJI Mini 4 Pro](https://www.dji.com/mini-4-pro/specs?set_region=US) | `w78383082` | ≤ 0.249 | 6030F · 152.4 | 1 × 18.96 | 30 |
| [DJI AGRAS T40](https://www.dji.com/support/product/t40) | `w78408442` | 50 | 54 in · 1371.6 | 1 × 30 Ah × 52.22 V | 18 |
| [DJI Inspire 3](https://www.dji.com/inspire-3/specs?set_region=US) | `w78723066` | 3.995 | 1671 · 406.4 | 2 × 98.8 | 25 |
| [DJI Flip](https://www.dji.com/flip/specs) | `w78894766` | ≤ 0.249 | 4022F · 101.6 | 1 × 22.3 | 28 |
| [DJI Matrice 300 RTK](https://www.dji.com/support/product/matrice-300) | `w79963777` | 6.3 | 2110 · 533.4 | 2 × 274 | — |
| [DJI Spark](https://www.dji.com/support/product/spark) | `w80133523` | 0.3 | 4726F · 119.4 | 1 × 16.87 | 15 |
| [DJI Neo](https://www.dji.com/neo/specs) | `w80798339` | 0.135 | 2016F · 50.8 | 1 × 10.5 | 18 |
| [DJI Avata 2](https://www.dji.com/avata-2/specs) | `w80964309` | 0.377 | 3032S · 76.2 | 1 × 31.7 | 21 |
| [DJI FlyCart 30](https://www.dji.com/flycart-30/specs) | `w81594769` | 65 | 54 in · 1375 | 2 × 1984.4 | 29 |
| [DJI Lito X1](https://www.dji.com/au/lito-x1/specs) | `w83042711` | 0.249 | 6030F · 152.4 | 1 × 19.52 | — |

- [DJIプロペラ寸法表](https://repair.dji.com/help/content?customId=01700006559&documentType=&lang=en&paperDocType=ARTICLE&re=US&spaceId=17)と[電池資料](https://repair.dji.com/help/content?customId=01700006564&documentType=&lang=en&paperDocType=ARTICLE&re=US&spaceId=17)を機種別資料と照合しています。SparkのFAQは直径を5インチとしています。計算には4726Fの11.94 cmを採用しました。FlyCart 30では54インチという記載と併記された主ローター径1,375 mmを使用します。T40のWhは容量と公称電圧の積です。
- [AGRAS T40](https://www.dji.com/t40?from=homepage&site=brandsite)と[FlyCart 30](https://www.dji.com/media-center/announcements/dji-launch-fly-cart-30)は4軸で上下計8基。投影円板を4枚として数えます。[同軸干渉の研究](https://ntrs.nasa.gov/citations/20160001149)で扱うローター間の詳細な流れは、この平均動力には含めていません。
- 概略図の軸は正方形に配置します。対角軸間距離がない場合は、隣の羽根との間隔を直径の7%に設定します。PhantomとSparkについては、図の間隔を保つため公表対角距離より広げています。Inspire 3は脚を上げた状態の695 mmを採用し、収納時の寸法を除外しました。メーカー図面の複製ではありません。
- 比較する条件は完全には一致しません。例としてInspire 3は脚を上げて録画中、Neoは別売りガードなし、Mini 4 ProとFlipは高度20 mで写真モードです。標準大気密度に統一した数値の解釈には注意してください。

## English

[Compare hover times](https://muratataturo.github.io/IAEA/examples/?study=rotor&lang=en) · [Check hub spacing](https://muratataturo.github.io/AircraftPlot/examples/?study=rotor&design=w81594769&rotor=layout&lang=en) · [Replay a thermal field](https://muratataturo.github.io/IAEA/examples/?study=rotor&design=w80798339&rotor=battery&cell=compact&step=60&lang=en)

### Hover comparison

Use the [ideal momentum balance](https://ntrs.nasa.gov/api/citations/19970005490/downloads/19970005490.pdf#page=46) in still air, outside ground effect. Set A = 4π(D/2)², T = mg, induced speed v = √(T/(2ρA)), and ideal power P = Tv in watts. Use g = 9.80665 m/s² and ρ = 1.225 kg/m³. Creative Mode evaluates its standard atmosphere at the selected altitude. At sea level the two density values agree within one part per million.

For energy E in Wh, the fixed-factor estimate is 60E × 0.72 × 0.80 / P minutes. The alternative uses an empirical ratio z = P × published minutes / (60E). It combines the effects of energy reserves, electronics, rotor loading and conversion losses. It cannot identify motor efficiency. Fit logit(z) = a + b ln(m / 1 kg) by least squares on the other timed aircraft. The exported JSON contains every training ID, coefficient and mass range. The median comparator uses the same training split. A new estimate for an aircraft with no published hover time uses all ten timed rows.

| Ten standard cases | Mean absolute error | Mean absolute percentage error | Worst absolute percentage error |
| --- | ---: | ---: | ---: |
| Fixed factor 0.576 | 18.94 min | 72.86% | 155.15% |
| Median ratio | 5.39 min | 23.30% | 49.44% |
| Leave one aircraft out, mass model | 2.99 min | 13.40% | 36.19% |

This small single-manufacturer sample also informed the model choice. Held-out estimates can still have large errors, particularly for Spark. Different payloads, ambient conditions and shutdown rules affect the reference times. Mini 4 Pro and Flip use the 249 g upper bound. T40 spraying at 90 kg and spreading at 101 kg, plus dual-battery FlyCart 30 at 95 kg, are separate extrapolations. No observation from that aircraft enters its fit. Spraying and spreading power are not modeled separately.

### Cell formats and finite elements

Both candidate families carry the same specific energy. Preserve gross mass and hover power while the residual airframe mass changes. Every case uses the fixed FM and efficiency for five minutes of hover followed by ten minutes of passive cooling. No time estimate from the regression enters this load. The 5 m/s editor speed is just a forward-flow reference.

- Standard cells use 70 g, 25 mL, 4.5 Ah, 3.6 V, 12 mΩ, 25 A and UA 0.08 W/K. The illustrative 10 g cell scales capacity, current and volume by 1/7, resistance by 7 and contact conductance by (1/7)^(2/3). Both include 25% installation overhead and 20% charge reserve. Nominal mass and volume budgets are 45% of gross kg and 0.25 L per kg. A constant-voltage model omits chemistry, switching, harness details and aging.
- Enumerate allowable series and parallel counts under the electrical and lumped thermal constraints. Evaluate distinct total counts in mass order, resolving ties by smaller series count. At fixed total count and power an accepted factorization gives the same cell current and thermal drive. Stop at the first count passing 50 °C with transient conduction. Seven standard formats exceed the budgets. Six standard and thirteen compact models pass, with two additional rejected 3D trials.
- Resolution 24 gives 9,050–20,952 tetrahedra per idealized solid. Use 150 W/(m·K), 900 J/(kg·K) for the solid and 1,000 J/(kg·K) for the cells. Start at 25 °C with ambient 15 °C, external film 25 W/(m²·K), centered lateral contact at 42% length, and a 5 s maximum step. Each selected case has 180 increments. Across 19 cases, the maximum segment-end difference against an independent SciPy BDF calculation is below 0.000113 K for the cell group and 0.000486 K at any solid node. These measure time-integration differences on the same mesh.
- Transfer nodal temperatures at 150, 300 and 900 s into a free, geometrically nonlinear thermal deformation solve with E = 70 GPa, ν = 0.3 and α = 23 µm/(m·K). Check the Cauchy stress and nodal balance from each exported VTK. The 57 solutions contain no aerodynamic or thrust loads. Four free elastic modes per geometry use homogeneous mass. The narrow arms, body and motors are schematic. Rotating blades do not form part of the load-bearing solid.

### Reproduce

From the repository root after installing the development dependencies, use the matching module name. For AircraftPlot replace `iaea.creative` with `aircraftplot.creative`.

~~~sh
python -m iaea.creative.rotor hover
python -m iaea.creative w78723066 --save inspire.json
python -m scripts.benchmark_rotor results --archive rotor.zip
python -m iaea.creative.volume.hybrid.sizing selected --input results/w80798339/compact.json
python -m pytest tests/test_rotor.py
~~~

[Inputs and CSV files](https://muratataturo.github.io/IAEA/examples/rotor/examples.zip) include 26 portable JSON files and both trial tables. [Analysis archive](https://github.com/muratataturo/IAEA/releases/tag/v1.10.0) stores the grids, mode shapes, accepted cell histories, free deformations, stress checks and candidate logs in `rotor.zip`. Inspect `w80798339/compact/mission/solid.vtk.series` and `compact/stress-002.vtk` at hover end. Machine-readable references live under `creative/data/multirotors.json` in each package.

### Archive compatibility

The original 12,288-run batch retains the input hash from v1.8. Its 13 superseded records carry a warning. The old 10.2 m fixed-wing Inspire example only tests time resolution. Select `--archived` with the catalog CLI, volume screen, prism survey or transient sizing command to reproduce the historical inputs. To compare the old and current editor use [the numerical exercise](https://muratataturo.github.io/IAEA/?creative=w78723066&snapshot=v1.8&lang=en) and [the updated reference](https://muratataturo.github.io/IAEA/?creative=w78723066&lang=en).
