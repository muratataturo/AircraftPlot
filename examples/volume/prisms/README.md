# 全幅RANSと非線形FEMで設計案を比較する

[IAEA で例題を開く](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=prisms&run=sa-bwb24) · [AircraftPlot で開く](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=prisms&run=sa-bwb24) · [English](#english)

機体にかかる圧力と摩擦、構造の変形、電池の損失熱を別々に確認し、最後に同じ格子上で組み合わせます。数値解の再現性と設計上の妥当性は別に調べてください。機体の内部構造、材料、支持部、機器の配置を実機から取得した例ではありません。耐空性や電池の安全性の判定には使えません。

| 試したいこと | 最初の操作 | 確認する量 |
|---|---|---|
| [翼胴一体型の変形を流れに返す](https://muratataturo.github.io/IAEA/examples/?study=prisms&run=sa-bwb24&lang=ja) | 圧力、壁面摩擦、変位を切り替える | 表面の変位差と6分力の変化 |
| [箱翼の格子を変える](https://muratataturo.github.io/AircraftPlot/examples/?study=levels&design=box&lang=ja) | 同じ迎角で N 24 と 32 を比較する | 揚力、抗力、体積、応力の差 |
| [構造を細分化して比較](https://muratataturo.github.io/AircraftPlot/examples/?study=airframes&airframe=box24&axis=y&station=13&component=FzN&lang=ja&mesh=refined&view=difference) | 8条件、同一形状・表面荷重、要素を8分割 | 218断面、変位差の分布、[比較と再現手順](refined/) |
| [主翼・胴体・尾翼を切る](https://muratataturo.github.io/AircraftPlot/examples/?study=airframes&airframe=fin&axis=y&station=13&lang=ja) | 11条件、方向、位置、力とモーメント、要素次数 | 302断面、4点・14点積分の照合、[全機のVTKと検証](airframes/) |
| [同じ荷重で翼の曲げを解き直す](https://muratataturo.github.io/AircraftPlot/examples/?study=quadratic&eta=0.502&side=right&order=10&lang=ja) | 要素次数、ヤング率、荷重、体積積分点 | 全幅の非線形FEM、18断面の応力と釣り合い、[再現手順](quadratic/) |
| [2つの風洞で翼面の圧力を比べる](https://muratataturo.github.io/IAEA/examples/?study=pressure&tunnel=ames&level=131&point=2&match=lift&eta=0.502&tap=128&side=upper&lang=ja) | 揚力か迎角を合わせて測点を選ぶ | 断面ごとの圧力差と部分荷重、[再現手順](pressure/) |
| [主翼・胴体を風洞と比較する](https://muratataturo.github.io/IAEA/examples/?study=lift&lang=ja) | 格子と計算点を選ぶ | 等揚力の迎角、抗力差、ピッチングモーメント |
| [ナセルと尾翼まで含める](https://muratataturo.github.io/AircraftPlot/examples/?study=prisms&run=sa-fin&lang=ja) | マッハ数断面を開き、翼の上面から機体内部に移る | マッハ数、壁面 y⁺、ミーゼス応力 |
| [発熱位置と除荷を変える](https://muratataturo.github.io/IAEA/examples/?study=wallheat&run=unload&lang=ja) | 熱源を中央と左右に置き、次に降伏後の除荷を選ぶ | 熱収支、最大温度、残留変位 |
| [飛行中の熱を追う](https://muratataturo.github.io/AircraftPlot/examples/?study=flightheat&lang=ja) | セルと構造の熱接触を半分にする | セル群の最高温度と巡航終了時の構造変形 |
| [電池を再選定する](https://muratataturo.github.io/IAEA/examples/?study=sizing&design=quad&sample=10&lang=ja) | 基準条件、12条件を順に選び、PCまたはブラウザで再計算する | 質量、温度上限の超過回数、放電終了時の残量 |
| [電動機の抗力を電池質量に換算する](https://muratataturo.github.io/IAEA/examples/?study=power&lang=ja) | 距離と効率を変えてみる | 巡航電力、電力量、電池質量と残りの質量 |
| [電池配置と固有振動](https://muratataturo.github.io/IAEA/examples/?study=modes&site=pair&modeN=48&mode=2&lang=ja) | 振動形を再生、配置と格子を変更 | 周波数、温度、最大変位、応力の違い |
| [NASA X-57 Mod IIの振動試験](https://muratataturo.github.io/AircraftPlot/examples/?study=gvt&lang=ja) | 試験モード、支持方法、減衰を変更 | 周波数差、形状の対応度、包絡線の半減時間 |
| [NASA X-57 の14区間](../../engineering/x57/) | 残量制約と目的関数を変える | 搭載質量、内部損失、電圧と温度 |

## 設計から計算まで

1. Creative Mode で機体を選び、形状と飛行条件を編集します。全機3D解析の Euler で「設計中の機体」を使い、流体と構造の対応格子を作ります。自動格子は概念設計用です。薄い翼、隙間、翼と胴体の接合部の形状を必ず確認してください。
2. 「粘性流れと全機FEM」でレイノルズ数、基準長、境界層を設定します。設計巡航の選択時は気温、マッハ数、レイノルズ数を速度と高度から計算します。例題の「格子と条件を設定」は元の格子の識別値が一致した場合に層の条件を復元します。解析前に設定値と出力コマンドを確認してください。
3. 入力 ZIP を保存します。内容は `job.json`、`body.eg3`、`loads.tet` の3ファイルです。格子の照合に SHA-256 を使い、境界面の位置と接続も検査します。ソルバーの設定と起動コマンドは受信したデータから読み込まず、ローカルで組み立てます。
4. SU2 8.6 と Python の `rans` 追加依存を入れたPCで、表示されたコマンドを実行します。ブラウザ内では Euler、過渡熱、構造、保存済みRANSの再生や荷重条件の変更ができます。新しい粘性流れの計算はPC上で実行します。
5. 計算後の `result` にある荷重、STL、TET4、流体のVTKと対応表を3D画面で開きます。大きなケースはデスクトップを推奨します。VTKはParaViewでも確認できます。

両プロジェクトで計算と交換形式は共通です。下の例は IAEA のリポジトリ直下で、Python 3.11 以上を使います。AircraftPlot ではモジュール名の `iaea` を `aircraftplot` に変えます。入力ファイル以外の出力先には毎回新しい名前を使います。

```sh
python -m pip install ".[rans]"
python -m iaea.creative.volume.hybrid --help
python -m iaea.creative.volume.hybrid prepare examples/volume/prisms/sa-box24/job.zip check-grid
python -m iaea.creative.volume.hybrid run examples/volume/prisms/sa-box24/job.zip fixed-box --threads 2 --young-gpa 5 --full-field
python -m iaea.creative.volume.hybrid couple examples/volume/prisms/sa-bwb24/job.zip flexible-wing --threads 2 --young-gpa 1 --full-field
```

`prepare` は入力検査と SU2 格子の作成、`run` は固定形状を1回解いて荷重を転送、`couple` は変形を流体格子に返して再計算します。`--full-field` で追加の物理量を保持します。独自形状には [対応格子の作成手順](../paired/) も使えます。

## 壁面からの荷重と静的な双方向連成

- 圧縮性・定常RANS、Spalart–Allmarasモデル、滑りなし断熱壁を使用します。例題の混合格子は壁面に16層の三角柱を置き、外側に四面体を使用します。層厚は局所的な干渉と格子品質に応じて制限します。各 `audit.json` で実際の初層高さ、切り詰めた節点数、y⁺、荷重の内訳を確認できます。
- 最終ステージの密度と乱流変数の対数残差をそれぞれ −9、−7 以下とし、直近100反復での係数の変動も確認します。前のステージの再開ファイルが一致することを検査します。途中で停止した解を収束解としては取り込みません。
- 圧力、接線方向の摩擦、法線方向の粘性応力を区別します。保存した流体状態から壁面の速度勾配と粘性応力を再構成し、SU2 の合力・モーメントと照合します。全幅を独立に積分し、左右差と横力も記録します。
- 変形前の四面体を構造の基準とし、変形後の座標でモーメントを検査します。既定の材料は有限変形の圧縮性ネオフック体です。翼胴一体型に 1 GPa、箱翼に 5 GPa を指定したのは、変形の影響を見やすくするための仮定です。機体の実測剛性ではありません。
- 双方向連成では内部の流体格子に表面の変位を滑らかに延長し、壁面の層を作り直します。変位差、相対変位差と空力係数の差がすべて許容範囲に入るまで反復します。各 `coupling.csv` に固定点反復、`stage-*-history.csv` に最終形状での流体反復を記録しています。動的なフラッター・突風応答は扱いません。

[全例の比較表](comparison.csv) は同じ流れに対して構造に渡す荷重を3通り変えています。`CL` と `CD` は流体側の合計、`meanLift` と `meanDrag` はその行で構造に渡した成分の係数です。`liftWeightRatio` は無推力時の空力揚力を機体重量で割った値です。未指定の機体質量は空欄とします。

### 再起動と再検証

各ステージは反復上限、CFL数、線形反復上限で指定します。例題の `wing.cfg` と `audit.json` が各計算の設定記録です。`--resume` は最後まで書かれたステージを調べ、その次を新しい作業ディレクトリで続けます。`--reuse` は収束済みの外側反復を順に指定します。最初の反復だけを使えば固定形状の解になります。

[リリース](https://github.com/muratataturo/IAEA/releases/tag/v1.8.0) の `raw-bwb24.zip` を `raw-bwb24` に展開した場合、新しい流体反復をせずに保存解を照合し、構造を解き直せます。

```sh
python -m scripts.package_prisms verify raw-bwb24.zip
python -m iaea.creative.volume.hybrid couple raw-bwb24/job.zip replay --young-gpa 1 --full-field \
  --reuse raw-bwb24/step-00 --reuse raw-bwb24/step-01 --reuse raw-bwb24/step-02
```

`scripts` はソースチェックアウト用です。検証スクリプトには `python -m pip install ".[dev]"` も必要です。解凍後は各ZIPの `SHA256SUMS` で収録ファイルを照合できます。

## 格子に対する感度

[levels.csv](levels.csv) は固定壁で、入射条件、基準面積、翼弦、動圧、層設定と構造条件をそろえた比較です。形状を取り直すとモーメント中心が動くため、ピッチングモーメントは各設計の最初の格子の基準点へ換算します。体積は TET4 の符号付き体積の総和です。

| 設計 | N | 流体セル | CL | CD | 最大変位 mm |
|---|---:|---:|---:|---:|---:|
| 箱翼 | 24 | 172,046 | 0.15339 | 0.51283 | 1.4717 |
| 箱翼 | 32 | 241,380 | 0.28705 | 0.40688 | 2.4890 |
| 翼胴一体型 | 24 | 127,094 | 0.21775 | 0.10547 | 3.8194 |
| 翼胴一体型 | 32 | 184,710 | 0.24043 | 0.10058 | 2.6160 |
| 旅客機型 | 24 | 162,802 | 0.15110 | 0.31160 | 0.0360 |
| 旅客機型 | 32 | 233,624 | 0.42469 | 0.28978 | 0.3072 |

たとえば箱翼の格子上の体積は 214.31 m³ から 196.37 m³ に変わります。旅客機型は公開寸法を使った簡略な概念形状です。これらは幾何形状と空間離散化の両方に敏感です。係数の差をそのまま設計改善率としたり、実機の抗力や強度に読み替えたりしないでください。最大応力は拘束端近くの格子にも左右されます。

<a id="lift"></a>
## 揚力を合わせて風洞と比較する

[NASAの風洞2施設と翼面圧力を比較](https://muratataturo.github.io/AircraftPlot/examples/?study=pressure&tunnel=ames&level=131&point=2&match=lift&eta=0.502&tap=128&side=upper&lang=ja) · [測点の間隔と圧力積分](https://muratataturo.github.io/IAEA/examples/?study=pressure&tunnel=ntf&level=131&point=2&match=lift&eta=0.502&tap=127&side=upper&strips=1&lang=ja) · [圧力のデータとPython](pressure/)

[AIAA DPW4 の NTF 試験](https://www.aiaa-dpw.org/Workshop4/wind_tunnel_data_4.html)で主翼・胴体のみの WB を使います。マッハ 0.85、翼弦レイノルズ数 500万、CL 0.500 で補間された値は迎角 2.791°、CD 0.02489、CMy −0.06313 です。水平尾翼・ナセル・推力は含みません。機体のピッチングモーメントをゼロに調整するトリム条件とは別の比較です。

[NASA DPW5 REV01](https://dpw.larc.nasa.gov/DPW5/unstructured_grids.REV01/readme) の [L1 HEX UGRID](https://dpw.larc.nasa.gov/DPW5/unstructured_grids.REV01/L1.T.rev01.p3d.hex.r8.ugrid) を `wb.ugrid` として用意します。全幅化と間引きはこのリポジトリで行います。壁面法線方向の間引きは y⁺ に影響します。簡略化した格子の名前はこのプロジェクト内の呼称です。

```sh
python -m iaea.creative.volume.rans.lift wb.ugrid lift131 --level full-131 --threads 2 --tolerance 0.0005
```

両端の流れを解き、目標値を挟むときだけ次の迎角を求めます。割線法の提案を使い、必要時に二分法を使います。目標は実際に流体計算が収束し、壁面積分を照合した点のみで判定します。`unbracketed` または `incomplete` では解を選びません。1カウントは CD の 0.0001 です。空力係数の差には格子、乱流モデル、形状、測定条件などの影響が含まれます。

[計算した6点](lift/comparison.csv) のうち、各格子で CL の許容差 ±0.0005 に入った結果を示します。どちらも2.000°と2.791°で揚力の目標を挟み、3回目の流体計算で達成しました。

| 全幅格子 | 流体セル | 迎角 | CL | CD | 風洞との差 | CMy | y⁺ 中央値 |
|---|---:|---:|---:|---:|---:|---:|---:|
| [222](lift/222/points.csv) | 159,744 | 2.56744° | 0.499884 | 0.031521 | +66.31 カウント | −0.09491 | 2.94 |
| [131](lift/131/points.csv) | 425,984 | 2.30812° | 0.499664 | 0.032395 | +75.05 カウント | −0.12071 | 4.76 |

131 の抗力は風洞の補間値を約30%上回りました。抗力のうち壁面摩擦の寄与は 222 で 0.011650、131 で 0.012499 で、格子間の抗力差の大半を占めます。間引く方向が異なるため、セル数だけで精度の向上や格子収束を判断できません。[131 の荷重で構造を開く](https://muratataturo.github.io/IAEA/examples/?study=prisms&run=sa-cl-131&lang=ja)と、67,971 四面体に圧力・摩擦・法線粘性応力を与えたときの最大変位 15.390 mm、最大ミーゼス応力 3.564 MPa を確認できます。風洞の変形量と比較した値ではありません。

独自の混合格子でも目標 CL または総質量を指定できます。総質量を指定すると CL = 9.80665 m / (q S) を使います。各迎角で構造変形を返すには `--updates 6` を加えます。重量を支えられる迎角が探索範囲内に存在するとは限りません。

```sh
python -m iaea.creative.volume.hybrid lift examples/volume/prisms/sa-bwb24/job.zip target \
  --lower 4 --upper 5 --target 0.21 --young-gpa 1 --threads 2 --full-field
```

<a id="heat"></a>
## 熱源の位置と弾塑性を変える

[11例の定常熱・構造解析](thermal/comparison.csv) では、収束した最終壁面の荷重を保持します。全機の四面体に熱伝導、外表面に対流熱伝達を与え、温度分布を構造側で熱ひずみに変換します。外気側の熱伝達率は仮定値です。流体の断熱壁から熱流束を予測する機能はありません。

- 翼胴一体型では 45 kW の発熱を中央、左右、全体に配分します。同じ総発熱でも最高温度は順に 24.87、26.96、21.35 ℃ です。熱伝達率の変更、補強外皮の追加も試せます。
- `unload` は降伏を観察するため初期降伏応力を意図的に 0.1 MPa に落とした、有限変形の J2 塑性の教材です。荷重と熱ひずみを除いた後の最大残留変位は 0.0555 mm です。材料データを置き換える際は、繰り返し履歴、硬化則、体積変化と拘束端の格子も確認してください。
- `evlift` は電池の巡航損失 2.294 kW を使います。左右配置、後方配置、熱伝達率の半減と倍増を比較します。この定常計算では全区間の蓄熱を扱いません。

<a id="mission"></a>
## 飛行中のセル群と機体を一緒に解く

[電力と損失](transient/power.json) → [温度と熱収支の時系列](transient/history.csv) → [巡航終了時の構造応答](transient/response.csv) をたどれます。次のコマンドで、設計から粘性流れを再計算せずに構造まで解き直せます。独自の設計では同じ機体と飛行条件で計算した荷重を用意してください。熱のみを解く場合は `--wall` と `--leg` を省略します。

```sh
python -m iaea.creative.volume.hybrid cruise --id evlift evlift.zip > power.json
python -m iaea.creative.volume.hybrid transient evlift.zip flight \
  --power power.json --wall examples/volume/prisms/sa-evlift24/loads.json --leg 1
```

セル群を一つの熱容量にまとめ、接触する四面体に熱を渡します。接触熱コンダクタンス UA はセル当たりの値にセル数を掛けます。外気への放熱は機体表面で行います。セルの発熱量、セル群の蓄熱、機体への移動量、機体の蓄熱、放熱を積算し、時間ごとの熱収支誤差を記録します。初期温度が外気温より高いと、放熱量は発熱量を上回ります。接触部の局所的な温度むらやセル内部の温度、故障時の発熱、熱暴走は予測できません。

[冷却条件7通り](transient/cooling.csv) の基準ではセル群が 30 秒で 28.16 ℃ に達します。接触 UA を半減すると、最高温度は 1,250.57 秒で 30.06 ℃ です。最高温度が生じる飛行区間も変わります。[時間刻みの比較](transient/time-steps.csv) では、各区間の境界に合わせて時間を分割した2次の陰解法と、別に行列を組み立てて解いた SciPy の BDF 法を照合します。

構造を解くのは巡航終了時の 1,220.57 秒です。基準条件で最大変位 2.751 mm、最大ミーゼス応力 9.982 MPa です。7通りの温度場について、線膨張係数を 23 と 0 µm/(m K) に変えた14解を比較できます。巡航の固定壁面荷重を使った静的応答です。この概念機の無推力時の揚力だけでは重量を支えられません。ローターの誘導流、推力配分、操舵による釣合いを別途調べる必要があります。

<a id="power"></a>
## 重量から巡航電力と電池を選ぶ

[電動の翼胴一体型で試す](https://muratataturo.github.io/IAEA/examples/?study=power&lang=ja) · [AircraftPlot](https://muratataturo.github.io/AircraftPlot/examples/?study=power&lang=ja) · [入力設計](electric/design.json)

総質量 850 kg、翼幅 10.668 m、基準面積 23.3622 m² の小型電動機を仮定します。翼胴一体型の研究例を参考に寸法を縮小し、電動の機体として質量・速度・距離・動力系を設定し直した設計演習です。元の研究機の縮尺試験を再現したものではありません。速度は 53 m/s、高度は 500 m、巡航距離は 25 km、電池から推進仕事への効率を 80% とします。最初に質量と形状を固定し、計算結果に合わせて質量を調整する操作は行いません。

1. 流れを解く前に、与えた質量から必要な揚力係数を決めます。動圧 q は約 1,639.43 Pa、CL = 850 × 9.80665 / (q S) は約 0.217637 です。格子 N 32 では 184,588 流体セルと 9,290 四面体を使用します。
2. 迎角を変えながら重量に見合う揚力を探します。抗力 D = q S CD には圧力・摩擦・法線粘性応力を含めます。これが全抗力なので、誘導抗力は別に加えません。ピッチングモーメントは独立に記録します。
3. 巡航の電気入力は D V / η で求め、必要に応じて機器負荷を足します。距離を速度で割って巡航時間を求めます。簡易式では CD = 0.027599、電力 70.03 kW、電力量 9.176 kWh、電気・簡易熱の制約を満たす最初の電池は 83.30 kg です。同じ入力を用いた RANS との比較では巡航の抗力係数だけを取り替えます。
4. 直並列構成を調べ、温度の12条件を通過する最も軽い構成を探します。12条件で最も高温になった格子と、流れを解いた N 32 の格子を区別します。後者でも全飛行区間の温度と巡航終了時の熱ひずみを計算し、収束した壁面の荷重を使って慣性リリーフ付きの非線形構造解析を実施します。
5. 総質量から電池を引いた残りで構造、推進器、装備、乗員などが成立するか確認してください。離着陸、上昇、旋回、着陸予備の飛行区間や、推進器が流れに与える影響はこの例に含みません。電池の残量制約は別に設けます。構造と熱の計算で変わった形状はこの例では流れに返しません。

### 電池の質量上限を変えた結果

[全迎角の記録](electric/points.csv) では最初の 3.5° が CL 0.217871 となり、指定した許容差 ±0.0005 に入りました。2,252 回で密度残差 log10 が −9.001、壁面 y+ の中央値は 0.872 です。抗力 4,592.17 N、CD 0.119897（圧力 0.112876、摩擦 0.007062、法線粘性 −0.000041）、CMy −0.11565 です。L/D は 1.82 と低く、モーメントも釣り合っていません。概念形状と格子に対する値として扱ってください。

| 条件 | 電気入力 | 巡航電力量 | 簡易熱まで通る最軽量 | 3D過渡熱の判定 |
|---|---:|---:|---:|---|
| 簡易式 | 70.03 kW | 9.176 kWh | 83.30 kg | 比較用のため未計算 |
| RANS、[当初の 382.5 kg 上限](electric/original.json) | 304.23 kW | 39.863 kWh | 361.38 kg | [79案](electric/rejected.csv) はすべて最初の弱冷却条件で 49 °C 超。最も低くて 55.122 °C |
| RANS、[450 kg 上限](electric/design.json) | 304.23 kW | 39.863 kWh | 361.38 kg | [236番目](electric/evaluations.csv) の 85直列 57並列、423.9375 kg が [12条件](electric/samples.csv) で最高 48.981 °C |

総質量を固定したので、最終案で電池以外に使えるのは 426.0625 kg です。ここに機体・乗員・装備が収まるかは未確認です。最も高温の条件は N 24 でセル群から機体への接触熱コンダクタンスを半減した場合です。対して N 32 の基準条件ではセル群の最高温度は 46.198 °C でした。巡航終了 471.698 s の熱ひずみと空力荷重を重ねた最大変位は 1.389 mm、最大ミーゼス応力は 11.813 MPa です。[独立計算との誤差](electric/checks.json) と [全結果](electric/performance.json) を確認できます。

```sh
python -m iaea.creative.volume.hybrid cruise --read examples/volume/prisms/electric/design.json \
  --grid 32 aircraft.zip > nominal.json
python -m iaea.creative.volume.hybrid lift aircraft.zip study --threads 2 --full-field \
  --lower 3.5 --upper 6 --mass-kg 850 --set support=inertia --set steps=3 \
  --stage 1450,30,6 --stage 2450,65,7 --stage 3000,100,8 --stage 2400,135,9
python -m iaea.creative.volume.hybrid.performance examples/volume/prisms/electric/design.json \
  study mission --grid 32 --scale 8 --sweep --limit 500
python -m iaea.creative.volume.hybrid.performance examples/volume/prisms/electric/original.json \
  study baseline --grid 32 --scale 8 --sweep --limit 500
```

後半の2つのコマンドは `study/lift.json` と各迎角の計算記録、形状、格子、動圧、質量、収束判定を照合します。`mission/performance.json` に動力・電池・温度・構造の結果、`mission/design.json` に指定した全CDを含む再計算用入力、`mission/sizing` に電池探索の全履歴、`mission/flight` に対応格子での温度分布と構造の VTK が残ります。制約内に電池がないときや探索上限に達した場合、機体の温度と構造応答は生成しません。

電力の条件を変えるには工学解析で「巡航CDを指定して電動化」を選択します。入力した CD は形状、速度、質量を編集しても一定です。別の飛行条件・荷重・形状では改めて RANS を解いてください。`--sweep` は外部領域倍率8と格子 N 24、32、48 に対応します。ほかの格子は `--sweep` を省いて単一条件を確認できます。

<a id="modes"></a>
## 電池を動かして自由振動と熱応力を比べる

[左右分割の2次振動を再生する](https://muratataturo.github.io/IAEA/examples/?study=modes&site=pair&modeN=48&mode=2&lang=ja) · [電池を後方へ移す](https://muratataturo.github.io/AircraftPlot/examples/?study=modes&site=aft&modeN=32&lang=ja) · [別の機体で計算](https://muratataturo.github.io/IAEA/?creative=bwb&show=engineering&module=structure&vibration=1&lang=ja)

総質量 850 kg のうち 423.9375 kg を電池に割り当てます。接触と質量を与える領域は同じです。電池を左右に分けると各領域に質量を半分ずつ配分し、接触熱コンダクタンスの合計を保ちます。残りの質量は四面体の体積に比例して配分します。均等密度は 850 kg をすべて体積に比例して配分した比較用の振動モデルです。

| 電池の配置 | 1次 N 24 | 1次 N 32 | 1次 N 48 | N 32 変位 | N 32 ミーゼス応力 | 12条件の最高セル温度 |
|---|---:|---:|---:|---:|---:|---:|
| 中央 X 42% | 387.34 Hz | 337.98 Hz | 271.76 Hz | 1.389 mm | 11.81 MPa | 48.981 °C |
| 後方 X 65% | 376.96 Hz | 324.66 Hz | 262.29 Hz | 1.273 mm | 10.65 MPa | 48.953 °C |
| X 42% で左右 Y ±38% | 388.69 Hz | 339.33 Hz | 272.91 Hz | 1.516 mm | 7.10 MPa | 48.933 °C |
| 均等密度 | 276.97 Hz | 242.85 Hz | 194.94 Hz | — | — | — |

左右分割では中央より応力が低く、変位は大きくなります。基準条件での機体最高温度は中央が 27.53 °C、左右分割は 29.39 °C です。温度上限 49 °C との差は小さく、12条件の外でも収まる保証はありません。応力と変位は巡航終了時に空力荷重と熱ひずみを与えた非線形静解析の最大値です。N 32 の流体格子に対して得た荷重を使います。配置別にピッチをトリムしたり、流れを解き直したりする操作は含みません。

### 計算の読み方

- **振動形** では無負荷・未変形の等方弾性体で K u = ω² M u を解きます。E = 70 GPa、ν = 0.30。TET4 の剛性と節点に集中させた質量を使います。支点を設けず、質量で重み付けした並進と回転の計6成分を除外します。逆作用素を求めるときだけ6成分を仮固定し、元の全自由度の式で相対残差 ‖K u − ω² M u‖ / ‖ω² M u‖ が 10⁻⁶ 以下であることを確認します。
- **再生** は各節点の振動ベクトルに余弦を掛けて表示します。再生速度は1周期3秒です。変位の表示倍率や、振動形全体の正負には物理的な振幅の意味はありません。X・Y・Z の割合は各方向の運動エネルギーを全体で割った値です。
- **格子差** は配置差より大きくなることがあります。例えば中央配置の1次は N 32 から N 48 で約20%低下しました。薄翼を埋めた線形四面体の剛性、内部部材を持たない外形、格子による形状の変化に注意してください。モードは周波数の昇順で表示します。近接した振動数では形が入れ替わることがあります。
- **独立検査** では各四面体のひずみから全節点の復元力を組み立て直します。12ケースの固有振動数を別に構築した SciPy の一般化固有値問題と照合した相対差は最大 6.2 × 10⁻¹⁰ です。これは同一の離散モデルでの計算の一致です。試験との照合、内部骨組み、接合部、推進器、減衰、初期応力、フラッタや疲労は含みません。

[周波数と残差のCSV](electric/modes.csv) · [3配置×12条件の熱解析](electric/placement.csv) · [整合性と形状の相関](electric/placement.json) · [12ケースのベクトルと3配置の熱・応力場を取得](https://github.com/muratataturo/IAEA/releases/download/v1.8.0/modes.zip)

同じ格子の均等密度モデルを基準に、質量で重み付けしたモード信頼性評価指標（MAC）も記録しています。`mac[i][j]` は基準の i 番目と選択案の j 番目の内積の二乗を、各ベクトルのノルムの二乗の積で割った値です。両者に共通の基準質量を用います。1 に近いほど2つの振動形が比例しています。

```sh
python -m iaea.creative.volume.modes --read examples/volume/prisms/electric/design.json \
  --grid 48 --payload-kg 423.9375 --center 0.42 0.38 0.50 --symmetric --radius 0.12 split
python -m iaea.creative.volume.modes --tet split/loads.tet --mass-kg 850 uniform
python -m iaea.creative.volume.modes --id bwb --count 6 --grid 24 wing
python -m scripts.mode_studies mission modes.zip
```

最初の3つは `rans` 追加依存をインストールした環境で実行できます。`modes.json` が計算条件・周波数・残差、`modes.vtk` が節点質量と全振動形です。最後のコマンドは `dev` 環境で、上の電池探索が作成した `mission` と公開ケースの壁面荷重を読み込みます。

[左右分割、N 32 の4次を開く](https://muratataturo.github.io/IAEA/examples/?study=modes&site=pair&modeN=32&mode=4&lang=ja)と、均等密度モデルの3次との MAC が 0.980、4次との MAC が 0.014 です。比較表の「3次」を押すと、参照側の 776.909 Hz の振動形を表示できます。次数だけで追跡すると近い形状を取り違えます。重根・近接根では固有ベクトルの組み合わせが変わるため、個別の MAC だけでは対応が決まらないことがあります。

<a id="gvt"></a>
<a id="pulse"></a>
## 荷重を取り去った後の揺れを調べる

[IAEAで時刻歴を比較](https://muratataturo.github.io/IAEA/examples/?study=pulse&lang=ja) · [AircraftPlotで左右配置の応力を表示](https://muratataturo.github.io/AircraftPlot/examples/?study=pulse&site=pair&signal=maxVonMisesPa&frame=325&lang=ja) · [設定と最大値](pulse/study.json) · [全15計算とVTK](https://github.com/muratataturo/IAEA/releases/download/v1.9.0/dynamics.zip)

総質量850 kgの電動翼胴一体機のうち、423.9375 kgを電池として移します。機体全体は同じ9,290個の四面体、2,944節点、8,832自由度です。静止状態から `sa-electric32` で解いた巡航時の圧力・摩擦・法線粘性応力の合計を、3 msだけ滑らかに加えます。1.5 msに元の荷重の25%まで増やし、その後ゼロに戻して12 msまで追います。トリム状態や実測の突風は仮定していません。

| 電池位置 | 1次 Hz | 最大変位 µm | その時刻 ms | 最大相当応力 kPa | その時刻 ms | 8モードの変位場の相対差 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [中央](pulse/center.csv.gz) | 337.98 | 4.491 | 2.1625 | 14.932 | 2.0500 | 0.951% |
| [後方](pulse/aft.csv.gz) | 324.66 | 6.816 | 2.2000 | 20.556 | 2.1250 | 0.609% |
| [左右](pulse/pair.csv.gz) | 339.33 | 3.997 | 2.1375 | 13.995 | 2.03125 | 0.610% |

変位と応力はそれぞれ別の時刻に最大になります。**中央**の場合、8モードの線形計算では最大変位4.463 µm、最大相当応力15.639 kPaです。変位場の差が1%未満でも、応力の最大値は直接計算より約4.7%高くなります。配置は機体の外接寸法に対する指定で、中央が x = 42%、後方が65%、左右は42%の位置で y = ±38%半幅です。実在機の内部構造を再現していません。

画面では電池配置、表示する量、残すモード数と時刻を変更できます。**工学解析**の**構造解析**に進み、既存の壁面荷重や、好きな位置に指定した荷重で計算し直します。スロー再生、位置の確認、時刻歴CSVと瞬間の変位・速度・荷重のVTK出力に対応します。非線形の全自由度計算はPythonで行います。主翼の空気力が振動で変わる問題には[フラッターの例](../flutter/)があります。

### Reproduce the pulse comparison

Use a checkout with `python -m pip install ".[rans]"`. In AircraftPlot replace `iaea.creative` with `aircraftplot.creative`. Use a new output directory for each run.

~~~sh
python -m iaea.creative.volume.dynamics --id bwb --newtons 1000 patch
base=examples/volume/prisms/sa-electric32
python -m iaea.creative.volume.dynamics \
  --tet "$base/loads.tet" --wall "$base/loads.json" \
  --mass-kg 850 --payload-kg 423.9375 --center .42 0 .5 --radius .12 \
  --width-ms 3 --end-ms 12 --height .25 --damping .02 --steps 1920 \
  --direct neo center
~~~

The force is `F(t) = 0.25 sin²(πt/T) Fref` for 0 ≤ t ≤ T = 0.003 s, zero thereafter. The walls and force directions remain fixed in the reference configuration. The default damping matrix is `C = 2ζ₁ω₁M` with ζ₁ = 0.02. Consequently the higher modes have smaller damping ratios. The browser and Python modal paths use the closed-form linear response from rest. The reference computation uses the full solid with six reference-axis constraints to remove rigid motion, a compressible neo-Hookean constitutive law and [implicit Newmark integration](https://bleyerj.github.io/comet-fenicsx/tours/dynamics/elastodynamics_newmark/elastodynamics_newmark.html) with β = 1/4 and γ = 1/2. The modified Newton iteration uses the initial elastic tangent and tests the nonlinear residual at each accepted step. Results are relative elastic motion only. This is a prescribed pulse with no aerodynamic feedback or vehicle trajectory.

The table uses sampled maxima at 6.25 µs intervals. The field error is the mass-weighted norm of the displacement difference summed over all degrees of freedom and all 1,921 times, divided by the corresponding norm of the direct solution. For the center case, refining 240, 480, 960 and 1,920 steps gives 4.483825, 4.488714, 4.490721 and 4.490984 µm. At this amplitude the directly integrated linear solution gives 4.490983 µm. The difference is small for this load. It does not test large-strain behavior.

To regenerate the 15 direct calculations and validate them, install `.[dev]` and run the following from the repository root.

~~~sh
python -m scripts.benchmark_pulse runs
python -m scripts.pulse_study runs dynamics.zip --to checked
~~~

The [release archive](https://github.com/muratataturo/AircraftPlot/releases/download/v1.9.0/dynamics.zip) includes the matching mesh and loads, four nonlinear time steps and one linear run per site, CSV histories, real modal coordinates and VTK snapshots at the extrema. Verification uses a separate spectrum calculation, a high-order adaptive time integrator for the modal response, and checks at the exported frames. Verify `SHA256SUMS` after extraction.

## NASA X-57 Mod II の地上振動試験を読む

[形状と周波数](https://muratataturo.github.io/IAEA/examples/?study=gvt&gvt=pairs&test=11&lang=ja) · [支持を変えた試験](https://muratataturo.github.io/AircraftPlot/examples/?study=gvt&gvt=supports&test=18&lang=ja) · [減衰を再現](https://muratataturo.github.io/IAEA/examples/?study=gvt&gvt=damping&test=1&lang=ja)

この例題は NASA の機体、試験、解析モデルだけを使います。前節の翼胴一体型の計算精度を測る例ではありません。試験モード番号は出典ごとに異なります。

| 資料 | 読み取る量 | 再計算 |
|---|---|---|
| [Bhamidipati ほか、図4、p.14](https://ntrs.nasa.gov/api/citations/20240007439/downloads/20240007439FINAL_KB.pdf#page=14) | 試験21行、FEM 18列の周波数と交差直交性の表示値 | 試験ごとに周波数差が最小の列と、表示された対応度が最大の列を選ぶ |
| [Spivey ほか、表3、p.18](https://ntrs.nasa.gov/api/citations/20205006955/downloads/X-57%20Mod%20II%20GVT_IMAC_2021_Final.pdf#page=18) | カウンターウェイト用ブロックを外した機体の軟支持とタイヤ接地の実測値26組 | 軟支持を基準とした周波数の差と、連成して同じ周波数が割り当てられた行 |
| [Bhamidipati ほか、表1、p.10](https://ntrs.nasa.gov/api/citations/20240007439/downloads/20240007439FINAL_KB.pdf#page=10) | 6モードの解析周波数と地上試験による減衰比 ζ | 各モードを1自由度として自由減衰を計算 |

図4の試験11は 16.95 Hz です。最も近い解析周波数は 17.26 Hz で差は +1.83%、形状の対応度は 67 です。対応度がこの行で最大の 82 となるのは 18.78 Hz のモードで、差は +10.80% に広がります。同じ方法で21行中16行の選択が分かれました。図の空白は欠測として扱います。交差直交性は上の MAC と異なる指標です。行別の最大値は1対1の対応関係や実機の同定成功を意味しません。周波数差は表示された丸め済みの値を用いて 100 × (比較値 − 基準値) / 基準値 で計算するため、原図・原表の百分率とは差があります。

軟支持で 20.69 Hz と 27.12 Hz に分かれていた運動は、タイヤ接地で連成し 20.92 Hz に現れました。同様に 24.13 Hz と 28.47 Hz の運動は 27.04 Hz に現れます。対応する観測がなかった4行のタイヤ接地欄は空欄です。

図4で FEM 7 は 8.46 Hz、表1では 8.44 Hz です。値の違いを残し、減衰の例には表1の値を使います。減衰比の百分率を100で割り、ω = 2πf、ωd = ω√(1 − ζ²) とします。初期変位1・初速度0から放したときの変位比は exp(−ζωt) × [cos(ωd t) + ζω sin(ωd t)/ωd] です。包絡線の半減時間は ln(2)/(ζω) です。FEM 7 の ζ = 0.57% なら 2.293 秒となります。これは単独モードの合成波形です。機体の計測波形、モード間の連成、フラッター速度の予測は含みません。

`python -m scripts.vibration_test gvt` で図から読み取った値 `scores.csv`、列の比較 `pairs.csv`、支持条件 `supports.csv`、減衰計算の入力 `damping.csv` を再出力できます。元の資料は NASA NTRS [20205006955](https://ntrs.nasa.gov/citations/20205006955) および [20240007439](https://ntrs.nasa.gov/citations/20240007439) にあります。

<a id="sizing"></a>
## 電池を質量順に調べ直す

1. 電圧、電流、飛行中の出力、残量、簡易熱モデルなどの制約を満たす直列数と並列数を列挙します。電圧などを確認した後の発熱と質量が同じ総セル数で等しくなるモデルなので、同数なら直列数の少ない方を代表にします。
2. 総セル数の小さい順に3次元過渡熱解析を実行します。ある候補が上限を超えた時点で次の候補に移ります。未計算の候補について温度の単調性を仮定しません。探索打ち切り `incomplete` と、調べられる範囲で候補がない場合は区別します。
3. 例題では総重量と飛行に必要な電力を固定し、電池が重くなる分だけ他に使える質量を減らします。電池容積は別途確認してください。配線や冷却装置の質量、機内配置の成立性、重量変化に伴う再飛行計算は最適化の対象外です。
4. 基準は格子 N 24、熱伝達率 25 W/(m² K)、最大時間刻み 5 秒です。12条件では格子 N 24、32、48 と熱伝達率 25、20、30 の9通りに、基準の最大時間刻みを 2.5 秒にする場合と、基準の接触 UA を 0.5 倍、1.5 倍にする場合を加えます。既定の温度余裕は 1 K です。全条件を通過しても未検討の条件への保証にはなりません。

```sh
python -m iaea.creative.volume.hybrid.sizing example-pack --id w57163251 --sweep --limit 20
python -m iaea.creative.volume.hybrid.sizing nominal-quad --id quad --limit 100
python -m iaea.creative.volume.hybrid.sizing sample-quad --id quad --sweep --limit 200
```

| `quad` の選定方法 | 直列 × 並列 | 質量 kg | 選定後の3D過渡熱計算 |
|---|---:|---:|---|
| 簡易熱モデル | 161 × 38 | 535.325 | 基準で 52.728 ℃ |
| 基準で 50 ℃ 以下 | 169 × 38 | 561.925 | 基準で 49.939 ℃、接触 UA 半減で 51.667 ℃ |
| 12条件で 49 ℃ 以下 | 173 × 39 | 590.363 | 12条件の最高 48.943 ℃ |

[基準を超えた13案の選び直し](survey/sizing.csv) と [再選定後の156例](survey/sizing-sensitivity.csv) を比較すると、13案すべてで接触 UA 半減時に 50 ℃ を超えます。各案の棄却履歴は [sizing](survey/sizing/) にあります。閾値を判定する時は画面の丸め値に注意してください。入力の不確かさは丸め誤差より大きいことがあります。

[77案と12条件の924件](survey/sensitivity.csv) では、当初の構成で 50 ℃ を超えた案が基準条件で13件、いずれかの条件で15件でした。温度上限に 1 K の余裕を取ると16案で構成が変わります。[採用した構成](survey/margin.csv)、[条件ごとの履歴](survey/margin/) と [境界の独立検算](survey/thresholds.csv) から、どの候補を棄却したか確認できます。変更した16案について、採用したセル数と、その一つ前の電気的に成立する軽いセル数を SciPy の BDF 法で検算しました。制約を決めた区間端で、32件すべての判定が一致しました。最も境界に近い計算値と 49 ℃ の差は約 0.00026 K です。この桁は数値解法の照合用で、実機の温度をこの精度で予測できることを意味しません。

<a id="expansion"></a>
## セル温度と機体の熱応力を時刻ごとに調べる

[温度と応力のピークを比較](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=expansion&design=quad&step=141) · [巡航途中で構造を切断](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=expansion&design=evlift&step=225) · [全案の極値](survey/peaks.csv) · [区間終了時の構造検算](survey/expansion.csv) · [時刻ごとの CSV](survey/response/)

「この時刻のFEMを開く」で対象の機体、電池構成、境界条件、時刻を復元します。「熱変形を計算」を押すと応力と変位を計算します。内部断面で「全機の最大値を通す」を使うと、応力集中の近くを拡大できます。空力荷重を加える場合は巡航終了時を選び、同じ格子・同じ巡航条件の荷重を指定してください。長い飛行をブラウザで再生するときは表示用の中間温度場を間引く場合があります。区間端とリンクで指定した時刻は保持されます。

| 4ローター案の時刻 | セル群 ℃ | 機体最高 ℃ | 最大応力 MPa | 応力 P99 MPa | 最大変位 mm |
|---|---:|---:|---:|---:|---:|
| 300 s、着陸ホバー終了 | 48.943 | 27.912 | 16.209 | 3.052 | 0.309 |
| 635 s、P99 最大 | 45.184 | 29.072 | 20.623 | 3.893 | 0.413 |
| 705 s、局所応力最大 | 44.491 | 28.991 | 20.681 | 3.870 | 0.426 |
| 900 s、地上放冷終了 | 42.684 | 28.608 | 20.361 | 3.774 | 0.454 |

この例ではセル群の最高温度から 405 秒後に機体の最大ミーゼス応力が現れます。P99 は基準体積で重み付けした応力の99パーセンタイルです。最大値は局所の形状や粗い要素の影響を受けるため、分布と併せて読んでください。各値は最大5秒刻みで計算した時点のうちの極値です。

- 12条件を通過した電池を使い、N 24、熱伝達率 25 W/(m² K)、接触 UA 半減の条件で機体の節点温度を求めます。セル群の温度を機体の温度として直接与える処理はありません。
- 初期温度を無応力温度とします。各四面体で節点温度の平均から等方熱伸び θ = 1 + α ΔT を求め、変形勾配 F を θ で割った弾性部分に圧縮性ネオフック則を適用します。仮定値は E = 70 GPa、ν = 0.3、α = 23 µm/(m K) です。
- 電池を含む質量分布から重心を求め、並進・回転の剛体成分だけを除きます。空力・推力・外力をゼロにして各時刻の静的な釣り合いを解きます。残差の基準はその温度分布で各節点の動きを止めるのに必要な力のノルムです。温度が一様なら自由に伸縮し、熱応力は生じません。
- 区間端と極値では、出力した VTK の座標・変位・温度から Cauchy 応力と変形後の節点力を別に組み立てます。振動、疲労、過去の塑性履歴、推進系の荷重、機体の実際の骨組みと接合部はこの比較の対象外です。

```sh
python -m iaea.creative.volume.hybrid.sizing sample-quad --id quad --sweep --limit 200
python -m iaea.creative.volume.hybrid.expansion sample-quad leg-ends
python -m iaea.creative.volume.hybrid.expansion sample-quad path --history
```

1回目の計算では採用案の12条件中、最も高いセル群温度を記録したケースを保存します。2回目は区間端を解き、ParaView で読み込める `solid.vtk.series` を作ります。最後のコマンドは熱の時間刻みごとに全機を解くため時間がかかります。`history.csv` に全時刻、`peaks.json` に極値の位置、`step-*.vtk` にその時刻の構造と温度場を出力します。入力は [再選定の記録](https://github.com/muratataturo/IAEA/releases/download/v1.8.0/margin-packs.zip) の各機体フォルダ、構造の出力は [熱変形の記録](https://github.com/muratataturo/IAEA/releases/download/v1.8.0/thermal-response.zip) からも取得できます。

### 77案の時系列と時間刻みの検査

[集計した極値](survey/peaks.csv) は初期状態77点と、その後の計64,973ステップで得た解から選びました。最大ミーゼス応力が現れた時刻は、セル群の最高温度より前が34件、同時が5件、後が38件です。極値の時刻は、同一案での重複をまとめると270組です。全191区間の端点に加え、この270組についても VTK から応力と平衡残差を照合しました。

[時間積分を変えた照合](survey/peak-checks.csv) では、熱容量、熱伝導、電池と機体の接触、外気との熱交換を四面体から別に組み立てます。Python の SciPy で可変刻み BDF を区間ごとに積分し、同じ時刻に出力した温度場で元と同じ非線形構造計算を行います。各案の極値と最初のステップを合わせた336組と、初期状態から最初の出力までを詳しく調べる追加770組です。追加点は0.01、0.02、0.05、0.1、0.2、0.5、1、2、3、4秒で、CSV の `step=-1` が目印です。

元の最大応力時刻における最大ミーゼス応力の絶対差は77件の中央値で 0.000541 MPa でした。4ローター案の 705 秒では SDIRK が 20.68079 MPa、BDF が 20.68075 MPa です。離散化も支持条件も同一なので、この照合で外形や構造仮定の妥当性までは判断できません。

[更新後のマルチコプター](https://muratataturo.github.io/IAEA/examples/?study=rotor&design=w78723066&lang=ja)では公表諸元を使います。以下はv1.8の時間刻みの検証を再現する例です。

[最初の5秒で差が大きかった仮形状](https://muratataturo.github.io/IAEA/examples/?study=expansion&design=w78723066&lang=ja) は、欠けた寸法に標準形状を当てた結果、翼幅 10.2 m、総質量 4.1525 kg の組み合わせになりました。実機の性能比較から除外してください。最初の出力では外気温 3.303 ℃ に対し、計算上の最低温度は −0.026 ℃ でした。熱収支が合っていても短い時間の変化を見落とす例です。

| 時刻 | 元の SDIRK | 立ち上がりを細かくした SDIRK | 可変刻み BDF |
|---|---:|---:|---:|
| 約1秒の最大応力 | 出力なし | 7.191 MPa | 7.190 MPa |
| 約5秒の最大応力 | 4.551 MPa | 2.656 MPa | 2.656 MPa |
| 約5秒の最低節点温度 | −0.026 ℃ | 3.606 ℃ | 3.606 ℃ |

「時間刻みの影響を見る」から「最初を100分割して再計算」を選べます。各区間の最初の刻みを100分割し、次に50、25、13、7、4、2分割、その後は通常の刻みで進めます。最初の区間の細分化した20ステップはこの例で約0.999916秒です。元の各出力時刻も通り、各区間端で境界条件を更新します。全体で20,000ステップまでです。

```sh
python -m iaea.creative.volume.hybrid.sizing graded --archived --id w78723066 --contact-scale 0.5 --startup 100 --limit 1
python -m iaea.creative.volume.hybrid.expansion graded graded-response --history
python -m scripts.peak_accuracy margin-packs thermal-response peak-checks.csv
```

`--startup` は 1〜128 の整数で、既定は1です。過渡熱の `hybrid transient` と電池の再選定の両方で使えます。最後の照合コマンドは元の等分割の記録を使います。2つのリリースZIPをそれぞれ上記のディレクトリ名で展開し、開発用依存をインストールした作業ツリーで実行します。

<a id="fleet"></a>
## カタログから選んでまとめて解く

[全行の結果](survey/survey.csv.gz) と [格子作成結果の集計](survey/report.json) では、機体の型式、派生型、計画機、概念設計を含む 12,288 件を扱います。全機種を網羅する台帳ではありません。

| 段階 | 件数 | 確認したこと |
|---|---:|---|
| 形状から格子を作成 | 12,288 | N 24 の対応格子を生成。元の概念形状と格子の体積差の絶対値が 20% を超えるものが 4,672 件 |
| 設計巡航で境界層格子を確認 | 4,726 | マッハ数、レイノルズ数、翼の有無を検査し、プリズム層を作成。格子を用意できた件数 |
| 範囲外 | 7,562 | 低速 6,316、高速 24、レイノルズ数 398、主翼なし 824 |
| 電池モデルを検討 | 104 | 77 件で電池構成を選択、16 件は制約を満たせず、11 件はモデルの範囲外 |
| 3D過渡熱を計算 | 77 | [全77件を独立な時間積分で照合](survey/time-checks.csv) |

新しい格子を使う前に断面と体積差を確認してください。`ready` は格子を準備できたという表示で、空力の収束や飛行性能の保証を意味しません。実際に粘性流れから全機構造まで解いたものは [comparison.csv](comparison.csv) に分けてあります。

```sh
python -m iaea.creative.volume.hybrid.survey subset --ids evlift bwb --save-heat
python -m iaea.creative.volume.hybrid.fleet subset/survey.csv grids --count 1
python -m iaea.creative.volume.hybrid.fleet fleet.json local-case --mode run --threads 2 --count 1
```

`fleet.json` はブラウザの全機種一覧を絞り込んで保存します。`--start` は準備可能な行の通し番号で、最初が 1 です。`--resume` は出力先と入力が一致する場合に検査した結果を再利用します。`--mode couple` で双方向連成、`--pack-leg 1` で電池の第2区間の質量と定常損失熱を指定できます。`--all` は対象が多いと時間と保存容量を大きく消費します。計算時間と格子の品質をまず1件で確認してください。

### 一覧で固有振動を調べる

[カタログで質量と振動数を比較する](https://muratataturo.github.io/IAEA/?creative=oa-a320&lang=ja&show=volume-data&plot=frequency&against=mass) · [箱翼600案で翼幅と振動数を比較する](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume-data&batch=table6&plot=frequency)

12,288件と箱翼600案について、格子 N 24、E = 70 GPa、ν = 0.30、均等密度・無支持の四面体で弾性モードを4次まで求めました。合計51,552モードです。全モードで、別に組み立てた復元力を用いて固有方程式の残差、剛体運動との直交性、モード間の質量直交性を確認しました。最大相対残差は 9.994 × 10⁻⁷ 未満です。

| 表 | 設計数 | 1次振動数の中央値 | 仮定 |
|---|---:|---:|---|
| [カタログ](survey/modes.csv.gz) | 12,288 | 151.39 Hz | 各案の総質量。寸法が不足する場合は形状を補完 |
| [箱翼](survey/box-modes.csv.gz) | 600 | 67.72 Hz | 案ごとの翼面積、翼幅、テーパー比、総質量を反映 |

「Hz」で並べ替え、行を選んで「振動を再生」を押すと、その設計を使って再計算します。箱翼では499番の 28,160 kg が 43.180 Hz、401番の 23,040 kg が 115.991 Hz でした。表は1〜4次の周波数、方向別運動エネルギー比、残差、格子の SHA-256 を含みます。番号は CSV の `index` に1を加えた値です。支点や内部骨組みを持たない仮形状の比較で、実機の共振周波数を示す値ではありません。

```sh
python -m scripts.benchmark_modes catalog-check --ids oa-a320
python -m scripts.benchmark_modes box-check --table6 --ids box-499
```

`--ids` を省くと全行を計算します。保存した各行の結果を再利用できるので中断後も同じディレクトリで再開できます。すべての周波数は[比較用のZIP](https://muratataturo.github.io/IAEA/examples/volume/survey.zip)にも含まれます。

## 入力データとプログラム

- [NASA の Common Research Model](https://commonresearchmodel.larc.nasa.gov/) の構成と [DPW5 の格子](https://dpw.larc.nasa.gov/DPW5/unstructured_grids.REV01/readme) を区別しています。[WBNPTV](../vertical/) はこのプロジェクトで作った格子、[WB](../rans/) は公開格子から全幅化した格子です。
- 計算例は [SU2 8.6.0 のソース](https://github.com/su2code/SU2/tree/7048fd35f56d4bf52e586429d6746a36a10255f8) からビルドしたローカル実行ファイルを使いました。[外部流れの計算例](https://su2code.github.io/docs_v7/Setup-Guide-RANS-External-Aero/) も参照できます。SU2 の実行ファイルは配布物に含めていません。
- [NASA X-57 の飛行負荷](../../engineering/x57/) は独立した電池モデルの比較例です。電池実験と `evlift` の概念設計は異なる入力を使います。
- [全機3Dの解法と制限](../../../VOLUME.md) · [電力・材料・熱のモデル](../../../ENGINEERING.md) · [カタログの出典と利用条件](../../../CREATIVE.md)

<a id="english"></a>
## English

[Time response of a free solid](#pulse) · [Aeroelastic wing flutter](../flutter/#english)

[Try the blended wing](https://muratataturo.github.io/IAEA/examples/?lang=en&study=prisms&run=sa-bwb24) · [Compare mesh levels](https://muratataturo.github.io/AircraftPlot/examples/?lang=en&study=levels&design=box) · [Match lift to a tunnel point](https://muratataturo.github.io/IAEA/examples/?lang=en&study=lift) · [Explore the battery search](https://muratataturo.github.io/AircraftPlot/examples/?lang=en&study=sizing&design=quad&sample=10)

The code blocks above use IAEA. Replace the `iaea` import with `aircraftplot` in the other project. Install the `rans` extra and a local SU2 8.6 executable to compute new steady viscous flows. The browser can solve Euler flow, nonlinear structures and thermal histories, display saved viscous fields, and export data for a local viscous solve. All examples use idealized geometries or materials. They are intended for exploratory engineering and education. Do not use them for airworthiness, structural substantiation, battery safety or flight planning.

1. **Start with a fixed shape.** Export a matched grid from Creative Mode or pick a committed `job.zip`. Run `prepare` to inspect layer growth and clipping, then `run` for one transfer to the solid. The wall audit separates pressure, tangential shear and normal viscous stress. It checks all six integrated loads against the solver. Use the three `loads` files and both `flow` files from the same result in Airframe 3D.
2. **Feed deformation back to the fluid.** Use `couple` to extend the current surface displacements into the fluid mesh and rebuild the prism layers. Inspect both the nonlinear force residual and changes in interface shape and aerodynamic coefficients. The deliberately flexible examples help reveal changes between passes. A steady fixed point says nothing about dynamic stability. The [mesh comparisons](levels.csv) include both geometric and discretization changes. Examine volume and shape before interpreting the coefficient differences.
3. **Compare at the same lift.** The [incidence search](#lift) targets CL 0.500 on the wing–body configuration at Mach 0.85 and chord Reynolds number 5 million. Read the angle, drag in counts and pitching moment against the interpolated [DPW4 NTF measurements](https://www.aiaa-dpw.org/Workshop4/wind_tunnel_data_4.html). Each point has its own converged flow and wall audit. At the target lift, grids 222 and 131 exceed the interpolated tunnel drag by 66.31 and 75.05 counts respectively. Their coarsening directions differ. Neither result establishes grid convergence. No tail, thrust balance or pitching-moment trim is imposed.
4. **Follow heat into the structure.** The [steady cases](thermal/comparison.csv) change heating location, cooling, skin and plastic unloading. The [transient study](transient/cooling.csv) passes losses from a lumped cell group through a specified conductance into a 3D TET4 solid. Heat leaves the outer surface through a prescribed film coefficient. The flow wall is adiabatic. Compare the seven cooling histories and the [cruise snapshots](transient/response.csv) with expansion enabled and disabled under the same wall loads. The electric aircraft would need additional lift at this operating point.
5. **Check a candidate battery.** The [discrete search](#sizing) holds gross mass and mission powers fixed. It checks feasible cell counts in increasing mass order, recording the first rejected sample for each count. The twelve samples cover three grids, three external film coefficients, a smaller time step and two perturbations of the thermal contact. An interrupted search gives no minimum. For `quad`, the nominal 169S × 38P pack exceeds 50 °C with half the assumed conductance. A 173S × 39P pack stays below 49 °C for these samples. Other uncertainty, local cell gradients, aging, packaging and coolant hardware remain open.
6. **Scale up carefully.** The [catalog survey](#fleet) generated paired grids for 12,288 entries including variants and concepts. Of these, 4,726 passed the design-cruise checks and prism construction. The [viscous results](comparison.csv) cover the explicitly listed cases only. Filter the survey, export a plan and try a single case before enlarging the batch. [Independent BDF checks](survey/time-checks.csv) cover all 77 feasible battery histories.

[Track free thermal deformation](https://muratataturo.github.io/IAEA/examples/?lang=en&study=expansion&design=quad&step=141) from the reduced-contact heat histories of the selected packs. The four-rotor case reaches peak cell temperature at 300 s and peak airframe von Mises stress at 705 s. Each time level is a separate static equilibrium under zero external load. A spatial temperature gradient can generate stress in a freely expanding solid. The [time-series instructions](#expansion) also cover the volume-weighted stress P99 and the maximum displacement. Retrieve individual fields in `thermal-response.zip` and the corresponding thermal inputs in `margin-packs.zip`.

The v1.8 numerical survey preserves the original input hash. Thirteen records now have [updated multirotor configurations](../../rotor/#english). To reproduce the original inputs in the survey, sizing or screening CLI, add `--archived`.

For the [77 thermal histories](survey/peaks.csv), we solved 64,973 thermal steps plus the initial states. The peak stress preceded the hottest cell temperature in 34 cases, coincided in five and followed it in 38. At each sampled stress maximum, [adaptive BDF compared with SDIRK](survey/peak-checks.csv) gave a median absolute stress difference of 0.000541 MPa. In [one missing-dimension example](https://muratataturo.github.io/IAEA/examples/?study=expansion&design=w78723066&lang=en), a 4.1525 kg mass and a 10.2 m default span form an unrealistic combination. Exclude it from performance comparisons. The first five-second interval missed a larger stress at one second. With `--startup 100`, the thermal solver subdivides the first interval of each leg and gradually increases the step size while preserving every original output time.

[Explore four free modes per design](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=en&show=volume-data&batch=table6&plot=frequency). The [catalog](survey/modes.csv.gz) and [box-wing](survey/box-modes.csv.gz) sweeps contain 51,552 computed elastic modes. Use the selected row to replay a solve. These homogeneous solid models omit the internal structure of actual aircraft.

[Explore the X-57 Mod II ground vibration test](https://muratataturo.github.io/IAEA/examples/?study=gvt&gvt=pairs&test=11&lang=en). For 16 of 21 rows in [NASA Fig. 4](https://ntrs.nasa.gov/citations/20240007439), the nearest FEM frequency and the largest visible cross-orthogonality value select different columns. The latter is a row-wise heuristic. Empty scores remain unreported. [The support comparison](https://ntrs.nasa.gov/citations/20205006955) uses a separate 26-row test table with four missing on-tire observations. Relative changes use the printed frequencies. The decay curves use a single oscillator per mode with Table 1 FEM frequencies and measured damping ratios. Table 1 and Fig. 4 differ slightly. Neither dataset validates the blended-wing solid. Recreate all four CSV files with `python -m scripts.vibration_test gvt`.

[Change the pack location and animate the resulting modes](https://muratataturo.github.io/IAEA/examples/?study=modes&site=pair&modeN=48&mode=2&lang=en). The [free-vibration solver](#modes) removes six rigid motions and uses an unstressed TET4 solid with lumped mass. Each mode has unit mass-weighted RMS. The plot uses an exaggerated shape and a three-second playback cycle. Grid changes move the frequencies substantially. A separate nonlinear static solve combines cruise loads and thermal strain at N 32. Splitting the pack lowers peak stress from 11.81 to 7.10 MPa while increasing maximum displacement from 1.389 to 1.516 mm. The model omits actual internal framing, damping and flutter.

The [electric blended wing](https://muratataturo.github.io/AircraftPlot/examples/?study=power&lang=en) connects these steps. Set the gross mass before the lift search and use the total CD at the converged point. Multiply drag by speed, divide by electric drive efficiency, and add the specified accessories. Run [the commands above](#power) to compare against the analytical polar and to repeat pack selection. The 850 kg example covers 25 km of level cruise at 53 m/s, followed by ground cooldown. It omits launch, climb, maneuver and landing. The optional temperature sweep retains both the warmest sampled case and the response on the flow-matched structural grid. The N 32 case met the lift tolerance at the first angle. At CD 0.119897 the cruise demand is 304.23 kW. With the original 382.5 kg pack limit, [all 79 distinct counts](electric/rejected.csv) exceeded 49 °C under weak cooling. Raising only the cap to 450 kg admits an 85S × 57P pack at 423.94 kg, with a maximum of 48.981 °C across the samples. The rest of the aircraft would have to fit within 426.06 kg. Pitch trim and mass closure remain open. The web sliders recompute the electrical sizing for the changed duty. Run the transient model again for revised temperatures.

The [release](https://github.com/muratataturo/IAEA/releases/tag/v1.8.0) has raw solver files, exchange formats and time histories. Verify the SHA-256 manifest in each data archive. See [the model guide](../../../VOLUME.md#english-guide), [electrical assumptions](../../../ENGINEERING.md#english-guide), and [NASA X-57 load schedule](../../engineering/x57/#english) for further experiments.
