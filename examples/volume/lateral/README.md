# 垂直尾翼を外した横滑りの比較例

[横滑り −3°](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=ref85n&plot=pressure&lang=ja) · [0°](https://muratataturo.github.io/IAEA/?creative=bwb&show=volume&case=crm85m&plot=pressure&lang=ja) · [+3°](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=ref85p&plot=pressure&lang=ja) · [2例とVTK](https://muratataturo.github.io/IAEA/examples/volume/lateral-airframe.zip)

NASA DPW6 WBNPT は、両側の主翼、胴体、通風式ナセル、パイロン、水平尾翼で構成されています。M 0.85、迎角2.5°、横滑り ±3° の非粘性Euler解を左右別々に計算し、[垂直尾翼付きの実験](../vertical/)と比較します。β = 0° は [crm85m と crm35m](../crm/) を再利用します。各構成の格子は異なります。変位は均質な充填構造の比較値です。

| 横滑り | CFy | CMz | 最大変位 mm |
| --- | ---: | ---: | ---: |
| −3° | −0.02798 | 0.00508 | 398.27 |
| 0° | −0.00007 | 0.000002 | 343.13 |
| +3° | 0.02784 | −0.00509 | 396.89 |

リポジトリでは [crm](../crm/) と同じ構造格子を読み込みます。配布ZIPには `loads.stl` と `loads.tet` も同梱しています。AircraftPlot では `aircraftplot.creative` を使用します。

```sh
python -m pip install ".[volume]"
d=examples/volume
python -m iaea.creative.volume --read "$d/lateral/ref85p.json" \
  --stl "$d/crm/loads.stl" --tetra "$d/crm/loads.tet" --vtk reference --save reference.json
```

[出典、軸と積分基準、計算条件、検算と制約](../vertical/README.md) · [8例の表](../vertical/sideslip.csv)

These two full-span Euler solutions use the DPW6 WBNPT airframe without the ONERA fin. Use `crm/loads.stl` and `crm/loads.tet` in the source tree, or the self-contained ZIP. Compare the two wings at ±3° sideslip with the [vertical tail study](../vertical/README.md#english). These simplified, unpowered examples cannot establish directional stability or local strength.
