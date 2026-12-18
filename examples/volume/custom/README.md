# 自分の機体から静的な双方向連成を試す

[3Dの変形](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=bwb35&plot=movement) · [流れの断面](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=bwb35&plot=mach) · [設計JSON](design.json) · [結果と可視化用VTK](https://muratataturo.github.io/IAEA/examples/volume/custom-airframe.zip) · [各段のSU2入出力と格子](https://github.com/muratataturo/IAEA/releases/download/v1.4.0/su2-custom-1.4.0.zip)

Creative ModeのBWBを使い、設計JSONの機体形状から圧縮性流れと全機の変形を繰り返し計算しました。各回でSU2が移動した壁の圧力を求め、構造は元の格子を基準に有限変形を計算します。[NASA CRMの尾翼付き全幅例](../elastic/)と同じ方法です。Webで開くと最後の流れ場を使った非線形FEMを再計算できます。

## 試す順序

1. [BWBの設計](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=bwb) の「CFD → FEM」で、迎角を5°、横滑り角を0°、内部のヤング率を0.7 GPa、荷重分割数を3にします。「自分の機体で静的な双方向連成」を開き、マッハ数0.35を選んで `design.json` を保存します。同じ入力はこのフォルダにもあります。
2. リポジトリのルートでPythonの追加依存を導入し、別途 [SU2_CFD](https://github.com/su2code/SU2/releases/tag/v8.6.0) をPATHに用意します。AircraftPlotではコマンド中の `iaea` を `aircraftplot` に置き換えます。SU2を起動するかどうかはコマンドの `--solver` だけで指定します。信頼できるローカルの実行ファイルを使います。

```sh
python -m pip install ".[su2]"
python -m iaea.creative.volume.coupling run \
  --read examples/volume/custom/design.json --mach 0.35 --solver SU2_CFD
```

3. `run/coupling.csv` で収束を確認します。末尾の `settled` が真になった段階の `loads.stl`、`loads.tet`、`loads.json` を全機3D解析の読込欄に同時に渡すと、同じ荷重で剛性や支持位置を変えられます。例では `run/stage2` です。各段の `flow.vtu` はParaViewで開けます。次のコマンドで構造側のVTKと診断値も出力できます。

```sh
d=run/stage2
python -m iaea.creative.volume --stl "$d/loads.stl" --tetra "$d/loads.tet" \
  --read "$d/loads.json" --vtk result --save result.json
python -m scripts.benchmark_elastic --bwb --replay run/stage0 run/stage1 run/stage2
```

4. 別の条件を試すときは新しい出力先を指定します。次は自分の閉じたSTLから実行する例です。機軸は後方が+x、右が+y、上が+zです。機体に対応する単位と基準面積を指定します。

```sh
python -m iaea.creative.volume.coupling my-run \
  --stl examples/volume/lifting-body.stl --unit mm --area-m2 27.237921 \
  --mach 0.7 --angle 4 --sideslip 0 --set youngGpa=5 \
  --remesh --size 0.01 --solver SU2_CFD
```

このSTLのコマンドも実行し、[5段階の履歴](stl-check.csv)を収録しました。[流体格子](stl-mesh.json)は49,442四面体、[構造格子](stl-solid.json)は34,294四面体です。最大変位は133.61 mmから123.25 mm、最後の表面位置の最大差は0.00601 mmです。構造格子に品質警告が1件あり、最小SICNは0.0248です。この試験は入出力と収束手順の確認を目的としており、抗力などの精度には格子の精密化が必要です。

`--remesh` で面を切り直すと、元の寸法やトポロジーが変わる場合があります。二進STLは単精度の座標を使います。FEMとCFDの壁面節点を一致させるため、初回の流れを解く**前**に壁面座標をSTLと同じ表現にそろえます。座標を調整した場合は `base/mesh.json` の `wallRounding` で最大の移動量と四面体の体積比を確認できます。格子品質のSICNは調整前の値です。

## 結果と使える範囲

| 反復 | CL | CD | 最大変位 mm | 表面の最大差 mm |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 0.1958315 | 0.0440542 | 50.11658 | 50.11658 |
| 1 | 0.1948964 | 0.0439556 | 49.92953 | 0.18728 |
| 2 | 0.1948976 | 0.0439558 | 49.93071 | 0.00118 |

- [解析条件](study.json)は、マッハ0.35、静圧101,325 Pa、静温288.15 K、動圧8,688.62 Pa、迎角5°、横滑り角0°です。BWBのカタログ巡航条件とは別の数値実験です。空力の基準面積は1,495.18 m²です。圧縮性の定常Euler方程式、Roe・MUSCL、すべり壁で、推力と表面摩擦を含みません。
- [外部領域](mesh.json)は123,906四面体、22,368節点、壁面5,496三角形です。機体は最長辺64分割の占有格子を平滑化して得る等値面で、外形や翼厚は近似です。迎角や材料の影響を探るための例です。実機の性能や耐荷重の推定には使用できません。
- [内部](solid.json)は14,849四面体、3,964節点、ポアソン比0.3の均一な中実Neo-Hookean体です。変形が見えるように仮定した0.7 GPaは実機の材料値ではありません。Gmsh 4.15.2は品質に関して2要素の警告を記録しました。最終格子の最小SICNは0.219です。構造・流体ともに格子独立性は未確認です。
- [連成履歴](coupling.csv)と[照合記録](iterations.json)で停止条件、格子体積比、力とモーメントの転送誤差を確認できます。各段の流れの反復は246回です。全段の密度残差は常用対数で−9以下です。最終の変位の相対L₂差は1.71×10⁻⁵です。SU2 8.6.0、1スレッドで計算しました。ビルドと格子生成環境で差が出ます。
- `--solver` を省くと流体格子と設定までを作り、SU2は起動しません。密度残差・力の照合・要素の体積・FEMの収束などが条件を満たさない場合は中断します。`--updates` の上限で止まった結果も未収束です。収束基準と原理は[全幅連成の解説](../elastic/)を参照してください。

## Run your own study

The commands above create a fresh static aeroelastic study from a Creative design or an inspected STL. On AircraftPlot, replace `iaea` with `aircraftplot`. Install the optional Python dependencies and a trusted local SU2_CFD. The CLI generates its own configurations and ignores executable names, paths and saved results in JSON. Without `--solver`, it only prepares the first CFD mesh and configuration.

For the worked BWB, three Euler solutions and three finite-strain structural solves reduce the maximum wall mismatch to 0.00118 mm. Open the three `loads.*` files from the converged stage together in the 3D lab. The saved wall motion and pressure are then fixed. Run a fresh coupled study for a new equilibrium. The smoothed 64-cell outline, filled 0.7 GPa solid and inviscid slip wall are illustrative. Gmsh issued a warning about two ill-shaped solid elements. There is no grid-independence or flight validation claim.
