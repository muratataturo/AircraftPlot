# 同じ全機荷重で構造メッシュを細かくする

[箱翼の変位差とせん断力](https://muratataturo.github.io/IAEA/examples/?study=airframes&airframe=box24&axis=y&station=13&component=FzN&lang=ja&mesh=refined&view=difference) · [翼胴一体型の断面](https://muratataturo.github.io/AircraftPlot/examples/?study=airframes&airframe=bwb32&axis=x&station=23&component=MyNm&lang=ja&mesh=refined&view=difference) · [通常形式の主翼](https://muratataturo.github.io/IAEA/examples/?study=airframes&airframe=tube32&axis=y&station=4&lang=ja&mesh=refined&view=difference) · [自分の条件で再計算](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume&case=sa-box24&plot=movement&order=10&mesh=refined) · [比較表 CSV](https://muratataturo.github.io/IAEA/examples/refined/comparison.csv) · [細分化した断面 CSV](https://muratataturo.github.io/AircraftPlot/examples/refined/sections.csv) · [3D データ ZIP](https://github.com/muratataturo/IAEA/releases/download/v1.18.0/refined-tet10.zip) · [English](#english)

「分割前との変位差」を選ぶと、色が変わった場所を回転して調べられます。色は同じ材料点で比較した二つの変位ベクトルの差の大きさです。表示形状には細分化後の変位を使います。断面図の色は面に垂直な応力のままです。「元の分割」と「各要素を8分割」は同じ断面、成分、要素次数を保ちます。

## 何が変わったか

箱翼 box24 の右半幅中央、y = 6.54615 m、TET10 を例にします。切り出した部分にかかる Fz は両方とも 5,561.91 N です。断面応力を積分した Fz は 3,875.94 N から 5,562.66 N へ変わりました。ここだけを見ればよく合いますが、左右18断面全体のせん断力の差はまだ 33.55% です。1断面の一致で他の位置まで一致したとはいえません。

| 条件 | 四面体数 | TET10 最大変位 mm | 変位分布の変化 % | Fz の差 % | Mx の差 % |
| --- | ---: | ---: | ---: | ---: | ---: |
| box24 | 7,674 → 61,392 | 14.094 → 16.365 | 14.37 | 135.35 → 33.55 | 31.51 → 14.17 |
| box24-fixed | 7,674 → 61,392 | 14.099 → 16.370 | 14.37 | 135.34 → 33.56 | 31.51 → 14.17 |
| box32 | 12,506 → 100,048 | 22.615 → 24.214 | 7.17 | 131.98 → 50.02 | 19.29 → 10.10 |
| bwb24 | 4,950 → 39,600 | 23.895 → 24.293 | 1.86 | 17.92 → 4.49 | 2.81 → 0.37 |
| bwb24-fixed | 4,950 → 39,600 | 23.898 → 24.295 | 1.86 | 17.92 → 4.49 | 2.81 → 0.37 |
| bwb32 | 9,260 → 74,080 | 6.911 → 6.960 | 0.72 | 16.81 → 3.44 | 1.63 → 0.37 |
| tube24 | 7,050 → 56,400 | 0.0768 → 0.0814 | 5.03 | 61.04 → 12.53 | 6.43 → 1.62 |
| tube32 | 12,086 → 96,688 | 1.491 → 1.544 | 3.57 | 59.28 → 19.70 | 7.54 → 1.91 |

- 表の矢印は同じ TET10 での分割前後です。画面で TET4 に切り替えると、変位差と選択面の比較も一次要素に変わります。未補正の応力から求めた Fz、Mx と、その領域の外力・外力モーメントとの差の絶対値を合計し、対応する外力側の絶対値の合計で割っています。対象は左右18断面です。モーメントは各解の変形後の位置で計算するので、表面荷重が同じでも値はわずかに変わります。
- 24 と 32 は別の外形・流体メッシュです。1行の左右を比較してください。box24 と bwb24 では TET4 で流体と構造を連成させた後の最終荷重を固定します。fixed は流体の壁を変形させなかった別条件です。細分化後の変位は CFD に戻しません。
- 均質な中実の Neo-Hookean 弾性体を固定支持しました。実機の桁、リブ、外板、締結部を再現しておらず、強度や耐空性を判定できません。今回の1段階だけでは格子収束も判定できません。元の全11条件と力の定義は [全機の断面力](../airframes/) にあります。

## 同じ条件で比較する方法

四面体の全辺に中点を置き、四隅に四面体を作ります。中央の八面体は最短の対角線を使って4個に分けます。各子要素の体積は元の 1/8 です。共有面の三角形は両側から同じ4枚になります。辺の両端が固定されていれば中点も固定します。表面荷重は元の三角形内の一次分布を子の三角形で再積分します。

元の二次変位場をそのまま細かい空間に移す作用を P とし、細分化後の荷重 f に P の転置を掛けて元の荷重に一致することを確認します。最大成分差は 4.55 × 10⁻¹³ N 以下でした。変位分布の変化は、細分化後の変位を u、元の変位を v として 100 ‖u − Pv‖₂ / ‖u‖₂ です。基準体積で積分し、二次式の二乗を積分できる14点則を使います。節点の最大差は各節点での ‖u − Pv‖ の最大値です。二つの最大変位の引き算とは異なります。

### 端末で解き直す

[Creative Mode](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume&case=sa-box24&plot=movement&order=10&mesh=refined) の体積解析で「構造メッシュ」の「各要素を8分割」を選び、実行ボタンを押します。最終表面荷重がある固定支持の中実 Neo-Hookean モデルで使えます。熱荷重、塑性、慣性リリーフ、膜要素は引き継げません。Web Worker が新しい TET4、TET10 を順に解きます。ブラウザーの計算用メモリは各ソルバー最大 512 MiB で、画面・出力データには別のメモリを使います。元の四面体が31,250個、中点込みで55,000節点まででも、細分化後の大きさによっては実行できません。停止すると進行中の解だけを破棄します。

### 再現と検査

Python 3.11 以上と開発用依存関係を用います。プロジェクト直下で実行してください。元のCFD荷重は同梱済みです。下記は8条件を生成します。計算の動作確認だけなら最初のコマンドと検査コマンドに `--case tube24` を加え、全条件が必要な ZIP 作成は省いてください。

```sh
python -m pip install -e '.[dev]'
python -m scripts.benchmark_refinement --out work/refined --fields work/fields
python -m scripts.verify_refinement work/fields --data work/refined
python -m scripts.package_refinement work/fields work/refined-tet10.zip --data work/refined
python -m pytest -q tests/test_refinement.py
```

配布 ZIP を展開した場合は `python -m scripts.verify_refinement 展開先` を実行します。ParaView では各条件の `airframe.vtm` を開き、解析したいブロックを選びます。`displacement_m` が変位、`change_from_original_m` が元の解からの変化です。後者は `tet4.vtk` と `tet10.vtu` にあります。`tet10-q14.vtu` は14点積分の独立した釣合い確認用です。`sections.vtu` は変形前の断面上に表示します。分割前の場は `original-tet4.vtk` と `original-tet10.vtu` にあります。

## English

[Inspect the box wing](https://muratataturo.github.io/IAEA/examples/?study=airframes&airframe=box24&axis=y&station=13&component=FzN&lang=en&mesh=refined&view=difference) · [Solve on your device](https://muratataturo.github.io/IAEA/?creative=box&lang=en&show=volume&case=sa-box24&plot=movement&order=10&mesh=refined) · [Download all fields](https://github.com/muratataturo/AircraftPlot/releases/download/v1.18.0/refined-tet10.zip)

Keep the outer shape, supports, material and applied surface traction fixed while subdividing each original tetrahedron into eight. Each triangular face splits into four. The shortest diagonal partitions the central octahedron. The fine TET4 solution restricts the hierarchical quadratic solve to its linear subspace. TET10 adds physical midpoints. Both use finite-strain compressible neo-Hookean elasticity. A separate fourteen-point volume solve tests sensitivity to quadrature.

Colors in the change view show the magnitude of the displacement difference at the same material coordinates. Shape uses the fine solution. A second view shows the normal stress over the selected material plane. In the box24 TET10 case the half-span shear integral changes from 3,875.94 N to 5,562.66 N under a clipped 5,561.91 N load. The sum of absolute shear discrepancies across 18 span cuts divided by the sum of absolute applied shear still reaches 33.55%. Compare the full field, local section and aggregate independently.

The displacement comparison uses the volume L² norm of the difference relative to the fine field. The old quadratic field is prolonged exactly. We also restrict the fine forces using the transpose and check virtual work on the parent displacement. The verification script independently evaluates standard Lagrange polynomials at the fine nodes, integrates the squared differences and reconstructs force balance from the exported geometry and fields. Reproduce the eight cases with the shell commands above. The two CSV section tables each contain three solutions on the same 218 cuts.

The 24 and 32 configurations have different surfaces and flow grids. Compare the two grids within each row. Cases box24 and bwb24 freeze the final force from a previous TET4 fluid–structure iteration. No refined deformation feeds back into the fluid. The solids are homogeneous and clamped and omit real internal load paths. A single refinement step cannot establish convergence or aircraft safety.
