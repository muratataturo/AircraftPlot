# 全機のどこに、どれだけの荷重が流れるか

[尾翼付きの全機](https://muratataturo.github.io/IAEA/examples/?study=airframes&airframe=fin&axis=z&station=29&lang=ja) · [箱翼のせん断力](https://muratataturo.github.io/AircraftPlot/examples/?study=airframes&airframe=box24&axis=y&station=13&component=FzN&lang=ja) · [翼胴一体型の胴体断面](https://muratataturo.github.io/IAEA/examples/?study=airframes&airframe=bwb32&axis=x&station=23&component=MyNm&lang=ja) · [11条件のCSV](https://muratataturo.github.io/IAEA/examples/airframes/sections.csv) · [全体積場と断面のVTK](https://github.com/muratataturo/IAEA/releases/download/v1.17.0/airframes-tet10.zip) · [English](#english)

全幅の粘性流から渡した外力を固定し、同じ四面体で変位の補間次数だけを変えました。TET4 も TET10 も幾何学的非線形性を含む圧縮性 Neo-Hookean 材料です。TET10 は全辺の中点を独立な節点に加え、両端が固定された辺の中点も固定します。要素内部は一様に詰めた等方材で、桁、リブ、胴体フレーム、燃料、電池の荷重経路は表していません。実機の強度や飛行可否を判定する値には使えません。

[8条件の構造メッシュを細分化する](../refined/)と、形状と表面荷重を保ったまま各断面の積分値と変位の変化を調べられます。

## まず試すこと

- 尾翼付き機体で z = 13 m の断面を選ぶと、固定部より上で垂直尾翼を横切ります。翼を横切るには y を選び、機体をクリックまたはタップしてください。x は後方、y は右、z は上です。切断面が複数の部品を通るときは全てを合計します。
- y は左右それぞれ半幅の 16、20、28、40、50、60、72、85、95 % です。主翼付け根のすぐ内側にある拘束を避けました。[主翼と胴体の風洞測点に合わせた比較](../quadratic/)とは断面位置が異なります。x は機首から全長の 10、18、26、56、66、76、86、94 % です。z は一部の機体に限ります。
- 表で箱翼と翼胴一体型を選び、Fz と Mx を読み比べてください。外力を積分した値、応力から求めた値、節点での釣り合いを区別します。表の百分率は y 方向の左右18断面について、差の絶対値の合計を外力側の絶対値の合計で割ったものです。全機の変位誤差や安全率ではありません。
- 元の解析画面で条件を変更してから、10節点の再計算もできます。対応するのは体積メッシュのある全荷重の固定支持モデルで、熱荷重、膜、慣性リリーフ、塑性を併用していない場合です。固定した空力荷重を再利用するため、この操作で流れ場は変化しません。

## 結果

| ケース | E GPa | TET10 節点 | 最大変位 mm TET4 → TET10 | Mx 差 % TET4 → TET10 | Fz 差 % TET4 → TET10 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [fin](../sa-fin/study.json) | 70 | 189,653 | 17.428 → 54.980 | 53.08 → 0.25 | 22.95 → 1.28 |
| [yaw](../sa-yaw/study.json) | 70 | 129,268 | 19.743 → 62.809 | 46.78 → 0.05 | 18.47 → 0.85 |
| [cl-131](../sa-cl-131/study.json) | 70 | 129,268 | 15.390 → 48.842 | 46.74 → 0.05 | 18.48 → 0.88 |
| [box24](../sa-box24/study.json) | 5 | 14,945 | 1.472 → 14.094 | 94.91 → 31.51 | 127.66 → 135.35 |
| [box24-fixed](../sa-box24-fixed/study.json) | 5 | 14,945 | 1.472 → 14.099 | 94.90 → 31.51 | 127.66 → 135.34 |
| [box32](../sa-box32/study.json) | 5 | 23,997 | 2.489 → 22.615 | 68.26 → 19.29 | 163.48 → 131.98 |
| [bwb24](../sa-bwb24/study.json) | 1 | 9,547 | 3.819 → 23.895 | 51.15 → 2.81 | 94.46 → 17.92 |
| [bwb24-fixed](../sa-bwb24-fixed/study.json) | 1 | 9,547 | 3.819 → 23.898 | 51.15 → 2.81 | 94.46 → 17.92 |
| [bwb32](../sa-bwb32/study.json) | 1 | 17,429 | 2.616 → 6.911 | 36.08 → 1.63 | 112.06 → 16.81 |
| [tube24](../sa-tube24/study.json) | 70 | 13,585 | 0.036 → 0.077 | 55.14 → 6.43 | 110.34 → 61.04 |
| [tube32](../sa-tube32/study.json) | 70 | 22,929 | 0.307 → 1.491 | 57.87 → 7.54 | 138.13 → 59.28 |

**計算が収束しても、切断面で応力から直接得た力に大きなずれが残る場合があります。** 箱翼の24の例では、TET10 で曲げの差は減りますが、せん断の差は増えます。要素境界の応力を平滑化したり、外力に合わせて補正したりしていません。メッシュ、外形、動圧、弾性率も異なる機体の間で変位を単純に順位づけすることはできません。数字の24と32は設計形状を離散化したときの条件です。同じ物体の構造メッシュだけを細分化した収束試験とは異なります。

4点積分の解を初期値として、同じ荷重で14点積分の平衡を取り直しました。全11条件で、両者の変位ベクトル差の最大ノルムは 0.034 µm 未満でした。この試験で変えたのは体積積分だけです。4点解はゼロ変位から解きました。格子・材料モデル・支持・外力の不確かさは別の検討が必要です。

## データと計算方法

- [全幅RANSの条件、由来と限界](../)。各ファイル名の先頭に `sa-` を付けたフォルダの `study.json`、`loads.json`、`audit.json` が出発点です。圧力、摩擦、粘性法線応力の合計を使います。box24 と bwb24 は先行するTET4連成計算の最終荷重を固定します。TET10の変位を流体へは戻していません。fin は [NASA DPW6 WBNPTとONERA垂直尾翼の合成形状](../../vertical/)、yaw と cl-131 は [NASA CRMの主翼・胴体](../../rans/) です。これは独自に行った解析です。
- [解法と荷重の移し替え](../quadratic/)を全条件に適用しました。節点荷重を再現する連続区分一次の表面力を整合質量行列から求め、辺の自由度への仮想仕事を積分します。この表面力の復元は一つの仮定です。Poisson 比は0.30です。
- 未変形座標の選択した半空間のうち、指定座標より大きい側が +1、小さい側が −1 です。拘束節点を内側に置きます。軸を単位法線 n とし、断面の各三角形で6点の積分を行い、第一Piola応力に対して ±P n を積算します。表示色は同じ面上で Cauchy 応力の対角成分を基準面積で平均した値です。切断面の法線力を色だけで計算することはできません。
- モーメントの原点は、変形後の断面位置を基準面積で重み付けした平均です。各解の `originM` を参照してください。外力は表面三角形を同じ面で切り、変形後の腕長で積分します。節点の照合は、面の外にある節点の等価外力と、面を横切る要素がそれらの節点に伝える力を比べます。この2つの検査は独立です。

## English

Pick a plane normal, station, element order and a global force or moment. The white line follows the material cut. Drag to rotate. Open the linked volume lab to rerun one supported reference case. The new solution uses the same frozen forces. The 11 cases include 302 material sections and three fields per section, giving 906 CSV rows.

These are independent full-span calculations. The NASA CRM wing–body and the composite with an ONERA fin are research geometries. The other cases use generated concept shapes. TET4 and TET10 use a homogeneous solid clamped in the central region. Poisson's ratio is 0.30. There are no internal spars or structural mass models here. The tags 24 and 32 change the discretization of the concept geometry and the aerodynamic loads. They cannot establish a structural mesh convergence rate. The two cases marked coupledT4 freeze the final RANS loads after TET4 feedback.

The y statistic is the sum of absolute differences divided by the sum of absolute external resultants over 18 cuts. The x and z cuts are excluded. Substantial discrepancies in raw shear remain on some coarse meshes, particularly the box wing. Small solver residuals or small changes with the integration rule alone do not validate local stress. Use the independent comparisons before drawing conclusions. This is an educational calculation with no certification or flight-safety use.

The reference cut selects a support-free open half-space. It includes every intersected component. Positive x points aft, y right and z up. Moments use a current centroid weighted by reference area. A six-point triangle rule integrates first Piola traction over the reference plane. Direct Cauchy traction on the mapped area is checked separately. The colored normal stress is the reference-area mean of a global Cauchy component. External forces come from a separately clipped surface. The nodal test compares equivalent loads with crossing-element forces at physical Lagrange nodes. The CSV includes all six components in SI. In the VTU, `section_id` uses the zero-based order in the case JSON.

### Reproduce locally

Run the following from either repository with its scientific extras installed. All geometry and CFD loads are already present. Choose a new name for the output ZIP. To compute a single case, add `--case fin` to the benchmark and verification commands. The packaging step requires all eleven.

```sh
python -m scripts.benchmark_airframes --fields /tmp/airframe-fields
python -m scripts.verify_airframes /tmp/airframe-fields
python -m scripts.package_airframes /tmp/airframe-fields /tmp/airframes-tet10.zip
```

Use a solved, supported TET4 result directly in Python. Substitute `aircraftplot` for `iaea` in the second repository. The sample assumes a valid cut relative to the clamps of the selected geometry.

```python
from iaea.creative.volume.quadratic import Reanalysis
from scripts.benchmark_airframes import problem

result, _ = problem("fin")
task = Reanalysis(result)
sol = task.solve()
plane = task.sections(sol).section("z", 13.0, side=1)
print(plane["external"], plane["fromPlane"], plane["nodeDifference"])
```

The four-node solution, both ten-node solutions and the four-point section triangles are provided together as a ParaView multiblock per case. The verifier reads each physical field, reconstructs conventional Lagrange gradients and stresses, integrates forces, checks the full restrictions of applied loads back to TET4, and sums the exported triangle forces and moments.
