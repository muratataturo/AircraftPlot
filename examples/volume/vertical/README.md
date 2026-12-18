# 垂直尾翼と横滑りによる全機荷重の変化

[横滑り +3° の変形](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=fin85p&plot=movement&lang=ja) · [−3° の応力](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=fin85n&plot=stress&lang=ja) · [0° のマッハ数断面](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=fin85&plot=mach&lang=ja) · [4例とVTK](https://muratataturo.github.io/IAEA/examples/volume/vertical-airframe.zip) · [尾翼なしの2例](../lateral/) · [English](#english)

NASA Common Research Model の主翼、胴体、ナセル、パイロン、水平尾翼（WBNPT）に、**ONERA が設計・公開した垂直尾翼**を追加した独自の合成形状を WBNPTV と呼びます。どちらも左右を含む全幅の領域で、貫通式ナセルに推力はありません。垂直尾翼のある機体の横滑り角を選んでから、画面の「研究機の構成」で尾翼の有無を切り替えると、同じ横滑り角で比較できます。

| ケース | M | β | 機体横力 CFy | ヨー CMz | 最大変位 mm | 最大応力 MPa | 応力 P99 MPa |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [fin35](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=fin35&plot=mach&lang=ja) | 0.35 | 0° | 0.00148 | 0.00021 | 39.15 | 9.34 | 2.40 |
| [fin85n](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=fin85n&plot=pressure&lang=ja) | 0.85 | −3° | −0.06150 | −0.00855 | 414.67 | 96.63 | 22.97 |
| [fin85](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=fin85&plot=movement&lang=ja) | 0.85 | 0° | 0.00023 | −0.00002 | 353.99 | 83.36 | 21.84 |
| [fin85p](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=fin85p&plot=stress&lang=ja) | 0.85 | +3° | 0.06189 | 0.00852 | 409.84 | 82.17 | 22.88 |

## 横風による力をどう読むか

- [8例の条件と数値](sideslip.csv)を左右で比較します。座標は後方が +x、右が +y、上が +z です。SU2 の β は一様流速度の y 成分が正のとき正です。CFy は機体軸成分で、風軸の CSF とは異なります。CMz は (33.67786, 0, 4.51993) m を通る +z 軸まわりで、全機基準面積 383.6895552 m²、代表長 64.36238 m を両構成に用います。
- M 0.85 で `[C(+3°) − C(−3°)] / (6π/180)` を計算した[有限差分](slopes.csv)です。垂直尾翼を加えると、CFy の傾きは 0.53305 から 1.17823 rad⁻¹ に、CMz の傾きは −0.09704 から 0.16295 rad⁻¹ に変わりました。±3°の平均と0°の差も残しています。各構成で格子は異なり、ゼロ横滑りでも横力は残ります。規格化や基準点を合わせずに他の微係数と比較したり、この差から実機の方向安定性を判定したりすることはできません。
- 構造解析では初期形状の面に圧力を積分し、節点荷重を一定に保って圧縮性Neo-Hookean材料の有限変形を解きます。内部を一様に充填し、E = 70 GPa、ν = 0.30、機体長の約42%位置で中央部を固定した比較モデルです。外板・桁・リブ・燃料・自重・推力・トリムは含みません。変形に伴う流れ場の更新はありません。

### 最大応力が左右で異なる理由を調べる

[反転試験](reflected.csv)では、+3° の流体荷重を y = 0 で反転し、合力とモーメントを保つ局所補正で**同じ構造格子**へ移しました。圧力分布をもう一度CFDで解く操作は行いません。最大変位は 409.84 → 410.01 mm、最大ミーゼス応力は 82.17 → 96.19 MPa、P99 は 22.877 → 22.868 MPa です。−3° からの反転でも同様の傾向が出ます。反転面と構造面との最大距離は 67 mm です。

P99 は、基準体積で重み付けした要素応力の累積分布が99%に達する値です。色の上限を P99 に変更しても、計算値とダウンロードデータは変わりません。局所ピークは格子の非対称性や荷重の補間に敏感で、P99 にも局所破損を見落とす限界があります。Gmsh は構造格子の2要素に形状警告を出しました。最小 SICN は 0.03174 です。局所強度や設計許容値を判断する目的には使えません。

## Skin

[外板2 mmを表示](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=fin85p&lang=ja&plot=membrane&fem=%7B%22pressurePa%22%3A500%2C%22youngGpa%22%3A0.7%2C%22skinThicknessMm%22%3A2%7D) · [外板なしの変位](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=fin85p&lang=ja&plot=movement&fem=%7B%22pressurePa%22%3A500%2C%22youngGpa%22%3A0.7%7D) · [外板厚さ7条件の表](skin.csv) · [0 mm・2 mmの入力とVTK](https://muratataturo.github.io/IAEA/examples/volume/skin-airframe.zip)

内部と外板に別の材料を割り当てた実験です。`fin85p` のCp分布に**動圧500 Pa**を掛けます。機体内部は0.7 GPa、外板は70 GPa、両方のポアソン比は0.30、外板の密度は2,700 kg/m³と仮定しました。ページ冒頭の表とは荷重と内部材料が違います。マッハ数や高度の変更に対応する新たなCFD計算は行っていません。

| 厚さ mm | 外板質量 t | 最大変位 mm | 内部の最大 MPa | 外板の最大 MPa | 外板 P99 MPa |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 0 | 399.89 | 0.802 | — | — |
| 1 | 6.23 | 297.10 | 0.539 | 68.91 | 19.63 |
| 2 | 12.46 | 237.95 | 0.467 | 54.86 | 15.75 |
| 4 | 24.91 | 171.33 | 0.407 | 38.55 | 11.29 |

外板は全表面 2,306.50 m² の54,758個の三角形に一様な厚さの膜を追加します。98,065個の四面体の境界節点に完全に密着し、面内変形を受け持ちます。膜は単独の曲げ剛性を持ちません。薄い表面の大きな剛性差と、その質量の大きさを観察する教材です。しわ、局所座屈、はく離、内部の桁・リブ、補強部、断面ごとの板厚変化は含みません。質量は外板だけの概算で、総機体質量や慣性荷重に加算しません。P99は外板では初期面積、内部では初期体積で重み付けします。

```sh
d=examples/volume/vertical
python -m iaea.creative.volume --read "$d/fin85p.json" --stl "$d/loads.stl" \
  --tetra "$d/loads.tet" --set pressurePa=500 --set youngGpa=0.7 \
  --set skinThicknessMm=2 --set skinYoungGpa=70 --set skinPoisson=0.30 \
  --set skinDensity=2700 --save bonded.json --csv bonded.csv --vtk bonded
python -m scripts.benchmark_skin skin.csv --verify
```

2 mmの検算では、厚さ伸びを [Wright のオメガ関数](https://docs.scipy.org/doc/scipy/reference/generated/scipy.special.wrightomega.html)で解いて3次元の変形勾配を組み立て直しました。応力場と内力をNumPyで再積分し、同じ格子上で、内部応力・外板応力・力のつり合いの相対L₂差はそれぞれ 8.3×10⁻¹²、1.85×10⁻¹¹、2.62×10⁻¹¹ でした。`--verify` にはNumPyとSciPyが必要です。[解法と制約](../../../VOLUME.md#membrane)も確認してください。

## 形状と計算条件

1. [NASA DPW6 STEP v09](https://www.nasa.gov/wp-content/uploads/2020/10/DPW6_v09_2016_01_28_STEP.zip) の WBNPT、水平尾翼角0°を[既存の手順](../crm/README.md)で生成しました。[NASA の垂直尾翼の案内](https://commonresearchmodel.larc.nasa.gov/geometry/vertical-tail-geometry/)と [O. Atinault & D. Hue, ONERA, 2014, `6](https://commonresearchmodel.larc.nasa.gov/wp-content/uploads/sites/7/2017/06/ONERA-LRM-CRM-VTP-Design-Report_compliant.pdf#page=12) に基づき、[LRM-CAD-Files.zip](https://commonresearchmodel.larc.nasa.gov/wp-content/uploads/sites/7/2014/11/LRM-CAD-Files.zip) 内の `VTP_Shape_LRM.igs` の尾翼面1〜10を使いました。付属の機体参照面は重ねていません。
2. Gmsh 4.15.2で位置と単位を合わせ、根元を胴体内部へ0.20 m延長して閉じ、Manifold 3.5.5で結合しました。[変換記録と原典SHA-256](geometry.json)があります。原典CADは同梱しません。本解析は独自の計算で、ONERA、NASA、AIAA、SU2の承認を受けた結果という意味はありません。
3. 全幅の非粘性・圧縮性Euler定常解をSU2 8.6.0で事前に計算しました。Roe + MUSCL、Green–Gauss 勾配、Barth–Jespersen 制限、迎角2.5°、静圧101,325 Pa、静温288.15 Kです。動圧は M 0.35 で8,688.62 Pa、M 0.85 で51,245.12 Paです。マッハ数を変えると構造荷重の尺度も変わります。fin85p は反復上限500で log₁₀ RMS 密度残差 −8.896 に達し、採用基準 −8 以下を満たしましたがSU2の停止目標 −9 には届いていません。各ケースの `*-history.csv` に全履歴があります。
4. WBNPTV の流体は72,951点、343,828四面体、機体表面54,758三角形です。構造は32,104節点、98,065四面体です。各構成内では同じ格子を使い、同じ節点で圧力を渡します。全8例の力とモーメントの無次元係数をSU2出力と照合した最大絶対差は 5×10⁻¹¹ 未満です。物理精度・格子独立性の保証はありません。

## 再現する

[6例とRANSのSU2出力](https://github.com/muratataturo/IAEA/releases/download/v1.4.0/su2-research-1.4.0.zip) · [既存のWBNPTの0°を含むSU2出力](https://github.com/muratataturo/IAEA/releases/download/v1.3.0/su2-fitted-1.3.0.zip)

リポジトリ直下から実行します。AircraftPlot では `iaea.creative` を `aircraftplot.creative` に置き換えます。保存した圧力から再計算する場合はSU2不要です。

```sh
python -m pip install ".[volume]"
d=examples/volume/vertical
python -m iaea.creative.volume --read "$d/fin85p.json" --stl "$d/loads.stl" \
  --tetra "$d/loads.tet" --vtk positive --save positive.json --csv positive.csv
```

CFDの再生成には原典ZIPと別途インストールした `SU2_CFD` が必要です。形状・格子生成はツールのバージョンに依存します。

```sh
python -m pip install ".[su2]"
python -m scripts.benchmark_fin prepare DPW6_v09_2016_01_28_STEP.zip LRM-CAD-Files.zip paired
for d in paired/fin* paired/ref*
do
  (cd "$d" && SU2_CFD wing.cfg) || exit 1
done
python -m scripts.benchmark_fin collect paired
python -m scripts.check_lateral examples/volume/vertical reflected.csv
python -m scripts.verify_volume --fitted paired/fin85
```

## English

[Open a sideslip case](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=fin85p&plot=movement&lang=en) and switch configurations. This independent assembly adds the ONERA fin to the DPW6 full-span wing, body, flow-through nacelles, pylons and horizontal tail. The eight cases use separate SU2 Euler fields and one-way pressure transfer to homogeneous, filled, finite-strain solids. See the linked NASA and ONERA originals and the reproduction commands above. The two configurations use different grids. No powered propulsion, boundary layer, flight trim, internal structure or two-way coupling is represented.

An optional [bonded skin](#skin) uses 54,758 plane-stress triangles on the 98,065 solid elements. The [seven thicknesses](skin.csv) use the same +3° pressure pattern scaled to 500 Pa, a 0.7 GPa core and a 70 GPa skin of density 2,700 kg/m³. The skin adds in-plane stiffness. It cannot predict skin bending, wrinkling, buckling or debonding. Skin mass is reported separately. Use the skin VTK for element stresses and the solid VTK for the core.

Read [the eight results](sideslip.csv), [centered differences](slopes.csv) and [reflected loads](reflected.csv) together. The body axes point aft, right and up. CMz uses the same 64.36238 m length and pole across configurations. The last +3° iteration reached −8.896 in log density residual at the 500-iteration cap. The structural mesher flagged two low-quality elements. Mirroring the +3° load on the same grid changes peak stress by 14 MPa while the volume-weighted 99th percentile shifts by less than 0.01 MPa. The P99 switch only clips the color scale. Local stress peaks and directional stability require further analysis. This comparison cannot support flight or design safety decisions.
