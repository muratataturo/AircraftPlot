# Euler 3D · 全機の外部流と静的空力弾性

[まず揚力胴体で試す](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=euler&body=body&lang=ja) · [垂直尾翼付き全機](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=euler&body=fin&lang=ja) · [解法を比べる](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=euler)

[全機の搭載条件を変える](../equilibrium/)では、外板、慣性リリーフと荷重増分を組み合わせて15条件を再現できます。本文の4例は、中央固定、外板厚さゼロでの以前の比較です。

1. 機体・マッハ数・迎角・横滑り角・主流静圧と解法を選び、**流れを計算**を押します。ブラウザ内で各節点の密度・運動量・全エネルギーを更新します。格子だけを読み込んで開始できます。
2. 全機の圧力係数、マッハ数・圧力係数の切断面、残差と力の履歴を確認します。**全機FEMで変形を解く**は、流れを固定して荷重を構造に渡す操作です。
3. **双方向連成を実行**は、有限変形で変わった壁面に合わせて流体格子を動かし、流れと構造を再計算します。軽い例でも複数回解きます。途中で停止できます。収束後、**連成後の変形と応力を見る**で最終荷重を再読込できます。
4. `flow.vtk` は流体領域の場、`history.csv` は最後の流れ計算、`coupling.csv` は形状更新ごとの記録です。`loads.json` は基準形状の `loads.stl` と `loads.tet` に対応します。変形後の圧力には面積と向きを再構成する壁面移動量も含みます。

## どこまで計算したか

|流体格子|節点|流体四面体|壁面三角形|条件 M / α / β|初期荷重 → 連成後の最大変位|形状更新|
|---|---:|---:|---:|---|---:|---:|
|[揚力胴体](body-coupling.csv)|12,348|56,956|10,284|0.35 / 6° / 3°|3.3122 → 3.3058 mm|2|
|[BWB](bwb-coupling.csv)|22,368|123,906|5,496|0.35 / 5° / 0°|0.8580 → 0.8579 mm|2|
|[CRM WBNPT](crm-coupling.csv)|53,407|233,925|50,792|0.85 / 2.5° / 0°|155.80 → 142.18 mm|4|
|[CRM WBNPTV](fin-coupling.csv)|72,951|343,828|54,758|0.85 / 2.5° / 0°|175.68 → 160.19 mm|4|

上表は鏡映壁・一次精度、静圧101,325 Pa、圧縮性neo-Hookean中実体、E = 70 GPa、ν = 0.30 の例です。支持条件は `mountPct=42`、`clampPct=12`、荷重は空気圧だけです。全幅のWBNPTは主翼・胴体・ナセル・パイロン・水平尾翼を含み、WBNPTVは垂直尾翼を追加しています。[NASA CRMの形状](../crm/) と [ONERA垂直尾翼の接合・格子品質](../vertical/)を参照してください。基準形状を無応力と仮定します。飛行時の変形を含みうる研究形状であり、実機の内部構造・材料・推進系・艤装は再現していません。

- [21計算の結果](comparison.csv) は4格子・7条件・3解法の剛体形状での流れと、一方向の四面体FEMです。表の初期値との微小な差はSTLの単精度丸めを連成時に補正するためです。
- [同じ格子でSU2と照合](su2.csv) では、SU2 8.6.0による独立計算の壁面保存量から圧力を再計算しました。`dCL` などは内蔵解からSU2一次精度を引いた値です。`cpRms` は三角形の各頂点の差の二乗を面積の1/3で重み付けし、総面積で割って平方根を取ったものです。点ごとの最大差は `cpMax` に記録しています。
- 一次精度・速度投影の7条件では、|ΔCL| ≤ 1.68×10⁻⁵、|ΔCD| ≤ 1.12×10⁻⁵、面積加重Cp差のRMS ≤ 1.53×10⁻⁴でした。同一の離散化に近いコード同士の比較です。粗い格子の誤差を評価するには、格子を変えた計算や[風洞比較](../crm/wind-tunnel.csv)が別途必要です。

