# Creative Mode · 工学解析

[電池の搭載位置と熱変形](examples/volume/placement/)では、最軽量の電池を選んで巡航までの温度を解き、揚力とピッチモーメントの両条件を調べます。[距離を変えて設計をやり直す](https://muratataturo.github.io/IAEA/examples/?study=placement&run=long-24&mode=live&lang=ja)

[電動4軸機の設計例](examples/wake/)では、3D後流から浮上に必要な電力を求め、電池の直並列候補を過渡熱解析で選別します。[Matrice 300 RTKの例](https://muratataturo.github.io/IAEA/examples/?study=wake&wake=structure&design=w79963777&cell=standard&lang=ja)では、機体への下向きの力を含めると基準の8セルから9セルに変わります。機体に与える荷重と温度を切り分けて変形を比較できます。

[13機のホバリングと電池](examples/rotor/)では、70 gと10 gの2種類の仮想セルで、電圧・電流・残量・質量・体積を確認した後、過渡熱伝導で候補を選びます。[搭載枠に収まらない例](https://muratataturo.github.io/IAEA/examples/?study=rotor&rotor=battery&design=w80798339&cell=standard&lang=ja)と[温度制約でセル数が増える例](https://muratataturo.github.io/AircraftPlot/examples/?study=rotor&rotor=battery&design=w79963777&cell=standard&lang=ja)を見比べられます。

[IAEA で始める](https://muratataturo.github.io/IAEA/?creative=evlift&show=engineering&module=battery&preset=evlift&lang=ja) · [AircraftPlot で始める](https://muratataturo.github.io/AircraftPlot/?creative=solar&show=engineering&module=thermal&preset=solar&lang=ja) · [5機の実験手順](examples/engineering/) · [English guide](#english-guide)

## まず試す

[荷重パルスを加える](https://muratataturo.github.io/IAEA/examples/?study=pulse&lang=ja)と、電池の位置を変えた全機の振動と応力を比較できます。**構造解析**の固有振動計算から加振時間と減衰を変えられます。[非線形の時刻歴計算](examples/volume/prisms/#pulse)と、[主翼のフラッター設計](examples/volume/flutter/)には別々の入力と解法を使います。

機体を選んで **解析** を開きます。解析内では、機体諸元と設定を変更するたびに計算を更新します。スマートフォンは **条件を編集** と **結果に戻る** で切り替えます。

- [太陽電池機の放熱比較](https://muratataturo.github.io/IAEA/?creative=solar&lang=ja&show=engineering&module=thermal&preset=solar) で、放熱係数と伝熱面積の積 UA を変更します。**熱応力** では、同じ温度履歴のもとで自由膨張と完全拘束を比較できます。
- [4つの翼の比較](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=engineering&module=structure&compare=table6) で、応力とたわみを読み取ります。**弾塑性** では、初期降伏モーメントの105%まで負荷し、除荷後の曲率や断面内の残留応力を調べます。
- [電池配置と振動・熱応力を比較](https://muratataturo.github.io/IAEA/examples/?study=modes&site=pair&modeN=48&mode=2&lang=ja) · [自分の機体で固有振動を計算](https://muratataturo.github.io/IAEA/?creative=bwb&show=engineering&module=structure&vibration=1&lang=ja)。**構造 → 全機の3D固有振動** で、電池を配置して次数や格子を選びます。表示するのは固定なし、初期応力なしの中実体近似です。[数値検査とCLI](examples/volume/prisms/#modes) を参照してください。 · [NASA X-57 の地上振動試験](https://muratataturo.github.io/IAEA/examples/?study=gvt&gvt=pairs&test=11&lang=ja)
- [eVTOL の電池](https://muratataturo.github.io/IAEA/?creative=evlift&lang=ja&show=engineering&module=battery&preset=evlift) で、最小搭載質量と最小損失を切り替えます。質量を反復計算したいときは「搭載質量を最小化」を選び、乗員・搭載物を含む電池以外の質量を指定します。

「基準に追加」で3案まで保持できます。比較時に「編集中の解析条件を全案に適用」を選ぶと、指定区間と明示的な設定値を一時的に共通化します。未指定の初期値は各機体から算出します。同じ桁板厚に揃える場合は、先に板厚を入力してください。変更は保存済みの機体に書き込みません。

材料、電気、伝熱、飛行条件は変更可能な仮定を含みます。結果は概念設計の教育用です。実機の性能保証、部品の選定、製造、耐空証明、飛行計画、安全判断には使用できません。公表値の有無・出典・補完の手順は [Creative Mode](CREATIVE.md) と [資料別の注意点](https://github.com/muratataturo/IAEA/blob/master/iaea/creative/data/SOURCES.md) に記載しています。

## 電池と機体を同時に調べる

[電池の例題](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=sizing&design=quad&sample=10) では、電気的に成立する構成を質量順に調べ直します。[飛行中の熱](examples/volume/prisms/#mission) では、時間ごとの内部損失を一つのセル群の発熱とし、接触熱コンダクタンスで機体の四面体格子と熱を交換します。機体外面から外気に放熱します。簡易モデルと詳細計算では熱の経路が違うため、最高温度の判定が変わることがあります。

- [実際に解いた全抗力から巡航電力を求める](examples/volume/prisms/#power) には、`profile=drag`、`cruiseCd` に全抗力係数、`electricEta` に駆動効率（%）を指定します。総質量、形状、飛行条件と参照面積が一致する点に限って有効です。質量反復と併用できません。
- [熱変形の時間刻みを確認する](examples/volume/prisms/#expansion) では、全77案の温度履歴を最大応力時刻などで可変刻みBDFと照合しています。各区間の最初の刻みを細分化し、元の刻みに段階的に戻す設定をブラウザとPythonで使えます。
- [12条件の探索](examples/volume/prisms/#sizing) では最大温度の余裕、格子、接触、熱伝達率、時間刻みの影響を調べます。探索中は機体総質量と所要電力を固定します。採用後は熱履歴と巡航中の構造応答を別々に確認してください。
- [NASA X-57 の14区間](examples/engineering/x57/) では、論文の負荷を使って残量と目的関数を変えます。表の合計と本文のエネルギーに差があるため、計算に使った値と再計算の手順を記しています。
- [時間ごとの熱変形](examples/volume/prisms/#expansion) では、電池の発熱で機体内に生じた温度差を用います。物体全体の剛体移動を除いて自由膨張を計算します。[4ローター案の705秒時点](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=expansion&design=quad&step=141)で「この時刻のFEMを開く」を選ぶと、その時刻の荷重と材料を確認できます。
- [定常熱と弾塑性](examples/volume/prisms/#heat) では、同じ粘性流れの荷重を受けた機体で熱源の分布と除荷後の塑性変形を調べます。

## 計算のつながり

| 入口 | 依存する計算 | 主な出力 |
| --- | --- | --- |
| 飛行条件 `mission` | 機体の飛行性能または指定した電力の区間 | 動力、所要時間、周囲温度、消費エネルギー |
| 熱解析 `thermal` | 飛行条件 | 発熱部と外装の温度履歴、最高温度、投入熱量、放熱量、UAの感度 |
| 熱応力 `restraint` | 熱解析と一軸材料則 | 自由熱ひずみ、全ひずみ、軸応力、累積塑性ひずみ |
| 構造解析 `structure` | 翼平面形、等価断面、質量と荷重 | せん断力、曲げ、応力、たわみ、桁質量、最大応力の位置 |
| 弾塑性 `plasticity` | 片持ち梁の最大曲げ応力位置の断面と、独立した試験片 | モーメント対曲率、除荷後の応力と曲率、応力対ひずみ |
| 電池最適化 `battery` | 飛行条件、仮想セル、搭載制約 | 直列・並列数、質量、容積、電流、電圧、SOC、温度、損失 |
| 総質量反復 `resize` | 電池最適化で選択 | 反復履歴、収束時の動力・電池・熱・翼の再計算、設計への反映 |

熱応力は一様な温度を与えた部材の試験です。主翼の曲げに加算しません。電池温度はセルの抵抗損失による別の計算で、熱解析の発熱割合には含めません。

## Python 3.11 以上で再現

いずれかのリポジトリの v1.2.0 以降をインストールします。以下の `iaea.creative` は AircraftPlot では `aircraftplot.creative` に置き換えます。どちらのプロジェクトでも、ソースルートから `python -m pip install .` で準備できます。

```sh
python -m iaea.creative.engineering --list
python -m iaea.creative.engineering solar --module restraint --set ambientShift=10 --set coolingW=0.025 --set limitC=75 --csv heat.csv
python -m iaea.creative.engineering bwb --module structure --set gLoad=1.5 --vtk wing.vtk
python -m iaea.creative.engineering box --module plasticity --set momentScale=1.5 --set reversal=reverse --save bending.json
python -m iaea.creative.engineering evlift --fixed-kg 2700 --save pack.json --csv traces.csv
python -m iaea.creative.engineering --read pack.json --adopt --save revised.json
python -m iaea.creative.engineering evlift --segments examples/engineering/duty.json --save manual.json
python -m iaea.creative.engineering --batch engineering.csv
python -m iaea.creative.engineering --source studies --module structure --set gLoad=1.5 --batch studies.csv
python -m iaea.creative.engineering box --explore table6 --batch box-600-engineering.csv
```

`--design mass=3500` のような機体変数の指定と、`--set gLoad=1.5` のような解析条件の指定を分けています。`--module` は繰り返し指定できます。省略時は全モジュールを実行します。`--adopt` は収束した案だけを反映し、反復中の桁板厚、熱定数、電圧と電池の搭載上限を固定して再計算します。電動化の仮定を採用したときは動力源と効率も変わります。

```python
from iaea.creative import design
from iaea.creative.engineering import defaults, run, study
from iaea.creative.engineering.batch import batch_rows

aircraft = design("evlift")
cfg = study({"gLoad": 1.5, "coolingW": 110, "reservePct": 25})
answer = run(aircraft, cfg, ["restraint", "plasticity", "battery"], fixed_kg=2700)
print(defaults(aircraft)["wallMm"])
print(answer["structure"]["peakMpa"])
if answer["resize"]["state"] == "ok":
    print(answer["resize"]["grossKg"])
for row in batch_rows(cfg, ["thermal", "structure"], source="studies"):
    print(row["id"], row["thermal_state"], row["structure_peakMpa"])
```

### データのやり取り

- 解析画面のJSONは `aero-design/1` に `engineering` と `analysis` を加えます。`engineering` は `{"schema":"aero-study/1","settings":{},"segments":[]}` の形式です。`settings` は明示した変更、`analysis.settings` は初期値を解決した結果です。解析JSONを読み込むときは保存された結果を破棄し、入力から再計算します。旧形式の設計も開けます。Webの上限は4 MiBです。
- 入力に使う `segments` は最大32区間です。1区間は `{"minutes":5,"powerKw":12,"ambientC":25}` のように指定します。`--segments` は配列だけを読み込み、自動で `profile=manual` に切り替えます。既定の地上放冷を重ねたくない場合は `--set cooldownMin=0` とします。指定区間がなくても翼と材料試験は独立して実行できます。
- 単一案CSVは `table` と `index` で系列を分けます。`mission`、`thermal`、`cooling`、`restraint`、`structure`、`coupon`、`section`、`residual`、`candidates`、`pack`、`resize` を必要に応じて出力します。時刻は分、温度は°C、長さは列名のmまたはmm、応力はMPaです。区間の切り替え時には同じ時刻に前後の電力・周囲温度を記録します。
- 比較CSVは1行が1案です。`design_*` はシナリオの機体条件、`assumed_*` は解決済みの仮定です。ブラウザの比較CSVでは既存の機体列 `scenario_*` を使います。各モジュールの `*_state` が `ok` か確認してください。空欄は未実施、対象外または解がない値です。`coverage` は出典の充足度を表します。
- 共有URLには機体名、条件、指定区間、基準案が含まれます。機密情報を含む設計はリンクの公開を避けてください。ブラウザでは機体解析を端末内で実行します。

## モデルと仮定

### 動力と区間

自動設定では巡航の距離を対気速度で割り、ホバー時間を離着陸に等分します。両モードで同じ高度を用います。周囲温度は標準大気の対流圏と高度11 km以上の等温層の近似に温度差を加えます。温度差は飛行性能の密度計算を変更しません。地上放冷は15°Cに温度差を加えた環境で電力ゼロとします。

`profile=aircraft` は既存の動力源でのエネルギー投入率です。`profile=electric` は巡航推進仕事率とホバー軸動力を指定効率で割る仮想の電動化です。自動設定では追加機器負荷を加え、太陽電池機では機器電力を含めます。発電による充電は差し引きません。`profile=manual` では指定した電力が機器を含む全電力で、指定温度を直接使います。上昇・遷移・降下を調べるには区間を指定してください。飛行段階ごとの消費電力を扱う背景は [NASA の X-57 電池評価](https://ntrs.nasa.gov/citations/20205004497) を参照してください。

### 発熱部と外装

集中熱容量を2点に分けて過渡応答を解きます。`P` は入力W、`f` は発熱割合、`G` と `UA` はW/K、`C` はJ/Kです。伝達係数と比熱は一定とします。[MITの熱回路の講義](https://ocw.mit.edu/courses/6-622-power-electronics-spring-2023/mit6_622_s23_lec16_hand.pdf) に基本となる近似の説明があります。

```text
Ccore dTcore/dt = f P − G (Tcore − Tcase)
Ccase dTcase/dt = G (Tcore − Tcase) − UA (Tcase − Tambient)
```

区間内は入力一定です。2つの固有モードを指数関数で積分し、区間の端点と時間微分がゼロになる内部時刻を調べます。放熱量は投入熱量から内部エネルギーの変化を引きます。周囲から加熱されると負になる場合があります。UAがゼロなら断熱です。感度表では同じ負荷でUAを0、0.5、1、1.5、2倍にします。形状内の温度分布、流れ場、放射、相変化は計算しません。

### 熱応力と材料試験

初期温度が無応力の一様な棒を仮定します。発熱部または外装の温度を用い、自由熱ひずみを `εth = α(T−T₀)` とします。拘束率 `r` を0〜1の比で表し、端部の全ひずみを `(1−r)εth` に指定します。材料則への入力は `−r εth` です。0%で自由膨張、100%で端部固定です。途中の値は指定変位で、支持ばねの剛性とは異なります。温度による材料定数の変化と温度場への力学的フィードバックはありません。自由熱ひずみが±5%を超えると `thermalRange` で停止します。[INLの熱膨張ひずみの定義](https://mooseframework.inl.gov/source/materials/ComputeThermalExpansionEigenstrain.html) も参照できます。

一軸の等方硬化則を熱応力、材料試験片、断面の各繊維で共用します。試験片は指定ひずみまで負荷し、応力ゼロまで除荷します。往復を選ぶと、逆方向の負荷と除荷も実行します。[Jönköping University の弾塑性教材](https://mechanics.ju.se/SolidMechanics/Plasticity.html) にある試行応力と降伏面への戻し計算に基づきます。

```text
σtrial = E (ε − εp)
Δp = max(0, |σtrial| − σy − H p) / (E + H)
εp ← εp + sign(σtrial) Δp
p  ← p + Δp
σ  = E (ε − εp)
```

`εp` は符号付き塑性ひずみ、`p` は累積塑性ひずみ、`H` は等方硬化係数です。単調負荷での降伏後の接線係数は `EH/(E+H)` です。初期値のヤング率70 GPa、初期降伏応力280 MPa、硬化係数1 GPa、線膨張係数23 µm/m/K は仮想の材料です。合金や実機の物性を同定した値ではありません。

### 翼の構造と弾塑性断面

左右対称な飛行を仮定し、半翼を翼根固定・翼端自由のEuler–Bernoulli梁に置き換えます。翼根で中空長方形の幅・高さを翼弦比で定義し、板厚を含む3寸法を線形にテーパーさせます。長方形の外寸を `b,h`、板厚を `t` とすると `I = [b h³ − (b−2t)(h−2t)³]/12` です。各節点の変位と回転に [3次のHermite梁要素](https://www.clear.rice.edu/mech517/Beam/Cubic_beam_matrices_JEA.pdf) を用い、要素ごとにGaussの3点積分を行って帯行列を解きます。せん断力・曲げモーメントは各節点より翼端側の荷重を積分して求めます。

- 主翼面が `N` 枚あるとき、片側1枚の揚力を `n m g/(2N)` に揃えます。複葉とボックス翼は2枚に等分します。揚力は楕円分布、翼弦長に比例、一様のいずれかです。桁の慣性荷重と集中質量を指定できます。集中質量は総質量に含まれる前提です。
- 自動の翼根板厚は全桁の薄肉近似質量を総質量の8%と仮定し、基準の断面比と密度で計算します。翼根翼弦の2%を上限とし、入力範囲に制限します。桁質量が総質量を自動で変更することはありません。
- 節点の曲げ応力は外縁で `|M|h/(2I)` です。変位が半翼長の10%を超える場合や半翼長と桁高さの比が10未満の場合は近似に注意してください。10%と10はモデル上の警告基準です。降伏後も梁自体は線形弾性のままです。
- 最大曲げ応力位置の断面について、半断面32積分点とその鏡像で曲げモーメントの釣り合いを解きます。外縁の応力は別途記録します。曲率からひずみを求め、荷重履歴の各段階でNewton法と区間の二分を併用します。倍率はその断面にだけ適用します。塑性を経験した面積は積分点での推定です。`cutoff` はひずみ上限内で解が得られなかった状態で、最終成功点までを出力します。
- このページの梁モデルは翼間の結合、接合部、ねじり、せん断変形、座屈、空力弾性、疲労・損傷を扱いません。別の[全機3D解析](VOLUME.md)では外形から立体格子を作成し、全体の変形や圧力、温度分布を調べられます。

[Euler 3D](examples/volume/euler/)はブラウザで全幅の圧縮性外部流と有限変形を反復します。[立体要素の弾塑性](examples/volume/material/)は大変形を扱う有限ひずみモデルと、微小ひずみモデルで負荷と除荷を比較できます。

[NASA CRMの四面体FEM](examples/volume/crm/)では左右全幅の外形にSU2の表面圧力を載せ、変形や応力と流れ場の断面を調べられます。構造モデルの材料と支持条件は仮定です。

立体構造に進むときは、[NASA V15のシェルとはり](examples/volume/wingbox/)、[荷重によるねじれの風洞比較](examples/volume/tunnel/)、[全幅の静的な流体構造連成](examples/volume/elastic/)を個別に試せます。これらの格子や支持条件は、ここで扱う自由設計の片持ち梁と異なります。

### 3D表示とVTK

構造解析で桁をドラッグして向きを変え、変位の表示倍率を1、5、10倍に切り替えます。破線は無負荷時の輪郭です。曲げの軸応力は引張を正、圧縮を負とします。青は圧縮、橙は引張で、色の範囲は各案の応力最大絶対値に応じて変わります。案の比較には凡例や数表の値を使ってください。

「変位・応力 VTK」または `--vtk wing.vtk` で [VTK Legacy形式](https://docs.vtk.org/en/latest/vtk_file_formats/vtk_legacy_file_format.html) の非構造格子を保存できます。各節点で箱桁の外周と内周に4点ずつ置き、要素ごとに4つの六面体で結びます。座標は翼幅方向x、翼弦方向y、上向きzで単位はmです。無変形の座標に、変位ベクトル `displacement_m = (−z θ, 0, w)`、曲げの軸応力 `sigma_xx_MPa = −E κ z`、初期降伏応力に対する絶対値の割合 `elastic_yield_ratio` を付けます。表示倍率はデータに掛けません。ParaViewなどで変位を可視化できます。六面体は線形梁の結果を表示するための格子です。

### 電池の整数最適化と連成

同じ仮想セルを直列 `S`、並列 `P` に配置します。端子の電力需要を全セルに均等配分し、セル当たりの電力を `p`、一定の開回路電圧を `V`、内部抵抗を `R` とします。[等価回路による電池モデル](https://pangea.stanford.edu/ERE/pdf/OnoriPDF/Journals/3.pdf#page=3) のうち直流抵抗の項だけを使います。小電流側の解は次の通りです。

```text
p = I (V − I R)
I = 2p / (V + √(V² − 4 R p))
Vbus = S (V − I R)
Qloss = S P I² R
Ccell dT/dt = I² R − UAcell (T − Tambient)
```

電流の時間積分で満充電からの残量を計算します。セル温度には [集中熱容量モデル](https://docs.pybamm.org/en/pybamm-v26.10.1.1/source/examples/notebooks/models/thermal-models.html) を用い、発熱は抵抗損失だけを含めます。各区間内は単調応答なので端点の最高温度を確認します。

1. 開回路電圧による最低バス電圧と満充電時の上限から直列数を絞ります。
2. 直列数ごとに並列数を増やすと、セル電流、電圧降下、消費電荷、発熱が単調に減る仮定です。電力、電流、負荷電圧、最高温度、予備残量を満たす最小並列数を二分探索します。質量・容積・並列数の上限で最大並列数も求めます。
3. 有効範囲の最小質量か最小損失を選びます。抵抗が正で損失最小を選ぶと、セル数を増やせるほど有利になります。抵抗ゼロなら最小質量、セル数が同じなら小さい直列数を優先します。候補表は各直列数の代表と並列数の範囲です。除外理由は直列数ごとに1件で、全組合せの失敗回数ではありません。
4. 反復計算では `m_next = m_fixed + m_pack` として毎回飛行動力から計算し直します。初期の機体総質量に新しい電池を重ねません。離散的なセル数が安定して総質量が一致すると終了します。任意区間と損失最小化には反復を適用しません。循環、上限超過、32回で未収束の場合は採用できません。

初期セルは4.5 Ah、3.6 V、満充電時4.2 V、12 mΩ、25 A、70 g、25 mLの仮定です。質量・体積に25%の搭載増分を加え、最低残量20%とします。数値は製品の定格を示しません。電圧・抵抗のSOC依存性、温度依存性、劣化、配線、冷却系の設計、充電、ばらつき、保護回路、故障、熱暴走は対象外です。

**eVTOL の計算例**　総質量3,843 kgで入力エネルギーは70.566 kWh、ホバー時の入力は約942 kWです。性能タブで比エネルギーだけから求めた値は176.42 kgです。仮想セルの制約を加えると117,000組中3,498組が成立し、最小搭載質量は141直列×81並列で999.34 kgとなります。ピーク電流は24.993 A、終了時SOCは60.68%で、この計算例は電流制約の影響が大きくなっています。電池以外を2,700 kgと仮定した別の反復では総質量3,609.56 kg、電池909.56 kg、入力65.59 kWhです。

## 一括計算と検証

[全案の解析ZIP](https://github.com/muratataturo/IAEA/releases/download/v1.2.0/aircraft-engineering-1.2.0.zip) · [実験用の5機と600案](https://muratataturo.github.io/IAEA/examples/engineering/engineering-examples.zip)

公開諸元12,242件、研究例18件、基本形状28件の初期案です。資料間の重複や派生型、補完された値を含みます。カタログ全件では5機の実験用上書き値を適用していません。収録機体を一意に数えたり、実物の設計・試験結果として解釈したりする用途には適しません。

| モジュール | 数値が得られた案 | その他の状態 |
| --- | ---: | --- |
| 動力・温度・熱応力 | 各11,169 | 無動力746、動力モデルの範囲外373 |
| 翼の構造 | 11,465 | 対応する固定翼なし823 |
| 弾塑性断面 | 11,448 | 固定翼なし823、上限内で未収束17 |
| 電池最適化 | 77 | 電池以外11,076、無動力746、範囲外373、制約下で解なし16 |

**検証の範囲**　熱容量間の断熱平衡・定常解・熱収支、自由膨張と完全拘束、一様分布荷重の片持ち梁の閉形式解、楕円分布の重心、集中荷重の重ね合わせ、単軸の降伏と除荷、断面モーメントの釣り合い、電池探索と小規模総当たりの一致をテストします。反復後の機体を採用して再計算した際にも主要な値の一致を確認します。これは実装の確認で、実機での妥当性確認は別途必要です。

```sh
python -m pytest tests/test_engineering.py
python -m scripts.build_engineering dist
cd web
npm run build
npm test -- engineering.spec.ts
```

Pythonの計算コードをPScriptでブラウザ用に変換します。各アプリのWebビルドがPythonの期待値を生成し、ブラウザ用コードの全系列、単位付き数値、状態を照合します。資料由来のデータを再配布する際は、出典と個別のライセンスを維持してください。

## English guide

[Reproduce the NASA X-57 power profile](examples/engineering/x57/#english), or [size a battery against twelve thermal samples](examples/volume/prisms/#english). The 3D model conducts heat through a tetrahedral airframe and couples it to a single cell group. Its discrete mass search holds gross mass and mission power fixed. Check volume, available non-battery mass and cooling assumptions separately.

Open [IAEA](https://muratataturo.github.io/IAEA/?creative=evlift&lang=en&show=engineering&module=battery&preset=evlift) or [AircraftPlot](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=en&show=engineering&module=structure&compare=table6). Choose **Analysis**, then a module. On a phone, **Edit inputs** switches panes. Pin up to three designs alongside the current one. Use **All metrics CSV** for summaries, **CSV** for full series and **JSON** for a portable study. Imported results are discarded and recalculated.

- **Mission** uses the aircraft model, a hypothetical electric conversion or up to twelve constant electrical loads in kW with durations in minutes and ambient temperatures in °C. Solar charging is excluded.
- **Thermal** solves a two-capacitance network per stage. **Thermal stress** drives a separate uniaxial member using the core or case temperature, imposed expansion restraint and the same isotropic hardening law as the material test.
- **Structure** solves a tapered cantilever using cubic Euler–Bernoulli elements. Drag the beam to rotate it. Use **Fields · VTK** or `--vtk wing.vtk` to export an undeformed display grid with true displacement in metres, signed axial stress in MPa and an absolute stress-to-yield ratio. **Plasticity** adds a cyclic material test and an independent fiber section at the station of peak elastic bending stress. A strain cutoff reports an incomplete solution. The shell in the 3D viewer is separate from the beam calculation.
- **Battery sizing** searches integer series and parallel counts under current, bus voltage, capacity, cell temperature, mass and volume limits. Identical constant-voltage, constant-resistance cells allow a monotone search per series count. The optional mass iteration recomputes demand from a user-supplied non-pack mass. Applying a converged solution preserves the thermal, section and integration assumptions.
- For Python 3.11+, run `python -m iaea.creative.engineering --list` or use `aircraftplot.creative.engineering`. Pass `--module` repeatedly for independent chains, `--segments` for a custom duty array or `--batch results.csv` to screen the catalog. The [worked examples](examples/engineering/) include a duty file. Blank values are unavailable. Check the corresponding `*_state`.

All materials, boundary conditions and cells are illustrative. The reduced models here omit detailed electrochemistry and safety systems. See the separate [3D module](VOLUME.md#english-guide) for nonlinear whole-body deformation, flow and heat transfer. Do not use them for fabrication, flight, certification or safety decisions.
