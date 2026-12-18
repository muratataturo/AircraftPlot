# 変形した全機で流れを解き直す

[連成の経過を比較](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=elastic) · [最後の流体断面](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=flex85&plot=mach) · [圧力を構造に渡す](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=flex85&plot=movement&lang=ja) · [結果ZIP](https://muratataturo.github.io/IAEA/examples/volume/elastic-airframe.zip) · [反復ごとのSU2入出力](https://github.com/muratataturo/IAEA/releases/download/v1.4.0/su2-elastic-1.4.0.zip)

[尾翼を含む全幅形状 WBNPTV](../vertical/)で、揚力で主翼が持ち上がると次の空気力と変形がどう変わるかを調べます。基準の圧力を1回かけた最大変位は **353.99 mm**、流れと変形を繰り返して得た変位は **322.77 mm** です。揚力係数は 0.484262 から 0.462355 になりました。これは静的な計算例です。外側の反復番号は経過時間を示しません。

| 反復 | CFD の反復数 | CL | CD | 最大変位 mm | 表面のずれ mm | 変位の相対 L₂ |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 467 | 0.4842617 | 0.0539805 | 353.98652 | 353.986525 | 1 |
| 1 | 481 | 0.4604165 | 0.0522187 | 319.88741 | 34.101201 | 0.1038 |
| 2 | 495 | 0.4625373 | 0.0523631 | 323.06383 | 3.176630 | 0.009489 |
| 3 | 496 | 0.4623370 | 0.0523494 | 322.73928 | 0.324578 | 0.0009256 |
| 4 | 495 | 0.4623563 | 0.0523507 | 322.76998 | 0.030708 | 8.729e-05 |
| 5 | 478 | 0.4623547 | 0.0523506 | 322.76728 | 0.002704 | 7.715e-06 |

- [反復の一覧](coupling.csv)には各回の密度残差、流体セルの体積比、変位、応力、荷重の照合差を収録しました。[各段の記録](iterations.json)で設定やデータのハッシュも追跡できます。
- 表面のずれは、CFDが使った壁位置と、その圧力で解き直したFEMの表面位置の距離の最大値です。相対L₂は全界面自由度の差のノルムを新しいFEM変位のノルムで割ります。変位の絶対差だけで止めると、反復4ではまだ揚力係数が約1.93×10⁻⁵変わります。
- 停止には、最大ずれ ≤ 0.05 mm、相対L₂ ≤ 10⁻⁴、CL・CD・CMyの前回からの絶対変化が **すべて** 10⁻⁵ 以下であることを要求します。CMyの基準長は64.36238 mで、一般的な平均空力翼弦基準の値と尺度が異なります。

## 2つの計算格子

1. マッハ0.85、迎角2.5°、横滑り0°、静圧101,325 Pa、静温288.15 K、動圧51,245.12 Paを保ちます。SU2 8.6.0の定常Euler、RoeとMUSCL、すべり壁を使い、毎回343,828四面体の流れを計算します。各回の算出値は密度残差 log₁₀ RMS ≤ −9 です。取り込みは −8 以下を条件にしています。
2. 胴体、両主翼、水平・垂直尾翼、パイロン、流路の開いたナセルを含む全幅の表面で、現在の面積・法線と壁面の圧力係数から節点力を求めます。54,758枚の三角形と27,377個の共通節点を使います。積分した力とモーメントの係数をSU2出力と比較し、荷重を渡した後もCFDの変形後座標で再積分して照合します。両者の最大絶対差はそれぞれ 4.87e-11、6.66e-15 でした。
3. 固体側は同じ初期形状を基準に、毎回98,065個のTET4、32,104節点で圧縮性neo-Hookean弾性体を解きます。ヤング率70 GPa、ポアソン比0.30、中央の支持幅12%、外板の追加なしです。各構造計算の間は節点力を固定します。荷重を前回の荷重に足しません。
4. 界面に新しい変位、外周にゼロ変位を指定し、基準セル体積の −0.67 乗で重み付けしたラプラス方程式を方向別に共役勾配法で解きます。毎回、初期格子から更新します。緩和係数は1。すべてのセルの基準に対する体積比は 0.93348 から 1.07288 の間で、反転はありませんでした。格子・設定・圧力の対応はSHA-256で検査します。
5. 次の流体格子でSU2を実行し、同じ手順を繰り返します。[最後の入力](flex85.json)の `aero-displaced/1` は初期STLに対する壁面変位 `motionM` をメートル単位で持ちます。節点は三角形の走査で最初に出現した順です。VTKの `CFD_wall_displacement_m` とFEMの変位を区別してください。

## 保存した圧力から構造を再計算する

GitHub Pagesでは、最終状態または初期状態の流れを読み込み、構造をその場で解きます。ユーザーが材料や支持条件を変えた場合も、選んだ圧力、面積と法線を固定します。流れを解き直す場合は次項の手順を使います。以下はリポジトリ直下で実行します。AircraftPlotでは `iaea.creative` を `aircraftplot.creative` に読み替えます。

```sh
python -m pip install ".[volume]"
d=examples/volume/elastic
python -m iaea.creative.volume --read "$d/flex85.json" --stl "$d/loads.stl" \
  --tetra "$d/loads.tet" --vtk deformed --save result.json
```

## 外部SU2で反復する

[全段階の原データ](https://github.com/muratataturo/IAEA/releases/download/v1.4.0/su2-elastic-1.4.0.zip)を空の `raw` に展開します。`stage0` は[垂直尾翼付きの基準計算](../vertical/)の `fin85` です。元の初期状態、設定、格子とソルバー出力が揃っていれば、SU2を起動せずに全段階の荷重・変位・次の格子を再生成し、その実行環境で厳密な一致を調べられます。異なるCPUや数値ライブラリでは丸めの差でハッシュが変わり得ます。

```sh
python -m pip install ".[su2]"
(cd raw && shasum -a 256 -c SHA256SUMS.txt)
python -m scripts.benchmark_elastic raw/stage[0-9]
python -m scripts.benchmark_elastic --replay raw/stage[0-9]
```

新しい計算を行う場合は、SU2 8.6.0の直列版を別途用意します。以下のループは新規の `run` にだけ書き出し、`next` がなくなったら停止します。連成回数の上限に達した場合は収束判定を確認してください。

```sh
set -e
mkdir run
base=raw/stage0
python -m iaea.creative.volume.aeroelastic "$base" "$base" run/stage0
for i in 1 2 3 4 5 6 7 8 9
do
  prev=run/stage$((i-1))
  test -d "$prev/next" || break
  (cd "$prev/next" && SU2_CFD wing.cfg)
  python -m iaea.creative.volume.aeroelastic "$base" "$prev/next" "run/stage$i" --previous "$prev"
done
python -m scripts.benchmark_elastic run/stage[0-9]
```

## 適用範囲

翼の内部構造・慣性・重力・推力・粘性と非定常現象は省略しました。中実の均一材料で、研究用巡航形状を無応力の基準形状と仮定した独自の数値実験です。元の形状が持つたわみを取り除いていません。実際の無荷重形状の逆推定、トリム調整、フラッター解析、設計強度や飛行安全の判断には使えません。離散方程式の収束を示したもので、風洞値や格子独立性を保証しません。[別の半翼モデル](../wingbox/)では公開シェルとはりを使って内部の荷重経路を調べられます。

参考にした資料は [SU2の静的流体構造連成の例](https://su2code.github.io/tutorials/Static_FSI/)、[NASAのDPW6と空力弾性の検討](https://ntrs.nasa.gov/api/citations/20170001397/downloads/20170001397.pdf#page=16) です。この計算では独自の構造ソルバーと格子移動を使っています。

## English

[Inspect the iterations](https://muratataturo.github.io/IAEA/examples/?lang=en&study=elastic) or [open the final flow slice](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=en&show=volume&case=flex85&plot=mach). This steady, partitioned calculation alternates inviscid SU2 flow with a finite-strain solid on a full-span CRM derivative with both tails, pylons and open nacelles. At M 0.85, α 2.5°, β 0°, peak displacement changes from 353.99 to 322.77 mm. Lift coefficient changes from 0.484262 to 0.462355. The table lists outer iteration, inner steps, lift, drag, maximum FEM displacement, maximum interface mismatch and relative displacement mismatch.

The updated wall geometry determines the pressure forces. Matching nodes transfer them to the same reference solid at every step. Each structural solve uses fixed nodal forces. A volume-weighted harmonic extension updates the interior flow grid. The interface must close to 0.05 mm and 10⁻⁴ relative L₂, with changes in CL, CD and CMy each at most 10⁻⁵. CMy uses 64.36238 m. The archived runs reached log₁₀ RMS density below −9 at every step. [Download the raw runs](https://github.com/muratataturo/IAEA/releases/download/v1.4.0/su2-elastic-1.4.0.zip) and use the commands above to audit, replay, or run further CFD with an external serial SU2 executable.

The browser recomputes the FEM at frozen flow and wall geometry. A new material or support choice requires another external coupling sequence for an updated flow solution. The filled solid treats the cruise geometry as stress-free. There is no trim, powered propulsion, resolved internal structure, viscosity, mass loading or unsteady response in this experiment. Numerical convergence does not establish grid independence, flight performance, strength or flutter margins.
