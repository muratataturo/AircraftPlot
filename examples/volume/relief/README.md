# 慣性リリーフと搭載位置の実験

[12条件を比較](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=relief) · [左右に5 tずつ載せて3D解析](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=fin85p&lang=ja&plot=movement&fem=%7B%22steps%22%3A2%2C%22pressurePa%22%3A12000%2C%22support%22%3A%22inertia%22%2C%22inertiaKg%22%3A233000%2C%22skinThicknessMm%22%3A2%2C%22payloadKg%22%3A10000%2C%22payloadLayout%22%3A%22pair%22%2C%22payloadXPct%22%3A52%2C%22payloadYPct%22%3A48%2C%22payloadZPct%22%3A26%2C%22payloadRadiusPct%22%3A8%7D) · [English](#english) · [全12条件のVTKと入力](https://github.com/muratataturo/IAEA/releases/download/v1.6.0/inertia-relief.zip)

総質量を固定し、内部から取り分けた10 tをどこに載せるか変えます。3D画面の「荷重と支持」で、固定支持と慣性リリーフを選べます。翼幅方向のグラフは変形前の y 座標で41区間に分けた節点質量と符号付きの荷重です。外力と慣性力が機体全体で釣り合っても、それぞれの区間では差が生じ、その差が内部に伝わります。

## 条件と読み方

- [尾翼・ナセル付きの研究形状](../vertical/)に対するSU2 Eulerの圧力係数を固定します。M 0.85、迎角2.5°、横滑り角 +3°、推力なし。動圧を12 kPaに換算した教材と、元の51,245.11875 Paで比較します。荷重は初期面の法線方向に作用し、変形による流れの変化は含みません。
- 圧縮性Neo-Hookeanの中実体98,065四面体と、外面に密着させた厚さ2 mmの等方性超弾性膜を使います。どちらもE = 70 GPa、ν = 0.3。外板密度2,700 kg/m³、計算上の外板質量は12,455.09 kgです。静荷重を2段階に分けます。内部の骨組み、燃料の移動、外板単体の曲げ、衝撃、振動は含みません。
- 「中央固定」は2,167節点の変位をゼロにした基準です。静的な圧力荷重には質量分布が影響しません。ほかの5条件では総質量を仮に233,000 kgとし、外板と搭載質量を引いた残りを内部体積に一様に配分します。固定点がないため、変位から全体の並進と微小な剛体回転成分を除きます。支持を変えた比較では座標系も変わります。
- 前後・左右・上下の順に機体を囲む直方体内の位置を指定します。胴体は (48, 0, 30)、主翼側は (52, ±48, 26)。x、zは最小0%、最大100%、yは左端−100%、中央0%、右端100%です。半径は最長辺の8%。節点の位置と体積に応じて配り、実際の搭載質量の重心を画面に表示します。
- 最大変位は全節点でのベクトルの長さの最大値です。左右端の値は各半幅の外側1%にある節点の鉛直変位の算術平均です。面積平均の[左右82断面](sections.csv)とは取り方が異なります。

| 条件 | 最大変位 mm | 左端 z mm | 右端 z mm | 内部最大 MPa | 外板最大 MPa |
| --- | ---: | ---: | ---: | ---: | ---: |
| 12 kPa・中央固定 | 95.34 | 90.19 | 67.08 | 19.03 | 23.79 |
| 一様な内部 | 78.92 | 74.65 | 70.77 | 17.10 | 21.16 |
| 胴体に10 t | 79.19 | 74.91 | 70.98 | 17.15 | 21.23 |
| 左右に5 tずつ | 77.75 | 73.46 | 67.96 | 16.40 | 20.31 |
| 左に10 t | 74.41 | 69.62 | 70.69 | 16.16 | 20.01 |
| 右に10 t | 82.69 | 78.45 | 65.98 | 17.03 | 21.09 |
| 元の動圧・中央固定 | 406.93 | 384.68 | 286.21 | 81.24 | 101.52 |
| 一様な内部 | 336.91 | 318.48 | 301.95 | 72.99 | 90.33 |
| 胴体に10 t | 338.08 | 319.60 | 302.83 | 73.20 | 90.59 |
| 左右に5 tずつ | 331.92 | 313.38 | 289.98 | 70.02 | 86.67 |
| 左に10 t | 317.66 | 296.98 | 301.64 | 69.00 | 85.40 |
| 右に10 t | 353.02 | 334.69 | 281.50 | 72.71 | 89.99 |

左右差には横滑り、荷重、格子と質量の離散化が影響します。数値を実機の最適な搭載位置や安全性の判断に使うことはできません。実際の構造剛性、質量分布や機動条件は仮定と異なります。

## 計算方法と独立検算

各要素の質量を節点に等分します。球状の搭載領域では内部節点質量に `max(0, 1 − (距離/半径)²)²` を掛け、領域ごとに指定質量へ正規化します。各領域で正の重みが4節点以上必要です。鏡像のペアでは左右それぞれに総搭載質量の半分を配ります。

1. 節点質量を m、重心からの位置を r、節点外力を f とし、全節点の和から並進加速度 a = Σf / Σm を求めます。慣性テンソル I = Σm[(r·r)1 − r⊗r] を用い、I α = Σ(r×f) から角加速度を求めます。
2. 各節点に −m(a + α×r) を加えます。有限変形時は変形後の腕の長さと慣性を試行ごとに更新します。初期の角速度はゼロと仮定します。熱応力だけの場合、外力と加速度はゼロでも内部に熱ひずみが生じます。
3. 線形化した補正系の6自由度を一時的に拘束し、質量で重み付けした並進と回転の成分を取り除きます。慣性荷重を一時固定した仕事でステップ幅を選び、全節点で残差を検査します。慣性の接線は近似です。加速度は各静的な釣り合いに対応し、飛行時間の積分はしません。
4. [独立検算](../../../scripts/verify_relief.py)はVTKの格子と変位から変形勾配、応力、膜厚方向の伸び、内力、エネルギーをNumPyで再構築します。外圧と質量配分も再計算します。[検算表](checks.csv)の節点力相対誤差は全条件で 8×10⁻⁷ 未満、自由状態で 7×10⁻⁸ 未満です。分母は外力全成分のL2ノルムです。応力の再構築と力の釣り合いは同一離散モデルの検査です。

[全条件の集計](comparison.csv) · [入力差分](recipes.json) · [実装](https://github.com/muratataturo/IAEA/blob/master/iaea/creative/volume/relief.h) · [慣性リリーフの考え方と仮定](https://docs.software.vt.edu/abaqusv2026/English/SIMACAEANLRefMap/simaanl-c-inertiarelief.htm)

リポジトリ直下から実行します。AircraftPlotではモジュール名の `iaea` を `aircraftplot` に置き換えます。

```sh
python -m pip install '.[dev]'
d=examples/volume/vertical
python -m iaea.creative.volume --read "$d/fin85p.json" --stl "$d/loads.stl" \
  --tetra "$d/loads.tet" --set pressurePa=12000 --set support=inertia \
  --set inertiaKg=233000 --set skinThicknessMm=2 --set steps=2 \
  --set payloadKg=10000 --set payloadLayout=pair --set payloadXPct=52 \
  --set payloadYPct=48 --set payloadZPct=26 --set payloadRadiusPct=8 \
  --vtk both --sections both.csv --save both.json
python -m scripts.benchmark_relief run calculations
python -m scripts.verify_relief calculations/scaled-both
python -m scripts.benchmark_relief study calculations --output tables
python -m scripts.benchmark_relief package calculations --output inertia-relief.zip
```

## English

[Open all twelve cases](https://muratataturo.github.io/AircraftPlot/examples/?lang=en&study=relief) and switch between two pressure scales, then choose a restraint and payload. The three links open the same inputs in the 3D solver. The original CP comes from the [full-span Euler study with a vertical tail](../vertical/). The smaller pressure scale changes only the applied loads. The central clamp provides a separate reference. Free cases use instantaneous translational and angular acceleration with zero spin. The assumed 233 t includes a 2 mm bonded skin and either zero or 10 t of distributed payload. The remaining core has a uniform effective density.

The tables above give peak displacement magnitude, signed vertical motion averaged over nodes in the outer 1% on each side, then peak core and membrane stresses. The 82 section results use area averages. The 41 load bands sum actual nodal values. The mesh, structural idealization and assumed mass distribution affect the comparisons. The exercise does not determine a safe payload, a flight trajectory or real aircraft strength.

Run the commands above from the repository root or unpack the [fields and inputs](https://github.com/muratataturo/IAEA/releases/download/v1.6.0/inertia-relief.zip) and run the verification and study commands on that directory. The verifier uses meshio and NumPy to check the exported fields independently of the WebAssembly solver. VTK includes applied and inertial nodal forces in N and total and payload nodal masses in kg. In `comparison.csv`, the left and right mass columns refer to payload alone, and centre-plane nodes contribute half to each side.
