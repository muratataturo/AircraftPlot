# NASA Common Research Model で比べる圧力と全体変形

[マッハ数の断面を開く](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=crm85m&lang=ja&plot=mach) · [変形を開く](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=crm85m&lang=ja&plot=movement) · [4例の入力・計算結果 ZIP](https://muratataturo.github.io/IAEA/examples/volume/crm-airframe.zip) · [流体格子・SU2生出力 ZIP](https://github.com/muratataturo/IAEA/releases/download/v1.3.0/su2-fitted-1.3.0.zip) · [English](#english)

機体を横切る断面を動かして、主翼上面の加速やナセル内部の流れを見ます。同じ機体で迎角2.5°、横滑り0°、静圧101,325 Pa、静温288.15 Kに固定し、マッハ数と空間離散化だけを変えました。流体はSU2 8.6.0で事前計算した圧縮性Euler解です。ブラウザはその圧力を読み、3次元有限変形のつり合いを解き直します。流れ場・圧力・変位・応力の各表示を切り替えられます。

| 解析を開く | 流束 | 動圧 Pa | 反復 | CL | CD | 最大変位 mm | 最大ミーゼス応力 MPa |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [M 0.35](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=crm&lang=ja&plot=pressure) | Roe 一次 | 8,688.62 | 149 | 0.27858 | 0.12623 | 22.32 | 5.69 |
| [M 0.35](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=crm35m&lang=ja&plot=mach) | Roe + MUSCL | 8,688.62 | 168 | 0.32725 | 0.04575 | 38.07 | 9.01 |
| [M 0.85](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=crm85&lang=ja&plot=stress) | Roe 一次 | 51,245.12 | 130 | 0.29692 | 0.10924 | 153.66 | 38.97 |
| [M 0.85](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=crm85m&lang=ja&plot=mach) | Roe + MUSCL | 51,245.12 | 166 | 0.46237 | 0.05311 | 343.13 | 80.34 |

- マッハ数を変えると動圧も変わります。M 0.85の画面で「同じ動圧」を選ぶと、M 0.85の圧力係数にM 0.35の動圧を掛けて構造だけを解き直します。最大変位は一次で26.06 mm、MUSCLで58.20 mmです。
- 流体は53,407点、233,925四面体です。表面の50,792三角形で圧力を積分し、SU2の3方向の力とモーメントを照合します。全4例で無次元係数の最大絶対差は5×10⁻¹¹未満です。粘性・遷移・境界層・壁面せん断・推力のモデルはありません。MUSCLはGreen–Gauss勾配とBarth–Jespersen制限を使い、100反復後に制限係数を固定します。
- 構造は同じ表面を持つ29,862節点、91,474個のTET4です。圧縮性Neo-Hookean材料を一様に充填した仮想構造で、E = 70 GPa、ν = 0.30、前後42%付近の中央部を固定しています。各面の圧力から節点荷重を作り、変形前の配置で合力とモーメントを検査します。実機の外板・桁・接合・中空部・自重・トリムはモデル化していません。変形で流れ場を更新する機能はありません。
- [14条件の感度](sensitivity.csv)を確認してください。M 0.85のMUSCLで外形と構造メッシュを固定し、流体格子のみ233,925 → 353,372 → 571,965セルに細分すると、CDは0.05311 → 0.04580 → 0.04039、最大変位は343.13 → 361.03 → 374.80 mmです。格子独立性は確認できません。粗い外形でGmshの要素品質警告が出た例も記録しています。[離散化の試行](schemes.csv)にある6件の未収束結果は荷重に使っていません。
- FEMの実装を別のNumPy・SciPy計算でも照合しました。4例で線形変位の相対L₂差は6.3×10⁻¹⁰未満、有限変形応力の相対差は2.8×10⁻¹¹未満です。同じ格子と材料則での数値検算です。材料や航空機の実験による強度検証は別途必要です。

## 形状の由来

[NASA High Speed CRM Geometry](https://www.nasa.gov/common_research_model/high-speed-crm/geometry/) の [DPW6 STEP v09](https://www.nasa.gov/wp-content/uploads/2020/10/DPW6_v09_2016_01_28_STEP.zip) 内の `STEP/DPW6_CRM_wbnpt_ih+0_v09_2016-01-28_cf.stp` を使用しました。形状は静的な基準形状で、左右の主翼、胴体、ナセル、パイロンと取付角0°の水平尾翼を含みます（WBNPT）。垂直尾翼はありません。ナセルは動力のない貫通流路です。

原典のCADは付属しません。[変換コード](https://github.com/muratataturo/IAEA/blob/v1.3.0/iaea/creative/volume/crm.py)の処理を下に示します。AircraftPlotでは `aircraftplot/creative/volume/crm.py` です。NASA、AIAA、SU2による本ソフトウェアや計算結果の承認を意味しません。

1. ZIPのSHA-256は `3a5b1c6fa5482aa1eefeea8d8ee593fac61caaf2065ea64522a68add18c43d56` です。変換器は対象のSTEPファイルのSHA-256を検査します。`geometry.json` に元形状の情報を記録しています。
2. Gmsh 4.15.2でメートル単位に変換して三角形分割し、対称面で左右をつなぎます。接合面の近似のため、パイロン端を上方に0.10 m、水平尾翼の根元を内側に0.16 m延長して各部を閉じ、Manifold 3.5.5で結合します。流路の数、面の向き、閉鎖性、体積を検査します。生成した外形とFEMに渡す面は格納順が異なるためSHA-256も異なります。
3. [DPW6](https://www.aiaa-dpw.org/Workshop6/DPW6-geom.html)と[基準量に関する資料](https://ntrs.nasa.gov/api/citations/20230004149/downloads/paper_v16.pdf#page=8)に基づき、全幅の基準面積を594,720 in²（383.6895552 m²）、積分基準点を (33.67786, 0, 4.51993) m としました。Eulerのモーメントは最長寸法64.36238 mで規格化しています。平均空力翼弦を使う試験値との直接比較はできません。

## 風洞試験との比較

[風洞値と解析値](wind-tunnel.csv)の12行は、風洞に合わせて構成を変えた別の解析です。**上のWBNPT 4例に対する実測値ではありません。** 各構成の外形を別に組み立てて格子を作り、同じ構成ではその格子を再利用しました。計算はすべて非粘性のRoe + MUSCLです。補正済みの風洞値はレイノルズ数約500万で、測定時の変形や支持方法、粘性、形状差、格子誤差などが残ります。

| 構成 | 試験・迎角 | 測定 CL | 計算 CL | 測定 CD | 計算 CD |
| --- | --- | ---: | ---: | ---: | ---: |
| 主翼・胴体・ナセル・パイロン WBNP | NTF 197 · 2.5° | 0.43637 | 0.48120 | 0.02434 | 0.04896 |
| 主翼・胴体・水平尾翼 WBT | NTF 197 · 2.5° | 0.42193 | 0.46427 | 0.02258 | 0.04602 |
| 主翼・胴体 WB | DPW4 · 2.791° | 0.50000 | 0.52294 | 0.02489 | 0.04544 |
| 主翼・胴体・水平尾翼 WBT | DPW4 · 3.028° | 0.50000 | 0.53570 | 0.02672 | 0.05274 |

上表はマッハ数0.85です。全12条件で揚力係数は風洞値より3.7〜14.2%高く、抗力係数は82.6〜103.8%高くなりました。**この抗力で巡航性能や燃費を決めることはできません。** 数値残差の小ささと実験値への一致は別の指標です。

- [NASA NTF Test 197](https://commonresearchmodel.larc.nasa.gov/experimental-data/ntf-experimental-results/test-197-run-data/)の[試験記録](https://commonresearchmodel.larc.nasa.gov/wp-content/uploads/sites/7/2020/07/T197-Run-Log-final.pdf)で構成2（WBPN）と構成3（水平尾翼0°）を確認し、14本の測定ファイルを使用しました。各試行内で補正済み迎角 `AWALL` を挟む2点の `CLWALL` と `CDWALL` を線形補間してから、繰り返しの平均を求めました。外挿は行いません。[補間の内訳](interpolation.csv)に点番号、重み、測定値、原典URL、SHA-256があります。
- 迎角2.5°でM 0.70、0.85、0.87、加えてM 0.85で3.0°、3.5°を比較しました。M 0.87は各構成1試行、ほかは各3試行です。[AIAA DPW4](https://www.aiaa-dpw.org/Workshop4/wind_tunnel_data_4.html)の2条件は公表のCL = 0.5に対応する迎角で計算しました。計算結果に合わせて迎角を調節していません。

## Python で再現する

ソースのルートから実行します。AircraftPlotでは `iaea.creative` を `aircraftplot.creative` に読み替えます。保存済みの荷重さえあればSU2のインストールは不要です。

```sh
python -m pip install ".[volume]"
case_dir=examples/volume/crm
python -m iaea.creative.volume --read "$case_dir/crm85m.json" \
  --stl "$case_dir/loads.stl" --tetra "$case_dir/loads.tet" \
  --save result.json --vtk result --csv trace.csv --span span.csv
```

4例の識別子は `crm`、`crm35m`、`crm85`、`crm85m` です。末尾の `m` はMUSCLです。M 0.85の例に `--set pressurePa=8688.61875` を付けると動圧をそろえられます。ブラウザに戻すには `loads.stl`、`loads.tet`、対象のJSONを一緒に開きます。流体の体積場は別ファイルです。リポジトリの `flow*.vtk.gz` は展開してParaViewで開けます。公開ZIPのVTKは展開済みです。

### 外部CFDを計算し直す

[SU2_CFD 8.6.0](https://github.com/su2code/SU2/releases/tag/v8.6.0) をPATHに入れて実行します。下はM 0.85のMUSCLの例です。一次では `--muscl` を外します。密な流体格子は `--size .014` または `--size .011` です。環境やGmshのバージョンでメッシュが変わる場合は、上記のSU2生出力ZIPから `fluid.su2` と `wing.cfg` を新しいディレクトリに複製して使います。

```sh
python -m pip install ".[su2]" gmsh==4.15.2 manifold3d==3.5.5
python -m iaea.creative.volume.crm DPW6_v09_2016_01_28_STEP.zip ref.stl \
  --mesh fine --configuration wbnpt --report geometry.json
python -m iaea.creative.volume.su2 prepare run --stl ref.stl \
  --area-m2 383.6895552 --origin 33.67786 0 4.51993 --mach .85 \
  --angle 2.5 --sideslip 0 --size .018 --keep-surface --muscl
(cd run && SU2_CFD wing.cfg)
python -m iaea.creative.volume.su2 collect run
python -m iaea.creative.volume.su2 fit run --size .014 --netgen
python -m iaea.creative.volume --read run/loads.json --stl run/loads.stl \
  --tetra run/loads.tet --save fitted.json --vtk fitted
python -m scripts.verify_volume --fitted run
```

風洞比較も同じSTEPから再生成できます。下の例は原典のCSVを取得し、独立した12件のCFD計算を実行します。処理時間とディスク容量に余裕を持たせてください。

```sh
set -e
mkdir -p raw
python -m scripts.benchmark_crm sources > sources.txt
while IFS= read -r url; do curl -fLsS "$url" -o "raw/${url##*/}"; done < sources.txt
python -m scripts.benchmark_crm prepare DPW6_v09_2016_01_28_STEP.zip runs
for folder in runs/*/; do (cd "$folder" && SU2_CFD wing.cfg); done
python -m scripts.benchmark_crm compare runs raw comparison
```

## English

[Inspect the M 0.85 Mach cut](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=crm85m&lang=en&plot=mach) and switch the Mach number, the flux reconstruction or the pressure scale. The four static WBNPT cases use one derived full-span NASA DPW6 mesh with unpowered through-flow nacelles, pylons and a horizontal tail. No vertical fin is included. The browser recomputes a finite-strain solid response to precomputed Euler pressure. The airframe is a filled homogeneous body with a fixed central support. One-way loads omit wall shear and deformation feedback.

See the tables above and the CSV files for mesh sensitivity, rejected iterations and independent tunnel comparisons on WB, WBT and WBNP. Euler drag exceeds the reference data by 83–104% over these 12 points. No validation against WBNPT measurements is implied. These experiments are for education and conceptual comparisons only. Do not use them for flight, certification, manufacturing or safety decisions. The NASA sources are linked above. The original CAD and solver binaries are not included.
