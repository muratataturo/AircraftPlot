# 搭載位置と全機の双方向連成

[IAEAで15条件を見る](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=equilibrium) · [AircraftPlotで箱翼機を試す](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=equilibrium&run=auto-box) · [3D格子、反復履歴と収束解](https://github.com/muratataturo/IAEA/releases/download/v1.7.0/equilibrium.zip) · [English](#english)

## 最初の実験

1. [左右に5 tずつ載せた機体](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=equilibrium&run=fin85p-pair)のグラフで「最大変位」を選びます。更新0は、変形前の壁面で解いた圧力を構造に一度だけ作用させた結果です。最大変位は155.292 mm、揚力係数は0.327841です。
2. スライダーを更新1〜4に動かします。流体格子を動かすたびに流れと構造を解き直しています。更新4の最大変位は142.800 mm、揚力係数は0.319711、流体と構造の壁面位置の差は最大0.00957 mmです。横軸の数は更新回数です。飛行時間や機体の振動を表すものではありません。
3. 「6条件で翼端の変位を比較」の表で「左側に10 t」と「右側に10 t」を順に押し、最大変位と翼端付近の鉛直変位を比べます。次に「この条件で連成を試す」を押し、**流れを計算** を選びます。初期流れの収束後に支持条件、外板厚、材料、総質量、搭載物を変更できます。軽い例から始めたい場合は[揚力胴体](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=equilibrium&run=body-one)を選んでください。
4. **双方向連成を実行** で更新を始めます。**連成後の変形と応力を見る** で、最終圧力とその面積ベクトル、材料と搭載条件を使って構造を再計算します。外板と内部応力、断面、翼幅方向の慣性力を確認できます。初期流れだけを使う場合は、更新前の **全機FEMで変形を解く** を選びます。

## 同じ機体で質量配分を変えた結果

[研究形状の出典と垂直尾翼の作り方](../vertical/)を参照してください。WBNPTVの流体は343,828四面体、内部は98,065四面体です。翼・胴体、ナセル、パイロン、水平・垂直尾翼を含みます。迎角2.5°、横滑り角＋3°、マッハ0.85、静圧101,325 Paの一定条件です。一次精度のRoe流束に鏡映壁を使います。

| 条件 | 初回の最大変位 mm | 収束時 mm | 左端のz変位 mm | 右端のz変位 mm | 内部最大 MPa | 外板最大 MPa |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 中央固定 | 196.482 | 180.041 | 170.012 | 128.570 | 42.219 | 50.111 |
| 一様な内部 | 159.065 | 146.211 | 138.060 | 132.838 | 41.611 | 45.127 |
| 胴体側に10 t | 159.814 | 146.896 | 138.713 | 133.393 | 41.684 | 45.309 |
| 左右に5 tずつ | 155.292 | 142.800 | 134.634 | 126.444 | 41.387 | 42.835 |
| 左側に10 t | 151.637 | 138.893 | 127.269 | 131.791 | 40.884 | 42.483 |
| 右側に10 t | 165.848 | 152.838 | 144.809 | 123.002 | 41.937 | 44.494 |

- 変位の最大値は全節点での変位ベクトルの大きさです。左右端は基準座標でそれぞれの半幅の外側1%にある節点の平均z変位です。応力はミーゼス相当応力です。
- 全条件で中実体の表面に厚さ2 mm、密度2,700 kg/m³の弾性膜を密着させています。内部と膜はともにE = 70 GPa、ν = 0.30、内部の材料は圧縮性Neo-Hookeanです。膜は面内に力を伝えます。外板単体の曲げ剛性、機内の桁やリブはありません。
- 中央固定では支持部が荷重を受けます。ほかの5条件では全節点が自由で、仮定した総質量233 tに外板と搭載物を含めます。内部の有効密度を調整し、変形後の節点座標で並進・角加速度を再計算します。スピンはゼロです。機体全体の並進と剛体回転を除いた座標系での変位を表示します。固定支持との数値比較には座標系の違いも含まれます。
- 搭載物は指定領域の節点に質量を配分します。ペアは設定質量を等分します。位置と半径は[入力一覧](recipes.json)に記録しています。姿勢は変えずトリムを取らないため、この横滑り条件で左右差が出ても実機の推奨配置とはいえません。
- [固定圧力の12条件](../relief/)は別のSU2 Euler計算を使用しています。変形の影響を調べる際はこの表の同じ行で初回と最終を比較してください。

## ほかの9条件

| 条件 | 流体四面体 | 内部四面体 | マッハ | 初回 mm | 収束時 mm | 壁面差 mm |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| body-one | 56,956 | 46,945 | 0.35 | 2.785866 | 2.779448 | 1.518e-05 |
| bwb-pair | 123,906 | 14,849 | 0.35 | 0.328460 | 0.328470 | 1.265e-05 |
| crm-pair | 233,925 | 91,474 | 0.85 | 137.653986 | 126.374806 | 8.125e-03 |
| auto-box | 136,996 | 12,506 | 0.35 | 1.528634 | 1.528352 | 6.251e-08 |
| auto-bwb | 111,430 | 9,260 | 0.35 | 0.528429 | 0.528439 | 1.214e-05 |
| auto-evlift | 119,846 | 8,868 | 0.25 | 0.737574 | 0.737731 | 2.052e-08 |
| auto-freya | 114,446 | 8,682 | 0.25 | 1.229628 | 1.229519 | 2.079e-08 |
| auto-oa-a320 | 136,152 | 12,086 | 0.35 | 1.335683 | 1.334932 | 4.333e-07 |
| auto-solar | 102,142 | 4,698 | 0.2 | 0.032593 | 0.032592 | 5.133e-11 |

自動格子の6条件は最長辺32分割、外部領域倍率8、迎角5°、横滑り0°、搭載量は設計質量の5%です。左右に等分した分布を使います。飛行条件、外板厚と質量は機体ごとの仮定です。A320は公開諸元から生成した概形です。eVTOLはプロペラ推力のない試算です。太陽電池機は低い動圧を与えるために静圧10 kPaを指定した数値実験です。自動格子では薄い翼や狭い隙間の表現が分割数に依存します。[18格子での比較](../paired/)も確認してください。

## 収束条件と検算

- 各段階で流れを定常まで解き、壁面の圧力と面積ベクトルを利用して、基準形状の内部と外板の変形を解きます。内部の変位は各回とも基準形状から計算します。コアと外板のエネルギーを基準形状で定義し、空気力は動いた壁面で積分します。荷重の分割数と外形の更新回数は別の値です。
- 壁面更新は最大10回です。位置の最大差0.05 mm以下、差の相対L₂ノルム10⁻⁴以下、CL、CD、CMyの各変化量10⁻⁵以下を同時に求めます。遠方境界は固定し、体積比0.2〜5の範囲を外れた流体格子は棄却します。未収束の場合は履歴だけを残し、最終連成解を作りません。
- [流体と壁面の検算](../../../scripts/verify_equilibrium.py)はEG3、VTK、変形後の倍精度座標と出力履歴を読み込みます。密度、速度と圧力からマッハ数を再構成し、壁面圧力から力とモーメントの6成分およびCL、CD、横力係数を積分します。遠方境界、全四面体の符号と体積比、構造との位置の差も確認します。
- [構造の検算](../../../scripts/verify_relief.py)は、VTKの変位から内部応力と膜の力を再構成します。ひずみエネルギーは主伸びから計算し、変形が小さいときの桁落ちを抑えます。質量分布と加速度から慣性力を求め、節点の釣り合いを検査します。これらの検算はCFDやFEMの本体を呼びません。
- 15条件で、空気力・モーメント係数の最大絶対差は1.488e-14、節点力の最大相対残差は3.124e-07でした。これは出力と数値実装の整合性です。空間離散化誤差、実機性能、疲労、破壊や失速の検証は含みません。非粘性流れのCDは燃費計算には使えません。

[数値比較](comparison.csv) · [全更新](steps.csv) · [独立検算](checks.csv) · [入力](recipes.json) · [全機の解析方法](../../../VOLUME.md)

## 再現手順

リポジトリのルートで、Python 3.11以降と未使用の出力先を使います。AircraftPlotでは `iaea.creative` を `aircraftplot.creative` に置き換えます。

```sh
python -m pip install -e '.[euler]' 'meshio>=5.3,<6'
d=examples/volume
python -m iaea.creative.volume.equilibrium "$d/euler/fin.eg3" "$d/vertical/loads.tet" paired-fin \
  --mach 0.85 --angle 2.5 --sideslip 3 --set steps=2 \
  --set support=inertia --set inertiaKg=233000 --set skinThicknessMm=2 \
  --set payloadKg=10000 --set payloadLayout=pair --set payloadXPct=52 \
  --set payloadYPct=48 --set payloadZPct=26 --set payloadRadiusPct=8
python -m scripts.verify_equilibrium paired-fin "$d/euler/fin.eg3"
```

全15条件の再計算には次のコマンドを使います。最後の集計時には検算も行います。

```sh
python -m scripts.benchmark_equilibrium solve calculations all
python -m scripts.benchmark_equilibrium study calculations tables
```

Pythonの `equilibrium.run` では `structure` 辞書に `support`、`inertiaKg`、`payloadKg` などを渡します。流れ、構成式、圧力は構造辞書から上書きできません。総質量0のEG3入力では密度から内部質量を求め、外板と搭載物を加えます。自動格子の画面には設計の総質量が初期入力されます。

## English

The comparison table shows left and right tip displacement, plus peak displacement magnitude, at the final wall update. Choose a row to load the matching study above.

[Explore all 15 cases](https://muratataturo.github.io/AircraftPlot/examples/?lang=en&study=equilibrium). Choose a model and metric, move the slider, then select **Try this case → Solve flow → Run two-way coupling**. Inertia relief computes the instantaneous accelerations required for a free airframe at zero spin. Changing the payload location redistributes inertia at constant gross mass. The clamp uses a different displacement reference.

The first table compares six treatments of the same full-span WBNPTV at M 0.85, α 2.5°, β +3°. The initial result applies the rigid-wall pressure once. The final result includes two-way feedback on the same mesh. With a 5 t payload on each side, peak displacement changed from 155.292 to 142.800 mm. These steady inviscid results use a filled core and a bonded membrane. They exclude trim, propulsion, unsteady flight, fatigue and failure. The idealized geometries and mass assumptions are for conceptual studies only.

Install the dependencies and use the commands above, or extract the [full archive](https://github.com/muratataturo/AircraftPlot/releases/download/v1.7.0/equilibrium.zip). Every case contains the initial EG3 mesh, the complete outer history and a `final/` folder with the converged fluid and structural fields. To check one downloaded result without re-solving the flow, run `python -m scripts.verify_equilibrium path/to/fin85p-pair path/to/fin85p-pair/body.eg3` from the repository root. Open the VTK files in ParaView. The structural coordinates are undeformed. Apply Warp By Vector using `displacement_m` on the solid and `bonded_displacement_m` on the skin. The fluid VTK already uses the deformed coordinates. Its accompanying `xyz.npy` retains double precision.
