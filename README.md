# AircraftPlot

[**Creative Mode で3Dで自由設計**](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja) · [3Dビューアを開く](https://muratataturo.github.io/AircraftPlot/?lang=ja) · [English studio](https://muratataturo.github.io/AircraftPlot/?lang=en) · [Python release](https://github.com/muratataturo/AircraftPlot/releases/latest)

[**全機3D解析を開く**](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=bwb&plot=pressure) · [SU2の圧力で四面体FEMを解く](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=su2&plot=stress) · [12,288案の結果](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume-data) · [NASA CRM 4例](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=crm85m&plot=mach) · [9つの実験](examples/volume/) · [数値解法と検証](VOLUME.md)

[**Examples · Creative Modeで試してほしい5つの設計**](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja) · [設計ファイルと出典](examples/) · [English examples](https://muratataturo.github.io/AircraftPlot/examples/?lang=en)

[**工学解析を開く**](https://muratataturo.github.io/AircraftPlot/?creative=evlift&lang=ja&show=engineering&module=battery&preset=evlift) · [4案の構造比較](https://muratataturo.github.io/AircraftPlot/?creative=box&show=engineering&module=structure&compare=table6&lang=ja) · [5機の解析手順](examples/engineering/) · [計算方法・Python API](ENGINEERING.md) · [全12,288案の工学解析ZIP](https://github.com/muratataturo/AircraftPlot/releases/download/v1.2.0/aircraft-engineering-1.2.0.zip)

[機体データ一覧](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=data) · [文献検索](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=papers) · [使い方と計算式](CREATIVE.md) · [全件の設計・試算](https://github.com/muratataturo/IAEA/releases/download/v1.1.0/aircraft-atlas-1.1.0.zip) · [全件の3Dモデル](https://github.com/muratataturo/AircraftPlot/releases/download/v1.1.0/aircraft-models-1.1.0.zip)

[![翼胴一体機を3Dで編集して揚抗比を試算する画面](web/public/creative.jpg)](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja)

[翼胴一体機](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja)を回転しながら形状を確認し、[28種類の基本形状](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=layouts)や[太陽電池機](https://muratataturo.github.io/AircraftPlot/?creative=solar&lang=ja)を試せます。標準のビューアから「この寸法で自由設計」を押すと、対応する主要寸法を引き継ぎます。

公開諸元12,242件、研究例18件、基本形状28件を収録。資料の重複、派生型、試作・計画機を含みます。文献索引の1,304件はDOIと書誌情報で、数値を検討した研究例は別に用意しています。実機の完全な再現、製造、運航、安全判断には使えません。

[Creative Mode in English](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=en) supports parametric concept studies, comparison, and links between the two apps. See the [guide](CREATIVE.md#english-guide) and [data credits](aircraftplot/creative/data/SOURCES.md) for the scope of the models and the licenses of the individual tables.

## 全機3D解析

[![NASA CRM の全幅モデルと計算した変形](web/public/crm.jpg)](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=crm85m&plot=mach)

[NASAの研究形状で遷音速の流れを開く](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=crm85m&plot=mach)と、マッハ数・圧力の断面と3D変形を調べられます。SU2で事前計算した4つの圧力分布から、ブラウザが91,474個の四面体で有限変形を解きます。構成を変えた12条件の風洞比較で、Eulerの抗力係数は実験値より約83〜104%高くなりました。[格子感度・風洞比較・再現手順](examples/volume/crm/)を確認してください。

[4例の計算結果とVTK](https://muratataturo.github.io/AircraftPlot/examples/volume/crm-airframe.zip) · [SU2の流体格子と生データ](https://github.com/muratataturo/AircraftPlot/releases/download/v1.3.0/su2-fitted-1.3.0.zip) · [全設計の低Re CFDと3D FEMの集計](https://github.com/muratataturo/AircraftPlot/releases/download/v1.3.0/aircraft-3d-1.3.0.zip)

[翼胴一体機](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=bwb&lang=ja&plot=pressure)では、圧力・流線・速度断面を確認し、格子分割や迎角を変えて、圧力で生じる変位と応力を比較できます。ほかにも[ボックス翼の除荷](https://muratataturo.github.io/AircraftPlot/?creative=box&show=volume&case=plastic&lang=ja)、[発熱による機体の変形](https://muratataturo.github.io/AircraftPlot/?creative=evlift&show=volume&case=heat&lang=ja)、[STLの読み込み](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=stl&lang=ja)を試せます。

[![翼胴一体機の3次元流れ場、表面圧力と応力の計算画面](web/public/volume.jpg)](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=bwb&plot=pressure)

ブラウザとPythonは共通の計算コードを使います。機体を均質な中実体と仮定し、低レイノルズ数の格子ボルツマン法、有限変形の超弾性、微小ひずみのJ2塑性、定常熱伝導を扱います。SU2の例では外部で計算した非粘性流の圧力を読み込み、構造を解き直します。形状・支持・格子に敏感な教育用の計算です。

[3D FEM and CFD guide](VOLUME.md#english-guide) · [Download nine experiments with results, CSV and VTK](https://muratataturo.github.io/AircraftPlot/examples/volume/volume-examples.zip)

## 工学解析

Creative Mode の **解析** から、[熱解析と熱応力](https://muratataturo.github.io/AircraftPlot/?creative=solar&show=engineering&module=thermal&preset=solar&lang=ja)、[翼の構造解析](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=engineering&module=structure&preset=bwb&lang=ja)、[弾塑性と除荷](https://muratataturo.github.io/AircraftPlot/?creative=box&show=engineering&module=plasticity&preset=box&lang=ja)、[電池最適化と質量反復](https://muratataturo.github.io/AircraftPlot/?creative=evlift&show=engineering&module=battery&preset=evlift&lang=ja) を試せます。材料・熱・電池の初期値は仮定です。条件を固定して比較し、解析JSONと系列CSVを保存できます。

[![翼桁の変形と引張・圧縮の分布を3D表示する](web/public/engineering.jpg)](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=engineering&module=structure&preset=bwb&lang=ja)

[Engineering guide](ENGINEERING.md#english-guide) · [Download five worked studies and 600 wing variants](https://muratataturo.github.io/AircraftPlot/examples/engineering/engineering-examples.zip)

## 標準モード

機体の寸法や色を変えながら、3Dで形状を確認できます。ブラウザとPythonで同じCSVと機体モデルを使っています。

[![AircraftPlotで通常機の翼幅・後退角・上反角を調整する画面](web/public/preview.jpg)](https://muratataturo.github.io/AircraftPlot/)

## モデルを選ぶ

| モデル | 編集できる形状 | 元データ |
| --- | --- | --- |
| [A320 コンセプト](https://muratataturo.github.io/AircraftPlot/?lang=ja&model=a320) | 胴体長、翼幅、後退角、上反角、翼根弦長 | [a320.csv](AircraftData/a320.csv) |
| [分散ファン機の分解表示](https://muratataturo.github.io/AircraftPlot/?lang=ja&model=a320_dist&explode=1&dark=1) | 通常機と同じ5項目。分散ファンを個別表示 | [a320_dist.csv](AircraftData/a320_dist.csv) |
| [6ロータードローン](https://muratataturo.github.io/AircraftPlot/?lang=ja&model=drone&paint=orange) | 胴体長、アーム延長、ローター半径、取付高の差 | [drone.csv](AircraftData/drone.csv) |

- ドラッグで回転、ホイールまたはピンチで拡大縮小。Shift＋ドラッグ、右ドラッグ、または2本指で移動できます。
- キーボードはビューアにフォーカスして矢印キーで回転、＋と−で拡大縮小、Homeで初期位置に戻ります。
- ソリッド、ワイヤー、点群を切り替えられます。部品名を押すと表示・非表示が変わります。
- 共有リンクは機体、寸法、色、視点、部品の表示状態を再現します。書き出しは端末上で行います。

通常機と分散ファン機では [IAEA](https://muratataturo.github.io/IAEA/) に翼幅と台形近似の翼面積を渡して、定常水平飛行の必要推力を試算できます。翼面積は翼幅 ×（翼根弦長 ＋ 翼端弦長）÷ 2 です。推進系の形状や分散ファンの効果は計算に含まれません。

## Standard mode export

| Format | Browser | Python | Contents |
| --- | --- | --- | --- |
| GLB | ✓ | | Colored surface meshes grouped by component, Y up |
| OBJ | ✓ | ✓ | Triangles with named groups, Z up |
| CSV | ✓ | ✓ | Component, material, X, Y and Z vertex positions in metres |
| PNG | ✓ | ✓ | Browser viewport or transparent CPU-rendered Python image |
| SVG / PDF | | ✓ | Matplotlib figure |

The browser exports visible components in their current positions, including exploded offsets. Use the assembled view for nominal positions. CSV includes repeated vertices at seams. The native axes are X aft from the nose, Y across the span and Z up.

**These are illustrative concept surfaces.** The provided dimensions are examples and can differ from actual aircraft. Panels, windows, radii, winglets and nacelles are stylized. Open seams and intersections are possible. These meshes have no structural, aerodynamic or manufacturing validation.

Creative Mode also exports the current design as JSON, scenario comparisons as CSV and full models as GLB with `python -m aircraftplot.creative`. The [design guide](CREATIVE.md) covers shared inputs and reference data.

## Python 3.11+

```sh
python -m pip install "aircraftplot[volume] @ https://github.com/muratataturo/AircraftPlot/releases/download/v1.3.0/aircraftplot-1.3.0-py3-none-any.whl"
python -m aircraftplot.creative.volume bwb --mode coupled --grid 24 --vtk airframe
python -m aircraftplot.creative.engineering evlift --fixed-kg 2700 --save engineering.json --csv histories.csv
python -m aircraftplot.creative --find "Airbus A320"
python -m aircraftplot.creative bwb --glb wing.glb --save wing.json
python -m aircraftplot.creative --read wing.json --set span=80 --mesh resized.obj
python -m aircraftplot.creative new-sail --glb glider.glb
aircraftplot --cname a320
aircraftplot --cname a320_dist --span 38 --sweep 30 -o concept.obj
aircraftplot --cname drone --rotor 0.64 --component propeller -o rotors.csv
```

Core mesh generation requires NumPy. For snapshots, SVG, PDF and interactive Matplotlib, install the plot extra from a checkout with `python -m pip install '.[plot]'` or add `matplotlib>=3.8` and `pillow>=10` to the environment.

```sh
aircraftplot --cname a320 --view top -o plan.png
aircraftplot --cname drone --show
aircraftplot --cname AircraftData/a320.csv --component main_wing --component engine -o wing.obj
```

```python
from aircraftplot import build, load

jet = build("a320", length=36, span=34.1, sweep=25, dihedral=4, root=6.19)
print(jet.groups)
print(jet.points("engine").shape)
jet.select("main_wing", "engine").save("assembly.obj")

params = load("a320_dist").updated(dist_fan_settings="upper_mainwing")
build(params).save("distributed.csv")
```

Use a single-record CSV with the appropriate original header to try custom geometry. Angles are in degrees. The reader recognizes `lower_mainwing`, `upper_mainwing` and `upper_cabin`. Distributed configurations mirror `nfan` pods on each side except at the centreline. Drone `txs` and `angles` contain matching slash-separated lists. Every entry is mirrored.

## Development

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install '.[dev]'
python -m pytest
ruff check .
python -m build
cd web
npm ci --ignore-scripts
npm run build
npx playwright install chromium --only-shell
npm test
npm run dev
```

The Node.js 24 build runs [scripts/webdata.py](scripts/webdata.py) with Python. It packs each preset into indexed surfaces and per-coordinate vertex displacements. Angles become physical wingtip offsets before interpolation. Tests compare edited coordinates against fresh Python geometry. The viewer renders with Three.js and falls back to a software depth buffer if WebGL 2 is unavailable. The [workflow](.github/workflows/ci.yml) publishes `web/dist` only after the Python and browser suites pass on `master`.

The original `view.py`, `main_normal.py`, `main_dist_fan.py` and `main_drone.py` entry points in the checkout delegate to the new renderer. Component arrays now sample mesh vertices, so row counts and order differ. Earlier standalone plots are [archived examples](legacy/plots) with the [2020 tree](https://github.com/muratataturo/AircraftPlot/tree/79cf8e264797beddfd5d9cf9ddaf29526020b8d6) available for reference.

[Original code · MIT](LICENSE) · [Data terms](aircraftplot/creative/data/SOURCES.md) · [Report an issue](https://github.com/muratataturo/AircraftPlot/issues)
