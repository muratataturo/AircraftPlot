# 全機に圧力を加えてから取り除く

[6通りの履歴を比べる](https://muratataturo.github.io/IAEA/examples/?study=cycle&lang=ja) · [負荷の最後](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=fin85p&plot=plastic&fem=%7B%22law%22%3A%22finiteJ2%22%2C%22cycle%22%3A%22unload%22%2C%22steps%22%3A4%2C%22yieldMpa%22%3A20%2C%22hardeningGpa%22%3A1.5%7D&increment=4) · [除荷後を再計算](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=fin85p&plot=plastic&fem=%7B%22law%22%3A%22finiteJ2%22%2C%22cycle%22%3A%22unload%22%2C%22steps%22%3A4%2C%22yieldMpa%22%3A20%2C%22hardeningGpa%22%3A1.5%7D) · [VTK一式](https://github.com/muratataturo/IAEA/releases/download/v1.6.0/finite-j2.zip) · [English](#english)

[主翼、胴体、ナセル、パイロン、水平・垂直尾翼を含む合成形状](../vertical/README.md)で、荷重をゼロに戻しても残る変位を調べます。**材料は教育用の仮定です。** 弾塑性の効果を観察しやすいよう降伏応力を低く設定しました。実在機の変形、寿命、強度、許容荷重を表す値としては使えません。

1. 片道の段数を選び、図のスライダーを動かします。横軸は各段階で最大となる節点変位の大きさです。最大の節点は途中で変わることがあります。
2. 「塑性ひずみ」「変形」「応力」のいずれかを選びます。4 + 4 では計算が自動で始まります。大きいケースでは「計算を実行」を押します。
3. 結果の下で「最大荷重」と「除荷後」を切り替え、左右の翼の断面を比較します。変形倍率は共通、色の範囲は段階ごとです。ブラウザで保持する途中の場は追加64 MiBまでです。長い履歴では一部を省きます。選択中の段階と最大荷重を優先します。
4. 「内部断面の応力と変位」で「全機の最大値を通す」を押し、「選択部を拡大」を8倍にして応力の集中箇所を調べます。断面の白枠をクリックか要素スライダーで移し、要素履歴のスライダーで同じ場所の応力と塑性ひずみを追えます。破線は途中の場を省いた区間です。図心と断面積は変形前の選択領域に対する値です。拡大でCSV・VTKの出力範囲は変わりません。
5. 「表示段階 VTK」は節点変位と相当応力などが入った軽量版です。集計、通常のJSONとVTK、比較表は最終状態に対応します。全段階の応力テンソルや反力は以下のファイルで確認できます。

## 同じ圧力、格子、材料で分割数を変える

| 片道の分割数 | 最大荷重時 mm | 除荷後 mm | 最大相当塑性ひずみ % | 散逸 kJ | エネルギー収支の差 % |
|---:|---:|---:|---:|---:|---:|
| 4 | 619.258 | 209.314 | 0.22948 | 182.29 | −4.608 |
| 8 | 617.487 | 207.533 | 0.22881 | 180.58 | −1.175 |
| 12 | 616.415 | 206.457 | 0.22838 | 179.57 | −0.521 |
| 16 | 615.776 | 205.816 | 0.22815 | 178.97 | −0.288 |
| 24 | 615.074 | 205.112 | 0.22788 | 178.31 | −0.130 |
| 32 | 614.705 | 204.741 | 0.22777 | 177.97 | −0.074 |

[比較表](comparison.csv) · [収束した192段階](steps.csv) · [独立検算](checks.csv)

- 流体は [fin85p](../vertical/fin85p.json) のSU2 Euler解です。M = 0.85、α = 2.5°、β = +3°、動圧 51,245.12 Pa、343,828四面体。圧力から初期形状に作用する節点力を作り、全節点で同じ比率 λ を掛けます。λ は0から1まで増加し、同じ刻みで0に戻ります。変形に応じた圧力の更新、粘性、推力、自重、熱荷重は含みません。
- 構造は均質中実の98,065個のTET4、32,104節点です。x = 29.382 m、y = 0 mを中心に、xとyの距離がそれぞれ3.862 m以内の2,167節点を固定し、89,811自由度を解きます。メッシュ品質の注意点は[生成条件](../vertical/README.md)を参照してください。実機の桁、リブ、薄板や胴体の支持方法は再現していません。
- 材料は有限ひずみJ2で、E = 70 GPa、ν = 0.3、初期降伏応力20 MPa、等方硬化係数1.5 GPa、外板なし。変形勾配を乗算分解し、対数弾性ひずみとKirchhoff応力を用います。Newton反復で平衡に達した段階だけで塑性履歴を確定します。準静的な解析で、横軸やファイル番号は時間を表しません。
- 結果は荷重刻みへの感度を示します。最後の2条件で残留変位は約0.37 mm変わります。空間格子の収束や材料モデルの妥当性は確認できません。

## 独立検算

[検算コード](../../../scripts/verify_cycle.py)はVTKの初期座標と変位から、各要素の変形勾配を組み直します。NumPyの対称行列の固有値分解で試行弾性伸びを求め、前段階の塑性履歴をこのコード内で更新してCauchy応力と内力を再計算します。ソルバーの内部状態は読み込みません。192段階で応力場の相対L₂差は最大1.90×10⁻¹⁰、内力と外力・反力の差のL₂ノルムは最大荷重の節点力ノルムに対して7.20×10⁻⁷以下でした。同じ構成式と変位を使うため、独立した実験検証とは異なります。

外力仕事 W は各段階で節点荷重の前後平均と節点変位の増分の内積を積算した台形近似です。初期状態を無応力として、U は弾性エネルギーと等方硬化エネルギーの合計、D は初期降伏応力に累積相当塑性ひずみを掛けて基準体積で積分した散逸です。表の差は除荷後の 100 × (W − U − D) / (U + D) です。最大節点変位のグラフの面積からは求められません。

## 手元で再現する

リポジトリのルートで実行します。AircraftPlot では `iaea.creative` を `aircraftplot.creative` に読み替えます。出力先は新しいフォルダとファイルを指定します。6通りで約3 GiBの空き領域が必要です。

```sh
python -m pip install '.[volume]' 'numpy>=1.26' 'meshio>=5.3,<6'
d=examples/volume/vertical
for n in 4 8 12 16 24 32
do
  out=cycle-$n
  mkdir "$out" || exit 1
  python -m iaea.creative.volume --read "$d/fin85p.json" \
    --stl "$d/loads.stl" --tetra "$d/loads.tet" \
    --set law=finiteJ2 --set cycle=unload --set steps="$n" \
    --set yieldMpa=20 --set hardeningGpa=1.5 \
    --series "$out/increments" --sections "$out/cuts.csv" \
    --save "$out/equilibrium.json" --csv "$out/history.csv" --vtk "$out/solution" || exit 1
done
python -m scripts.benchmark_cycle study new-tables cycle-4 cycle-8 cycle-12 cycle-16 cycle-24 cycle-32
python -m scripts.verify_cycle cycle-4/increments replay.csv
python -m scripts.benchmark_cycle package full-cycle.zip cycle-4 cycle-8 cycle-12 cycle-16 cycle-24 cycle-32
```

[配布ZIP](https://github.com/muratataturo/AircraftPlot/releases/download/v1.6.0/finite-j2.zip)は入力、全条件の設定・反復履歴・断面、4段階と32段階での全72状態の3次元VTK、各ファイルのSHA-256を含みます。展開して `n4/increments/solid.vtk.series` または `n32/increments/solid.vtk.series` を [ParaView](https://docs.paraview.org/en/v6.2.1/UsersGuide/dataIngestion.html) で開きます。変形は Warp By Vector の `displacement_m`、応力はセルの `cauchy_MPa` を使います。展開した `n4/increments` も検算スクリプトの入力にできます。

## English

[Compare six loading histories](https://muratataturo.github.io/AircraftPlot/examples/?study=cycle&lang=en). The demonstration scales fixed inviscid surface loads through loading and unloading on a complete unpowered transport geometry. It uses a filled, centrally clamped solid with deliberately low yield stress and rate-independent finite-strain J2 plasticity. It cannot establish aircraft strength or predict the residual deformation of any real aircraft.

Use the section tool to magnify a cell, then follow the same element through retained steps with its local history slider. Dashed lines bridge omitted increments. The CSV contains only saved states.

The table gives increments per leg, peak displacement at full load and after removal, maximum accumulated equivalent plastic strain, dissipation, and the signed external work gap. External work uses nodal forces and displacements. Stored energy includes hardening. The work gap decreases from −4.61% to −0.074% between 4 and 32 increments per leg. This checks load discretization on one spatial mesh. An independent spectral reconstruction checks all 192 accepted states with NumPy and meshio. Reproduce the results with the commands above. For AircraftPlot substitute `aircraftplot.creative` for `iaea.creative`. The ParaView series uses quasi-static step indices, without physical time.
