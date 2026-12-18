# 全機3D解析 · Creative Mode

[翼胴一体機の圧力と変形](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=bwb&plot=pressure) · [SU2と四面体FEM](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=su2&plot=stress) · [9つの実験](examples/volume/) · [NASA CRM 4例](examples/volume/crm/) · [計算結果ZIP](https://muratataturo.github.io/IAEA/examples/volume/volume-examples.zip) · [English guide](#english-guide)

Creative Mode で機体を選び、**全機3D** を開きます。実験の目的は、入力を変えて形状・荷重・格子がどのように結果に影響するかを自分で確認することです。公開諸元には重複・推定・仮定があり、生成する形状は概念外形です。実機の強度、飛行性能、製造、運航、認証、安全の判断には使えません。

| 目的 | 入力例 | 確認する結果 |
| --- | --- | --- |
| [荷重を受けた全体の変形](https://muratataturo.github.io/IAEA/?creative=box&lang=ja&show=volume&case=box) | 支持位置・幅、荷重倍数、左右差、材料 | 変位、ミーゼス応力、反力、最小J、残差 |
| [降伏と除荷](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume&case=plastic) | J2、降伏応力、硬化係数、負荷段数 | 相当塑性ひずみ、残留変位、散逸 |
| [外部流れ](https://muratataturo.github.io/IAEA/?creative=solar&lang=ja&show=volume&case=solar) | 迎角、横滑り、Re、格子幅、領域、時間 | 流線、速度・圧力断面、圧力係数、力・モーメント |
| [流体から構造へ](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=bwb&plot=pressure) | 内蔵CFDまたは外部圧力、換算動圧、構造条件 | 表面圧力、荷重の合力とモーメント、変位と応力 |
| [温度による変形](https://muratataturo.github.io/AircraftPlot/?creative=evlift&lang=ja&show=volume&case=heat) | 発熱部、総発熱、熱伝導率、熱伝達率、線膨張係数 | 温度、熱収支、熱膨張、拘束応力 |

## ブラウザで試す

1. 実験を開き、**要素** を押して実際の格子を確認します。機体表面に補間した色と、各要素の解を切り替えられます。変位倍率は表示専用です。断面の表示位置、視点とズームを調整し、点を指して値を読み取ります。
2. 条件を1つ変更し、**計算を実行** を押します。計算中に停止できます。格子比較、流れの時間延長、材料則の変更で、直近の結果を同じ画面で比べられます。ブラウザ内の計算は専用のWeb Workerで実行します。
3. 反復履歴、格子幅、領域の閉塞率、密度変動、機体の連結性と荷重の収支を確認します。時間変化が小さくなっても空間誤差は残ります。分割数、計算領域、時間を別々に増やし、同一形状・同一の基準量で比較してください。
4. JSONは入力条件と集計値、CSVは反復履歴・翼幅方向の分布・比較表、VTKは格子と物理量、PNGは表示画像です。JSONの再読込では入力から再計算します。大きい場の配列はVTKに保存します。変位を使ってParaViewの Warp By Vector などで変形を表示できます。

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

- 外形の各面と立方体の交差を調べ、外側から到達できない部分を埋めて中実とみなします。薄い翼やローターは1セル以上の厚さになります。隙間が埋まる場合もあります。解析用の内部構造や部品間接触はありません。プロペラは省略または停止状態です。
- 固定部は指定した前後位置と幅に入る胴体中央付近の節点群です。3方向の変位を拘束します。上面の分布荷重は合計 `質量 × 9.80665 × 荷重倍数` Nになるよう正規化します。翼のみの指定や左右差を試せます。釣り合いは固定部の反力で取ります。飛行中の慣性緩和やトリムは解きません。
- 通常は8節点六面体（HEX8、2×2×2点積分）、外部圧力では境界が一致した4節点四面体（TET4、要素内一定ひずみ）も使えます。剛性方程式は疎行列を並べ替えてLDLᵀ分解で解きます。
- 有限変形では圧縮性Neo-Hookean材料を用います。変形勾配をF、J = det F、I₁ = tr(FᵀF)、Lamé定数をμとλとして、単位基準体積あたりのエネルギーは `W = μ(I₁ − 3)/2 − μ ln J + λ(ln J)²/2` です。整合接線を使ったNewton法に荷重増分と直線探索を組み合わせ、非正のJや未収束を検出します。
- 線形弾性とJ2弾塑性は微小ひずみの別モデルです。J2では等方線形硬化、放射状リターンマッピングと積分点履歴を用い、除荷後の残留変形を求めます。有限ひずみ塑性や破壊は対象外です。大きな変位勾配が出た場合は仮定を見直します。
- 定常熱伝導はセル中心有限体積法です。指定部位に総発熱を等分し、すべての露出面を一様な周囲温度へ放熱させます。セル幅Δ、熱伝導率k、熱伝達率hで面の熱コンダクタンスは `Δ²/(1/h + Δ/(2k))` W/K です。対角前処理付き共役勾配法で温度を求め、周囲温度を無応力状態として等方熱膨張を適用します。有限変形では弾性変形勾配を `F/(1 + αΔT)` とします。過渡的な電池温度や電池構成の最適化には[工学解析](ENGINEERING.md)を使います。

## 内蔵CFD

D3Q19格子ボルツマン法で低速の粘性流れを時間発展させます。BGK単一緩和時間モデル、壁面は半格子バウンスバック、流入面と側面4面は一様流の平衡分布、流出面は内部からの外挿です。階段状の壁面と近い外部境界が抗力に強く影響します。

- Lは外形の最長辺、Nは分割数、Uは格子単位で0.075です。`ν = UN/Re`、`τ = 0.5 + 3ν` です。初期設定はRe = 100、流れの継続時間は2.5 L/U、格子外側の余白は0.375 L、下流はその2倍です。最終1/8のステップで係数と表面圧力を平均します。
- 空力の合力・モーメントは壁面の18方向の運動量交換から計算します。係数の基準は力がqS、モーメントがqSLです。Sは主翼面積または指定した基準面積、翼がない場合などは前面投影面積です。翼幅方向の分布は各帯が全機の係数に寄与する量です。
- 構造には表面6方向の平均圧力係数を渡します。換算動圧qを掛け、面ごとの法線力を4隅へ等分します。摩擦の転送、変形後の流れの再計算、双方向の空力弾性は含みません。換算動圧は構造荷重のスケールで、模型Reと実機の飛行条件を結びつけるものではありません。
- `settled` は少なくとも1 L/Uを計算し、末尾4記録の間で流速変化の指標が10⁻⁴以下、各力係数の差が `10⁻³ max(1, |係数|)` 以下となった場合です。`snapshot` は変化が残る時点の記録です。どちらも実機の巡航係数を示すものではありません。

[12,288案](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume-data) と [600案の箱翼](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume-data&batch=table6) では、N = 24、迎角5°、横滑り0°、Re = 100、換算動圧500 Paで圧力による変形と別の2g上面荷重を計算します。粗い格子で同じ占有セル群になる案をまとめて確認できます。標準の材料はE = 70 GPa、ν = 0.3です。実機個別の材料や内部構造は推測できません。

### 12,288案と箱翼600案の一括計算

[集計表と再現用のコードを取得](https://github.com/muratataturo/IAEA/releases/download/v1.3.0/aircraft-3d-1.3.0.zip) · [カタログの出典と利用条件](https://github.com/muratataturo/IAEA/blob/v1.3.0/iaea/creative/data/SOURCES.md)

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

Open **3D lab** in Creative Mode. [Run the built-in viscous flow and pressure transfer](https://muratataturo.github.io/IAEA/?creative=bwb&lang=en&show=volume&case=bwb&plot=pressure), [load the SU2 example](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=en&show=volume&case=su2&plot=stress), or [compare catalog studies](https://muratataturo.github.io/IAEA/?creative=bwb&lang=en&show=volume-data). Inspect the actual mesh and vary the spacing, domain and time separately. Check convergence traces, reactions, pressure transfer errors and heat balance. Download the [worked studies](https://muratataturo.github.io/IAEA/examples/volume/volume-examples.zip) for recipes, results, CSV and VTK.

[Explore the NASA CRM](https://muratataturo.github.io/IAEA/?creative=bwb&lang=en&show=volume&case=crm85m&plot=mach) with four full-span Euler and nonlinear TET4 cases. Review [mesh sensitivity and independent tunnel comparisons](examples/volume/crm/README.md#english). Drag differs by about a factor of two on the twelve comparison points. The catalog ZIP contains two durations of the low-Re solver for each of 12,288 concepts and 600 separate box-wing variants. At five convective times all meet the numerical time-variation check. Many entries share coarse-grid shapes, imputed values or components.

The Python commands above work in either checkout. Replace `iaea.creative` with `aircraftplot.creative` in AircraftPlot. For custom geometry choose a watertight STL, unit, mass and reference area. Axes are +x aft, +y starboard, +z up. Files stay on the device. Keep the original STL and optional TET4 mesh with the JSON recipe. The recipe includes pressure samples for imported load cases.

The structural options are finite-strain compressible neo-Hookean elasticity, small-strain linear elasticity and small-strain J2 plasticity with isotropic hardening. The homogeneous filled shape, fixed central support, frozen or omitted propulsors, steady thermal boundary and one-way loads are modeling assumptions. The D3Q19 flow is a low-Reynolds-number numerical experiment. The separate SU2 case uses precomputed inviscid Euler pressures. Its drag is highly sensitive to mesh and numerical diffusion. Neither example resolves operating aircraft internals, turbulence, thrust or two-way aeroelasticity. These models are for education and conceptual comparisons only. Do not use them for manufacturing, flight, certification or safety decisions.

## 数値解法と形式の参考資料

- [DOLFINxの超弾性定式化](https://docs.fenicsproject.org/dolfinx/main/cpp/demos/demo_hyperelasticity.html) · [FEniCSxのJ2塑性と整合接線](https://bleyerj.github.io/comet-fenicsx/tours/nonlinear_problems/plasticity/plasticity.html) · [MOOSEの等方硬化モデル](https://mooseframework.inl.gov/moose/source/materials/IsotropicPlasticityStressUpdate.html)
- [waLBerlaの格子ボルツマン法の境界条件](https://walberla.net/doxygen/tutorial_lbm06.html) · [MFiXの球まわり流れの比較](https://mfix.netl.doe.gov/doc/mfix-exa/guide/latest/tutorials/fluid/steady-flow-around-sphere.html) · [力・モーメント係数の規格化](https://doc.openfoam.com/2212/tools/post-processing/function-objects/forces/forceCoeffs/) · [熱境界条件](https://doc.cfd.direct/openfoam/user-guide-v14/thermal-boundary-conditions)
- [GmshのSTL再格子化](https://gmsh.info/doc/texinfo/gmsh.html#t13) · [SU2の非粘性外部流れの例](https://su2code.github.io/tutorials/Inviscid_ONERAM6/) · [SU2格子形式](https://su2code.github.io/docs_v7/Mesh-File/) · [等値面抽出](https://scikit-image.org/docs/stable/api/skimage.measure.html#skimage.measure.marching_cubes)
- [STLバイナリ形式](https://www.loc.gov/preservation/digital/formats/fdd/fdd000505.shtml) · [STLテキスト形式](https://www.loc.gov/preservation/digital/formats/fdd/fdd000506.shtml) · [VTK Legacy形式](https://docs.vtk.org/en/latest/vtk_file_formats/vtk_legacy_file_format.html)
