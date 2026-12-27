# 全機3D解析の実験、NASA CRMと翼箱

[構造メッシュの影響を見る](https://muratataturo.github.io/IAEA/examples/?study=airframes&airframe=box24&axis=y&station=13&component=FzN&lang=ja&mesh=refined&view=difference) · [8分割で非線形FEMを実行](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume&case=sa-box24&plot=movement&order=10&mesh=refined) · [同一荷重での8条件](prisms/refined/) · [Structural refinement](prisms/refined/#english)

[機体11条件の断面を比較](https://muratataturo.github.io/IAEA/examples/?study=airframes&airframe=fin&axis=z&station=29&lang=ja) · [箱翼のせん断力](https://muratataturo.github.io/AircraftPlot/examples/?study=airframes&airframe=box24&axis=y&station=13&component=FzN&lang=ja) · [体積メッシュで10節点を試す](https://muratataturo.github.io/IAEA/?creative=box&lang=ja&show=volume&case=sa-box24&plot=movement&order=10) · [再現手順](prisms/airframes/) · [All 302 sections](prisms/airframes/#english)

[10節点四面体で全幅の曲げを解く](https://muratataturo.github.io/IAEA/examples/?study=quadratic&eta=0.502&side=right&order=10&lang=ja) · [固定領域の近くで断面力を照合](https://muratataturo.github.io/AircraftPlot/examples/?study=quadratic&eta=0.131&side=right&order=10&lang=ja) · [検証とPythonの手順](prisms/quadratic/) · [Full-span bending](prisms/quadratic/#english)

[NASAの風洞2施設と翼面圧力を比較](https://muratataturo.github.io/AircraftPlot/examples/?study=pressure&tunnel=ames&level=131&point=2&match=lift&eta=0.502&tap=128&side=upper&lang=ja) · [測点の間隔と圧力積分](https://muratataturo.github.io/IAEA/examples/?study=pressure&tunnel=ntf&level=131&point=2&match=lift&eta=0.502&tap=127&side=upper&strips=1&lang=ja) · [測点の出典と手順](prisms/pressure/) · [Pressure data](prisms/pressure/#english)

[電池を移して熱応力とピッチモーメントを調べる](https://muratataturo.github.io/IAEA/examples/?study=placement&run=x57-24&pos=0&field=stress&gain=20&lang=ja) · [電動垂直離着陸機の外板](https://muratataturo.github.io/AircraftPlot/examples/?study=placement&run=evlift-48&field=membrane&lang=ja) · [ブラウザで再計算](https://muratataturo.github.io/AircraftPlot/examples/?study=placement&run=long-24&mode=live&lang=ja) · [10条件の結果](placement/) · [Battery position and pitch](placement/#english)

[全機の揚力と重量](balance/) · [ボックス翼の3格子を比較](https://muratataturo.github.io/IAEA/examples/?study=balance&run=box-32&field=membrane&gain=20&compare=1&lang=ja) · [電動機の変形](https://muratataturo.github.io/AircraftPlot/examples/?study=balance&run=evlift-32&field=movement&compare=1&lang=ja) · [Lift and weight](balance/#english)

[翼箱のフラッター](flutter/) · [全機の荷重パルスと電池位置](prisms/#pulse) · [Aeroelastic design study](flutter/#english) · [Time history of stress and displacement](prisms/#reproduce-the-pulse-comparison)

[IAEA の Examples](https://muratataturo.github.io/IAEA/examples/?lang=ja) · [AircraftPlot の Examples](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja) · [10例の入力と計算結果をZIPで保存](https://muratataturo.github.io/IAEA/examples/volume/volume-examples.zip) · [解法と検証](../../VOLUME.md)

[翼胴一体型の全幅RANSとFEM](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=prisms&run=sa-bwb24) · [風洞と揚力を合わせる](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=lift) · [飛行中の熱と構造](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=flightheat) · [電池を12条件で選ぶ](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=sizing&design=quad&sample=10)

[電池配置と振動・熱応力を比較](https://muratataturo.github.io/AircraftPlot/examples/?study=modes&site=pair&modeN=48&mode=2&lang=ja) · [自分の機体で固有振動を計算](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=engineering&module=structure&vibration=1&lang=ja) · [NASA X-57 の地上振動試験](https://muratataturo.github.io/AircraftPlot/examples/?study=gvt&gvt=pairs&test=11&lang=ja)

[850 kgの電動機で抗力から電池まで計算](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=power) · [全機の熱変形を時刻ごとに追う](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=expansion&design=quad&step=141)

[全幅の粘性流れと熱の手順](../volume/prisms/) · [NASA X-57 の電力履歴と電池選定](../engineering/x57/) · [Full-span RANS and FEM](../volume/prisms/#english) · [NASA X-57 cases](../engineering/x57/#english)

[搭載位置と変形を変えて流れを解き直す](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=equilibrium&run=fin85p-pair) · [AircraftPlotで箱翼機を試す](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=equilibrium&run=auto-box)

同じ格子で初期の流れと連成後を比較できます。**流れを計算** の後に、中央固定か慣性リリーフを選び、必要に応じて外板、総質量と搭載位置を設定します。**双方向連成を実行** で表面圧力を更新し、収束後は **連成後の変形と応力を見る** で断面や節点力を調べられます。 [15条件と独立検算](equilibrium/)

[慣性リリーフと搭載位置を比較](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=relief) · [荷重と除荷で残る変形](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=cycle)

[慣性リリーフ](relief/)では、全機の支持と搭載質量の位置を変えた12条件を比較します。[全機の有限ひずみ弾塑性](cycle/)では、尾翼とナセルのある機体で荷重を増減し、最大変位と残留変位を6通りの分割数で比較できます。どちらも、構造内部を任意の座標で切り、要素ごとの値を保存できます。

[設計から自動格子を作る](paired/)と、編集した形状やSTLで圧縮性流れと非線形FEMをその場で反復できます。[6機体・18条件の比較](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=paired)で格子幅の影響を確認してください。

[Euler 3D](euler/)は[全機を囲む圧縮性流れをブラウザで計算](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=euler&body=fin)し、非線形FEMと双方向に連成します。[同じ格子で解法を比べる](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=euler)と、7条件と3解法での差を確認できます。[材料の比較](material/)では微小ひずみと有限ひずみのJ2塑性を比較します。

[BWBの設計JSONから実際に連成した例](custom/)では、[最終の変形](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=bwb35&plot=movement)を読み込めます。自分の設計や閉じたSTLを使う手順、圧力と変位の[収束記録](custom/coupling.csv)も同梱しています。

[静的な空力弾性](elastic/)では、[全機の変形と空気力が落ち着くまで](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=elastic)をたどれます。[連成後の流れを表示](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=flex85&plot=mach&lang=ja)し、計算に使った機体表面と得られた変位の差を[記録](elastic/coupling.csv)で調べます。

[翼箱の内部を表示](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=wingbox)すると、[シェルとはりの6つの解](wingbox/)を部材別に見られます。外板を外し、たとえば要素番号9524で外板、1558172で縦通材を選びます。[RANSの荷重で計算した翼箱](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=wingbox&load=viscous&field=shell)は、全機の中実モデルとは独立した右半翼の例です。

[風洞で測った翼のねじれ](tunnel/)は、NASAの計測と主翼・胴体・水平尾翼の解析値を5条件で照合したものです。[グラフで測点を選び](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=tunnel)、荷重を保ったまま曲げ・ねじり剛性の影響を確認できます。

[垂直尾翼と横滑り](vertical/)では、同じマッハ数・迎角で機体構成と横滑り角を選びます。垂直尾翼付きの4例と[垂直尾翼を外した横滑り2例](lateral/)に、従来の0°の2例を加えた[8条件の計算結果](vertical/sideslip.csv)です。局所応力の左右差と反転荷重による検算も確認できます。

[外板の厚さを変える7条件](vertical/README.md#skin)では、同じ圧力を与えて、内部と外板の応力、最大変位と外板質量を比較します。[0 mmと2 mmのZIP](https://muratataturo.github.io/IAEA/examples/volume/skin-airframe.zip)の `bare-run` と `bonded-run` が対応します。表面VTKで膜の応力、構造VTKで内部の応力を見られます。

[粘性を含む主翼・胴体の例](rans/)では、[壁面摩擦](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=rans&plot=friction&lang=ja)、[壁面距離 y⁺](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=rans&plot=yplus&lang=ja)と流れの断面を確認し、圧力＋摩擦または圧力のみで全幅のFEMを解き直せます。CFDはSU2の定常RANSで、境界層格子を持つ対称半機を計算しました。

[NASA CRM の4例と風洞比較](crm/)では、[マッハ0.85の断面を表示](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=crm85m&lang=ja&plot=mach)して、同じ表面圧力で材料と拘束位置を変えられます。計算済みの流体格子と構造の結果を[専用ZIP](https://muratataturo.github.io/IAEA/examples/volume/crm-airframe.zip)にまとめました。3構成・計12条件での風洞比較も確認してください。

各リンクで初期条件を読み込んで計算します。実験では1つずつ条件を変えてください。流体を扱う例では、まず格子と流れを計算する時間を変えます。表は配布する初期条件で得た値を丸めたもので、実機の測定値ではありません。

| クリックして始める | 変えてみる条件 | 初期条件での結果 |
| --- | --- | --- |
| [ボックス翼の変形](https://muratataturo.github.io/IAEA/?creative=box&lang=ja&show=volume&case=box&plot=stress) | 左右差35%のまま線形弾性に切り替える | 超弾性、E = 0.2 GPa、最大変位233.9 mm |
| [ボックス翼の有限ひずみJ2](https://muratataturo.github.io/IAEA/?creative=box&lang=ja&show=volume&case=finite&plot=plastic) | 4 g相当の荷重を8段階で加えてから除荷し、段数や硬化係数を変える | 仮想材料、最大荷重で1,246.50 mm、除荷後784.56 mm |
| [ボックス翼の微小ひずみJ2](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume&case=plastic) | 降伏応力0.28 MPaを上げて除荷後の変位を比較する | J2、4段で負荷し4段で除荷、残留変位53.2 mm |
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

- [2通りの計算時間で解いた全案のZIP](https://github.com/muratataturo/IAEA/releases/download/v1.4.0/aircraft-3d-1.4.0.zip) には格子照合表、要確認の設計、収束と荷重の記録もあります。
- [収録12,288案](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume-data) と [ボックス翼600案](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume-data&batch=table6) を同じ条件で計算しました。短時間の結果には変動が残る例があり、同じ格子形状になる機体もあります。格子、時間、領域に対する感度を個別に確認してください。
- [翼胴一体機とボックス翼の格子・時間の比較](refinement-both.csv) · [球まわりの流れ](sphere.csv) · [外部格子と構造の比較](su2/sensitivity.csv) · [採用しなかった解法と結果](su2/schemes.csv)
- [実験条件](conditions.json) · [合成STL](lifting-body.stl) と [設定](lifting-body.json) · [SU2設定](su2/wing.cfg) · [圧力積分の照合](su2/integrals.json)

ボックス翼の柔らかい材料と低い降伏応力は違いが見えるように設けた仮定です。全機を均質な中実体で近似し、固定した支持部で荷重を受けます。実際の桁や外板、機器、接合部、推力、飛行時の釣り合いは再現していません。実機の強度・空力性能や安全の判断には使えません。

## English

[Explore the static aeroelastic loop](elastic/README.md#english) and [inspect the V15 semi-span](wingbox/README.md#english) in 3D. The 12 aerodynamic cases comprise four original full-span studies, six additional fin and sideslip studies, one wing–body RANS field and the final displaced flow. The six wingbox solutions and [measured wing twist study](tunnel/README.md#english) use separate structural models.

Try the [four NASA CRM studies](crm/README.md#english) or open a row to run the example. Change one input, rerun and inspect the mesh, residuals and force or heat balance. The [ZIP](https://muratataturo.github.io/AircraftPlot/examples/volume/volume-examples.zip) includes JSON, trace and spanwise CSV, and legacy binary VTK fields. For the external pressure study, select all three `su2/loads.*` files together. The browser recomputes the structural response at a prescribed pressure field. See the [English guide](../../VOLUME.md#english-guide) for assumptions and reproduction steps.
