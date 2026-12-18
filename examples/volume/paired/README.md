# 設計から全機の流体・構造格子を作る

[6機体の分割数を比較](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=paired) · [箱翼機を計算](https://muratataturo.github.io/IAEA/?creative=box&lang=ja&show=volume&case=euler&body=design&grid=32) · [全翼機を計算](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=euler&body=design&grid=32&lang=ja) · [English and replay](#english)

## 試し方

1. [Examples](https://muratataturo.github.io/IAEA/examples/?lang=ja#box) で翼幅などを変え、**この設計で全機CFD** を選びます。通常の編集画面では **全機3D → Euler 3D → この設計** を選びます。まず24〜32分割で機体表面と格子を点検します。
2. **流れを計算** で圧力分布、マッハ数、力、モーメント、残差を確認します。収束後、**双方向連成を実行** で圧力を構造へ、変位を流体へ渡して再計算します。**連成後の変形と応力を見る** で最終荷重と変位を再現できます。途中で停止した場合は収束済みの連成結果として扱いません。
3. **格子を点検・保存** から初期格子を保存できます。再利用には `body.eg3`、`loads.stl`、`loads.tet` の3点をまとめて選びます。`mesh.json` には解像度、領域、要素数、体積、形状指標、照合用SHA-256を記録します。再計算に伴い格子や結果が変わる場合があるため、設計入力も保存してください。
4. STLを使う場合は、全機3Dで閉じたファイルを開き、単位と**正の基準面積（m²）**を設定してから Euler 3D へ移動します。+x は後方、+y は右舷、+z は上方です。元の表面と面積を使って新しい格子を生成します。元の圧力や四面体は使いません。ローカルファイルは共有URLに入りません。

飛行条件と材料をまとめて指定するには **CFD → FEM → 自分の機体で静的な双方向連成 → Euler 3D · 自動格子** を使います。**Euler 3D · Gmsh** は別の格子生成経路です。[GmshとSU2の実験](../custom/)では、同じ全翼機でも形状の近似、圧力の計算方法、剛性の設定が異なります。

## 同じ飛行条件での比較

マッハ数0.35、迎角5°、横滑り0°、静圧101,325 Pa、動圧8,688.62 Pa。定常・非粘性・推力なしの圧縮性Euler方程式を一次精度のRoe流束と鏡映壁で解きます。構造は均質な中実の圧縮性Neo-Hookean体、E = 70 GPa、ν = 0.30。支持位置42%、固定幅12%、変位緩和係数1。[連成手順と停止条件](../euler/)は4つの配布格子と同じです。表の数字は連成後の最大変位（mm）です。

| 概念形状 | 32 | 48 | 64 |
|---|---:|---:|---:|
| [DOXWING · 70](https://muratataturo.github.io/IAEA/?creative=box&show=volume&case=euler&body=design&grid=32&lang=ja) | 1.669 | 2.730 | 5.132 |
| [BWB · APISAT](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=euler&body=design&grid=32&lang=ja) | 1.454 | 2.552 | 4.761 |
| [UAM · Lift + Cruise](https://muratataturo.github.io/IAEA/?creative=evlift&show=volume&case=euler&body=design&grid=32&lang=ja) | 2.282 | 3.550 | 6.651 |
| [Aurora · Solar](https://muratataturo.github.io/IAEA/?creative=solar&show=volume&case=euler&body=design&grid=32&lang=ja) | 1.235 | 3.111 | 4.968 |
| [FREYA · H₂](https://muratataturo.github.io/IAEA/?creative=freya&show=volume&case=euler&body=design&grid=32&lang=ja) | 3.012 | 3.166 | 4.156 |
| [A320の公開諸元からの仮想設計](https://muratataturo.github.io/IAEA/?creative=oa-a320&show=volume&case=euler&body=design&grid=32&lang=ja) | 1.623 | 1.539 | 4.923 |

- [18条件の数値表](comparison.csv)で、全例が初期解を含め流体と構造を3回ずつ解きました。最終の最大界面ずれは3.01×10⁻⁵ mm以下、変位差の相対L2は5.76×10⁻⁶以下、6成分の荷重係数の転送誤差は6.22×10⁻¹⁵以下です。
- **反復が収束しても格子誤差は残ります。** 機体表面も再生成するため、薄い翼、隙間、部品の接続、固定領域、曲げ剛性が変わります。192分割の占有体積に対する差は −5.41〜+33.51%。この基準体積にも誤差があります。TET4の曲げ剛性、鋭い角と拘束近傍の局所応力、数値粘性による抗力も格子に依存します。各値は計算例です。実機の飛行性能、燃費、強度、安全性や認証の判断には使えません。
- **同じ格子・異なるコードでの比較**は別の剛体計算です。速度を壁面へ投影する一次精度Roeと[SU2 8.6.0](https://github.com/su2code/SU2/tree/7048fd35f56d4bf52e586429d6746a36a10255f8)を同じ18格子で実行しました。SU2は密度残差の常用対数が−9以下。最大の |ΔCL| は3.01×10⁻⁵、|ΔCD| は1.80×10⁻⁵、面積で重み付けした面頂点のCp差のRMSは1.51×10⁻⁴以下です。独立な風洞試験との一致を意味しません。
- **壁面条件の影響**も大きく、32分割の箱翼機の初期CDは鏡映壁で1.31652、速度投影壁で0.23743、SU2で0.23745です。速度投影壁では圧力から得る力と離散運動量の反力が異なり、18条件の差のノルムは0.243〜2.077です。鏡映壁を連成の標準にして、構造に渡す力と離散反力を一致させています。
- **遠方境界**の倍率は格子を囲む2のべき乗の幅に掛けます。横方向は中央面の追加に合わせて全幅が1ピッチ短くなります。倍率8の公称半幅は最長辺に対して32・64分割で8倍、48分割で約10.67倍です。[別の領域幅の試験](domain.csv)では機体表面・構造格子・分割数を固定しました。32分割のまま倍率を4から16に変えたときの最大変位の変化量は、箱翼機で0.000082 mm、BWBで0.001580 mmでした。この2例では格子分割を変えたときの変化よりも小さくなりました。

## 格子の作り方

1. 形状の最長辺を24、32、48、64、96のいずれかで分割します。設計データでは回転翼を外します。STLではファイル内の全形状を対象にします。切断された部品が残る場合は接合や単位を点検します。粗い格子で細い隙間が閉じる可能性があります。
2. 占有セル周囲を細分した八分木を作り、最小の立方体ごとに交互の対角線で5四面体に分けます。粗密遷移部の面分割を共有します。占有フラグと近傍平均を混ぜた符号付きの値から辺上の交点を作り、切断した多面体を共通の頂点順で分割します。構造側の外向き三角形を流体と構造で同じ順に保持します。
3. 192分割の占有格子から得る各セル内部の重心と幅を参照し、壁と隣接要素を最大7回平滑化します。品質は `√2 det[e₁ e₂ e₃] / (平均辺長二乗)^(3/2)` で、正四面体が1です。両側で初期体積と品質を調べて移動量を制限します。最終体積の合計と領域体積の相対差は10⁻⁹未満とします。
4. 流体上限は10万節点・60万四面体、構造は5.5万節点・26万四面体、共有面は15万三角形です。上限に達したら分割数を下げます。例えばこの箱翼機は96分割で上限を超えます。格子生成が成功しても流れの収束や構造の安定性は保証できません。

実装は [paired.c](https://github.com/muratataturo/IAEA/blob/master/iaea/creative/volume/paired.c) と同じディレクトリの `subcells.h`、`relax.h` にあります。AircraftPlotのパッケージ名は `aircraftplot` です。背景資料として [Labelle & Shewchuk, Isosurface Stuffing](https://people.eecs.berkeley.edu/~jrs/papers/stuffing.pdf) に切断格子と品質の議論があります。ここでの占有格子、分割規則、平滑化は独自で、同論文の二面角保証は適用されません。

## English

Open the [box wing](https://muratataturo.github.io/IAEA/?creative=box&lang=en&show=volume&case=euler&body=design&grid=32) or the [six-design comparison](https://muratataturo.github.io/AircraftPlot/examples/?lang=en&study=paired). Edit a design or select an STL with units and a positive reference area in the 3D lab. In Euler 3D, select the current design or local surface. Check the geometry, select **Solve flow** and run the two-way loop after the flow settles. The browser keeps local files on the device. Save EG3, STL and TET together for an exact mesh replay.

These are unpowered, inviscid, steady simulations of concept geometry with filled nonlinear solids. Each of 18 mirror-wall cases settled in three coupled solves. Rerasterization changes the thickness, local loads and stiffness. Deflection and drag remain strongly grid-dependent. Numerical agreement of the projected wall with SU2 is a code check. The projected pressure and discrete reaction differ appreciably. Neither result should be used to predict actual performance or strength.

### Local replay

Start in a checkout. In AircraftPlot replace `iaea` with `aircraftplot`. All output directories must be new. The Euler extra includes the Python dependencies. The optional SU2 comparison requires an external `SU2_CFD` at the specified version.

```sh
python -m pip install -e '.[euler]'
python -m iaea.creative.volume.paired grid --key box --grid 32 --su2
python -m iaea.creative.volume.euler run grid/body.eg3 rigid --tetra grid/loads.tet
python -m iaea.creative.volume.equilibrium grid/body.eg3 grid/loads.tet elastic
python -m iaea.creative.volume.paired edited --read examples/box.json --grid 48
python -m iaea.creative.volume.paired from-stl --stl examples/volume/lifting-body.stl --unit mm --area-m2 27.237921
```

The `--su2` switch also emits the undeformed mesh in SU2 format and a standard first-order comparison configuration in `grid/su2`. The generator verifies that its round-trip EG3 bytes agree with the browser format. To repeat the full comparison, run these from the project root with an empty work area. The loops below launch SU2 only on locally generated cases.

```sh
python -m scripts.benchmark_paired solve work
for d in work/*/su2; do
  (cd "$d" && SU2_CFD -t 1 wing.cfg) || exit 1
done
python -m scripts.benchmark_paired collect work results.csv
python -m scripts.benchmark_paired domain work domains.csv --generate
python -m scripts.benchmark_paired package work fields.zip
```

The archive includes both grids, coupling traces, final fields, rigid projected-wall solutions and independent SU2 inputs and outputs. Raw meshes and histories are in [IAEA v1.5.0](https://github.com/muratataturo/IAEA/releases/tag/v1.5.0) and [AircraftPlot v1.5.0](https://github.com/muratataturo/AircraftPlot/releases/tag/v1.5.0). The catalog uses public references and design assumptions. No proprietary airframe dimensions, internal structures or material allowables are implied.