## 方法と限界

理想気体 γ = 1.4 の定常三次元Euler方程式を節点中心の中央値双対格子で有限体積離散化します。Roe流束、局所疑似時間、近似ブロックLU-SGS、正の圧力と密度を保つ減衰を組み合わせています。相対RMSと最大残差がともに10⁻⁶未満、無次元の質量・エネルギー・運動量の不釣り合いと直近24回のCL・CD・横力係数の変動がそれぞれ10⁻⁵未満のときに収束とします。上限は4,800反復です。未収束の場からは構造荷重を出力しません。

|解法|壁の扱いと注意点|
|---|---|
|`mirror`|法線速度を鏡映し、質量・エネルギーの壁面流束はゼロです。法線運動量流束から得た同じ壁圧をFEMに渡します。粗い格子では数値抗力が大きくなります。|
|`projected`|壁面速度を接平面に投影します。SU2一次精度との照合用です。`pressureGap` は静圧で積分した力と離散式の反力の係数ベクトル差の大きさです。運動量収支は数値反力、構造は静圧を使います。両者の差は無視できない場合があります。|
|`limited`|鏡映壁に勾配制限付きのMUSCL再構成を加えます。反復25から75で寄与を増やし、225で制限係数を固定します。勾配は引き続き更新します。|

連成時は基準の固体から毎回変形を求め、**現在の壁面**で積分した力・モーメントの計6係数の転送誤差を10⁻⁹以下に制限します。固定遠方境界と変位既知の壁から、初期体積に応じて重みを変えた四面体のラプラス方程式を前処理付き共役勾配法で解きます。要素の体積比は0.2〜5に制限します。壁の最大差 ≤ 0.05 mm、相対L₂ ≤ 10⁻⁴、CL・CD・CMy の前回差がすべて ≤ 10⁻⁵ で終了します。上限は形状更新10回です。丸め順序の違いによりブラウザとSciPyで変形格子のハッシュが異なる場合があります。

粘性、境界層、エンジン推力、トリム、動的応答、フラッタ、失速や破壊の予測は含みません。**抗力を燃費に換算したり、強度・飛行可否の判断に使ったりしないでください。** 粘性に関しては主翼・胴体の[別のRANS解析](../rans/)が利用できます。

## Local replay

Use Python 3.11+ from the repository root. Replace `iaea` with `aircraftplot` in module paths for AircraftPlot. The Euler and structural calculations use the same WebAssembly as the website. NumPy independently integrates the loads and SciPy computes the mesh motion. No solver service is involved.

```sh
python -m pip install -e '.[euler]'
d=examples/volume
python -m iaea.creative.volume.euler run "$d/euler/fin.eg3" flow-run \
  --mach .85 --angle 2.5 --method mirror --tetra "$d/vertical/loads.tet"
python -m iaea.creative.volume --read flow-run/loads.json --stl flow-run/loads.stl \
  --tetra flow-run/loads.tet --save study.json --vtk answer
python -m iaea.creative.volume.equilibrium "$d/euler/fin.eg3" "$d/vertical/loads.tet" \
  eq-fin --mach .85 --angle 2.5
python -m iaea.creative.volume.equilibrium "$d/euler/body.eg3" "$d/su2/loads.tet" \
  eq-body --mach .35 --angle 6 --sideslip 3
python -m iaea.creative.volume.equilibrium "$d/euler/bwb.eg3" "$d/custom/loads.tet" \
  eq-bwb --mach .35 --angle 5
python -m iaea.creative.volume.equilibrium "$d/euler/crm.eg3" "$d/crm/loads.tet" \
  eq-crm --mach .85 --angle 2.5
python -m scripts.benchmark_euler comparison.csv --output final
```

