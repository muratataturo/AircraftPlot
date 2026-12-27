# 全機3D解析 · Creative Mode

[構造メッシュの影響を見る](https://muratataturo.github.io/IAEA/examples/?study=airframes&airframe=box24&axis=y&station=13&component=FzN&lang=ja&mesh=refined&view=difference) · [8分割で非線形FEMを実行](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume&case=sa-box24&plot=movement&order=10&mesh=refined) · [同一荷重での8条件](examples/volume/prisms/refined/) · [Structural refinement](examples/volume/prisms/refined/#english)

[機体11条件の断面を比較](https://muratataturo.github.io/IAEA/examples/?study=airframes&airframe=fin&axis=z&station=29&lang=ja) · [箱翼のせん断力](https://muratataturo.github.io/AircraftPlot/examples/?study=airframes&airframe=box24&axis=y&station=13&component=FzN&lang=ja) · [体積メッシュで10節点を試す](https://muratataturo.github.io/IAEA/?creative=box&lang=ja&show=volume&case=sa-box24&plot=movement&order=10) · [再現手順](examples/volume/prisms/airframes/) · [All 302 sections](examples/volume/prisms/airframes/#english)

[10節点四面体で全幅の曲げを解く](https://muratataturo.github.io/IAEA/examples/?study=quadratic&eta=0.502&side=right&order=10&lang=ja) · [固定領域の近くで断面力を照合](https://muratataturo.github.io/AircraftPlot/examples/?study=quadratic&eta=0.131&side=right&order=10&lang=ja) · [検証とPythonの手順](examples/volume/prisms/quadratic/) · [Full-span bending](examples/volume/prisms/quadratic/#english)

[NASAの風洞2施設と翼面圧力を比較](https://muratataturo.github.io/AircraftPlot/examples/?study=pressure&tunnel=ames&level=131&point=2&match=lift&eta=0.502&tap=128&side=upper&lang=ja) · [測点の間隔と圧力積分](https://muratataturo.github.io/IAEA/examples/?study=pressure&tunnel=ntf&level=131&point=2&match=lift&eta=0.502&tap=127&side=upper&strips=1&lang=ja) · [測点の出典と手順](examples/volume/prisms/pressure/) · [Pressure data](examples/volume/prisms/pressure/#english)

[電池を移して熱応力とピッチモーメントを調べる](https://muratataturo.github.io/IAEA/examples/?study=placement&run=x57-24&pos=0&field=stress&gain=20&lang=ja) · [電動垂直離着陸機の外板](https://muratataturo.github.io/AircraftPlot/examples/?study=placement&run=evlift-48&field=membrane&lang=ja) · [ブラウザで再計算](https://muratataturo.github.io/AircraftPlot/examples/?study=placement&run=long-24&mode=live&lang=ja) · [配置探索の手順](examples/volume/placement/)

[揚力と重量を合わせる](examples/volume/balance/)では、各迎角で3次元Euler流れと非線形TET4の変形を解き直します。

[ボックス翼の3格子を比較](https://muratataturo.github.io/IAEA/examples/?study=balance&run=box-32&field=membrane&gain=20&compare=1&lang=ja) · [電動機の変形](https://muratataturo.github.io/AircraftPlot/examples/?study=balance&run=evlift-32&field=movement&compare=1&lang=ja) · [How to reproduce the incidence search](examples/volume/balance/#english)

[S10の風洞試験と非線形FEM](examples/s10/)では、後退翼を39,798自由度のシェル・梁モデルで解き、変形後の翼に渦格子法で求めた空気力を戻します。[3D計測との照合](https://muratataturo.github.io/IAEA/examples/?study=s10&s10=wind&chart=markers&lang=ja) · [11件のフラッター試験](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&s10=onset&lang=ja) · [センサー解析](https://muratataturo.github.io/IAEA/examples/?study=s10&s10=signals&lang=ja)。この例の対象は風洞に固定した片翼です。全機の体積格子と弾塑性の例は以下で扱います。

[4軸機の3D CFDと非線形FEM](examples/wake/)では、時間発展する非圧縮流れに円板推力と概略機体の体積抵抗を加え、推力と反力をTET4節点に渡します。[流線と測定点](https://muratataturo.github.io/IAEA/examples/?study=wake&air=1&slice=three&lang=ja)で平均場を調べ、[格子と抵抗の比較](https://muratataturo.github.io/AircraftPlot/examples/?study=wake&wake=grids&lang=ja)から仮定の影響を読めます。回転する羽根と機体境界層は解像していません。

[マルチコプター13機](examples/rotor/)では、更新した諸元から別途メッシュを作り、自由振動、過渡熱伝導、熱変形を求めました。下の全件比較はv1.8の入力に固定しています。旧版で形状の仮定が異なる13機は一括比較から実機の性能を読み取らないでください。

[翼胴一体機の圧力と変形](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=bwb&plot=pressure) · [SU2と四面体FEM](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=su2&plot=stress) · [10件の実験](examples/volume/) · [NASA CRMの4例](examples/volume/crm/) · [垂直尾翼と横滑り](examples/volume/vertical/) · [RANSと壁面荷重](examples/volume/rans/) · [計算結果ZIP](https://muratataturo.github.io/IAEA/examples/volume/volume-examples.zip) · [English guide](#english-guide)

Creative Mode で機体を選び、**全機3D** を開きます。実験の目的は、入力を変えて形状・荷重・格子がどのように結果に影響するかを自分で確認することです。公開諸元には重複・推定・仮定があり、生成する形状は概念外形です。実機の強度、飛行性能、製造、運航、認証、安全の判断には使えません。

| 目的 | 入力例 | 確認する結果 |
| --- | --- | --- |
| [構造メッシュの8分割](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=sa-bwb24&plot=movement&order=10&mesh=refined) | 同じ形状、表面荷重、固定支持、要素積分点数 | 4節点と10節点で再計算、[元の場と変位の差](examples/volume/prisms/refined/) |
| [機体の任意断面](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=sa-fin&plot=movement&order=10) | 支持された四面体の最終荷重、積分点数、軸と位置 | TET4とTET10、応力・反力・変位のVTK、選択面の6成分CSV |
| [TET4とTET10の曲げ](https://muratataturo.github.io/IAEA/examples/?study=quadratic&eta=0.502&side=right&order=10&load=1.5&young=110&rule=14&lang=ja) | 固定した空気力の倍率、ヤング率、積分点数、断面 | 3D変位、応力、断面力、VTK、CSV、収束履歴 |
| [風洞と翼面圧力](https://muratataturo.github.io/IAEA/examples/?study=pressure&tunnel=ntf&level=131&point=2&match=lift&eta=0.603&lang=ja) | 風洞、格子、迎角、照合条件、断面、測点、積分区間 | 3D壁面、圧力係数、2施設の共通点での差、部分荷重 |
| [電池位置を探す](https://muratataturo.github.io/IAEA/examples/?study=placement&run=long-24&mode=live&lang=ja) | 距離、速度、温度、搭載範囲、放熱と材料 | 飛行時の温度、全機の圧力と変形、重心まわりのモーメント |
| [重さを支える迎角](https://muratataturo.github.io/IAEA/examples/?study=balance&run=box-32&field=membrane&gain=20&compare=1&lang=ja) | 総質量、搭載位置、迎角範囲、マッハ数 | 3格子の圧力・変形・応力と残るピッチモーメント |
| [この設計で全機の連成を試す](https://muratataturo.github.io/IAEA/?creative=box&show=volume&case=euler&body=design&grid=32&lang=ja) | 設計・STL、最長辺の分割数、遠方境界 | 流体と構造の自動格子、形状差、荷重、変形 |
| [圧縮性CFDを自分で解く](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=euler&body=body&lang=ja) | マッハ数、迎角、横滑り角、主流静圧、解法 | 全機の壁面圧力、断面、残差、保存則 |
| [搭載位置と連成後の変位を比較](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=equilibrium&run=fin85p-pair) | 固定・自由、総質量に占める搭載物の配分 | 6条件の左右の翼端変位、15条件のCFDとFEMの反復履歴 |
| [変形した全機で再計算](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=euler&body=fin&lang=ja) | CFDの収束後に材料、外板、支持、搭載質量、緩和係数 | 流体格子を更新した双方向連成、最大差と応力 |
| [荷重を受けた全体の変形](https://muratataturo.github.io/IAEA/?creative=box&lang=ja&show=volume&case=box) | 支持位置・幅、荷重倍数、左右差、材料 | 変位、ミーゼス応力、反力、最小J、残差 |
| [有限ひずみの降伏と除荷](https://muratataturo.github.io/IAEA/?creative=box&lang=ja&show=volume&case=finite&plot=plastic) | 弾性・塑性の乗算分解、降伏応力、硬化係数、段数 | 大変形、残留変位、相当塑性ひずみ、体積比 |
| [微小ひずみの降伏と除荷](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume&case=plastic) | J2、降伏応力、硬化係数、負荷段数 | 相当塑性ひずみ、残留変位、散逸 |
| [外部流れ](https://muratataturo.github.io/IAEA/?creative=solar&lang=ja&show=volume&case=solar) | 迎角、横滑り、Re、格子幅、領域、時間 | 流線、速度・圧力断面、圧力係数、力・モーメント |
| [流体から構造へ](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=bwb&plot=pressure) | 内蔵CFDまたは外部圧力、換算動圧、構造条件 | 表面圧力、荷重の合力とモーメント、変位と応力 |
| [温度による変形](https://muratataturo.github.io/AircraftPlot/?creative=evlift&lang=ja&show=volume&case=heat) | 発熱部、総発熱、熱伝導率、熱伝達率、線膨張係数 | 温度、熱収支、熱膨張、拘束応力 |
| [電池配置と固有振動](https://muratataturo.github.io/IAEA/examples/?study=modes&site=pair&modeN=48&mode=2&lang=ja) | 配置、格子、次数、位相 | 自由振動の形、各方向の運動エネルギー、熱応力と温度 |
| [支持なしの全機と搭載位置](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=relief) | 総質量、搭載位置、外板厚さ | 慣性力、重心、加速度、左右の変形 |
| [除荷後に残る変形](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=cycle) | 負荷・除荷の段階数、材料、支持 | 圧力に対する変形履歴、内部断面、塑性とエネルギー収支 |
| [横滑りと尾翼](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=fin85p&plot=stress) | 垂直尾翼の有無、β ±3°・0°、材料・支持 | 横力・ヨー、最大応力と体積重み付きP99 |
| [粘性流と壁面摩擦](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=rans&plot=friction) | RANSの圧力＋せん断力、圧力のみ | 壁面摩擦・y⁺、抗力の内訳、全幅の変形 |
| [変形後の流れ](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=elastic) | 非変形・変形後の圧力、SU2とFEMの反復 | 界面のずれ、揚力・抗力・ピッチモーメント、変位 |
| [風洞で測った翼のねじれ](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=tunnel) | マッハ数・迎角、測定位置、曲げ・ねじり剛性 | NTF 197 の実測、CFDからの予測、5点のRMSE |
| [翼箱の内部](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=wingbox) | 指定静荷重・RANS荷重、線形・大回転 | 桁、リブ、外板、はりの変形と応力 |

## 振動を解く

[電池の位置と荷重パルス](examples/volume/prisms/#pulse)では、850 kgの全機モデルに3 msだけ荷重を加え、電池を移したときの相当応力と残る振動を比べます。ブラウザーは8個までの固有モード、Pythonは8,832自由度の全機TET4の直接積分にも対応します。

[主翼のフラッター](examples/volume/flutter/)では、NASA V15の半翼にシェル・梁・集中質量を組み込み、周波数で変わる空気力と連成します。マッハ0.85、速度289.25 m/sで密度を変えた右主翼の研究例です。設計を変えると基準の振動を追って境界を解き直します。全幅の粘性流れや衝撃波を含む非定常CFDはこの境界計算に使いません。

## 粘性流れから構造と電池へ

[翼胴一体型の全幅RANSとFEM](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=prisms&run=sa-bwb24) · [風洞と揚力を合わせる](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=lift) · [飛行中の熱と構造](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=flightheat) · [電池を12条件で選ぶ](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=sizing&design=quad&sample=10)

[850 kgの電動機で抗力から電池まで計算](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=power) · [全機の熱変形を時刻ごとに追う](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=expansion&design=quad&step=141)

[全幅の粘性流れと熱の手順](examples/volume/prisms/) · [NASA X-57 の電力履歴と電池選定](examples/engineering/x57/) · [Full-span RANS and FEM](examples/volume/prisms/#english) · [NASA X-57 cases](examples/engineering/x57/#english)

- [全幅の計算例](examples/volume/prisms/comparison.csv) では、SU2 8.6 の定常 RANS と Spalart–Allmaras モデルを使用します。同じ節点で受け渡す圧力・せん断・法線粘性応力と流体側の6分力を照合します。混合格子は壁近くに三角柱、その外側に四面体を配置します。主翼・胴体の研究用格子は六面体です。新しい粘性流れの計算にはローカルの SU2 が必要です。
- [幾何形状と格子の比較](examples/volume/prisms/levels.csv) では動圧、翼弦長、基準面積をそろえます。[等揚力比較](examples/volume/prisms/#lift) は試験と同じ揚力係数になる迎角で抗力差を求めます。目標揚力に到達してもモーメントの釣合いは別に確認してください。
- [壁面と電池の実験](examples/volume/prisms/#mission) ではセル群と3次元熱伝導を陰的に連成し、区間端の温度場、搭載質量、外力を非線形FEMへ渡します。流れの断熱壁と構造側の熱境界は独立した仮定です。
- [全機種の格子](examples/volume/prisms/#fleet) では各設計で粘性流れを解く前に、適用範囲と形状の再現度を調べられます。4,726 件の格子を準備し、粘性流れの計算結果は個別に記録しています。

## ブラウザで試す

1. 実験を開き、**要素** を押して実際の格子を確認します。機体表面に補間した色と、各要素の解を切り替えられます。変位倍率は表示専用です。断面の表示位置、視点とズームを調整し、点を指して値を読み取ります。
2. 条件を1つ変更し、**計算を実行** を押します。計算中に停止できます。格子比較、流れの時間延長、材料則の変更で、直近の結果を同じ画面で比べられます。ブラウザ内の計算は専用のWeb Workerで実行します。
3. 反復履歴、格子幅、領域の閉塞率、密度変動、機体の連結性と荷重の収支を確認します。時間変化が小さくなっても空間誤差は残ります。分割数、計算領域、時間を別々に増やし、同一形状・同一の基準量で比較してください。
4. JSONは入力条件と集計値、CSVは反復履歴・翼幅方向の分布・比較表、VTKは格子と物理量、PNGは表示画像です。JSONの再読込では入力から再計算します。大きい場の配列はVTKに保存します。変位を使ってParaViewの Warp By Vector などで変形を表示できます。

公開済みの研究機では「共有」から構成、表示量と構造条件を含むURLをコピーできます。別のアプリへのリンクでも荷重条件や材料を引き継ぎます。任意のローカルファイルを共有URLに含めることはできません。

**自分の形状** には「自分のSTLを開く」を使います。座標は +x が後方、+y が右舷、+z が上方です。単位を m / mm / cm / in / ft から選びます。流体の基準面積は m²、質量は kg です。面積0では前面投影の近似を使います。上面荷重には正の質量が必要です。ファイルは端末内で読み込みます。元ファイルとJSONを一緒に保管してください。JSONにはファイル名や格子そのものを含めず、照合用のSHA-256、条件、外部圧力を使う場合はその圧力データも入ります。

STLは閉じた三角形面を用意します。標準的なバイナリ形式と1行1命令のASCII形式に対応し、上限は32 MiB、15万面です。単精度に揃えた頂点で各辺を2面が共有すること、面の退化、座標値などを調べます。自己交差、重なり、向き、微小な隙間や形状の正しさは別途点検してください。部品タグのないSTLは部位別の発熱や翼のみの荷重に向きません。

## Python 3.11+

IAEAを取得したディレクトリで実行します。AircraftPlot の場合は以下の `iaea.creative` を `aircraftplot.creative` に置き換えます。両方に同じWebAssemblyバイナリを収録しています。通常の計算にCコンパイラは不要です。

```sh
python -m pip install ".[volume]"
python -m iaea.creative.volume --list
python -m iaea.creative.volume bwb --mode coupled --grid 32 \
  --set angle=5 --set pressurePa=500 --compare 24 40 --table grids.csv \
  --save study.json --csv trace.csv --span span.csv --vtk run
python -m iaea.creative.volume --read study.json --set lengths=5
python -m iaea.creative.volume box --mode solid --set law=j2 --set cycle=unload \
  --set steps=4 --set youngGpa=0.2 --set yieldMpa=0.28 --set hardeningGpa=0.02 --set biasPct=35
python -m iaea.creative.volume evlift --mode heat --set source=motor \
  --set heatKw=6 --set ambientC=25 --set conductivity=120 --set film=20
python -m iaea.creative.volume --stl examples/volume/lifting-body.stl \
  --read examples/volume/lifting-body.json --vtk lifting
```

```python
from pathlib import Path
from iaea.creative import design
from iaea.creative.volume import solve

r = solve(design("bwb"), {"mode": "coupled", "resolution": 32, "angle": 5})
print(r.stats["flowState"], r.stats["solidState"], r.stats["maxDispMm"])
print(r.sections[0])
Path("skin.vtk").write_bytes(r.vtk("skin"))
```

`r.summary()` は集計値、履歴、翼幅方向の分布を返します。`r.fields` は数値配列です。`fields=False` を渡すと配列の複製を省けます。対応する場があるときに `vtk("solid")`、`vtk("skin")`、`vtk("flow")`、`vtk("heat")` を使えます。設定の範囲は `--list` で確認します。ブラウザは最長辺64分割まで、Pythonは160分割まで指定できます。実用上の上限は形状、節点数とメモリにも依存します。Pythonの既定の計算用メモリは512 MiB、`--memory` で最大768 MiBです。大きい場合はまず分割数を減らします。

## 構造モデルと熱伝導

[電池配置と振動・熱応力を比較](https://muratataturo.github.io/AircraftPlot/examples/?study=modes&site=pair&modeN=48&mode=2&lang=ja) · [自分の機体で固有振動を計算](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=engineering&module=structure&vibration=1&lang=ja)。支持なしの全機の振動形を表示し、全節点の質量とベクトルを VTK で取得できます。[格子差と残差の検査](examples/volume/prisms/#modes) を確認してください。 · [NASA X-57 の地上振動試験](https://muratataturo.github.io/AircraftPlot/examples/?study=gvt&gvt=pairs&test=11&lang=ja)

- 外形の各面と立方体の交差を調べ、外側から到達できない部分を埋めて中実とみなします。薄い翼やローターは1セル以上の厚さになります。隙間が埋まる場合もあります。解析用の内部構造や部品間接触はありません。プロペラは省略または停止状態です。
- 固定部は指定した前後位置と幅に入る胴体中央付近の節点群です。3方向の変位を拘束します。上面の分布荷重は合計 `質量 × 9.80665 × 荷重倍数` Nになるよう正規化します。翼のみの指定や左右差を試せます。中央固定では支持部の反力で釣り合いを取ります。機体を拘束せずに外力と慣性力を釣り合わせる場合は、[慣性リリーフ](examples/volume/relief/)を選びます。いずれも飛行トリムは解きません。
- 通常は8節点六面体（HEX8、2×2×2点積分）、外部圧力では境界が一致した4節点四面体（TET4、要素内一定ひずみ）も使えます。剛性方程式は疎行列を並べ替えてLDLᵀ分解で解きます。
- 有限変形では圧縮性Neo-Hookean材料を用います。変形勾配をF、J = det F、I₁ = tr(FᵀF)、Lamé定数をμとλとして、単位基準体積あたりのエネルギーは `W = μ(I₁ − 3)/2 − μ ln J + λ(ln J)²/2` です。整合接線を使ったNewton法に荷重増分と直線探索を組み合わせ、非正のJや未収束を検出します。
- `law=linear` と `law=j2` は微小ひずみの弾性と弾塑性です。大回転は扱えません。`law=finiteJ2` では変形勾配の乗算分解、対数弾性ひずみ、Kirchhoff応力のリターンマッピングと指数写像を用います。両J2モデルでは等方線形硬化を仮定し、平衡に達した荷重段階で積分点履歴を更新します。破断・損傷は含みません。
- [ボックス翼の負荷と除荷を比較](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=material)すると、同じ4 g相当の荷重で2つのモデルの差が分かります。ヤング率0.2 GPaの仮想材料です。[18件の荷重履歴と187条件の材料点検証](examples/volume/material/)に再現手順があります。
- 定常熱伝導はセル中心有限体積法です。指定部位に総発熱を等分し、すべての露出面を一様な周囲温度へ放熱させます。セル幅Δ、熱伝導率k、熱伝達率hで面の熱コンダクタンスは `Δ²/(1/h + Δ/(2k))` W/K です。対角前処理付き共役勾配法で温度を求め、周囲温度を無応力状態として等方熱膨張を適用します。有限変形では弾性変形勾配を `F/(1 + αΔT)` とします。過渡的な電池温度や電池構成の最適化には[工学解析](ENGINEERING.md)を使います。

## 内蔵CFD

### 圧縮性流れと全機の静的連成

[小さな格子を開く](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=euler&body=body&lang=ja) → **流れを計算** → **双方向連成を実行** → **連成後の変形と応力を見る** の順で、流れと有限変形を同じブラウザ内で反復できます。剛体形状で止めて圧力をFEMに渡すこともできます。機体を回転し、マッハ数や圧力係数の断面、係数の変化、保存則、壁面の荷重差を確認してください。

| 目的 | 選ぶ計算 | 制限 |
|---|---|---|
| マッハ数、迎角、横滑り角を指定して再計算 | [Euler 3Dの7条件・3解法](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=euler) | 定常、非粘性、推力なし。抗力は格子と壁の離散化に依存 |
| 形状変更後すぐに低速の粘性流れを試す | 下記の格子ボルツマン法 | 低Re数の比較実験。主流のマッハ数を指定する機能はなし |
| 高Re数の圧力と壁面摩擦を確認 | [主翼・胴体のRANS](examples/volume/rans/) | 流れは外部SU2。主翼と胴体のみ。全幅の横滑り条件はPythonで指定 |

Euler 3Dは3次元の四面体格子に対してWebAssemblyで計算します。鏡映壁では離散的な反力と構造に渡す力を一致させます。速度投影法では両者の差 `ΔC` も示します。収束後の圧力を固定した一方向の計算と、流体格子を動かして圧力を更新する双方向の静的連成を区別します。結果を格子間で比較してください。フラッタ・失速・実機の燃費・安全性の評価はできません。

垂直尾翼付き機体のマッハ0.85、迎角2.5°の例は流体343,828四面体、構造98,065四面体です。一次精度の鏡映壁での変位は175.68 mmから160.19 mmへ変わりました。後述のSU2の高次再構成と値が異なります。[計算条件・比較表・再現手順](examples/volume/euler/)と[21計算・SU2照合・4連成の場データ](https://github.com/muratataturo/IAEA/releases/download/v1.4.0/euler-fields-1.4.0.zip)で確認できます。

#### 自由支持で搭載質量と空気力を釣り合わせる

[搭載位置と変形を変えて流れを解き直す](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=equilibrium&run=fin85p-pair) · [AircraftPlotで箱翼機を試す](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=equilibrium&run=auto-box)

同じ格子で初期の流れと連成後を比較できます。**流れを計算** の後に、中央固定か慣性リリーフを選び、必要に応じて外板、総質量と搭載位置を設定します。**双方向連成を実行** で表面圧力を更新し、収束後は **連成後の変形と応力を見る** で断面や節点力を調べられます。

外板が正の厚さを持つときは基準形状で膜の質量とひずみエネルギーを評価します。圧力の面積ベクトルは各段階の流体格子から算出します。慣性リリーフでは、加速度と慣性荷重を現在の構造変位に合わせて更新します。飛行速度、迎角と横滑り角は指定値のままで、トリムは解きません。載荷・除荷を伴う塑性解析は圧力を固定した別の計算として実行してください。

[15条件の手順と出力](examples/volume/equilibrium/)には、自動格子の6設計、揚力胴体、全翼機、CRM、垂直尾翼付き機体の搭載条件が含まれます。Pythonでは `iaea.creative.volume.equilibrium` と外部SU2用の `iaea.creative.volume.coupling` に `--set support=inertia --set inertiaKg=6000 --set skinThicknessMm=0.4` のように構造条件を渡せます。EG3ファイルは質量を保持しません。総質量を指定しないと、既知の設計質量、または体積と指定密度に基づく質量を使います。

#### 編集した設計・手元のSTLをブラウザで解く

**全機3D → Euler 3D → この設計** で空気側と中実構造側の四面体格子を一度に生成します。閉じたSTLは先に全機3Dで開いて、単位と正の基準面積を設定してください。ブラウザのみで格子の生成・解法・双方向の静的連成を実行できます。機体表面では同じ三角形を同じ順序で共有します。設定を引き継ぐときは **CFD → FEM → 自分の機体で静的な双方向連成 → Euler 3D · 自動格子** を使います。

[6機体・3分割条件の比較](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=paired)では、32・48・64分割の全18条件で反復は収束しました。箱翼機の最大変位は1.669、2.730、5.132 mmです。薄い翼が厚くなったり、隙間が埋まったりするため、形状と分割数による差を必ず確認してください。[実行例、SU2との照合、領域幅の試験](examples/volume/paired/)を参照してください。

```sh
python -m pip install -e '.[euler]'
python -m iaea.creative.volume.paired pair --key box --grid 32
python -m iaea.creative.volume.equilibrium pair/body.eg3 pair/loads.tet loop
```

#### Gmshを使って別の格子を作る

**CFD → FEM** から **自分の機体で静的な双方向連成** を開き、**Euler 3D · Gmsh** を選択して入力を保存します。`python -m pip install -e '.[su2]'` でメッシュ作成用のPython依存関係を導入します。機体のメッシュは手元で作ります。

```sh
python -m iaea.creative.volume.coupling run --read design.json --browser
```

`run/base` に生成した `body.eg3`、`loads.stl`、`loads.tet` を「自分のEG3格子を開く」でまとめて選択します。格子作成と内蔵解法にSU2の実行ファイルは不要です。配布格子の再計算だけなら `.[euler]` で動作します。

### 低速の粘性流れ

D3Q19格子ボルツマン法で低速の粘性流れを時間発展させます。BGK単一緩和時間モデル、壁面は半格子バウンスバック、流入面と側面4面は一様流の平衡分布、流出面は内部からの外挿です。階段状の壁面と近い外部境界が抗力に強く影響します。

- Lは外形の最長辺、Nは分割数、Uは格子単位で0.075です。`ν = UN/Re`、`τ = 0.5 + 3ν` です。初期設定はRe = 100、流れの継続時間は2.5 L/U、格子外側の余白は0.375 L、下流はその2倍です。最終1/8のステップで係数と表面圧力を平均します。
- 空力の合力・モーメントは壁面の18方向の運動量交換から計算します。係数の基準は力がqS、モーメントがqSLです。Sは主翼面積または指定した基準面積、翼がない場合などは前面投影面積です。翼幅方向の分布は各帯が全機の係数に寄与する量です。
- 構造には表面6方向の平均圧力係数を渡します。換算動圧qを掛け、面ごとの法線力を4隅へ等分します。摩擦の転送、変形後の流れの再計算、双方向の空力弾性は含みません。換算動圧は構造荷重のスケールで、模型Reと実機の飛行条件を結びつけるものではありません。
- `settled` は少なくとも1 L/Uを計算し、末尾4記録の間で流速変化の指標が10⁻⁴以下、各力係数の差が `10⁻³ max(1, |係数|)` 以下となった場合です。`snapshot` は変化が残る時点の記録です。どちらも実機の巡航係数を示すものではありません。

[12,288案](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume-data) と [600案の箱翼](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume-data&batch=table6) では、N = 24、迎角5°、横滑り0°、Re = 100、換算動圧500 Paで圧力による変形と別の2g上面荷重を計算します。粗い格子で同じ占有セル群になる案をまとめて確認できます。標準の材料はE = 70 GPa、ν = 0.3です。実機個別の材料や内部構造は推測できません。

### 12,288案と箱翼600案の一括計算

[1次の振動数と総質量を比較する](https://muratataturo.github.io/IAEA/?creative=oa-a320&show=volume-data&plot=frequency&against=mass&lang=ja)と、各行にTET4の自由振動1〜4次を表示します。選択した機体の「振動を再生」から同じ格子で再計算できます。[固有振動の計算条件と全行の結果](examples/volume/prisms/#fleet)も参照してください。

流れと静的荷重の一括表はv1.3.0で計算したHEX8と内蔵流れの結果です。v1.4.0のZIPには元の表と対応するコード、追加した四面体・翼箱・風洞比較を収録しています。`states.json` には計算時と同梱版のカーネルのSHA-256を分けて記載しました。個別のNASA CRM計算をカタログ全機に適用したという意味ではありません。

[集計表と再現用のコードを取得](https://github.com/muratataturo/IAEA/releases/download/v1.4.0/aircraft-3d-1.4.0.zip) · [カタログの出典と利用条件](https://github.com/muratataturo/IAEA/blob/v1.3.0/iaea/creative/data/SOURCES.md)

同じ設計を2通りの計算時間で合計25,776回計算し、各回で圧力荷重と別の2g上面荷重の2つのつり合いを解きました。直交格子の外形と荷重を使った低Reの概念比較です。カタログの各行には派生型、重複、仮定した寸法があり、精密な実機モデルの件数を示すものではありません。

| 対象 | 設計案 | 2.5 L/U で変動小 | 5 L/U で変動小 | 24分割で異なる占有形状 |
| --- | ---: | ---: | ---: | ---: |
| カタログ | 12,288 | 7,959 | 12,288 | 6,749 |
| Table 6 箱翼 | 600 | 0 | 600 | 63 |

`settled` は直近3区間で速度変化のRMSが10⁻⁴以下かつ各力係数の変化が `0.001 × max(1, |係数|)` 以下で、無次元時間が1以上の場合です。`snapshot` は変動の残る計算時点です。5 L/Uの結果も空間誤差、閉塞、質量保存、モデル適合性の検査が必要です。両方の時間で圧力転送と上面荷重の全ケースが構造の収束条件を満たしました。

- `aircraft-3d.csv` と `box-600-3d.csv` は2.5 L/U、`-5L.csv` は5 L/Uです。格子速度0.075で800または1,600ステップを進め、最後の100または200ステップを平均します。各表の `index` は0始まりです。
- `design_*` は形状生成に渡した寸法・質量など、`input_*` は計算条件です。`h` はセル幅 m、`blockage` は閉塞率、`areaM2` は係数に使った基準面積です。`meanLift`、`meanDrag`、`meanSide` は運動量交換で計算した無次元の力、`meanCp*` は表面圧力だけを積分した係数です。
- `coupled_*` は圧力、`vertical_*` は上面荷重です。`relative` は相対残差、`minJ` は変形勾配の行列式の最小値、`maxDispMm` は最大変位 mm、`maxMisesMPa` は最大ミーゼス応力 MPa、`f*` と `r*` は荷重と反力 N です。
- `grid-signatures.csv` は格子の占有配列を照合した表です。部品名や物理寸法が違っても同じ占有形状になることがあります。`model-review.csv` は入力が部分的な649件、寸法除外29件、開放骨組みを中実化してしまう1件の確認用です。例としてV-Linerの抗力係数はこのモデルでは極端に大きく、実機を表しません。`states.json` には件数と計算コードのSHA-256があります。

```sh
python -m iaea.creative.volume.screen short.csv --limit 5
python -m iaea.creative.volume.screen long.csv --limit 5 --lengths 5
python -m iaea.creative.volume.screen box.csv --source table6 --lengths 5 --limit 1
```

## 尾翼付きの全幅計算と主翼・胴体の粘性流

### 横滑りで応力が変わる場所

[垂直尾翼付き、β = +3°](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=fin85p&plot=movement) · [垂直尾翼なし、同じ角度](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=ref85p&plot=movement) · [比較条件・出典・再現方法](examples/volume/vertical/README.md)

NASA DPW6の全幅WBNPTにONERAの垂直尾翼を組み合わせた派生形状を追加しました。SU2の定常圧縮性Eulerで、両側の主翼、胴体、ナセル、パイロン、水平尾翼と垂直尾翼の周りを343,828四面体で解きました。推力なし、迎角2.5°です。既存の0°の2例も含めて[8例](examples/volume/vertical/sideslip.csv)を比較できます。各形状では流体・構造とも同じ格子を使い回し、構成間では格子を作り直しています。

垂直尾翼付きの構造は98,065個のTET4です。格子生成時に2要素で形状警告がありました。符号付き体積、変形勾配の行列式、力とモーメントを点検し、[荷重を左右反転する試験](examples/volume/vertical/reflected.csv)も行いました。+3° の荷重を反転すると、最大ミーゼス応力は 82.17 から 96.19 MPa に、体積重み付き99%点は 22.877 から 22.868 MPa に動きました。応力表示の「色上限をP99に」は色の範囲だけを切り替えます。局所強度の評価には構造の詳細と格子の検証が必要です。

### Membrane

[外板2 mmの応力を見る](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=fin85p&lang=ja&plot=membrane&fem=%7B%22pressurePa%22%3A500%2C%22youngGpa%22%3A0.7%2C%22skinThicknessMm%22%3A2%7D) · [7種類の厚さと検算](examples/volume/vertical/README.md#skin)

外部荷重を与える四面体モデルでは、`skinThicknessMm` を0より大きくすると、外表面の三角形が等方性の膜要素（TRI3）として構造に参加します。厚さ0では従来の中実モデルです。内部のヤング率とポアソン比は `youngGpa` と `poisson`、膜は `skinYoungGpa` と `skinPoisson`、密度は `skinDensity`（kg/m³）です。全表面が対象で、外板が内部と同じ節点変位をとります。形状は変更しません。中央固定では質量を集計し、慣性リリーフ時には外板質量も節点慣性力に反映します。

1. 有限変形では基準面の直交基底に対する接線変形勾配 A（3×2）を求め、面積比 j = √det(AᵀA) と厚さ伸び ζ から J = jζ とします。圧縮性Neo-Hookean膜の単位基準体積当たりのエネルギーは `μ/2 (tr(AᵀA) + ζ² − 3) − μ ln J + λ/2 (ln J)²` です。
2. 厚さ方向の応力をゼロにする条件 `μ(ζ² − 1) + λ ln J = 0` を各要素で解きます。面内の第一Piola応力は `μA + (λ ln J − μ) A (AᵀA)⁻¹` です。厚さの自由度を消去して一貫接線を作り、四面体と同じ全体方程式に内力・接線剛性を加えます。微小ひずみの線形弾性またはJ2を選択した場合、膜は線形平面応力、塑性は内部のみです。
3. 出力の `strainEnergyJ` は膜を含み、`skinEnergyJ` は膜の寄与です。最大応力とP99は膜・内部を別々に表示します。外板は変形前の要素面積で重み付けします。表面VTKは外板のCauchy応力（MPa）、ミーゼス応力、初期面積、厚さの伸び比と節点変位、構造VTKは内部要素の場を収録します。

独立の有限差分で接線、剛体回転で応力、軸方向の引張問題で内部と膜の荷重分担を検査します。膜の曲げ抵抗、しわ、局所座屈、はく離、接触、破壊、桁やリブは扱いません。参考資料に [Ahmadi ほか、平面応力の有限変形と接線の縮約](https://doi.org/10.1007/s00707-025-04310-z) と [膜の仮定と限界](https://doc.comsol.com/6.1/doc/com.comsol.help.sme/StructuralMechanicsModuleUsersGuide.pdf#page=1476) があります。

### 支持を外して搭載位置を変える

[全12条件の比較と再現手順](examples/volume/relief/) · [3Dで左右に5 tずつ配分する](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=fin85p&lang=ja&plot=movement&fem=%7B%22steps%22%3A2%2C%22pressurePa%22%3A12000%2C%22support%22%3A%22inertia%22%2C%22inertiaKg%22%3A233000%2C%22skinThicknessMm%22%3A2%2C%22payloadKg%22%3A10000%2C%22payloadLayout%22%3A%22pair%22%2C%22payloadXPct%22%3A52%2C%22payloadYPct%22%3A48%2C%22payloadZPct%22%3A26%2C%22payloadRadiusPct%22%3A8%7D)

「荷重と支持」で `support=clamp`（初期設定の中央固定）と `support=inertia`（慣性リリーフ）を選べます。慣性リリーフでは6つの剛体運動を除き、各節点の質量と機体の並進・角加速度による慣性力で外力を釣り合わせます。相対変位と、変形前の座標で集計した41区間の荷重・質量を調べられます。初期角速度はゼロです。支持反力はゼロで、重力の自動付加や飛行経路の時間積分は行いません。

- 総質量は `inertiaKg` が正ならその値、ゼロなら機体またはSTLの質量です。総質量から外板と `payloadKg` を差し引き、残りを内部体積に配分します。質量がないSTLでは `solidDensity`（kg/m³、初期値2700）から内部質量を計算し、外板・搭載質量を加えます。荷重倍数を使うときは総質量の指定が必要です。
- `payloadLayout=single` は1か所、`pair` は左右に等分です。`payloadXPct` と `payloadZPct` は構造格子の外接箱の0〜100%、`payloadYPct` は−100〜100%、`payloadRadiusPct` は最長辺を基準にした分布半径です。搭載質量は剛性を変えません。節点の分布により搭載重心は指定中心からずれるため、計算後の値も確認してください。
- 中実のTET4とHEX8で使えます。非線形弾性・有限ひずみJ2では変形後の座標で慣性を更新します。熱応力だけのときは加速度ゼロで自由熱膨張を許します。ブラウザでは指定した段階の変形を表示中でも、質量・加速度の集計と通常のVTKは最終状態を示します。
- 全機の自由変形、中央固定での変位、実機の飛行中の運動は基準が異なります。変形を直接比較するときは同じ支持条件を使ってください。

### 荷重を取り除いた後の変形と内部を調べる

[慣性リリーフと搭載位置を比較](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=relief) · [荷重と除荷で残る変形](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=cycle) · [4段階ずつ負荷と除荷を実行](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=fin85p&plot=plastic&fem=%7B%22law%22%3A%22finiteJ2%22%2C%22cycle%22%3A%22unload%22%2C%22steps%22%3A4%2C%22yieldMpa%22%3A20%2C%22hardeningGpa%22%3A1.5%7D)

- 収束した静的荷重段階を選ぶと、表示中の変形、応力、相当塑性ひずみ、内部断面が連動します。スライダーはNewtonの途中の試行や物理時間を表しません。段階ごとに色の範囲が変わります。変形の表示倍率は共通です。
- 「内部断面の応力と変位」で x、y、z のどれかを固定します。位置は初期形状の座標をメートルで指定します。「全機の最大値を通す」で選択中の応力または塑性ひずみが最大になった要素の中心を通ります。数字は断面の外周や付加外板を含まない中実要素の値です。共通面に一致する場合は座標が増える側のセルを採ります。
- 三角形・四角形の切断面には、元の要素番号（0始まり）、初期面積、図心、断面平均変位、ミーゼス応力などを付けてCSVとVTKに保存します。TET4内では応力一定、規則的なHEX8では応力成分は8積分点の平均で、ミーゼス応力と塑性ひずみは最大です。要素をまたぐ平滑化はしません。縦倍率と色範囲は表示用です。
- TET4では「曲げとねじれ」で、半幅20〜98%を2%刻み、さらに99%を左右1か所ずつ調べます。初期のy断面で切断面を三角形に分け、2次式まで正確な3点求積を行います。回転角はx–z面内で面積重み付き二乗誤差が最小になる剛体回転です。前縁が上がる向きが正です。翼だけを分離せず、同じ面と交わる全ての部材を含みます。
- 途中の場をブラウザで保持する追加メモリは64 MiBまでです。段階を省く場合は共有リンクで選んだ段階と最大荷重時を優先します。途中の出力は変位、ミーゼス応力、該当する場合は相当塑性ひずみなどに限ります。反力と応力テンソルは最終結果かPythonの全段階出力で取得します。通常の集計、比較、JSONは最終状態を維持します。
- Pythonで `--series 新しいフォルダ` を指定すると、構造解析が完了した後に全段階のVTK、SHA-256一覧、条件、ParaView用の `solid.vtk.series` が揃います。途中で失敗した計算は出力先に採用しません。`simulate(..., on_equilibrium=callback)` で平衡ごとの場を取得することもできます。

```sh
python -m pip install '.[volume]' 'numpy>=1.26'
d=examples/volume/vertical
python -m iaea.creative.volume --stl "$d/loads.stl" --tetra "$d/loads.tet" \
  --read "$d/fin85p.json" --set law=finiteJ2 --set cycle=unload \
  --set yieldMpa=20 --set hardeningGpa=1.5 --set steps=4 \
  --series increments --sections span.csv --cut y=14.5 --vtk unloaded
```

[192段階の検算](examples/volume/cycle/)では、材料に低い降伏応力を仮定して荷重分割数だけを変えました。4段階ずつ負荷と除荷を行うと最大残留変位は209.314 mm、32段階ずつなら204.741 mmです。節点力がした仕事と、除荷後の蓄積エネルギーと散逸の和との差は −4.61% から −0.074% になりました。空間格子と実際の構造に関する誤差は別に残ります。

### 対称半機で粘性を含む圧縮性流れを解く

[せん断力の分布](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=rans&plot=friction) · [壁面距離 y⁺](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=rans&plot=yplus) · [格子・履歴・風洞値](examples/volume/rans/README.md) · [新しいSU2出力](https://github.com/muratataturo/IAEA/releases/download/v1.4.0/su2-research-1.4.0.zip)

主翼と胴体のみの別モデルで、SU2の定常RANS、Spalart–Allmaras乱流モデル、断熱・すべりなしの壁を使います。M 0.85、迎角2.791°、Re 500万、横滑り0°の対称半機です。マッハ数・圧力係数の断面は半機の六面体を鏡映した全幅表示です。保存用の流体VTKは実際に計算した半領域です。全幅の構造はDPW6由来の67,971四面体で、左右の荷重を受けます。ナセルや尾翼のある機体との直接比較には形状差が残ります。

- 構造荷重には圧力と接線方向の摩擦を使います。圧力と摩擦は別々に合力・モーメントを保って投影します。SU2の粘性成分に含まれる法線方向応力との差も表示します。「圧力のみと比較」で同じ流れから摩擦の寄与を外した変形を確認できます。
- `aero-traction/1` の `vectors` は構造表面の一意な頂点ごとに9値です。最初に現れる三角形の角の通し番号（0始まり）、動圧1 Paあたりの圧力荷重3成分と摩擦荷重3成分（N/Pa）、補間した |Cf| と y⁺ の順です。表示用のCp配列は三角形の各角に値を持ちます。力は表示色から再積分せず、保存した荷重ベクトルに動圧を掛けます。動圧や材料を変更しても既存の流れ場は変わりません。
- `collect` は密度と乱流変数の常用対数残差がともに −7 以下、直近100回の変動幅が CL・CMy で 10⁻⁴ 以下、CD で 10⁻⁵ 以下のときに荷重を検算します。数値収束と風洞試験への一致、格子独立性は別々に確認します。

```sh
d=examples/volume/rans
python -m iaea.creative.volume --read "$d/rans.json" --stl "$d/loads.stl" \
  --tetra "$d/loads.tet" --set wallLoad=total --save both.json --vtk both
python -m iaea.creative.volume --read "$d/rans.json" --stl "$d/loads.stl" \
  --tetra "$d/loads.tet" --set wallLoad=pressure --save normal.json --vtk normal
```

## 変形を次の流れに反映する

[連成の履歴を比較](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=elastic) · [最終の変形](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=flex85&plot=movement&lang=ja) · [変形後の流体断面](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=flex85&plot=mach&lang=ja) · [実行手順](examples/volume/elastic/)

M 0.85、迎角2.5°のWBNPTVで、SU2の定常Eulerと中実の有限変形FEMを交互に計算しました。初期の圧力を使うと最大変位353.99 mmで、5回の流れの更新後に322.77 mmとなりました。CLは0.484262から0.462355へ変化しました。

- Pythonの `volume.aeroelastic` が更新した壁面で圧力荷重を積分し、形状に沿った四面体で変位を求め、次の流体格子を生成します。共通の27,377節点で力を渡し、力とモーメント、各要素の体積と残差を検査します。SU2は別に実行します。
- 収束判定には最大すき間0.05 mm、相対L₂誤差10⁻⁴、CL・CD・CMyの絶対変化10⁻⁵以下の全条件を使います。これは定常の連成計算です。動的応答やフラッターを求める計算には使えません。
- WebとPythonでは、`aero-displaced/1` に保存した圧力と壁面変位を固定し、構造条件を変えて解き直せます。条件変更後の流れが必要な場合は[外部ソルバーとの反復](examples/volume/elastic/README.md)を再実行します。

### SU2 run

[設計JSONと実行手順](examples/volume/custom/) · [BWBの変形](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=bwb35&plot=movement) · [変形後の流体断面](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=bwb35&plot=mach)

全機3D解析の「CFD → FEM」で「自分の機体で静的な双方向連成」を開きます。条件を保存し、PCで次を実行します。別途インストールした信頼できる `SU2_CFD` を使ってください。AircraftPlotでは `iaea` を `aircraftplot` に置き換えます。

```sh
python -m pip install ".[su2]"
python -m iaea.creative.volume.coupling run --read design.json --mach 0.35 --solver SU2_CFD
```

- `--key bwb`、`--read design.json`、`--stl body.stl --unit m --area-m2 50` のいずれかを指定します。WebからSTLの条件を保存した場合は `--stl body.stl --surface-json surface.json` とします。実行ファイルはコマンドで明示し、JSONにあるパスや既存の計算結果は使いません。`--solver` を省くと初回の格子と設定を準備するところで止まります。
- マッハ数、静圧 `--static-pa`、静温 `--temperature-k` を指定できます。動圧は0.7 p∞ M²です。翼の形を作るための占有格子は `--grid 64`、体積格子の相対寸法は `--size 0.015` が初期値です。外形を保ってメッシュを作り、`--remesh` は外形の三角形の切り直しを許可します。細長い要素や部品間の隙間・接触などで格子生成に失敗することがあります。
- 迎角・横滑り角、支持位置・幅、弾性定数と荷重分割は保存した設定を使います。`--angle 4 --sideslip 0 --set youngGpa=5` のように変更できます。連成はRoe MUSCL Eulerと有限変形のNeo-Hookean TET4に固定しています。LatticeのRe数、手入力の動圧、塑性と除荷の選択は使いません。
- 流体の各回は `--iterations 1100` まで、形状の更新は `--updates 10` 回までです。`--relaxation 0.5` のように更新する変位差の割合を下げられます。停止条件を満たすと `run/coupling.csv` に `settled=True` の行が出ます。同じ段の `loads.stl`、`loads.tet`、`loads.json` を上の読込欄でまとめて開きます。出力は新しいディレクトリを指定します。

## 主翼の内部構造を試す

[右半翼のカットモデル](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=wingbox) · [壁面荷重による変形](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=wingbox&load=viscous) · [格子・荷重・再現手順](examples/volume/wingbox/)

NASA CRM V15の静的サブケース2で、シェル21,355枚とはり14,134本を解きます。板・はりの局所変形は微小、部材の回転は有限として扱います。元の荷重による最大変位は線形4.0483 m、大回転3.8952 mです。弾性計算であり、降伏・破壊・座屈の判定は行いません。

- 画面は3種類の荷重について事前に計算した6解を切り替えます。外板の表示を切り替え、ドラッグで回転します。クリックまたは要素番号で調べられます。膜相当応力とはりの軸応力は曲げ応力を含みません。
- [翼箱の入力元と配布ファイル](examples/volume/wingbox/)からNASAの元ZIPを取得し、`python -m pip install ".[wingbox]"` の後で `python -m iaea.creative.volume.wingbox CRM_V15wingbox_1_noHM.zip result --steps 4` を実行できます。各部の板厚倍率、はりの剛性倍率、荷重係数を変更できます。
- RANS荷重は別の主翼・胴体の計算から右主翼の外側だけを写します。翼箱の静解析は上記全幅連成や中実モデルと独立です。飛行中の実機の翼端たわみとして扱えません。

## 翼のねじれの風洞比較

[マッハ数と剛性を変える](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=tunnel) · [データと再現手順](examples/volume/tunnel/)

NASA NTF 197の主翼・胴体・水平尾翼の5条件で、測定したねじれ角と独自に求めた翼の回転を比較します。過去の全幅Euler計算から取り出した右主翼の圧力係数、風洞の測定動圧と縮尺、NASA DPW8の等価はりを使います。M 0.85、迎角2.5°の半翼幅91.5%で、実測3回の平均−0.909°に対して計算−1.139°です。グラフは剛性の影響を調べるもので、実測に合わせて調整した剛性を基準にしていません。翼箱や尾翼付き全機の連成とは形状と構造が異なります。

## NASA CRM の遷音速流れと全体変形

[マッハ断面](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=crm85m&plot=mach) · [変形](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=crm85m&plot=movement) · [形状と再現手順](examples/volume/crm/README.md) · [4例のZIP](https://muratataturo.github.io/IAEA/examples/volume/crm-airframe.zip)

[NASAの公開研究形状](https://www.nasa.gov/common_research_model/high-speed-crm/geometry/)から、主翼、胴体、ナセル、パイロン、水平尾翼を含む左右全幅のモデルを作りました。垂直尾翼は含みません。外形の接合部は近似しています。流体233,925四面体、表面50,792三角形、構造91,474四面体です。迎角2.5°、静圧101,325 Paで試します。

| マッハ数 | 一次Roe 最大変位 mm | Roe + MUSCL 最大変位 mm | MUSCL 最大ミーゼス応力 MPa |
| --- | ---: | ---: | ---: |
| 0.35 | 22.32 | 38.07 | 9.01 |
| 0.85 | 153.66 | 343.13 | 80.34 |
| 0.85で動圧だけ0.35と同じに変更 | 26.06 | 58.20 | 13.63 |

ブラウザは圧縮性Euler解の節点値から四面体と平面の交差を求め、断面内のマッハ数、圧力、速度ベクトルを表示します。構造には表面圧力を転送します。流体格子のみを約57万セルに細分すると、M 0.85のMUSCLで最大変位は374.80 mmでした。[格子と条件の比較](examples/volume/crm/sensitivity.csv)で感度を確認できます。

[12条件の風洞比較](examples/volume/crm/wind-tunnel.csv)ではWBNP、WBT、WBの別形状を使用しました。揚力係数の差は約4〜14%、抗力係数は約83〜104%高くなりました。実験と合っていない抗力は燃費計算や実機評価に転用できません。風洞値の根拠と各構成の違いは[実験ガイド](examples/volume/crm/README.md)を参照してください。

## SU2の圧力と境界適合四面体

[公開例を解く](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=su2&plot=stress)にはSU2のインストールは不要です。外部で算出した圧力を配布し、ブラウザとPythonで構造の計算をやり直します。構造格子は流体と同じ三角形を境界に持ちます。比較用に直交格子への転送も選べます。

```sh
python -m iaea.creative.volume --stl examples/volume/su2/loads.stl \
  --read examples/volume/su2/loads.json --tetra examples/volume/su2/loads.tet \
  --save fitted.json --csv fitted.csv --span fitted-span.csv --vtk fitted
python -m iaea.creative.volume --stl examples/volume/su2/loads.stl \
  --read examples/volume/su2/loads.json --set pressureGrid=hex8 --grid 40
```

### 流体格子から再生成する

外部ソルバーの計算には追加のPython依存関係と [SU2_CFD](https://github.com/su2code/SU2/releases/tag/v8.6.0) が必要です。`SU2_CFD` をPATHに配置します。Gmshには環境によってOpenGLの共有ライブラリが必要です。公開したケースはGmsh 4.15.2とSU2 8.6.0で実行しました。新しい作業ディレクトリを指定してください。

```sh
python -m pip install ".[su2]"
python -m iaea.creative.volume.su2 prepare case --stl examples/volume/lifting-body.stl \
  --unit mm --area-m2 27.237921 --origin 2.35 0 0 \
  --mach 0.35 --angle 6 --sideslip 3 --size 0.009 --far 8 --crease 24
(cd case && SU2_CFD wing.cfg)
python -m iaea.creative.volume.su2 collect case --mass-kg 1700
python -m iaea.creative.volume.su2 fit case --size 0.009
python -m iaea.creative.volume --stl case/loads.stl --read case/loads.json \
  --tetra case/loads.tet --save run-tet4.json --vtk run-tet4
```

- `prepare` は閉じた形状の周囲に外部領域を作り、`fluid.su2` と `wing.cfg` を出力します。形状やサイズにより格子生成が失敗する場合があります。`mesh.json` の警告・格子品質と面の向きを確認します。
- この例は圧縮性Euler方程式、Roe一次精度、すべり壁です。`collect` は密度残差の常用対数が−8を超えるケース、非正の抗力、圧力積分とSU2の力およびモーメントが整合しないケースを拒否します。これらの確認だけでは空間精度を保証できません。非粘性のため摩擦抗力がなく、数値粘性が抗力に影響します。
- `fit` は外形の三角形を保って内部を四面体に分割します。`solid.json` に節点数、体積、品質、ハッシュを記録します。構造には三角形の各頂点の`−Cp × q × 面積ベクトル / 3` を加えます。HEX8への転送では三重線形の形状関数で荷重を分配します。合力と基準点まわりのモーメントの転送誤差をそれぞれ表示します。
- `loads.stl` は再メッシュ後の面、`loads.json` は同じ順序の圧力係数と解析条件、`loads.tet` は立体格子です。元のSTLと取り違えないでください。`.tet` はリトルエンディアンで、先頭8バイト `AEROTET1`、STLのSHA-256の32バイト、符号なし32ビット整数の節点数・要素数・面数・版（1）、64ビット浮動小数の節点座標（m）、32ビット整数の要素4頂点・表面3頂点の順です。節点番号は0始まりです。
- 任意の設計を試すには `python -m iaea.creative.volume.su2 loft bwb.stl --key bwb --grid 64` または `--key bwb` の代わりに `--read design.json` を使います。占有格子を平滑化し等値面を抽出するため寸法や翼厚が変わります。出力単位はmです。STLの接続、厚さ、基準面積を点検して `prepare` に渡してください。

### 公開例の再現値と感度

全幅12 mの合成形状、マッハ0.35、迎角6°、横滑り3°、動圧8,688.62 Paの例です。56,956個の流体四面体と10,284個の表面三角形を使い、56反復で log₁₀ RMS(ρ) = −9.181、CL = 0.3770、CD = 0.08078 となりました。6つの力・モーメント係数と圧力積分の最大差は2.3×10⁻¹¹です。構造は10,260節点、46,945四面体で、最大変位2.555 mm、最大ミーゼス応力4.458 MPaです。細長い四面体が残っており、拘束部の応力最大値はとくに敏感です。

同じ圧力を40分割の直交格子（989個のHEX8）に移すと合力の転送誤差が5×10⁻¹⁰ N未満でも最大変位は0.117 mmでした。薄翼の厚さ、支持領域、要素形状などの違いが構造応答を大きく変えます。力とモーメントの保存だけで変位精度は判定できません。

体積格子のNetgen最適化を外すと、同じ表面と構造格子でもCLは0.3648、CDは0.05844、変位は2.520 mmでした。[6ケースの比較表](examples/volume/su2/sensitivity.csv)に格子警告の出た探索ケースも明記しました。[離散化の試験記録](examples/volume/su2/schemes.csv)には残差が低下しても抗力が負になったケースがあります。実機の効率、優劣、構造余裕の根拠にはできません。

## 検証方法

```sh
python -m pip install ".[volume]" numpy scipy pytest
python -m pytest tests/test_volume.py
python -m scripts.verify_volume --matrix --fitted examples/volume/su2
python -m scripts.verify_volume --refine refinement.csv --sphere sphere.csv
```

- NumPyとSciPyで剛性・応力・内部力と熱収支を別途計算し、計算カーネルの結果と照合します。線形変位の相対L₂差は公開例のTET4で3.7×10⁻¹¹未満、試験したHEX8で3.4×10⁻¹²未満でした。これは同じ離散化の実装間の一致度です。
- [球まわりの流れ](examples/volume/sphere.csv)はRe = 100のSchiller–Naumann相関値CD ≈ 1.0917を目安にしています。球直径12分割、余白0.375径ではCD ≈ 4.30、24分割、余白1.5径でも約1.394と約28%高くなりました。階段状の壁面と領域の影響を含みます。
- [機体の格子・時間・領域を変えた結果](examples/volume/refinement-both.csv)では、翼胴一体機の5 L/UでのCDは24分割の約1.83から64分割の約1.39へ変わります。粗い翼弦や厚みが1セル程度の翼は特に注意が必要です。
- ソースからバイナリを照合する場合は `python -m pip install ziglang==0.14.1` と `python -m scripts.build_volume --check` を実行します。ブラウザ版の比較試験は `web` で `npm run build` 後に `npm test -- volume.spec.ts` です。

## English guide

[Pulse history, 3D Newmark integration and verification](examples/volume/prisms/#reproduce-the-pulse-comparison) · [Wing flutter, archived modes and Python API](examples/volume/flutter/#english)

Start with the [full-span RANS and nonlinear FEM examples](examples/volume/prisms/#english). Inspect separate wall tractions, check a two-way static iteration or compare drag at the tunnel lift. In [the thermal experiment](https://muratataturo.github.io/IAEA/examples/?lang=en&study=flightheat), a lumped battery interacts with a 3D solid. You can replay the cruise response, change cooling and repeat the integer pack search. New viscous solutions require a local SU2 8.6 installation.

[Compare 15 moving-wall cases](https://muratataturo.github.io/AircraftPlot/examples/?lang=en&study=equilibrium) including symmetric and asymmetric payloads. [Reproduce and validate the results](examples/volume/equilibrium/README.md#english). Each update solves pressure on the moved wall and recomputes the finite deformation from the reference solid. Inertia relief balances forces and moments in an accelerating frame at zero spin. No trajectory, trim, flutter or failure model is implied.

[Inspect six finite-strain load histories](examples/volume/cycle/) on a separate transport with tails and nacelles. Select an accepted load step and cut through the internal solid by element. Python supports `--series DIR` for a complete ParaView series, `--sections span.csv` for a TET4 model, and `--cut y=14.5 --vtk result` for reference-plane CSV and VTK output on both TET4 and regular HEX8 grids. A smaller work gap with more increments is a discretization check. It provides no evidence of real aircraft performance or structural limits.

[Mesh a Creative design directly](https://muratataturo.github.io/IAEA/?creative=box&show=volume&case=euler&body=design&lang=en). You can also open a closed STL in the 3D lab, specify the units and reference area, then switch to Euler 3D. Review the [grid and farfield studies](examples/volume/paired/#english) before interpreting loads or displacements.

[Run 3D Euler flow in your browser](https://muratataturo.github.io/IAEA/?creative=bwb&lang=en&show=volume&case=euler&body=fin) or [start with the lifting body](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=en&show=volume&case=euler&body=body). Choose **Solve flow**, then **Run two-way coupling**. The solver updates the full fluid mesh around a nonlinear TET4 solid, checking force, moment, cell volume and convergence. [View the 21 runs](https://muratataturo.github.io/IAEA/examples/?lang=en&study=euler) or [make your own mesh and replay the benchmarks in Python](examples/volume/euler/#local-replay). The numerical dissipation, inviscid assumptions and filled structure limit the interpretation of these results.

[Run your own two-way example](examples/volume/custom/) with a Creative Mode design JSON or closed STL. The `volume.coupling` CLI generates the grids, optionally runs your explicitly selected local SU2_CFD, solves the structure and checks the moving interface until convergence. The browser replays the converged wall loads and supports independent structural changes.

Open **3D lab** in Creative Mode. [Run the built-in viscous flow and pressure transfer](https://muratataturo.github.io/IAEA/?creative=bwb&lang=en&show=volume&case=bwb&plot=pressure), [load the SU2 example](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=en&show=volume&case=su2&plot=stress), or [compare catalog studies](https://muratataturo.github.io/IAEA/?creative=bwb&lang=en&show=volume-data). Inspect the actual mesh and vary the spacing, domain and time separately. Check convergence traces, reactions, pressure transfer errors and heat balance. Download the [worked studies](https://muratataturo.github.io/IAEA/examples/volume/volume-examples.zip) for recipes, results, CSV and VTK.

[Explore the NASA CRM](https://muratataturo.github.io/IAEA/?creative=bwb&lang=en&show=volume&case=crm85m&plot=mach) with four full-span Euler and nonlinear TET4 cases. Review [mesh sensitivity and independent tunnel comparisons](examples/volume/crm/README.md#english). Drag differs by about a factor of two on the twelve comparison points. The catalog ZIP contains two durations of the low-Re solver for each of 12,288 concepts and 600 separate box-wing variants. At five convective times all meet the numerical time-variation check. Many entries share coarse-grid shapes, imputed values or components.

[Compare two full-span airframes at sideslip](examples/volume/vertical/README.md#english). The additional model combines the ONERA vertical fin with the NASA DPW6 CRM. The mirrored load check quantifies the dependence of local stress peaks on the grid and projection. A separate [turbulent wing–body case](examples/volume/rans/README.md#english) transfers pressure and tangential shear from a DPW5 symmetry half-domain onto a full-span solid. The fitted aerodynamic surface is distinct from the structural surface. Inspect the residual history, y⁺ and the tunnel comparison before interpreting changes in drag.

The [full-span static coupling study](examples/volume/elastic/README.md#english) iterates steady SU2 Euler flow and a finite-strain solid on a displaced grid. At M 0.85 and 2.5° incidence the maximum displacement changes from 353.99 to 322.77 mm. The browser solves with a frozen flow and wall position. A separate [wingbox viewer](https://muratataturo.github.io/AircraftPlot/examples/?lang=en&study=wingbox) compares six precomputed [shell and beam solutions](examples/volume/wingbox/README.md#english) for the public V15 semi-span. Vary the load, thickness and stiffness with the optional Python module.

A [separate five-condition comparison](examples/volume/tunnel/README.md#english) uses NASA NTF 197 measured twist and a DPW8 model-scale equivalent beam for the wing–body–tail configuration. The site lets you change bending and torsional stiffness at fixed Euler pressure and check the difference at six span stations.

The Python commands above work in either checkout. Replace `iaea.creative` with `aircraftplot.creative` in AircraftPlot. For custom geometry choose a watertight STL, unit, mass and reference area. Axes are +x aft, +y starboard, +z up. Files stay on the device. Keep the original STL and optional TET4 mesh with the JSON recipe. The recipe includes pressure samples for imported load cases.

Fitted TET4 studies optionally add a [bonded elastic membrane](examples/volume/vertical/README.md#skin) on every boundary triangle. Set skin thickness to zero to restore the bare core. It has no independent bending or wrinkling model. For a central clamp, density sets the reported skin mass. [Inertia relief](examples/volume/relief/#english) also uses that mass in the free-body balance. Set `support=inertia` and specify a total mass with `inertiaKg` or keep the catalog mass. Give the payload mass and centre in the solid bounding box. Each equilibrium uses instantaneous translational and angular acceleration with zero spin. Deflections are relative to the moving frame.

The structural options include compressible neo-Hookean elasticity, small-strain linear elasticity and both small-strain and finite-strain J2 plasticity with isotropic hardening. [Inspect the 18 load cycles and independent material checks](examples/volume/material/). The homogeneous filled shape, fixed central support, frozen or omitted propulsors, steady thermal boundary and one-way loads are modeling assumptions. The D3Q19 flow is a low-Reynolds-number numerical experiment. The external SU2 examples use precomputed Euler pressures or a steady RANS wall solution. Drag is sensitive to the mesh, closure and numerical diffusion. Engine operation, as-built airframes and unsteady aeroelasticity are outside these models. These models are for education and conceptual comparisons only. Do not use them for manufacturing, flight, certification or safety decisions.

## 数値解法と形式の参考資料

- [DOLFINxの超弾性定式化](https://docs.fenicsproject.org/dolfinx/main/cpp/demos/demo_hyperelasticity.html) · [FEniCSxのJ2塑性と整合接線](https://bleyerj.github.io/comet-fenicsx/tours/nonlinear_problems/plasticity/plasticity.html) · [MOOSEの等方硬化モデル](https://mooseframework.inl.gov/moose/source/materials/IsotropicPlasticityStressUpdate.html)
- [waLBerlaの格子ボルツマン法の境界条件](https://walberla.net/doxygen/tutorial_lbm06.html) · [MFiXの球まわり流れの比較](https://mfix.netl.doe.gov/doc/mfix-exa/guide/latest/tutorials/fluid/steady-flow-around-sphere.html) · [力・モーメント係数の規格化](https://doc.openfoam.com/2212/tools/post-processing/function-objects/forces/forceCoeffs/) · [熱境界条件](https://doc.cfd.direct/openfoam/user-guide-v14/thermal-boundary-conditions)
- [GmshのSTL再格子化](https://gmsh.info/doc/texinfo/gmsh.html#t13) · [SU2の非粘性外部流れの例](https://su2code.github.io/tutorials/Inviscid_ONERAM6/) · [SU2格子形式](https://su2code.github.io/docs_v7/Mesh-File/) · [等値面抽出](https://scikit-image.org/docs/stable/api/skimage.measure.html#skimage.measure.marching_cubes)
- [STLバイナリ形式](https://www.loc.gov/preservation/digital/formats/fdd/fdd000505.shtml) · [STLテキスト形式](https://www.loc.gov/preservation/digital/formats/fdd/fdd000506.shtml) · [VTK Legacy形式](https://docs.vtk.org/en/latest/vtk_file_formats/vtk_legacy_file_format.html)
