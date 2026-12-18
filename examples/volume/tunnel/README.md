# 翼のねじれをNASAの風洞測定と比べる

[5条件を切り替える](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=tunnel) · [AircraftPlotで剛性を変える](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=tunnel) · [数値と荷重ZIP](https://muratataturo.github.io/IAEA/examples/volume/tunnel-airframe.zip) · [SU2の入力と出力](https://github.com/muratataturo/IAEA/releases/download/v1.4.0/su2-tunnel-1.4.0.zip)

マッハ0.85・迎角2.5°で、半翼幅の91.50%におけるねじれ角は風洞で **−0.909°**、計算で **−1.139°** でした。翼端に近いこの位置では、計算は迎角が減る方向への回転を約0.231°大きく見積もりました。同じ条件の全機揚力係数も実測0.42193に対してEuler解は0.46427です。圧力分布、形状、構造の近似と測定の影響が重なるので、差を単独の原因に帰することはできません。

| M | 迎角 | 試行数 | 実測平均 η=0.915 | 計算 η=0.915 | 計算−実測 | 5点のRMSE |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0.70 | 2.5° | 3 | −0.7085° | −0.7634° | −0.0548° | 0.0288° |
| 0.85 | 2.5° | 3 | −0.9086° | −1.1391° | −0.2306° | 0.1402° |
| 0.87 | 2.5° | 1 | −0.9494° | −1.2727° | −0.3232° | 0.2056° |
| 0.85 | 3.0° | 3 | −1.0257° | −1.2853° | −0.2595° | 0.1531° |
| 0.85 | 3.5° | 3 | −1.1459° | −1.4351° | −0.2893° | 0.1759° |

差と二乗平均平方根誤差は丸め前の値から求めています。ηは片翼の長さに対する翼幅方向の位置です。0、0.4286、0.5546、0.6773、0.7954、0.9150の6点を示し、拘束でゼロになる最初の点を誤差の集計から外しました。最も外側の測点は翼端より内側です。

## 比べたもの

- 測定は[NASA NTF Test 197](https://commonresearchmodel.larc.nasa.gov/experimental-data/ntf-experimental-results/test-197-run-data/)の構成3、主翼・胴体・水平尾翼角0°のWBTです。[試験記録](https://commonresearchmodel.larc.nasa.gov/wp-content/uploads/sites/7/2020/07/T197-Run-Log-final.pdf)で構成を確認しました。各試行内で補正済み迎角 `AWALL` を挟む2点から `THETA1` ～ `THETA6` と `QWALL` を線形補間し、試行間で平均しました。反復の幅は最小値と最大値です。信頼区間を意味しません。元の試行、点番号、補間係数、URLとハッシュは[補間の記録](readings.csv)にあります。
- 翼の寸法・測点とねじれの符号は[NASAの比較資料](https://ntrs.nasa.gov/api/citations/20200002395/downloads/20200002395.pdf#page=18)と[DPW8の静的変形の条件](https://www.aiaa-dpw.org/presentations/workshop2026/202-Rider-TestCases-StaticDeformation.pdf#page=5)を参照しました。[模型縮尺2.7%](https://ntrs.nasa.gov/api/citations/20160007464/downloads/20160007464.pdf?attachment=true#page=9)、公称半翼幅31.23インチを使います。
- 流れは[独立に計算したWBTの5条件](../crm/wind-tunnel.csv)の全幅圧縮性Euler、Roe + MUSCLです。SU2 8.6.0で各192,927四面体を使用しました。圧力係数をそのまま使用し、力には各条件の測定動圧を掛けます。横方向が3.4 m以上、機体長手方向が53 m未満の三角形を図心で選び、胴体と水平尾翼を除外します。単位は縮小前のDPW6座標です。
- 構造は[NASA DPW8が配布する等価はり](https://dpw.larc.nasa.gov/DPW8/Static_Deformation/Test_Case_2/FEM_Models/NASA_CRM_HALFSPAN_FEM.REV00/)の右片持ちはりです。16本のTimoshenkoはり、各節点6自由度、`SPC 1` の固定端、端部オフセットを使います。剛な前・後縁マーカーで弦のx–z平面内の回転増分を求めます。元ファイルの先端単位荷重はCFD荷重で置き換えます。静的計算なので集中質量は作用しません。
- [CBEAM](https://2024.help.altair.com/2024/hwsolvers/os/topics/solvers/os/cbeam_bulk_r.htm)の既定のオフセット方向と[PBEAM](https://2024.help.altair.com/2024/hwsolvers/os/topics/solvers/os/pbeam_bulk_r.htm)の2方向のせん断係数1を用います。元の材料パラメータはEとGがともに1で、特性値に剛性が含まれています。座標はインチ、力はlbf、モーメントはlbf·inに換算します。
- 圧力の各節点力をスパン方向の隣接2節点に線形分配し、力の作用点の差を偶力で補います。全5条件で合力の最大成分差は6×10⁻¹² lbf未満、原点まわりのモーメントの差は2×10⁻¹⁰ lbf·in未満です。片持ちはりの断面力から求めたひずみエネルギーと節点力による仕事の差は相対10⁻¹¹未満でした。内側境界を4 mへ動かしたときのねじれ角の変化は最大0.00021°未満でした。
- 画面で曲げ剛性EIとねじり剛性GJを変更すると、静定構造のため、固定した荷重から得た各成分は対応する剛性倍率の逆数に比例します。基準値と各剛性を2倍にした2解から成分を分離しました。EIを80%、GJを120%に同時変更して再組立した解との差は全条件で2×10⁻¹²°未満でした。スライダーは予測への影響を試すもので、剛性を実測に合わせた結果は基準値に使いません。

[ねじれの全測点](twist.csv) · [等価はりの節点荷重](resultants.csv) · [荷重の釣り合いと誤差](verification.csv)

これはDPW6の巡航形状から一方向に荷重を移す独立した比較です。DPW8の風なし初期形状による規定の流体構造連成や公式ワークショップ結果ではありません。粘性や支持装置の影響、再トリムを含みません。また[垂直尾翼付き全幅連成](../elastic/)と[実寸スケールのV15翼箱](../wingbox/)は異なる構造モデルです。この風洞比較でそれらの構造や飛行性能を検証することはできません。

## 等価はりだけを計算する

公開した節点力を使う場合は元のNASAはりと荷重CSVで再計算できます。結果は6測点のねじれ角、全17節点の変位と回転、荷重・エネルギーの検査値です。AircraftPlotでは `iaea.creative` を `aircraftplot.creative` に読み替えます。

```sh
python -m pip install numpy
curl -fsSL https://dpw.larc.nasa.gov/DPW8/Static_Deformation/Test_Case_2/FEM_Models/NASA_CRM_HALFSPAN_FEM.REV00/equivalent_beam_january_2025.bdf -o beam.bdf
python -m iaea.creative.volume.tunnel beam.bdf examples/volume/tunnel/resultants.csv --case tail85 --save beam.json
python -m iaea.creative.volume.tunnel beam.bdf examples/volume/tunnel/resultants.csv --case tail85 --bending 0.8 --torsion 1.2 --save modified.json
```

`--case` で荷重を選びます。自分の力を試すには、`resultants.csv` の各列の単位を維持して、1～17の各節点に対する力と節点まわりのモーメントの6成分を1行ずつ指定します。曲げ剛性とねじり剛性の倍率は0.5～2です。出力先は新しいファイルを指定してください。

## 再現手順

[WBTの流体ファイル](https://github.com/muratataturo/IAEA/releases/download/v1.4.0/su2-tunnel-1.4.0.zip)を `raw` に展開してください。NASAの等価はりと測定データは元の配布元から取得します。元のはりは `equivalent_beam_january_2025.bdf`、SHA-256 は `2f33a7d32b4d942b7f4e27d910f06b40fb1e72632eebfe6c0f5067675ba45e3d` です。Pythonモジュールはこの特定のファイルだけを扱います。

```sh
python -m pip install ".[su2]"
(cd raw && shasum -a 256 -c SHA256SUMS.txt)
mkdir ntf197
curl -fsSL https://dpw.larc.nasa.gov/DPW8/Static_Deformation/Test_Case_2/FEM_Models/NASA_CRM_HALFSPAN_FEM.REV00/equivalent_beam_january_2025.bdf -o beam.bdf
for r in 87 92 95 96 97 98 99
do
  curl -fsSL "https://commonresearchmodel.larc.nasa.gov/wp-content/uploads/sites/7/2014/10/t197R$r.csv" -o "ntf197/t197R$r.csv"
done
python -m scripts.benchmark_tunnel beam.bdf ntf197 raw --output comparison
```

## English

[Compare five flow conditions](https://muratataturo.github.io/IAEA/examples/?lang=en&study=tunnel). The six stations include a fixed root. RMSE uses only the five outboard stations. At M 0.85, 2.5° incidence and η = 0.915, the NTF 197 WBT mean is −0.909° and the model gives −1.139°. The range covers repeated measurements after interpolating each run at the same corrected angle. M 0.87 has a single run.

A 2.7% scale factor and measured dynamic pressure convert the independent full-span Euler pressure coefficients into model-scale right-wing loads. A conservative transfer preserves thrust-axis, side and vertical forces and their moments on the DPW8 16-element equivalent beam. The distributed linear static result is checked against independent section-force energy integration. At fixed loading the statically determinate beam allows direct evaluation of the bending and torsion contributions under uniform stiffness changes. The published comparison uses the original stiffness without fitting.

To rerun the small structural solve without the CFD archive, use the original NASA beam and the published 17-node load table with `python -m iaea.creative.volume.tunnel`. The command above also accepts custom forces and moments in the same CSV format and units. Replace `iaea.creative` with `aircraftplot.creative` in AircraftPlot. The archive supplies our WBT flow solutions. Download the NASA beam and seven run files separately. This one-way pressure comparison uses DPW6 cruise geometry. It does not reproduce the DPW8 unloaded-geometry benchmark, certify strength or establish the accuracy of the independent V15 wingbox or full-span aeroelastic examples.
