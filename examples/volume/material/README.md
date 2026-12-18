# 有限ひずみ弾塑性と残留変形

[変位の履歴を比較](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=material) · [有限ひずみで解く](https://muratataturo.github.io/IAEA/?creative=box&lang=ja&show=volume&case=finite&plot=plastic) · [同じ荷重を微小ひずみで解く](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume&case=plastic&cycleLoad=4&plot=plastic)

ボックス翼の上面に左右差35%の荷重を8段階で加え、8段階で取り除きます。最大変位は各段階で最も動いた節点の値です。同じ節点の軌跡とは限りません。相当塑性ひずみ、体積比、反力、散逸量も確認してください。

|計算|最大荷重での最大変位|除荷後の最大変位|
|---|---:|---:|
|ボックス翼・有限ひずみ、4 g相当、8段階|1,246.50 mm|784.56 mm|
|ボックス翼・有限ひずみ、4 g相当、32段階|1,243.68 mm|781.67 mm|
|揚力胴体・有限ひずみ、SU2圧力、4段階|128.59 mm|1.189 mm|
|揚力胴体・微小ひずみ、SU2圧力、4段階|128.82 mm|1.184 mm|

- [cycles.csv](cycles.csv) は18件の結果です。各モデルについて、2、3、4、6 g相当の比較、4 gでの2、4、8、16、32分割の比較、揚力胴体の四面体計算が含まれます。8分割の4 gは共通です。荷重の単位 g は基準質量×9.80665 m/s²に対する倍率を表します。
- [history.csv](history.csv) の `run` は結果の行番号（見出しを除き1始まり）です。全360段階の平衡時の値を収録しました。微小ひずみでは行列式を評価しないため、履歴中のJは1を置いています。
- [points.json](points.json) は187の材料点試験における最大誤差です。SciPyの行列対数・指数、中央差分、重ね合わせた剛体回転、塑性体積保存を独立に確認します。応力・弾性エネルギー密度はヤング率で除した値です。
- ボックス翼は716個の中実HEX8、E = 0.2 GPa、ν = 0.3、初期降伏応力0.28 MPa、硬化係数0.02 GPaです。揚力胴体は[SU2の壁面圧力](../su2/loads.json)と46,945個のTET4を使い、E = 1.4 GPa、ν = 0.3、初期降伏応力2 MPa、硬化係数0.14 GPaです。どちらも降伏が見えるように選んだ仮想材料です。大変形での微小ひずみ解はモデルの限界を見るための比較です。
- `law=finiteJ2` は変形勾配を弾性・塑性成分に乗算分解します。等方材料、等方線形硬化、対数弾性ひずみの二次エネルギーを仮定します。積分点に逆塑性右Cauchy–Greenテンソルと累積相当塑性ひずみを保存し、平衡した荷重段階だけ履歴を確定します。`law=j2` は微小ひずみの加算分解です。構造は中実体です。外板を加えた場合も塑性は内部だけに作用します。
- 材料損傷、破断、亀裂、疲労、接触、塑性座屈の追跡や限界荷重評価には対応していません。圧力は基準壁面の固定荷重です。双方向のEuler連成は別の超弾性モデルです。例の数値で実機の耐荷重は評価できません。

## Reproduction

Run in the repository root with `python -m pip install -e '.[dev]'`. Replace `iaea` with `aircraftplot` in module paths for AircraftPlot.

```sh
python -m scripts.benchmark_material material-rerun
python -m iaea.creative.volume box --mode solid --grid 32 \
  --set law=finiteJ2 --set cycle=unload --set gLoad=4 --set biasPct=35 \
  --set youngGpa=0.2 --set yieldMpa=0.28 --set hardeningGpa=0.02 \
  --set steps=8 --save cycle.json --vtk residual --csv iterations.csv
d=examples/volume/su2
python -m iaea.creative.volume --read "$d/loads.json" --stl "$d/loads.stl" \
  --tetra "$d/loads.tet" --set pressureGrid=tet4 --set law=finiteJ2 \
  --set cycle=unload --set youngGpa=1.4 --set yieldMpa=2 \
  --set hardeningGpa=0.14 --set steps=4 --save body.json --vtk body
```

The finite-strain update uses trial elastic stretches from `bₑ = F Cₚ⁻¹ Fᵀ`. A radial return in principal Kirchhoff stress gives `Δp = max(0,q_trial − σ₀ − H p)/(3μ + H)`. Exponential reconstruction leaves plastic volume unchanged. The first Piola stress is `P = τ F⁻ᵀ`. The consistent spatial tangent includes the geometric contribution and the coincident-eigenvalue limit. The implementation stores `Cₚ⁻¹ − I` for accuracy close to an undeformed state. Under uniform local thermal stretch it uses the mechanically effective deformation gradient. Isotropic elastic membranes follow the core kinematics and do not yield.

The regression suite also checks a closed-form loading and unloading path, an elastic uniaxial patch in tension and compression, a pressure-loaded six-tetrahedron patch with and without an elastic membrane, and the full box-wing cycle. All results are illustrative.

The formulation draws on [Simo, 1992, multiplicative plasticity and return mapping](https://www.sciencedirect.com/science/article/pii/0045782592901232) and [finite strain plasticity using logarithmic strains](https://www.sciencedirect.com/science/article/pii/004578259290156E).
