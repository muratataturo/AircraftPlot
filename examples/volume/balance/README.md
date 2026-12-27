# 揚力が重量に一致する迎角を求める

[IAEAで3格子を比較](https://muratataturo.github.io/IAEA/examples/?study=balance&run=box-32&field=membrane&gain=20&compare=1&lang=ja) · [AircraftPlotで電動機案を回転](https://muratataturo.github.io/AircraftPlot/examples/?study=balance&run=evlift-48&field=pressure&lang=ja) · [試行ごとの値](comparison.csv) · [照合結果](checks.csv) · [English](#english)

**総質量を固定して、たわんだ機体の揚力が重量と一致する迎角を探します。** 毎回、変形前の同じ形から定常の3次元圧縮性Euler流れを解き直します。表面圧力で自由支持の機体を変形させ、流体格子も動かします。力とたわみが収束した結果だけを迎角の探索に使います。

## まず試す

1. 3格子の「外板応力」で翼端や翼の接合部を回転させてください。色の範囲と視点を揃えて表示します。表示倍率は図の変形量だけに作用します。キーボードは矢印で回転、+ と − で拡大縮小、0 で視点を戻します。
2. 32分割のボックス翼は質量25,620 kg、必要な揚力251,246.37 Nです。5回目の迎角6.19517°で揚力差が約+1.12 Nになります。同じ条件で24分割は7.69492°、48分割は6.75619°です。格子を変えると翼厚や隙間の近似も変わります。**探索の誤差が小さくても、格子収束を示すことにはなりません。**
3. 黄色の点は重心、白い輪は圧力場と重心の高さを変えずにピッチモーメントが消える位置です。32分割では重心まわりに約+242 kN·mが残ります。白い輪は約0.741 m前方です。これは重心位置の感度を示す目印です。搭載物を移動したときは圧力と変形を解き直してください。
4. 「この条件で解き直す」からCreative Modeに進みます。上限を4°に設定して「迎角を探索」を選んでください。3〜4°ではこの重量に届かず、採用値が空欄のまま2試行の履歴が残ります。上限を10°に戻すと再計算できます。自分の設計、閉じたSTLや対応するEG3・TET4の組でも利用できます。

## 計算結果

全22条件のうち22条件が揚力の許容差±0.2%に入りました。収束した迎角の試行は109回です。変形した表面の圧力を別に積分し、すべての試行について力と重心まわりのモーメントを照合しました。無次元差の最大値は1.30e-14でした。

| 事例 / case | M | 総質量 kg | 流体要素 | TET4 | 迎角 ° | 揚力差 N | 変位 mm | 外板 MPa | My(CG) N·m |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [box-24](https://muratataturo.github.io/IAEA/examples/?study=balance&run=box-24&lang=ja) | 0.35 | 25,620 | 105,102 | 7,674 | 7.69492 | +0.8838 | 0.9545 | 2.127 | +3.7696e+05 |
| [box-32](https://muratataturo.github.io/IAEA/examples/?study=balance&run=box-32&lang=ja) | 0.35 | 25,620 | 136,996 | 12,506 | 6.19517 | +1.118 | 1.254 | 2.995 | +2.4154e+05 |
| [box-48](https://muratataturo.github.io/IAEA/examples/?study=balance&run=box-48&lang=ja) | 0.35 | 25,620 | 224,406 | 27,976 | 6.75619 | +1.607 | 1.896 | 5.072 | +1.8891e+05 |
| [bwb-24](https://muratataturo.github.io/IAEA/examples/?study=balance&run=bwb-24&lang=ja) | 0.35 | 379,783.5 | 84,662 | 4,950 | 4.89430 | +19.66 | 1.435 | 0.6323 | -3.6109e+06 |
| [bwb-32](https://muratataturo.github.io/IAEA/examples/?study=balance&run=bwb-32&lang=ja) | 0.35 | 379,783.5 | 111,430 | 9,260 | 4.53497 | +14.02 | 0.4222 | 0.3654 | -8.8657e+06 |
| [bwb-48](https://muratataturo.github.io/IAEA/examples/?study=balance&run=bwb-48&lang=ja) | 0.35 | 379,783.5 | 163,258 | 20,042 | 4.54423 | +17.09 | 0.8193 | 0.378 | -9.2189e+06 |
| [evlift-24](https://muratataturo.github.io/IAEA/examples/?study=balance&run=evlift-24&lang=ja) | 0.25 | 3,843 | 96,660 | 5,376 | 4.78892 | +0.1627 | 0.3258 | 0.6431 | +7784.4 |
| [evlift-32](https://muratataturo.github.io/IAEA/examples/?study=balance&run=evlift-32&lang=ja) | 0.25 | 3,843 | 119,846 | 8,868 | 3.73063 | +0.1638 | 0.5192 | 1.12 | -14509 |
| [evlift-48](https://muratataturo.github.io/IAEA/examples/?study=balance&run=evlift-48&lang=ja) | 0.25 | 3,843 | 199,784 | 19,088 | 4.65419 | +0.1688 | 0.9846 | 1.366 | -8062.7 |
| [solar-24](https://muratataturo.github.io/IAEA/examples/?study=balance&run=solar-24&lang=ja) | 0.20 | 6.7 | 80,964 | 3,008 | 0.92027 | +3.789e-05 | 0.005244 | 0.05471 | +38.846 |
| [solar-32](https://muratataturo.github.io/IAEA/examples/?study=balance&run=solar-32&lang=ja) | 0.20 | 6.7 | 102,142 | 4,698 | 1.29230 | +1.802e-06 | 0.01649 | 0.09395 | -8.3838 |
| [solar-48](https://muratataturo.github.io/IAEA/examples/?study=balance&run=solar-48&lang=ja) | 0.20 | 6.7 | 140,682 | 8,388 | 0.95066 | +2.242e-05 | 0.01288 | 0.08398 | -14.293 |
| [freya-24](https://muratataturo.github.io/IAEA/examples/?study=balance&run=freya-24&lang=ja) | 0.25 | 3,600 | 90,096 | 5,238 | 2.54959 | +0.04435 | 0.2247 | 0.5683 | -56358 |
| [freya-32](https://muratataturo.github.io/IAEA/examples/?study=balance&run=freya-32&lang=ja) | 0.25 | 3,600 | 114,446 | 8,682 | 1.87404 | +0.0332 | 0.6322 | 0.9423 | -50175 |
| [freya-48](https://muratataturo.github.io/IAEA/examples/?study=balance&run=freya-48&lang=ja) | 0.25 | 3,600 | 180,196 | 19,554 | 3.05934 | +0.1165 | 0.7351 | 0.7962 | -4595.8 |
| [oa-a320-24](https://muratataturo.github.io/IAEA/examples/?study=balance&run=oa-a320-24&lang=ja) | 0.35 | 66,300 | 103,026 | 7,050 | 8.76925 | +4.11 | 0.6176 | 0.8483 | +3.761e+05 |
| [oa-a320-32](https://muratataturo.github.io/IAEA/examples/?study=balance&run=oa-a320-32&lang=ja) | 0.35 | 66,300 | 136,152 | 12,086 | 7.26641 | +3.801 | 2.139 | 1.681 | -1.2536e+06 |
| [oa-a320-48](https://muratataturo.github.io/IAEA/examples/?study=balance&run=oa-a320-48&lang=ja) | 0.35 | 66,300 | 207,392 | 26,754 | 7.58319 | +6.092 | 3.131 | 2.053 | -1.0606e+06 |
| [body-one](https://muratataturo.github.io/IAEA/examples/?study=balance&run=body-one&lang=ja) | 0.35 | 6,000 | 56,956 | 46,945 | 3.41081 | +0.2144 | 1.658 | 2.371 | -12742 |
| [bwb-pair](https://muratataturo.github.io/IAEA/examples/?study=balance&run=bwb-pair&lang=ja) | 0.35 | 379,783.5 | 123,906 | 14,849 | 4.96637 | +16.06 | 0.3246 | 0.305 | -3.8598e+06 |
| [crm-pair](https://muratataturo.github.io/IAEA/examples/?study=balance&run=crm-pair&lang=ja) | 0.85 | 233,000 | 233,925 | 91,474 | 0.93104 | +6.509 | 29.41 | 20.76 | +4.932e+06 |
| [fin85p-pair](https://muratataturo.github.io/IAEA/examples/?study=balance&run=fin85p-pair&lang=ja) | 0.85 | 233,000 | 343,828 | 98,065 | 0.73441 | +4.015 | 30.58 | 25.7 | +9.9128e+06 |

全試行の入力と計算値は [comparison.csv](comparison.csv) にあります。流体要素は体積格子のセル数、変位は全構造中の最大値、外板は弾性膜の最大ミーゼス応力です。

表の自動格子は機体の最大寸法を24、32、48に分割したものです。外部領域の倍率は8です。6設計のいずれも横滑り0°、搭載物は設計総質量の5%を左右に等分しました。搭載領域の中心は境界箱内の前後50%、左右±27%です。半径は機体の最大寸法の25%です。搭載物の分布を変えたときの違いは[慣性リリーフ](../relief/)も参照してください。

- A320は公開寸法から組み立てた概形です。電動垂直離着陸機にはローターや推進器の流れを加えていません。太陽電池機は低動圧の数値実験です。巡航条件、重量配分、外板厚は各例の仮定です。
- 表面適合格子の4例には別の表面と体積格子を使っています。揚力胴体と尾翼付き形状は横滑り3°です。CRMと尾翼付き形状には比較用の仮想質量を設定しました。実機の荷重・曲げ試験や[粘性流の揚力指定](../prisms/)とは条件が異なります。
- 揚力は風軸で評価します。鉛直荷重のスカラー条件だけを課しています。ピッチ、ロール、ヨー、横力、推力の釣り合いや動安定は未解決です。慣性リリーフで構造の残差が小さくなっても、機体の合力やモーメントは残り得ます。
- 粘性、境界層、摩擦、実機の剥離・失速を表すモデルはありません。粗い格子と数値散逸のため、圧力抗力が非常に大きい例があります。この抗力を燃費や電力の実測値として使わないでください。中実の構造と弾性膜は実機の桁や継手を簡略化した教材です。強度保証や飛行可否の判定には使えません。

## Pythonで再現する

パッケージの `[euler]` 追加依存を入れます。以下はIAEAの例です。AircraftPlotではモジュール名の `iaea` を `aircraftplot` に置き換えます。出力先は未使用のディレクトリを指定してください。

```sh
python -m pip install ".[euler]"
python -m iaea.creative.volume.paired box-mesh --key box --grid 32
python -m iaea.creative.volume.matched box-mesh/body.eg3 box-mesh/loads.tet box-run \
  --mass-kg 25620 --lower 3 --upper 10 --mach 0.35 --static-pa 101325 \
  --set skinThicknessMm=1.2 --set payloadKg=1281 --set payloadLayout=pair \
  --set payloadXPct=50 --set payloadYPct=27 --set payloadRadiusPct=25
```

- `paired` は `--key box` の代わりに `--read design.json` または `--stl wing.stl --unit m --area-m2 61` を受け取れます。面積は元の機体の基準翼面積に合わせます。外板と搭載物を差し引いた後の内部質量は正でなければなりません。
- `balance.json` に入力、全試行、採用した0始まりの番号と状態、`balance.csv` に計算済みの値を保存します。`trial-04/final/` の `flow.vtk`、`skin.vtk`、`solid.vtk` をParaViewなどで開けます。`coupling.json` に流体格子、変位、力、重心、要素の健全性の検査値があります。
- `matched` のみ採用します。端点が同符号なら `unbracketed`、試行上限に達したら `limit`、新しい迎角を識別できないときは `resolution`、連成または入力に起因する計算失敗は `failed` です。範囲外へ外挿しません。端点が同符号でも途中に解がある可能性は残ります。
- 両リポジトリの [IAEAリリース](https://github.com/muratataturo/IAEA/releases/tag/v1.13.0) と [AircraftPlotリリース](https://github.com/muratataturo/AircraftPlot/releases/tag/v1.13.0) に `balance-事例名.zip` を掲載しています。各ZIPに入力と全迎角の最終場、再現用のコマンド、SHA-256一覧を収録しています。

## English

[Compare three box-wing grids](https://muratataturo.github.io/AircraftPlot/examples/?study=balance&run=box-32&field=movement&compare=1&gain=100&lang=en) · [Inspect the CRM loads](https://muratataturo.github.io/IAEA/examples/?study=balance&run=crm-pair&lang=en)

Choose the incidence that supports a specified gross weight on a freely deforming aircraft. For an editable design, compare results over three meshes, then use the replay link to change the mass or angle interval. The dimensional quantities use SI units except where a column explicitly specifies mm, MPa or degrees. The controls synchronize camera, scale and deformation gain in the three-grid view. The yellow marker is the mass centroid. The white ring indicates the zero-pitch location with frozen aerodynamic loading and unchanged CG height.

### Equations and acceptance

1. Set `W = m × 9.80665`, `q = 0.7 p M²` and `CL* = W / (q S)`. Each angle starts with the original 3D geometry. Solve the steady compressible Euler equations with the Roe flux and a reflected wall state. The default runs use the same inviscid solver in the browser and in Python. The inner residual tests require relative and maximum errors below 10⁻⁶ plus conservation and force-history checks.
2. Transfer pressure using the moving wall normals and areas. Match the nodal load resultants to within 10⁻⁹ in the normalized force check. Solve the [free-body nonlinear TET4 and bonded membrane model](../equilibrium/) with a compressible neo-Hookean law, 70 GPa modulus and inertia relief. Include payload and skin in the specified mass and close the budget to 10⁻⁸ relative.
3. Move the fluid grid using the interface displacement, then repeat. Check element orientation and mesh quality. Require a maximum gap of 0.05 mm or less **and** a relative L2 gap at most 10⁻⁴. Changes in CL, CD and CMy must each be at most 10⁻⁵.
4. Use only settled trials. Evaluate `e = (q S CL − W) / W`. Try the endpoints first and keep a sign-changing bracket. Bound each secant step between 4% and 96% of the remaining interval. Round proposed angles to 10⁻⁷ degree. The default acceptance is `|e| ≤ 0.002` within ten trials. There is no claim of uniqueness. Failed or incomplete searches do not return a selected load case.
5. Resolve the inertia-relief force in wind axes and check lift and pressure drag against the flow coefficients. With x downstream, y spanwise and z up, transfer the moment by `My(CG) = My(O) + (xCG − xO) Fz − (zCG − zO) Fx`. For nonzero Fz the diagnostic CG shift is `−My(CG) / Fz`. Repositioning mass calls for a new coupled solve.

The full study uses assumed masses, supports and elastic properties. The automatic meshes change how thin wings and gaps are represented. Each fitted geometry is a separate example. The variation between meshes combines geometry and discretization effects. It cannot establish an uncertainty bound. All four fitted cases and the six automatic designs omit viscous and propulsive forces. Large numerical pressure drag can dominate on these meshes. A lift match alone gives neither trim nor flight performance, stall margin or structural certification.

### Replay and verification

Install `.[euler]` in a checkout. Run the two Python commands above for a box wing or follow `README.txt` in one of the release archives. Substitute `aircraftplot` for `iaea` in AircraftPlot. In the box-wing example the fifth trial, `trial-04`, satisfies the constraint. The original mesh and tetrahedra travel with all trial fields in the archives. Automatic cases also include a Creative Mode `design.json`. The comparison CSV identifies the selected row. Only that row supplies the interactive surface in the gallery.

The benchmark runs from a checkout with `.[dev]`. Choose scratch directories outside this repository. The complete calculation can require hours and several GB. Omit `--cases box-32` on all three lines for the full study.

```sh
python -m scripts.benchmark_balance ../work --cases box-32
python -m scripts.benchmark_balance ../work --cases box-32 --phase check
python -m scripts.benchmark_balance ../work --cases box-32 --phase package \
  --out ../study --assets ../archives
```

The check rebuilds the automatic grids and the sequence of proposed angles. It independently integrates pressure on the deformed surface, shifts moments to the mass centroid, and reconstructs the structural and inertial loads from the saved fields. The site publisher verifies the field lengths, hashes, connectivity, extrema, tables and selection rule. The small gallery buffers contain seven little-endian float32 values per wall node (x, y, z, ux, uy, uz in metres and Cp), then three uint32 indices per triangle and one float32 membrane von Mises stress in MPa per triangle.
