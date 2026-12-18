# 全機3D解析の9つの実験とNASA CRMの4例

[IAEA の Examples](https://muratataturo.github.io/IAEA/examples/?lang=ja) · [AircraftPlot の Examples](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja) · [9例の入力と計算結果をZIPで保存](https://muratataturo.github.io/IAEA/examples/volume/volume-examples.zip) · [解法と検証](../../VOLUME.md)

[NASA CRM の4例と風洞比較](crm/)では、[マッハ0.85の断面を表示](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=crm85m&lang=ja&plot=mach)して、同じ表面圧力で材料と拘束位置を変えられます。計算済みの流体格子と構造の結果を[専用ZIP](https://muratataturo.github.io/IAEA/examples/volume/crm-airframe.zip)にまとめました。3構成・計12条件での風洞比較も確認してください。

各リンクで初期条件を読み込んで計算します。実験では1つずつ条件を変えてください。流体を扱う例では、まず格子と流れを計算する時間を変えます。表は配布する初期条件で得た値を丸めたもので、実機の測定値ではありません。

| クリックして始める | 変えてみる条件 | 初期条件での結果 |
| --- | --- | --- |
| [ボックス翼の変形](https://muratataturo.github.io/IAEA/?creative=box&lang=ja&show=volume&case=box&plot=stress) | 左右差35%のまま線形弾性に切り替える | 超弾性、E = 0.2 GPa、最大変位233.9 mm |
| [ボックス翼の弾塑性](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume&case=plastic) | 降伏応力0.28 MPaを上げて除荷後の変位を比較する | J2、4段で負荷し4段で除荷、残留変位53.2 mm |
| [翼胴一体機の圧力](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=bwb&plot=pressure) | 速度断面と圧力を見て、最長辺32分割から40分割へ | Re = 100、平均CL 0.1636、CD 1.7236、最大変位0.00827 mm |
| [横風中のeVTOL](https://muratataturo.github.io/AircraftPlot/?creative=evlift&lang=ja&show=volume&case=evlift) | 固定ローターを省略して翼幅方向CSVを比較する | 横滑り6°、最大変位0.0182 mm |
| [eVTOLの熱伝導と変形](https://muratataturo.github.io/IAEA/?creative=evlift&lang=ja&show=volume&case=heat) | 発熱部を変更し、放熱量と最高温度を比べる | 6 kW、周囲25 °C、最高43.79 °C、最大応力5.21 MPa |
| [太陽電池機の流れ](https://muratataturo.github.io/AircraftPlot/?creative=solar&lang=ja&show=volume&case=solar) | 長い翼の翼弦を何セルで表現できているか確認する | Re = 80、迎角8°、平均CL 0.5307 |
| [水素機の横滑り](https://muratataturo.github.io/IAEA/?creative=freya&lang=ja&show=volume&case=freya) | 横滑りを−5°から+5°へ。左右の翼荷重の変化を比べる | 動圧350 Pa、最大変位0.0101 mm |
| [手元のSTLでの解析](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=stl) | 全幅12 mの仮想機。迎角を変えて再計算する | mm単位のSTL、迎角6°、平均CL 0.2004、CD 1.8268 |
| [SU2の圧力と四面体FEM](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=su2&plot=stress) | 同じ圧力で材料定数や支持条件、構造格子を変える | 外部Euler、構造46,945要素、最大変位2.555 mm、最大応力4.458 MPa |

1. 結果の **要素** 表示で解析格子を確認します。外形への補間や変位の拡大表示は、結果を読み取りやすくするための表示です。
2. 計算を実行すると、変更前後の数値、収束履歴と荷重の釣り合いを確認できます。熱伝導では入熱と放熱を比べます。圧力による荷重には摩擦力を含めていません。
3. JSONを保存すると設定と集計値が残ります。再読み込み時には再計算します。独自のSTLを使った場合は元のファイルも保存してください。外部圧力の例では `su2/loads.stl`、`su2/loads.json`、`su2/loads.tet` の3ファイルを一緒に選択します。
4. VTKをParaView等で開き、変形前の座標と場を調べます。ZIP内の `*-span.csv` は翼幅方向の分布、その他の実験名のCSVは反復履歴です。SU2の反復履歴は `su2/history.csv` にあります。

## 比較用データ

- [2通りの計算時間で解いた全案のZIP](https://github.com/muratataturo/IAEA/releases/download/v1.3.0/aircraft-3d-1.3.0.zip) には格子照合表、要確認の設計、収束と荷重の記録もあります。
- [収録12,288案](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume-data) と [ボックス翼600案](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume-data&batch=table6) を同じ条件で計算しました。短時間の結果には変動が残る例があり、同じ格子形状になる機体もあります。格子、時間、領域に対する感度を個別に確認してください。
- [翼胴一体機とボックス翼の格子・時間の比較](refinement-both.csv) · [球まわりの流れ](sphere.csv) · [外部格子と構造の比較](su2/sensitivity.csv) · [採用しなかった解法と結果](su2/schemes.csv)
- [実験条件](conditions.json) · [合成STL](lifting-body.stl) と [設定](lifting-body.json) · [SU2設定](su2/wing.cfg) · [圧力積分の照合](su2/integrals.json)

ボックス翼の柔らかい材料と低い降伏応力は違いが見えるように設けた仮定です。全機を均質な中実体で近似し、固定した支持部で荷重を受けます。実際の桁や外板、機器、接合部、推力、飛行時の釣り合いは再現していません。実機の強度・空力性能や安全の判断には使えません。

## English

Try the [four NASA CRM studies](crm/README.md#english) or open a row to run the example. Change one input, rerun and inspect the mesh, residuals and force or heat balance. The [ZIP](https://muratataturo.github.io/AircraftPlot/examples/volume/volume-examples.zip) includes JSON, trace and spanwise CSV, and legacy binary VTK fields. For the external pressure study, select all three `su2/loads.*` files together. The browser recomputes the structural response at a prescribed pressure field. See the [English guide](../../VOLUME.md#english-guide) for assumptions and reproduction steps.