See the [free-airframe study](../equilibrium/README.md#english) for distributed payloads, skin stiffness, free acceleration and the `--set` options. Use `--young-gpa` or `--relaxation` to vary the modulus or outer update fraction. In `eq-*/final/`, `xyz.npy` is the exact deformed fluid mesh coordinate array. Its byte layout is float64 with one xyz triple per node. The unchanged topology comes from the matching EG3. The VTK visualization uses float32 points. Unsettled outer iterations retain a trace without reusable final loads.

### Custom grids

**ブラウザだけで試す場合**は全機3Dで設計かSTLを開いて **Euler 3D** へ進んでください。[自動格子の手順・精度・検証](../paired/) · [分割数を比較](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=paired)

For local meshing with no Python install, select the design or imported STL in Euler 3D. See [automatic paired grids](../paired/#english). For Gmsh, use the commands below.

[自作機の格子生成と外部SU2](../custom/)も利用できます。ブラウザ用に準備する場合、オプションのPythonメッシュ作成環境を用意し、以下のどちらかを実行します。`--browser` ではSU2の実行ファイルは使いません。

```sh
python -m pip install -e '.[su2]'
python -m iaea.creative.volume.coupling my-study --browser --read examples/volume/custom/design.json
# Or use your own closed STL, here with dimensions in metres and an example reference area.
python -m iaea.creative.volume.coupling other --browser --stl body.stl --unit m --area-m2 30
```

Select **Open a local EG3 grid** in Euler 3D, then choose `body.eg3`, `loads.stl` and `loads.tet` from the same `base/` directory together. EG3 alone is enough for a flow-only study. A matching STL and TET enable the two-way loop. Set the flow conditions separately. All local file inputs stay in the browser. Inspect the mesh warnings and element quality before calculating. The BWB example retains two Gmsh shape warnings on its structural mesh.

For an existing generated case, `python -m iaea.creative.volume.euler pack CASE output.eg3` reads `fluid.su2` and `wing.cfg`. The binary EG3 format is little-endian. A 96-byte `<8s4I5d32s` header holds the magic `AEROEUL1`, node/tetrahedron/wall-face/far-node counts, reference area, length, moment origin and SHA-256 of the oriented STL. Records follow as float64 xyz triples, uint32 tetrahedra, uint32 body faces and uint32 far-node IDs. Indices start at zero. Limits include 100,000 vertices, 600,000 fluid tetrahedra, 150,000 wall triangles and 16 MiB for the grid. The usable size also depends on working memory.

### Independent comparison

The release archive `euler-fields-1.4.0.zip` contains the full `final` matrix (including both `flow.vtk` and a fresh `solid.vtk` for each run), `eq-*` studies and the seven `verify` directories with SU2 output. After checking `shasum -a 256 -c SHA256SUMS.txt` inside the unpacked archive, compare the stored runs from the repository root with the following command.

```sh
python -m scripts.compare_euler collect unpacked/verify unpacked/final check.csv
```

For a fresh SU2 comparison, produce seven independent configurations from the four original grids. Use a trusted SU2 8.6.0 executable, in serial. The pressure reconstruction checks all three forces and three moments against the SU2 history.

```sh
python -m scripts.compare_euler prepare verify \
  --body unpacked/verify/body35 --bwb unpacked/verify/bwb35 \
  --crm unpacked/verify/crm85 --fin unpacked/verify/fin85
for c in body35 bwb35 crm35 crm85 fin85 fin85p fin85n
do
  (cd "verify/$c" && OMP_NUM_THREADS=1 SU2_CFD wing.cfg)
done
python -m scripts.compare_euler collect verify final su2.csv
```

The inviscid calculation excludes viscous drag, powered engines, flight trim and dynamic or failure analysis. The three wall treatments produce different loads. An independent solver comparison on one grid cannot establish flight accuracy. Use the examples for studying numerical methods.

Methods and independent references include [NASA on unstructured 3D Euler discretization](https://ntrs.nasa.gov/citations/19910015791), the [SU2 formulation](https://stuff.mit.edu/afs/athena/software/su2_v5.0/SU2_AIAA_ASM2013.pdf) and [SU2 convective schemes](https://su2code.github.io/docs_v7/Convective-Schemes/). This repository implements its own solver. SU2 is separate software.
