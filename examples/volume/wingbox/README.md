# NASA CRM V15 翼箱をシェルとはりで解く

[翼箱を回転して見る](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=wingbox) · [RANSの荷重で部材を表示](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=wingbox&load=viscous&field=component) · [6解のVTK、節点CSVと報告書](https://muratataturo.github.io/IAEA/examples/volume/wingbox-airframe.zip) · [English](#english)

全機の中実体で見えなかった桁、リブ、外板、縦通材を[公開のV15右半翼](https://commonresearchmodel.larc.nasa.gov/fem-file/wingbox-fem-files/)で調べます。NASAの静荷重を加えると、線形での最大変位は4.0483 m、大回転を考慮すると3.8952 mです。前者に対して約3.78%小さくなります。荷重、材料、支持位置が異なる[全機の連成解](../elastic/)と単純に大きさを比べることはできません。

| 右半翼に掛けた荷重 | 変形 | 最大変位 mm | ひずみエネルギー J | 膜相当応力の最大 MPa | はり軸応力の最小～最大 MPa | 相対残差 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| GVW | 線形 | 4048.3238 | 655424.38 | 271.615 | -205.039 ～ 212.050 | 8.57e-09 |
| GVW | 大回転 | 3895.1600 | 619510.71 | 257.161 | -200.510 ～ 207.122 | 1.79e-08 |
| RANS圧力 | 線形 | 401.3615 | 7598.83 | 27.081 | -22.461 ～ 23.885 | 1.38e-09 |
| RANS圧力 | 大回転 | 401.1106 | 7593.99 | 27.070 | -22.462 ～ 23.874 | 1.14e-09 |
| RANS圧力＋摩擦 | 線形 | 401.5939 | 7609.42 | 27.093 | -22.469 ～ 23.905 | 1.4e-09 |
| RANS圧力＋摩擦 | 大回転 | 401.3033 | 7603.46 | 27.080 | -22.469 ～ 23.893 | 1.14e-09 |

## 画面の操作

- **外板**をオンにすると外側を覆い、オフにすると内部を見られます。**部材**を選ぶと部材ごとに色を表示します。ドラッグまたは矢印キーで回転し、拡大すると翼幅方向の位置を選べます。Homeキーで視点が戻ります。**原形**の白い線は荷重を加える前の外板の境界です。
- タップするか、要素番号を入力します。例として9524で外板、17018で桁、21724でリブ、1558172で縦通材を調べられます。色は表示のために照明で明暗を付けています。値を読む場合は選択した要素の数値を確認してください。
- 変位の色は各要素の節点変位の大きさの平均、目盛上端は元の構造節点での最大値です。変形倍率は図の形だけに作用します。シェルの膜相当応力、はりの軸応力の絶対値、各要素のエネルギーには対応する母集団の要素数による99パーセンタイルで色の上限を設けています。はりの色は圧縮と引張を区別します。ピーク値の表示と出力には上限を設けていません。
- 要素CSVは選んだ解のすべての要素です。シェルの軸応力欄とはりの膜相当応力欄は空欄です。各解のVTKには共通の座標・結合・要素ID・特性番号のほか、変位、回転、外力、支持反力、部材分類、ひずみエネルギーと応力を保存しています。VTKでは適用しない応力欄はゼロです。
- 表示用のVTKは取得時に長さとSHA-256を照合します。元データは `*.vtk.gz` と `*-nodes.csv.gz` です。節点CSVには元の構造節点のみを保存しました。解ごとの荷重、条件、変位、釣り合い、反復の収束履歴やSHA-256は[指定荷重](gvw.json)、[圧力と摩擦](viscous.json)、[圧力のみ](normal.json)で確認できます。

## モデルの仮定

1. [NASAの説明](https://commonresearchmodel.larc.nasa.gov/wp-content/uploads/sites/7/2014/02/CRM_wingboxFEM_description_1.pdf)と[元のZIP](https://commonresearchmodel.larc.nasa.gov/wp-content/uploads/sites/7/2014/01/CRM_V15wingbox_1_noHM.zip)を使用します。読み取り対象は `CRM_V15_wingbox_1.bdf` の元ファイル、SHA-256 `e5e99191830b2cf41e57aed886da1a51f69393c0cefaac1866d568a4cd7d8a13` に限定しました。任意のBDFを解釈する機能はありません。
2. 元の13,878点から、集中質量のためのRBE3依存点20点を除きます。今回の静解析ではそれらに外力・拘束がなく、重力・慣性もありません。残る13,858節点の並進・回転83,148自由度のうち、拘束は196節点の並進476自由度です。サブケース2の `SPC 2` と `LOAD 3` を読み、GVWの12,238本の力を与えます。合力は上向き1,111,066.03 Nです。元デッキはインチとlbfで、ソルバーはSI単位に変換します。
3. 21,349枚の4節点シェル、6枚の3節点シェル、14,134本の2節点はりを[pyfe3d](https://saullocastro.github.io/pyfe3d/corotational.html) 0.12.3のQuad4、Tria3R、BeamCで組み立てます。4,439本の偏心はりでは、端の剛なオフセットと節点回転を反映し、接線剛性にオフセットの二階微分も含めます。VTKに追加した8,878点ははり軸の表示用で、独立自由度を追加しません。
4. 局所材料は線形弾性です。Eは10⁷ psi、シェルはポアソン比0.31からせん断弾性係数を計算し、はりは3.8×10⁶ psiを使います。[PBARのせん断係数が空欄の場合](https://2025.help.altair.com/2025.1/hwcfdsolvers/altair_help/topics/solvers/os/pbar_bulk_r.htm)を近似するため、はりの横せん断剛性のみ10⁶倍し、ねじり剛性GJは変えません。
5. 非線形解では要素が回る座標系を使い、大きな回転と微小な局所変形を分けます。荷重方向は固定です。荷重増分ごとにNewton法で静的釣り合いを解き、対角スケーリングした疎行列をSuperLUで分解して反復補正します。自由度の不釣り合いノルムを外力ノルムで割った数値を10⁻⁶以下にし、合力とモーメントの残差も検査します。非線形の釣り合いは変形後の位置で確認します。
6. シェルは要素内の一様伸びとせん断に対する仮想仕事から面内合応力を求め、板厚で割った平均に平面応力のミーゼス式を適用します。はりは軸力を断面積で割ります。**曲げによる表裏の応力、横せん断応力、はりの曲げ・ねじり応力**を含まない表示です。これらの値で破損を判定できません。

## 粘性流の荷重を写す場合

[主翼・胴体の定常RANS](../rans/)の `L1` 格子、マッハ0.85、迎角2.791°、動圧2034.31 Paの結果を使います。DPW6由来の全幅表面へ積分した節点荷重のうち、右主翼の y ≥ 4 m の4326点が対象です。胴体、翼根の一部、左主翼は対象外です。1点ごとに近くの48節点に重みを付け、合力と合モーメントが保たれるように分配を補正します。

- 最寄りの構造節点までの距離は中央値0.287 m、最大2.997 mです。外側の空力面と内側の翼箱で位置と範囲が異なります。力が保存されても局所的な応力精度は保証されません。
- 圧力と摩擦を合わせた転送の合力誤差は8.44e-10 N、合モーメント誤差は6.141e-09 N·mです。どちらも成分ごとの最大絶対差です。構造を変形させても荷重を固定する片方向の試算です。風洞の計測条件・実寸翼の設計荷重・トリム釣り合いは区別してください。
- [数値感度の記録](checks.csv)では、元の静荷重を4分割から8分割にしたときの全節点での最大変位差が1.879e-09 mです。線形解の横せん断倍率を10⁶から10⁴にしたときは1.617e-07 mです。RANS荷重の分配先を48節点から24または96節点に変えたときの最大変位の変化はそれぞれ-0.0155%、0.02982%でした。各条件の最大変位どうしの差と、対応する各点のベクトル差の最大値は別の量です。

## 再計算する

GitHub Pagesは計算済みの解を表示します。再計算にはPython環境を使い、リポジトリ直下で実行します。AircraftPlotでは `iaea.creative` を `aircraftplot.creative` に置き換えます。出力には新規のフォルダーを指定します。SU2を再実行せずに保存済みの壁面荷重を使用できます。

```sh
python -m pip install ".[wingbox]"
curl -fsSL https://commonresearchmodel.larc.nasa.gov/wp-content/uploads/sites/7/2014/01/CRM_V15wingbox_1_noHM.zip -o V15.zip
python -m iaea.creative.volume.wingbox V15.zip gvw --steps 4
python -m iaea.creative.volume.wingbox V15.zip viscous --steps 2 --rans examples/volume/rans
python -m iaea.creative.volume.wingbox V15.zip normal --steps 2 --rans examples/volume/rans --pressure-only
```

- `--shell-a` はPSHELL 16～21、`--shell-b` は22～27の板厚倍率です。特性ごとの変更で、分類「外板」「桁」と一対一の対応ではありません。`--beam` ははり材料のEとGの倍率です。範囲はそれぞれ0.25～4。`--factor` は0より大きく1以下の荷重倍率で、`--linear-only` で線形解だけを出力できます。
- 元の公開例と異なる入力を設定した場合、負荷経路が不安定になったり反復が収束しない場合があります。塑性、損傷、座屈追跡、疲労、固有振動、空力弾性の相互作用をこの翼箱で求めていません。航空機の製造・運用・安全性の判断に使えません。

```sh
python -m iaea.creative.volume.wingbox V15.zip eight --steps 8
python -m iaea.creative.volume.wingbox V15.zip shear --shear 10000 --linear-only
for n in 24 96
do
  python -m iaea.creative.volume.wingbox V15.zip "support$n" --rans examples/volume/rans --neighbors "$n" --linear-only
done
python -m scripts.benchmark_wingbox gvw viscous normal eight shear support24 support96 --output study
```

## English

[Inspect the V15 wingbox](https://muratataturo.github.io/IAEA/examples/?lang=en&study=wingbox). The NASA V15 deck is a right semi-span with a prescribed static load. This independent calculation uses 21,355 shells, 14,134 beams and 13,858 active nodes. The 20 dependent mass grids carry no loads or restraints in this static case. Rigid offsets of 4,439 beams rotate with their nodes. The peak displacement drops from 4.0483 m for linear kinematics to 3.8952 m for large rotations and small local strains. Material response remains elastic. The stresses shown exclude bending, transverse shear and beam torsion.

Two other cases transfer pressure, or pressure plus tangential shear, from the outboard right wing of a separate symmetric wing–body RANS calculation. The outer surface and the internal structure have different extents. Resultants and moments are preserved. The checks table reports load-step, transverse shear and transfer support sensitivity. No coupled flow update is performed for the wingbox.

Drag or use the arrow keys to rotate. Select a member by clicking it or entering an element number such as 9524 or 1558172. P99 scales saturate the highest percentile of elements. The CSV and VTK downloads retain the original numerical values. The browser reads six precomputed solutions. The Python commands above reproduce them using the original NASA deck and the repository's wall loads. Use the two shell thickness factors and the beam modulus factor for independent sensitivity studies. This is a research exercise without buckling, yielding, dynamic or safety predictions.
