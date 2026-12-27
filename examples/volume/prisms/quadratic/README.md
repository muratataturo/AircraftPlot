# 同じ主翼の曲げを4節点と10節点で比較

[IAEA で試す](https://muratataturo.github.io/IAEA/examples/?study=quadratic&eta=0.502&side=right&order=10&lang=ja) · [AircraftPlot で試す](https://muratataturo.github.io/AircraftPlot/examples/?study=quadratic&eta=0.502&side=right&order=10&lang=ja) · [English](#english) · [18断面 CSV](sections.csv) · [計算履歴と照合値](comparison.json)

NASA Common Research Model の主翼と胴体を全幅で解きます。外形、飛行条件、固定領域、材料、四面体の分割をそろえて、要素内で変位を表す関数を一次から二次に変えます。どちらも有限変形の静解析です。

## 試してほしい操作

1. [右翼のほぼ中央](https://muratataturo.github.io/IAEA/examples/?study=quadratic&eta=0.502&side=right&order=10&lang=ja)で TET4 と TET10 を切り替えます。白い線が断面位置です。機体をドラッグして回転し、翼を選ぶと最寄りの断面に移ります。「正面」と倍率 80 で曲げを、倍率 1 で実寸を確認できます。色は表面頂点の変位の大きさです。
2. 比較する成分を Mx から Fz に変え、[胴体に近い断面](https://muratataturo.github.io/AircraftPlot/examples/?study=quadratic&eta=0.131&side=right&order=10&lang=ja)を選びます。断面を通る力と、翼端側の表面に加えた力の差が見えます。[同じ位置の風洞データ](https://muratataturo.github.io/IAEA/examples/?study=pressure&tunnel=ntf&level=131&point=2&match=lift&eta=0.502&tap=127&side=upper&strips=1&lang=ja)は右主翼の圧力です。構造変位の実測値は含みません。
3. [荷重1.5倍、110 GPa、14点積分](https://muratataturo.github.io/IAEA/examples/?study=quadratic&eta=0.502&side=right&order=10&load=1.5&young=110&rule=14&lang=ja)を開き「計算する」を押します。ページは同じ空力分布を一律に拡大し、この端末で全幅の静的釣り合いを解き直します。停止すると途中結果を破棄します。入力のリンクに計算結果は含まれず、自動実行もありません。
4. 直近の計算から断面力 CSV、節点変位と反力 VTK、収束履歴 JSON を保存できます。基準データの [ParaView 用 ZIP](https://github.com/muratataturo/IAEA/releases/download/v1.16.0/crm-tet10.zip) では `fields/comparison.vtm` を開き、ブロックを1つずつ表示してください。変形を見るには Warp By Vector に `displacement_m` を選びます。

## 読み取れる範囲

[等揚力 RANS 131](../sa-cl-131/) は SU2 の全幅 425,984 セルの定常解です。Mach 0.85、Re 5 × 10⁶、迎角 2.308118°、CL 0.499664、動圧 2,034.31 Pa です。圧力、接線方向の粘性力、法線方向の粘性力を合わせて構造へ渡します。変形後の流れは解き直しません。

| 要素 | 体積積分点 | 節点数 | 自由度 | 最大節点変位 mm | ひずみエネルギー J |
|---|---:|---:|---:|---:|---:|
| TET4 | 1 | 21,687 | 58,668 | 15.389894 | 534.781 |
| TET10 | 4 | 129,268 | 350,406 | 48.842397 | 1,526.773 |
| TET10 | 14 | 129,268 | 350,406 | 48.842396 | 1,526.773 |

67,971個の四面体に107,581個の共有辺があります。直線辺の中点を追加し、辺の両端が固定されている場合は中点も固定します。E = 70 GPa、ν = 0.30 の均質な圧縮性ネオフック材料です。静的な中実体で、胴体の一部を固定します。桁、リブ、外板、エンジン、尾翼、自重、塑性、接触、飛行中の動的荷重を省略しています。このモデルを実機のたわみや安全率の予測に使うことはできません。

| 左右18断面での指標 | TET4 | TET10、4点 |
|---|---:|---:|
| 曲げモーメント Mx の絶対差合計 ÷ 外力モーメントの絶対値合計 | 45.696% | 0.0992% |
| Mx の断面別相対差の最大絶対値 | 71.98% | 0.686% |
| 鉛直力 Fz の絶対差合計 ÷ 外力の絶対値合計 | 39.32% | 3.14% |
| Fz の断面別相対差の最大絶対値 | 84.77% | 15.49% |

相対差の分母は同じ断面の外力成分の絶対値です。小さい成分では比率が大きくなるため、N と N·m の列も確認してください。TET10の Fz の最大差は、固定領域に近い右翼 η = 0.131 にあります。翼中央の値を全断面に適用できません。節点力が釣り合っていても、要素境界で応力が連続する保証はありません。積分点数や補間次数の比較だけで、格子収束や実機に対する精度を主張できません。

## 計算法と確認

- 参照座標 X、位置 x = X + u、変形勾配 F、J = det F を使います。第一 Piola–Kirchhoff 応力は P = μ(F − F⁻ᵀ) + λ log(J) F⁻ᵀ です。λ と μ はラメ定数です。応力と変形の両方を含む接線行列を更新し、エネルギーに基づく直線探索を伴う Newton 法で解きます。
- 4個の頂点の重心座標を L とし、変位を Σ Lᵢ uᵢ + Σ 4LᵢLⱼ hᵢⱼ とします。h は辺中点の変位と両端の平均変位の差です。PCG の前処理は辺の対称ブロック Gauss–Seidel と一次部分空間の疎な LDLᵀ 分解です。ブラウザと Python は同一の WebAssembly を使います。両方とも自由成分の力残差のノルムを、階層基底における自由成分の荷重ノルムで除した値に 2 × 10⁻⁸ の上限を設けます。
- 元の荷重は表面の共有頂点ごとに1回記録されています。隣接面の順序によらず各節点の力が一致するよう、表面の整合質量行列を解いて連続な一次の分布荷重を復元します。各三角形の一次等価荷重 f を使うと、辺 ij の追加荷重は (3fᵢ + 3fⱼ − fₖ)/5 です。書き出す変位と力は通常の10節点の物理量に変換します。
- 独立の感度確認では CFD 壁面26,626点の力を投影位置に直接加え、面間のずれに対する偶力だけを従来と同じ3頂点に与えます。この別計算と基準解の最大節点変位差は 0.162 µm 未満です。4点と14点積分の最大節点変位差は 0.00025 µm 未満でした。4点解はゼロ変位から、感度確認は4点解から始めました。
- 圧力測点と同じ9位置を左右に取ります。表示の η は丸められた名目値で、切断位置は実際の翼幅方向座標 WBL をインチから m に換算します。翼端側に切り取った各表面三角形の分布荷重と、四面体の切断面における P N を6点則で積分します。N は胴体から翼端へ向く参照法線です。基準点は参照面積で重み付けした変形後の平均位置です。モーメントの腕にも変形を反映し、応力を外力に合わせて補正する操作は行いません。
- CSV の `external` と `fromPlane` は面積分の組、`externalAtNodes` と `fromNodes` は断面の外側にある節点での離散力の組です。面を切り分ける方法と節点を二分する方法で荷重の配分が異なるため、対応する列同士で比べます。各組の差は後者から前者を引きます。左翼と右翼の符号は共通の全機座標です。画面の σyy は変形後の Cauchy 応力で、参照三角形上の平均値を表示します。

## 再現方法

両リポジトリのルートで実行できます。Python 3.11 以降で、出力には新しいフォルダー名を指定してください。基準解と積分点の比較に追加ダウンロードは不要です。

```sh
python -m pip install -e '.[dev]'
python -m pytest tests/test_quadratic.py -q
python -m scripts.benchmark_quadratic rebuilt --fields rebuilt-fields
```

壁面からの直接投影も試す場合は、[IAEA](https://github.com/muratataturo/IAEA/releases/tag/v1.16.0) または [AircraftPlot](https://github.com/muratataturo/AircraftPlot/releases/tag/v1.16.0) の `crm-tet10.zip` を展開して `SHA256SUMS` を確認します。

```sh
python -m zipfile -e crm-tet10.zip reference
python -m scripts.verify_quadratic reference/fields
python -m scripts.benchmark_quadratic complete --wall reference/fields/wall.npy --fields complete-fields
python -m scripts.package_quadratic complete-fields rebuilt-tet10.zip
```

元の流れ場から壁面入力を作るには `--wall` を外し、[NASA UGRID](https://dpw.larc.nasa.gov/DPW5/unstructured_grids.REV01/L1.T.rev01.p3d.hex.r8.ugrid) のパスを `--ugrid` に、[等揚力解析の配布物](https://github.com/muratataturo/IAEA/releases/tag/v1.8.0) の `lift-131.zip` 内の `run-02` を `--su2` に渡します。境界荷重を取り出す工程なので、SU2 そのものを再実行する必要はありません。

## English

[Open the study](https://muratataturo.github.io/IAEA/examples/?study=quadratic&eta=0.502&side=right&order=10&lang=en) · [Inspect the inboard cut](https://muratataturo.github.io/AircraftPlot/examples/?study=quadratic&eta=0.131&side=right&order=10&lang=en) · [Try 1.5× load and 110 GPa](https://muratataturo.github.io/IAEA/examples/?study=quadratic&eta=0.502&side=right&order=10&load=1.5&young=110&rule=14&lang=en)

Both displacement formulations solve nonlinear, finite-strain equilibrium on one straight-sided tetrahedral mesh. The right and left wing cuts use the same global coordinate axes. Compare the 18 reference-area stress integrals with the clipped outboard surface loads. The nodal comparison is a separate discrete balance test. Check absolute units as well as ratios, especially when a reference component is small.

The solid, partially clamped CRM wing–body omits the internal airframe, gravity, engines, empennage, plasticity and aerodynamic feedback. The model is suitable for comparing interpolation orders and load transfer. Physical aircraft deflection, safety margins and grid convergence remain unverified. The innermost section retains a 15.49% vertical force gap even for TET10.

Run the commands above from a source checkout. The optional wall data in the release enable the direct load-transfer check. Extract `fields/comparison.vtm` together with its neighboring files. The cell stresses are quadrature averages over reference volume. The minimum J and peak von Mises stress are sampled at integration points. Section moments use the mapped lever arm at every point. The browser runs only on request and shares inputs without sending a computed field.

## References

- [NASA CRM and DPW5](https://dpw.larc.nasa.gov/DPW5/) and [load generation](../sa-cl-131/) supply geometry and aerodynamic conditions. The [pressure study](../pressure/) documents station locations and the tunnel comparisons.
- [Schneider et al. (2022)](https://doi.org/10.1145/3508372) compare finite element types and interpolation orders. This example holds the tetrahedral geometry fixed.
- [Chen, Bishop and Sukumar (2026)](https://doi.org/10.1016/j.cma.2026.119284) study bending and stress-hybrid virtual elements in linear elasticity. They provide context for the bending tests. Here the unknowns are displacements in a conventional quadratic solid.
- [The libMesh rule description](https://mooseframework.inl.gov/docs/doxygen/libmesh/quadrature__gauss__3D_8C_source.html) identifies the 14-point rule attributed to Walkington. The tests integrate every barycentric monomial through degree five, and through degree two for the 4-point rule.
