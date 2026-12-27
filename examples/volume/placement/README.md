# 電池の置き場所で、飛行中の温度と姿勢はどう変わるか

[IAEAで温度と荷重を動かす](https://muratataturo.github.io/IAEA/examples/?study=placement&run=x57-24&field=temperature&cut=1&lang=ja) · [AircraftPlotで巡航距離を変えて再計算](https://muratataturo.github.io/AircraftPlot/examples/?study=placement&run=long-24&mode=live&lang=ja) · [English](#english)

**まず試す**　100 kmの例で24分割と32分割を切り替えてください。24分割では電池の指定位置57.71%で揚力とモーメントの条件を満たします。32分割と48分割では前後の端点のモーメントがともに負でした。この2点から区間内の解の有無は判断できません。最適な搭載位置として1つの値を勧められるほど、格子を変えた結果は揃っていません。

- [150 kmの例](https://muratataturo.github.io/IAEA/examples/?study=placement&run=long-48&field=movement&gain=100&lang=ja)では、同じ総質量のもとで電池の質量が変わります。電池以外に使える質量も比べてください。
- [熱膨張の比較](https://muratataturo.github.io/AircraftPlot/examples/?study=placement&run=x57-24&pos=0&field=stress&gain=20&lang=ja)では「同じ温度分布で、熱膨張の有無を比較」を開きます。20%と75%の各位置で節点温度の一致を確認してから、膨張係数を23 µ/Kと0に変えて迎角と変形を解き直します。
- [電動垂直離着陸機](https://muratataturo.github.io/IAEA/examples/?study=placement&run=evlift-48&field=membrane&gain=20&lang=ja)は翼で飛ぶ巡航時を扱います。元の巡航速度58.33 m/sではマッハ数が解析範囲を下回るため、速度を75 m/sに変更しました。前後のホバリング区間も発熱の計算に含めます。

## 計算した位置と採否

電池の指定位置は格子上の前端を0%、後端を100%とする距離の割合です。接触節点の重みで決まる電池質量の中心を別に示しています。候補がない行では最後に調べた端点の値を使っています。

| 例 | 位置数 | 採否 | 指定 % | 電池中心 x (m) | 迎角 (°) | My (N·m) | セル最高 (°C) | 最大変位 (mm) | 内部応力 (MPa) |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|
| [x57-24](https://muratataturo.github.io/IAEA/examples/?study=placement&run=x57-24&field=temperature&lang=ja) | 5 | 候補 | 57.7065 | 5.0076 | 5.68003 | -0.168 | 30.703 | 2.5614 | 6.2949 |
| [x57-32](https://muratataturo.github.io/IAEA/examples/?study=placement&run=x57-32&field=temperature&lang=ja) | 2 | 同符号 | 75.0000 | 6.7031 | 5.19516 | -1106.659 | 30.131 | 2.7505 | 6.3725 |
| [x57-48](https://muratataturo.github.io/IAEA/examples/?study=placement&run=x57-48&field=temperature&lang=ja) | 2 | 同符号 | 75.0000 | 6.6663 | 5.30455 | -279.606 | 30.216 | 3.0192 | 5.5606 |
| [long-24](https://muratataturo.github.io/IAEA/examples/?study=placement&run=long-24&field=temperature&lang=ja) | 5 | 候補 | 53.9817 | 4.6960 | 5.68047 | -0.165 | 26.321 | 2.6902 | 5.9070 |
| [long-32](https://muratataturo.github.io/IAEA/examples/?study=placement&run=long-32&field=temperature&lang=ja) | 4 | 候補 | 70.1147 | 6.1011 | 5.19551 | +0.563 | 26.254 | 2.8812 | 5.6540 |
| [long-48](https://muratataturo.github.io/IAEA/examples/?study=placement&run=long-48&field=temperature&lang=ja) | 4 | 候補 | 66.4468 | 5.7663 | 5.30481 | -5.314 | 26.354 | 3.1348 | 3.5251 |
| [evlift-24](https://muratataturo.github.io/IAEA/examples/?study=placement&run=evlift-24&field=temperature&lang=ja) | 5 | 候補 | 34.6777 | 3.7788 | 6.25331 | +0.622 | 30.356 | 2.6199 | 9.3199 |
| [evlift-32](https://muratataturo.github.io/IAEA/examples/?study=placement&run=evlift-32&field=temperature&lang=ja) | 7 | 候補 | 56.2363 | 5.4954 | 5.28631 | -1.536 | 30.676 | 2.6857 | 9.5527 |
| [evlift-48](https://muratataturo.github.io/IAEA/examples/?study=placement&run=evlift-48&field=temperature&lang=ja) | 7 | 候補 | 51.7000 | 5.0594 | 6.43739 | -1.837 | 30.525 | 2.7565 | 11.5201 |
| [cold-24](https://muratataturo.github.io/IAEA/examples/?study=placement&run=cold-24&field=temperature&lang=ja) | 5 | 候補 | 57.7035 | 5.0074 | 5.67569 | -0.164 | 30.703 | 0.1724 | 0.9251 |

熱膨張だけを変えた対照例の `cold-24` でも、配置の探索ごとに迎角を解き直します。

- 指定位置 20% では、熱膨張を考慮すると最大変位が 0.1733 mm から 2.6133 mm、内部の最大ミーゼス応力が 0.9256 MPa から 5.2192 MPa に変わりました。

- 指定位置 75% では、熱膨張を考慮すると最大変位が 0.1722 mm から 2.6388 mm、内部の最大ミーゼス応力が 0.9232 MPa から 6.2573 MPa に変わりました。

### 手順と前提

1. 抗力極線と飛行区間から必要電力を計算します。電圧、電流、容量、温度、質量、容積などの制約を満たす直並列のうち最軽量の電池を選びます。1回の探索では電池と機体の総質量を固定します。
2. 電池位置ごとに、発熱、機体との熱交換、外気への放熱を含む過渡熱伝導を解きます。機体内部には一次四面体要素（TET4）を使います。電池の質量と接触熱の重みは同じです。セル温度はパック全体を代表する1自由度です。最大時間刻みは5 sです。飛行区間が変わるたびに最初の刻みを4分割し、次を2分割します。
3. 巡航終了時の機体温度を保持し、迎角ごとに3次元Euler流れと非線形な外板・内部の変形を反復します。出発点は毎回変形前の機体です。慣性リリーフを用いて、剛体運動を除いた変位を求めます。エンジンや座席の局所剛性、固定具や電池セルの形状は省略しています。
4. 変形後の揚力と重量の差が重量の0.02%以内に入る迎角を探します。位置を変えたとき、前回の迎角は初期値にだけ使います。重心まわりのピッチモーメントの絶対値が「重量 × 格子の基準長さ」の0.01%以内に入り、電池最高温度が上限以下のときだけ候補にします。
5. 3D表示は巡航終了時です。黄色の点は機体重心、青緑の輪は電池質量の中心です。変形を拡大してもマーカーは実寸位置です。温度履歴の時刻はグラフだけを動かします。圧力係数と外板応力は表面にだけ定義されます。

**適用範囲**　X-57を参考にした簡略形状と電動機の概念形状を使っています。粗い非粘性格子では、数値拡散による抗力が大きくなります。圧力抗力と速度の積を画面に併記し、電池選定に使った飛行計画の電力と分けています。推力線が重心を通ると仮定し、推力、横力、他軸のモーメントや安定性の条件は解いていません。電池の収納可否、局所強度、実機性能や安全性は別途検証が必要です。

## 検算とファイル

10条件で電池位置46か所を調べ、迎角90回を計算しました。揚力、モーメントと温度の条件を満たしたのは8条件です。残る2条件も端点の計算を収録しました。

- 熱の連立方程式を別に組み立て、区間ごとに可変刻みの後退差分法（BDF）で解き直しました。飛行区間終了時に比較した最大温度差はセル 1.03e-05 K、機体節点 0.00149 K です。熱収支の最大残差は 9.08e-05 J です。
- 全試行の圧力を変形後の表面で再積分し、流体の計算値に対する無次元差は最大 1.76e-14 でした。熱ひずみを含めて応力を別に復元した際の相対 L2 誤差は最大 1.23e-10、固体側で再計算した重心まわりのモーメントの差は最大 7.55e-06 N·m でした。
- 検算の対象は同じモデルの離散化、荷重伝達と数値解です。温度や応力の実験値との比較、格子収束と飛行安定性の評価は含みません。

- [各位置の諸量](positions.csv) · [熱とモーメントの検算](heat.csv) · [迎角ごとの圧力・応力・荷重の検算](checks.csv)
- 機体形状と温度・変位・応力の表示用データは [fields.zip](fields.zip)、数値履歴は [placements.json.gz](placements.json.gz) にあります。バイナリ形式は [生成処理](../../../scripts/benchmark_placement.py) と [読込検査](../../../scripts/placement_web.py) を参照してください。
- [IAEAの計算データ](https://github.com/muratataturo/IAEA/releases/tag/v1.14.0)と[AircraftPlotの計算データ](https://github.com/muratataturo/AircraftPlot/releases/tag/v1.14.0)から同じ `placement-*.zip` を入手できます。全試行の熱履歴、実際の流れ場、変形、応力、入力と検査用のハッシュを含みます。
- [基礎の電池モデル](../../../ENGINEERING.md) · [全機計算](../../../VOLUME.md) · [揚力の探索](../balance/) · [X-57の電池比較](../../engineering/x57/)

## ブラウザとPythonで同じ条件を使う

「条件を変えて解く」で距離、速度、総質量、配置範囲、材料や熱条件を変更できます。計算は端末内で行い、停止するとそれまでに完了した試行を残し、候補を取り消します。「入力 JSON」を保存すると、同じ設定をもう一方のアプリとPythonで読み込めます。自分で作った電動機はCreative Modeの機体JSONから開けます。抗力極線モデル、飛行区間の自動設定、最小質量での電池選定、巡航マッハ数0.20〜0.95が対象です。読み込んだ格子や結果を使い回さず、機体諸元から格子を作り直します。

リポジトリのルートで `python -m pip install -e '.[euler]'` を実行します。出力先は新しいフォルダを指定してください。以下はIAEA用です。AircraftPlotでは `iaea` を `aircraftplot` に置き換えてください。

```sh
python -m iaea.creative.volume.placement example --key x57 --grid 24
python -m iaea.creative.volume.placement longer --km 150 --grid 48
python -m iaea.creative.volume.placement without-expansion --alpha-micro 0
python -m iaea.creative.volume.placement replay --read placement-input.json
python -m iaea.creative.volume.placement electric --key evlift --speed 75 --grid 32
```

`placement.json` と `placement.csv` に結果を保存します。端点が同符号なら `unbracketed` となり、コマンドは非ゼロで終了します。解がない条件も結果に含めます。流れ場を再現する際は各 `trial-*/final` にある温度場と圧力を両方使います。`loads.json` だけを使うと温度変化による荷重が欠けます。

## English

[Compare placements](https://muratataturo.github.io/IAEA/examples/?study=placement&run=x57-24&lang=en) · [Recompute an electric aircraft](https://muratataturo.github.io/AircraftPlot/examples/?study=placement&run=evlift-24&mode=live&lang=en)

Each case uses a fixed gross mass. The lightest eligible pack comes from the mission polar. For every station the solver recomputes the transient pack and airframe temperatures. It then holds the end-of-cruise nodal temperatures fixed while iterating the Euler pressure and nonlinear solid and membrane displacements. Inertia relief removes the rigid body response. A trial requires a relative lift error no larger than 0.0002. A placement is eligible only if the pitch moment about the CG also satisfies `abs(My) / (weight × reference length) ≤ 0.0001` and the pack stays within the thermal limit.

All 46 stations and 90 converged angle trials are included. The first table lists the accepted station or last endpoint, the distributed pack centroid, incidence, moment, peak cell temperature, displacement and stress. Two of ten searches have same-sign endpoint moments. No location is selected for those grids. The other grids show substantial spread. These results do not establish a grid-independent installation position. The imposed thrust line passes through the CG. Propulsive equilibrium, lateral balance, stability, packaging and mount strength remain outside this example. Coarse Euler pressure drag can be dominated by numerical error and is unsuitable for sizing the pack.

Use the commands above from either repository. CLI flags override the `placement.controls` object in the input file. For independent verification install `.[dev]` and run `python -m scripts.verify_placement example` or point that command at an extracted release case. The archive contains `design.json`, the paired grids, all angle trials, full VTK fields, thermal histories, the station search, audit results and checksums. Use `python -m scripts.benchmark_placement work` to recompute all ten cases. Then run `python -m scripts.benchmark_placement work --phase package` with fresh output and archive folders. The verifier reconstructs the mesh and heat source, compares variable-step BDF at physical leg boundaries, reintegrates wall pressure and recovers stress including thermal stretch.

The geometry, stiffness, loads and atmosphere are educational assumptions. No measured validation of these pack positions is implied.
