# NASA CRM の翼面圧力を2つの風洞と比較する

[NTFと全幅CFD](https://muratataturo.github.io/IAEA/examples/?study=pressure&tunnel=ntf&level=131&point=2&match=lift&eta=0.603&lang=ja) · [2施設で差が最大の位置](https://muratataturo.github.io/AircraftPlot/examples/?study=pressure&tunnel=ames&level=131&point=2&match=lift&eta=0.502&tap=128&side=upper&lang=ja) · [測点を間引いたときの圧力積分](https://muratataturo.github.io/IAEA/examples/?study=pressure&tunnel=ntf&level=131&point=2&match=lift&eta=0.502&tap=127&side=upper&strips=1&lang=ja) · [English](#english)

同じ揚力でも、翼のどこに圧力がかかるかは変わります。主翼と胴体の定常 RANS と、NASA Langley の National Transonic Facility（NTF 197）および NASA Ames の 11 ft 風洞（216）を、マッハ数 0.85、平均空力翼弦レイノルズ数約500万で比較します。CFD は左右の翼を含む全幅モデルです。尾翼、ナセル、風洞の支持装置、計測時の弾性変形は含みません。

[この計算の空気力を使って、同じ位置で翼の曲げを調べる](https://muratataturo.github.io/IAEA/examples/?study=quadratic&eta=0.502&side=right&order=10&lang=ja) · [構造解析の条件](../quadratic/)

## 試してほしい操作

1. [半翼幅60.3%の断面](https://muratataturo.github.io/IAEA/examples/?study=pressure&tunnel=ntf&level=131&point=2&match=lift&eta=0.603&lang=ja)で、同じ揚力係数と同じ迎角を切り替えます。圧力係数 Cp が負になるほど図では上に来ます。丸が上面、四角が下面、短い縦線が試験間の範囲です。3D 表示では計算値と、測点だけの差を切り替えられます。
2. [前縁近くの測点](https://muratataturo.github.io/IAEA/examples/?study=pressure&tunnel=ames&level=131&point=2&match=lift&eta=0.502&tap=128&side=upper&lang=ja)で NTF と Ames を切り替えます。半翼幅位置 η、面、翼弦位置 x/c を照合します。相手の表に同じ位置がなければ同じ断面・面で一番近い測点を開き、移動を明示します。施設間の集計に代替点は入りません。
3. [半翼幅39.7%の断面](https://muratataturo.github.io/AircraftPlot/examples/?study=pressure&tunnel=ntf&level=131&point=2&match=lift&eta=0.397&strips=1&lang=ja)で積分区間を動かします。上面では x/c 0.10 と 0.70 の間に共通測点がありません。窓の中に圧力孔がなくても、両側からの直線補間で積分値は出ます。図の点と「最大測点間隔」を一緒に見てください。
4. 格子 131 の採用点から「この計算の荷重でFEM」を開くと、同じ流体解で求めた[三次元の構造応答](https://muratataturo.github.io/IAEA/examples/?study=prisms&run=sa-cl-131&lang=ja)に移ります。構造へは計算の壁面圧力、せん断、法線方向の粘性応力を渡します。風洞の疎な測点は検証用です。

## 比較できた範囲

[6つの計算点](../lift/comparison.csv)のうち、各格子で CL = 0.500 ± 0.0005 に入った点です。計算で実際に得た CL に各試験を合わせました。平均絶対誤差（MAE）と二乗平均平方根誤差（RMSE）は Cp の無次元量です。

| 格子 | セル数 | CL | NTF MAE | NTF RMSE | Ames MAE | Ames RMSE |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 222 | 159,744 | 0.499884 | 0.04921 | 0.08386 | 0.05212 | 0.09461 |
| 131 | 425,984 | 0.499664 | 0.06752 | 0.10098 | 0.06969 | 0.10906 |

格子の間引き方向が異なります。セル数が多い方で圧力の誤差が小さくなるとは限りません。これだけでは格子収束も格子の優劣も確定できません。

- NTF の比較対象は213点です。230位置から欠測5点（−888）と前縁・後縁の12点を除きます。
- Ames は各状態の245行から同じ座標と面で重なる15組をそれぞれ単純平均し、同じく端点12点を除いた218点です。平均前の値も `duplicates` に残しています。
- 両方にある内部の209点だけで比べると、格子 131 の採用点で CFD の MAE は NTF 0.06727、Ames 0.07107 でした。Ames と NTF の差の絶対値は中央値0.00606、平均0.01850、最大0.72642でした。最大は η = 0.502、上面 x/c = 0.01 で、NTF −0.59287、Ames +0.13354、CFD −0.49497 です。この差の原因や計器の不確かさは、2つのデータだけでは特定できません。

## 測点の密度と断面荷重

両施設で全9断面の上下を外挿なしで扱える x/c = 0.04〜0.85 を初期区間にしています。各面の値を直線で結び、端を切って厳密に積分します。ξ は水平投影した翼弦上の x/c です。

```text
I(a,b) = ∫[a,b] (Cp_lower − Cp_upper) dξ
```

I は選んだ区間の単位翼幅あたり上向き圧力荷重を、動圧と投影翼弦長の積で割った値です。粘性力、区間外や他の断面の荷重は含みません。全機の揚力係数に置き換えることはできません。

格子 131 の採用点で η = 0.502 を選ぶと、同じ CFD を全断面点で積分した値は0.47667、共通測点に間引くと0.52417となります。差は +0.04749 です。同じ測点の NTF は0.50819、Ames は0.49454です。CFD を間引いた影響は、風洞データの補正量には使っていません。最大測点間隔には、積分に使った元の点の間隔を使います。

## データと手順

- [NASA CRM の試験検索](https://commonresearchmodel.larc.nasa.gov/experiment-results-search/)で Wing/Body のみを使います。[実験装置の説明](https://commonresearchmodel.larc.nasa.gov/home-2/high-speed-crm/experimental-approach/model-description/) と [Rivers・Dittberner, AIAA 2010-4218](https://ntrs.nasa.gov/citations/20100025544) を参照。使用した力・モーメントの表と圧力ファイルは、各施設の「測点の照合手順」から開けます。
- [Doriski, AIAA DPW-8 WG3, 2026年6月の研究会発表, 31枚目](https://www.aiaa-dpw.org/presentations/workshop2026/216-Doriski-DPW8-WG3-LHX-Presentation.pdf#page=31)で Classic DPW として列挙された6試験を選びました。ここでは定常の値のみを扱い、非定常バフェットの解析や再現はしていません。
- [Vassberg ほか, AIAA 2010-4547, 図4](https://ntrs.nasa.gov/api/citations/20100025833/downloads/20100025833.pdf#page=20)の WBL をインチから m に換算して圧力断面を切ります。η の丸め値から距離を逆算しません。各断面の前縁と後縁から投影翼弦を算出し、上面・下面を別々に補間します。
- [DPW4 の基準値](https://www.aiaa-dpw.org/Workshop4/wind_tunnel_data_4.html)は CL = 0.5 の二次補間です。一方、ここでは実際の計算条件に対して試験ごとに線形補間します。抗力差の1カウントは CD 0.0001 です。

力の CSV と圧力の ZIP は試験番号・記録番号で対応させます。補正済みの迎角と揚力係数には NTF の `AWALL`、`CLWALL`、Ames の `ALPWICS`、`CS2S_CL` を使います。Re は両施設で CSV の `CREYN`（百万単位）を使用しています。Ames の圧力ファイル先頭の約8.06は、1 ft あたりの値として平均空力翼弦 7.447 in を掛けると約500万に相当します。

迎角0.9〜3.6°にある連続記録のうち、目標を挟む2点を使い、試験間は等重みです。範囲外の試験は外挿しません。CFD の迎角 2° に対しては各施設で1試験のみです。CFD の壁の辺を切ってから翼弦方向に補間する方法と、四角形上の座標を逆算して双一次補間する方法を照合しました。6解の最大差は Cp 0.000114 未満です。これは投影方法の比較で、流体モデルの精度を保証するものではありません。

| ファイル | 内容 |
| --- | --- |
| [共通209点](shared.csv) | 同じ η、面、x/c の圧力と差。両施設の配列番号を収録 |
| [積分](strips.csv) | 全計算点、両照合条件、9断面。範囲を変えた結果はブラウザで出力 |
| [NTF](taps.csv) · [Ames](ames-taps.csv) | 計算値、試験別の値、平均、差、欠測・端点の区別 |
| [NTF](weights.csv) · [Ames](ames-weights.csv) | 参照した2つの記録番号と後側の重み、補間後の係数 |
| [NTF](comparisons.csv) · [Ames](ames-comparisons.csv) | 断面別と全点の等重み統計 |
| [NTF](observations.json.gz) · [Ames](ames-observations.json.gz) | 57状態と47状態の記録、圧力、位置、入力 URL、SHA-256 |
| [IAEA版](https://github.com/muratataturo/IAEA/releases/download/v1.15.0/crm-pressure.zip) · [AircraftPlot版](https://github.com/muratataturo/AircraftPlot/releases/download/v1.15.0/crm-pressure.zip) | ParaView の全幅壁面、3D測点、8表、入力の記録、照合用ハッシュ |

## 再現と出力

ソースのルートで実行します。Python 3.11 以降と開発用依存関係を使います。配布済みデータから表と ParaView ファイルを作る場合は、SU2 や追加の風洞ファイルは不要です。

```sh
python -m pip install -e '.[dev]'
python -m pytest -q tests/test_pressure.py
python -m scripts.package_pressure crm-pressure.zip
```

ParaView で `vtk/131-02/comparison.vtm` を開くと、CFD 壁面と、同じ格子の右主翼に投影した共通測点の2ブロックを読み込めます。測点の表示には Extract Block と Glyph を使えます。測点は名目位置を CFD の断面へ写したもので、試験中に動いた模型の座標は含みません。

元の計算から検証する場合は、[IAEA](https://github.com/muratataturo/IAEA/releases/tag/v1.8.0) または [AircraftPlot](https://github.com/muratataturo/AircraftPlot/releases/tag/v1.8.0) の `lift-222.zip` と `lift-131.zip` を入手します。各 ZIP の `SHA256SUMS` を確認し、次の例では格子ごとに同名のフォルダーへ展開します。解析に必要なファイルは `lift.json` と各 `run-*/surface.csv`、`run-*/surface.vtu` です。

```sh
python -m zipfile -e lift-222.zip lift-222
python -m zipfile -e lift-131.zip lift-131
python -m scripts.benchmark_pressure --fetch nasa-tables rebuilt-pressure lift-222 lift-131
```

`--fetch` は指定した新規フォルダーに NASA の12ファイルを取得し、ハッシュを検証します。手元にある場合はこのオプションを外します。出力先には新しいディレクトリ名を使ってください。

## English

[NTF and full-span CFD](https://muratataturo.github.io/IAEA/examples/?study=pressure&tunnel=ntf&level=131&point=2&match=lift&eta=0.603&lang=en) · [Ames vs NTF](https://muratataturo.github.io/AircraftPlot/examples/?study=pressure&tunnel=ames&level=131&point=2&match=lift&eta=0.502&tap=128&side=upper&lang=en) · [Pressure integral](https://muratataturo.github.io/IAEA/examples/?study=pressure&tunnel=ntf&level=131&point=2&match=lift&eta=0.502&tap=127&side=upper&strips=1&lang=en)

The rigid CRM wing–body is at Mach 0.85 and chord Reynolds number near five million. This compares steady RANS with tunnel observations. The geometry excludes tail, nacelles, sting and tunnel deformation. Use the same lift or angle to align each of six CFD solutions independently with the two facilities. The FEM link appears for a solver state with a verified transfer of its own pressure, shear and normal viscous stress.

- [NASA CRM measurements](https://commonresearchmodel.larc.nasa.gov/experiment-results-search/) supply NTF 197 runs 44, 51, 53 and Ames 216 runs 126, 130, 133. The 2026 DPW-8 workshop talk linked above identifies the six classic runs on slide 31. This comparison does not simulate unsteady buffet.
- Join force and surface files by run and point. Interpolate adjacent observations in corrected angle or lift over the increasing branch from 0.9° to 3.6°. Average eligible runs with equal weight. At 2° only run 44 or 126 contributes. A separate [DPW4 fit](https://www.aiaa-dpw.org/Workshop4/wind_tunnel_data_4.html) evaluates the exact target CL of 0.5.
- The station distances come from the full-size wing buttock line (WBL) coordinates in the cited Figure 4, converted to metres. Cut both wings, split upper and lower surfaces and project onto each local chord. The independent bilinear quadrilateral calculation checks the transfer. A value of −888 is missing. Ambiguous edge taps are excluded. Fifteen coincident pairs in each Ames record receive one vote per location. Only 209 taps are interior and comparable across both facilities.
- The header table shows Cp statistics at each grid's near-target CL. For grid 131 the 209-tap MAEs are 0.06727 against NTF and 0.07107 against Ames. The largest tunnel difference occurs at η 0.502 and x/c 0.01 on the upper surface. Its cause cannot be identified here. The two grids use different directional coarsening and do not establish convergence.
- The integral uses lower minus upper Cp on the projected chord between shared bounds. The result is vertical pressure force per unit span normalized by dynamic pressure and projected chord, for that interval only. Compare the complete cut with the same calculation sampled at the shared taps. Large original gaps can span the entire interval. Sampling sensitivity is specific to this CFD solution.

Run the commands above from either source tree. The first block checks the snapshots offline and packages the data. Open a `comparison.vtm` in ParaView for the computed wall and the shared probes. The second block rebuilds from both v1.8.0 CFD archives and the twelve original NASA files. Omit `--fetch` to use existing files. Use new output directories. The numerical modules are `iaea.creative.volume.rans.pressure` and `aircraftplot.creative.volume.rans.pressure`.
