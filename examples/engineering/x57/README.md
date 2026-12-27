# X-57の電池を14区間で比較する

[IAEAで試す](https://muratataturo.github.io/IAEA/examples/?study=x57&run=reference&lang=ja) · [AircraftPlotで試す](https://muratataturo.github.io/AircraftPlot/examples/?study=x57&run=soc20&lang=ja) · [全6案のCSVと入力](https://muratataturo.github.io/IAEA/examples/engineering/x57.zip) · [English](#english)

**着陸後に20%の残量を確保する**という仮定を置くと、同じ負荷に対して最軽量の案は103直列・58並列です。電池損失を最小にすると113直列・57並列になり、電池が30.07 kg重くなる代わりに1回の損失が0.064 kWh減ります。電力、総質量と外気温は共通です。機体を軽量化する具体的な方法や配線、冷却器の重量は設計していません。

| 条件 | 直列 × 並列 | 仮定した搭載質量 kg | 終了時の残量 % | 電池損失 kWh | 最高セル群温度 °C |
| --- | ---: | ---: | ---: | ---: | ---: |
| 公称構成を等価換算 | 128 × 40 | 329.73 | 6.41 | 1.006 | 31.004 |
| 残量5%以上で最軽量 | 103 × 49 | 325.03 | 5.03 | 1.021 | 31.171 |
| 残量10%以上で最軽量 | 121 × 44 | 342.87 | 10.06 | 0.965 | 30.574 |
| 残量15%以上で最軽量 | 128 × 44 | 362.70 | 15.07 | 0.910 | 30.009 |
| 残量20%以上で最軽量 | 103 × 58 | 384.73 | 20.02 | 0.856 | 29.480 |
| 残量20%以上で損失最小 | 113 × 57 | 414.80 | 25.91 | 0.792 | 28.887 |

## どこまでが資料の数値か

Michael Khasin、Mohit R. Mehta、John W. Lawsonによる[NASA NTRSのプレプリント 20260009425](https://ntrs.nasa.gov/citations/20260009425)を使いました。

- [本文の表1](https://ntrs.nasa.gov/api/citations/20260009425/downloads/X57paper_final.pdf)から、公称3.6 V・3 Ahのセル、1パック128直列・20並列、2パック並列、電圧範囲320〜538 Vを採用しました。2パックを電気的に等価な128直列・40並列として計算します。独立制御やパック間の電流の偏りは扱いません。
- [補足資料の§S1と表S1](https://ntrs.nasa.gov/api/citations/20260009425/downloads/SI_final.pdf)から各区間の長さとセル当たりの電力、セル比熱1,100 J/(kg·K)を使いました。区間電力を5,120セル分に変換し、候補を変えても端子電力を固定します。地上走行を含む全3,400秒です。
- この積算は **50.747164 kWh、ピーク131.8912 kW** です。§S1冒頭の46.2 kWh、約145 kWとは一致しません。差の理由は断定せず、[入力した各区間](segments.csv)と両方の集計を[報告ファイル](report.json)に残しました。論文では試験の記録区間が地上走行を含まないことにも触れています。

以下はこの例で独自に置いた値です。開回路電圧3.6 V、内部抵抗12 mΩ、許容電流15 A、満充電時4.2 V、1セル46 g・16.6 mL、実装分40%、最大415 kg・230 L、最大100並列、初期温度・外気温25℃、温度上限50℃としています。選定時の放熱係数は1セル0.08 W/Kです。3D過渡解析では同じ値をセル群から機体への熱接触に使い、構造外面から25 W/(m²·K)で放熱します。

セル群は一温度、機体は1,871節点・5,526四面体の等価な中実体です。粗い格子の体積は192分割の形状サンプルより19.72%大きくなっています。温度は本モデルの計算結果です。論文の熱モデルの再実装、試験時系列の復元、実機の飛行可能時間・安全余裕の検証は行っていません。候補の直列数・並列数には元のモジュール構成で作れない組み合わせも含みます。

## 自分で結果を確かめる

例のページで区間を選び、「14区間で再計算」を押します。「別の直列・並列数で熱解析する」でセル数を変更できます。指定値は電圧、電力、電流、残量、搭載上限、選定時の温度を再確認してから反映します。

[選定表](comparison.csv)・[区間別損失](losses.csv)・[全時間履歴](history.csv)・[20%条件の入力](study.json)を個別に開けます。固定案の `feasible=0` は探索対象外を表します。

ソースルートで次を実行すると別フォルダに再計算します。

```sh
python -m pip install ".[dev]"
python -m scripts.benchmark_x57 --dest x57-repeat
python -m pytest tests/test_x57.py
```

各区間では電力を一定としてセル電流を求め、ジュール熱を時間順に加えます。5秒刻みのSDIRK2と、独立に行列を組んだSciPy BDFを区間端で比較しました。全6案で差の最大値はセル群0.000006 K未満、構造0.000011 K未満です。これは同じ仮定での数値解の一致を調べています。5つの探索結果については、1〜128直列、1〜100並列の全組み合わせを別の実装で列挙し、制約を満たす数と選定結果を照合します。

## English

[Run the reference](https://muratataturo.github.io/IAEA/examples/?study=x57&run=reference&lang=en) · [Replay the 20% design](https://muratataturo.github.io/AircraftPlot/?creative=x57&profile=x57&run=soc20&stack=103x58&show=engineering&module=battery&flightheat=1&lang=en)

This example draws the nominal architecture from Table 1 of the [NASA-hosted preprint](https://ntrs.nasa.gov/citations/20260009425) and the duty cycle from [supplement §S1](https://ntrs.nasa.gov/api/citations/20260009425/downloads/SI_final.pdf). A 128S × 40P equivalent represents two 128S × 20P packs. We multiply the listed per-cell powers by 5,120 once. All candidates supply the same 14 segments over 3,400 s. Their integral is 50.747164 kWh with 131.8912 kW peak. The summary estimates 46.2 kWh and about 145 kW. We leave that discrepancy unresolved and retain the segment values.

The six reported outcomes are our estimates. They depend on constant open-circuit voltage and internal resistance, fixed gross mass, ambient and initial temperature of 25 °C, a lumped cell group and an equivalent solid. We used 12 mΩ per cell, 46 g, 40% installation overhead, a 415 kg and 230 L allocation and a 50 °C model target. The study omits voltage drift, thermal ageing, imbalances, detailed packaging, power electronics and failure modes. There is no inference of individual cell temperatures, health, certification margins or in-service range.

At a 20% reserve the lightest feasible topology uses 103S × 58P. Minimizing loss over the same 169 feasible choices gives 113S × 57P. The latter costs another 30.07 kg and reduces modeled loss by 0.064 kWh. See [all results](comparison.csv) and [the numerical method](../../../ENGINEERING.md). Run the commands above for the independent integer enumeration and a BDF time-integration check.
