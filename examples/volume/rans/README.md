# 主翼と胴体の粘性流を全幅の構造へ渡す

[壁面摩擦を開く](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=rans&plot=friction) · [壁面距離 y⁺ を開く](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=rans&plot=yplus) · [計算例 ZIP](https://muratataturo.github.io/IAEA/examples/volume/rans-airframe.zip) · [SU2出力と履歴](https://github.com/muratataturo/IAEA/releases/download/v1.4.0/su2-research-1.4.0.zip) · [English](#english)

[一つ上のガイド](../README.md)で紹介するNASA Common Research Modelのうち、ここでは **主翼・胴体（WB）** に対象を絞ります。ナセル、パイロン、尾翼、推力を含みません。[尾翼と横滑り](../vertical/README.md)では別の形状で圧縮性Eulerを解いています。本研究例は既存の公表データと比較するために独立に作りました。実機の性能や強度の保証には使えません。

## 比較結果

マッハ0.85、迎角2.791°、横滑り0°です。基準面積は全幅383.6895552 m²、基準翼弦は7.00532 m、モーメント中心は (33.67786, 0, 4.51993) m。全幅Eulerのピッチングモーメント係数は、元の基準長から同じ翼弦へ換算しています。

| 方法 | CL | CD | CMy |
| --- | ---: | ---: | ---: |
| DPW4 · NTF | 0.500000 | 0.024890 | -0.063130 |
| Euler · MUSCL | 0.522939 | 0.045438 | -0.113597 |
| RANS · SA | 0.572237 | 0.031104 | -0.117560 |

[AIAA DPW4の風洞補間値](https://www.aiaa-dpw.org/Workshop4/wind_tunnel_data_4.html)は CL=0.5 の点です。2種類のCFDでは公表された迎角を固定しました。揚力は揃っていません。実験値に対するRANSの差は CL で +14.4%、CD で +25.0% です。[Eulerの比較条件](../crm/README.md)との間にも、格子、表面形状、離散化、乱流や摩擦の有無などの違いがあります。差を摩擦だけに帰することはできません。

[比較表 CSV](comparison.csv) · [格子・残差 CSV](levels.csv) · [力・モーメントと誤差 JSON](audit.json)

| 格子 | 流体セル | 壁面四辺形 | 反復 | log₁₀ RMS 密度 | CL | CD | y⁺ 中央値 / 最大 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 222 | 79,872 | 3,328 | 1,381 | -9.0062 | 0.528659 | 0.033432 | 2.91 / 5.02 |
| 131 | 212,992 | 13,312 | 1,846 | -9.0046 | 0.563376 | 0.037674 | 4.74 / 8.41 |
| L1 | 638,976 | 13,312 | 3,067 | -9.0019 | 0.572237 | 0.031104 | 1.43 / 3.18 |

使用した解は **L1** です。圧力成分の CD は 0.0200738、SU2の粘性成分は 0.0110300。壁面量は面の共有点で評価しました。y⁺は壁に最も近い格子点の無次元距離の指標です。レベルごとの変化を確認し、格子依存性が残る結果として扱ってください。3桁の記号は元の格子を PLOT3D の i, k, j 方向に何区間ずつまとめたかを表し、中央の k が壁面法線方向です。独自に縮約した格子は公式レベルと区別しています。222では流体表面までの表示用逆投影のずれが最大約156 mmとなり、上限100 mmを超えたので係数比較だけに使いました。

## 解法と検算

1. [NASA DPW5 REV01](https://dpw.larc.nasa.gov/DPW5/unstructured_grids.REV01/readme) の [L1 HEX UGRID](https://dpw.larc.nasa.gov/DPW5/unstructured_grids.REV01/L1.T.rev01.p3d.hex.r8.ugrid)をインチからmに変換します。入力のSHA-256は `89d3c18f9cff94161b755651d6abeccd1a0384e5454dcccfffcf166a808d4214`。660,177点、638,976要素のL1は粗い格子です。境界面の向きと接続を隣接六面体に対して検査し、8積分点のヤコビアンを全要素で確認しました。L1では319要素の隅でヤコビアンが非常に小さいか非正です。自動反転で翼端付近の20面が変わることを確認したので `REORIENT_ELEMENTS=NO` としています。[使用格子の検査](grid.json)も参照してください。
2. [SU2](https://github.com/su2code/SU2/tree/7048fd35f56d4bf52e586429d6746a36a10255f8) 8.6.0、定常圧縮性RANS、完全乱流の [Spalart–Allmaras](https://su2code.github.io/docs_v7/Turbulence-Models/)、JST、Green–Gauss、断熱・すべりなし壁、対称面、遠方境界を使います。Reは翼弦基準で500万。比較用に静温310.9277778 K（100°F）を仮定し、Sutherland則とReから速度300.468 m/s、静圧4022.35 Pa、動圧2034.31 Paを求めました。[DPWの条件の例](https://www.aiaa-dpw.org/Workshop7/Case_defnI.pdf)と[SU2の外部流れの設定](https://su2code.github.io/docs_v7/Setup-Guide-RANS-External-Aero/)を参照しています。個々の風洞ランを再現する温度・圧力の指定ではありません。
3. 右半機の基準面積は191.8447776 m²です。SU2の生の流体出力では主流速度と密度を1として無次元化しています。配布する `flow.vtk` は物理量をSIに戻した半領域で、画面では左右対称に表示します。`wing.cfg` は最終段階の設定、`history.csv` はその反復履歴です。再開前の反復履歴と設定は [第1段階](stage-01-history.csv) と [再開記録](stages.json) にあります。 ブラウザの「CFDの収束履歴」は各段階をつないで表示します。
4. 荷重を移す前に密度・乱流変数の常用対数残差がともに−7以下、直近100回の CL と CMy の変動幅が10⁻⁴以下、CD の変動幅が10⁻⁵以下であることを検査します。今回は密度 -9.0019、乱流変数 -11.6215 でした。残差や係数が落ち着いていても、実験誤差や格子誤差は残ります。
5. 四辺形の辺の中点と面の中心を使って頂点ごとの面積ベクトルを計算します。圧力と接線摩擦はそれぞれ積分し、左右の荷重を対称に展開します。粘性の法線方向応力は構造側に渡せないため、SU2の総係数に対して CL に +4.912e-08、CD に -3.598e-07 の差が残ります。圧力係数の表示は補間値です。
6. 構造格子は [NASA DPW6 STEP v09](https://www.nasa.gov/wp-content/uploads/2020/10/DPW6_v09_2016_01_28_STEP.zip) のWBを独立に四面体化したものです。流体格子の頂点から最寄りの構造三角形に重心座標で力を分配し、投影で失うモーメントを合力ゼロの偶力で補います。ずれの上限は順方向50 mm、逆方向100 mmです。実測の最大ずれは 28.68 mm と 61.87 mm でした。圧力と摩擦のそれぞれで移送前後の合力・モーメント6成分の係数誤差は最大 2.78e-15。形状差と局所的な平滑化は残ります。
7. 構造は21,687節点、67,971四面体です。拘束・材料・有限変形の定義は [VOLUME.md](../../../VOLUME.md) に記載しています。内部を均質材で満たした比較用モデルに固定荷重を与えます。`wallLoad=total` で最大変位 17.22426 mm、圧力だけの `wallLoad=pressure` で 17.21366 mm です。両者では同じ粘性流の圧力を使っています。材料や動圧だけを変更しても、CFDは元の形状と流れのままです。

## 再計算

リポジトリのルートで実行します。AircraftPlotの場合はモジュール名の `iaea` を `aircraftplot` に替えます。ブラウザや下記の構造の再計算には元のCAD、流体格子、SU2は不要です。

```sh
python -m pip install ".[volume]"
b=examples/volume/rans
python -m iaea.creative.volume --read "$b/rans.json" --stl "$b/loads.stl" \
  --tetra "$b/loads.tet" --set wallLoad=total --save both.json --vtk both
python -m iaea.creative.volume --read "$b/rans.json" --stl "$b/loads.stl" \
  --tetra "$b/loads.tet" --set wallLoad=pressure --save normal.json --vtk normal
```

流体から再現する場合は `.[su2]` のPython依存関係、外部の `SU2_CFD` と、上記NASAファイルを用意します。空の作業ディレクトリを指定してください。格子変換は入力バイト列を照合します。ここでのSU2はApple Silicon用のOpenMP・混合精度ビルド（MPIなし）です。反復数や最終桁はビルドやスレッド数に依存します。

```sh
python -m pip install ".[su2]"
g=L1.T.rev01.p3d.hex.r8.ugrid
python -m iaea.creative.volume.rans prepare "$g" base --level L1 --iterations 1500
(cd base && SU2_CFD -t 2 wing.cfg)
python -m iaea.creative.volume.rans status base
python -m iaea.creative.volume.rans resume base run2 --iterations 2600 --cfl 100.0 --linear-steps 7
(cd run2 && SU2_CFD -t 2 wing.cfg)
python -m iaea.creative.volume.rans status run2
python -m iaea.creative.volume.rans collect "$g" run2 "$b" result
python -m scripts.pack_flow result result/flow --ugrid "$g" --run run2
python -m scripts.verify_volume --fitted result
```

[再開ファイル](https://su2code.github.io/docs_v7/Restart-File/)を使うときは、完了した計算を残し、新しいディレクトリを指定します。`resume` の `--iterations` は追加反復数の上限です。基準を満たさない解は `collect` で停止します。

構造格子を作り直してEulerと比較する手順は次の通りです。配布時のGmshは4.15.2、Netgen最適化ありです。

```sh
python -m scripts.benchmark_crm prepare DPW6_v09_2016_01_28_STEP.zip tunnel
(cd tunnel/wb-dpw && SU2_CFD wing.cfg)
python -m iaea.creative.volume.su2 collect tunnel/wb-dpw
python -m iaea.creative.volume.su2 fit tunnel/wb-dpw --size 0.014 --netgen
python -m iaea.creative.volume.rans prepare "$g" run-222 --level 222 --iterations 2400
(cd run-222 && SU2_CFD -t 1 wing.cfg)
python -m iaea.creative.volume.rans prepare "$g" run-131 --level 131 --iterations 2400
(cd run-131 && SU2_CFD -t 1 wing.cfg)
python -m scripts.benchmark_rans "$g" tunnel/wb-dpw tables run2 run-222 run-131
```

## 横滑りを含む全幅格子を作る

同じNASA UGRIDから、`--level full-131` または `full-L1` で中心面の節点を共有した全幅格子を作れます。半機の境界条件では横滑りは0°に限ります。全幅の場合は左右の流れを同じ領域内で解き、独立に積分した圧力と摩擦を構造へ写します。横滑りが0°の場合も荷重は反転しません。転送ファイルでは `aero-traction/1` の `domain` を `full` と記録します。

```sh
g=L1.T.rev01.p3d.hex.r8.ugrid
b=examples/volume/rans
python -m iaea.creative.volume.rans prepare "$g" yaw --level full-131 --sideslip 3 --iterations 2850
(cd yaw && SU2_CFD -t 2 wing.cfg)
python -m iaea.creative.volume.rans status yaw
python -m iaea.creative.volume.rans collect "$g" yaw "$b" full-load
python -m iaea.creative.volume --stl full-load/loads.stl --tetra full-load/loads.tet \
  --read full-load/loads.json --sections stations.csv --vtk full-load/solved
```

`full-222` は粗い流体格子の検査向けです。胴体前端に構造格子との距離が0.1 mの上限を超える箇所があり、公開の構造面には転送できません。全幅の構成でも対象は主翼と胴体だけです。上記の対称半機から作った既存の比較表やWeb例とは計算条件が異なります。

## English

The command above uses a full-span grid for nonzero sideslip. It joins nodes at the symmetry plane, removes the symmetry condition and integrates the two sides of the solved flow independently. Use `full-131` or `full-L1` for transfer to the supplied structural mesh. The coarse `full-222` surface exceeds the geometric gap tolerance at the nose.

This example transfers a symmetric transonic **wing–body** solution to a full-span structural mesh. Open the [friction field](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=rans&lang=en&plot=friction) and compare pressure plus tangential shear with pressure alone. Pressure alone still uses the RANS pressure distribution. The SU2 field is precomputed. The finite-deformation structural solve runs locally. Instructions above use the IAEA package name. Substitute `aircraftplot` for AircraftPlot.

The first table compares an interpolated DPW4 wind-tunnel point with two fixed-incidence calculations at Mach 0.85. Their lift coefficients differ. The second table records independent grid checks at Re 5 million. Three digits identify coarsening factors in i, k (wall normal), j order. These are sensitivity studies. A converged nonlinear iteration does not demonstrate mesh convergence or agreement with the experiment.

The wing and body have no nacelles or tail. The simulation uses a right half grid and an adiabatic no-slip wall. Mirrored loads are mapped conservatively to a different DPW6-derived full-span solid, preserving force and moment separately for pressure and tangential shear. Normal viscous stress is omitted. See [audit.json](audit.json) for the discrepancy and geometric gaps. Raw SU2 flow files use free-stream velocity and density scaling. Website VTK fields use SI units and preserve the computed half-domain. The solid has a homogeneous interior and idealized restraints. Use this case for research and comparison only.
