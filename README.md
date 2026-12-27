# AircraftPlot

機体を3Dで組み立て、形状を変えながら性能・荷重・電池の条件を比較できます。

[**Creative Mode で機体を設計**](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja) · [3Dビューアを開く](https://muratataturo.github.io/AircraftPlot/?lang=ja) · [English studio](https://muratataturo.github.io/AircraftPlot/?lang=en) · [Python release](https://github.com/muratataturo/AircraftPlot/releases/latest)

[**Examples · Creative Modeで試してほしい5つの設計**](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja) · [設計ファイルと出典](examples/) · [English examples](https://muratataturo.github.io/AircraftPlot/examples/?lang=en)

[![翼胴一体機を3Dで編集して揚抗比を試算する画面](web/public/creative.jpg)](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja)

## 目的から選ぶ

| 試したいこと | 開く例 | 見るところ |
| --- | --- | --- |
| 流れと変形を見る | [翼胴一体機の全幅CFDとFEM](https://muratataturo.github.io/AircraftPlot/examples/?study=prisms&lang=ja&run=sa-bwb24) | 圧力、壁面せん断、変位 |
| メッシュの影響を確かめる | [箱翼の変位差](https://muratataturo.github.io/AircraftPlot/examples/?study=airframes&lang=ja&airframe=box24&axis=y&station=13&component=FzN&mesh=refined&view=difference) | 同じ荷重を保って構造だけ8分割 |
| 除荷後の変形を調べる | [弾塑性解析](https://muratataturo.github.io/AircraftPlot/examples/?study=cycle&lang=ja) | 永久変形、応力、載荷履歴 |
| 電池の配置を考える | [X-57を参考にした熱解析](https://muratataturo.github.io/AircraftPlot/examples/?study=placement&lang=ja&run=x57-24&pos=0&field=stress&gain=20) | 搭載位置、温度、熱応力 |
| 実測と比較する | [NASA CRM の風洞試験](https://muratataturo.github.io/AircraftPlot/examples/?study=pressure&lang=ja&tunnel=ntf&level=131&point=2&match=lift&eta=0.603) | 同じ揚力での翼面圧力 |

[**工学解析を開く**](https://muratataturo.github.io/AircraftPlot/?creative=evlift&lang=ja&show=engineering&module=battery&preset=evlift) · [4案の構造比較](https://muratataturo.github.io/AircraftPlot/?creative=box&show=engineering&module=structure&compare=table6&lang=ja) · [5機の解析手順](examples/engineering/) · [計算方法・Python API](ENGINEERING.md) · [全12,288案の工学解析ZIP](https://github.com/muratataturo/AircraftPlot/releases/download/v1.2.0/aircraft-engineering-1.2.0.zip)

[機体データ一覧](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=data) · [文献検索](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=papers) · [使い方と計算式](CREATIVE.md) · [全件の設計・試算](https://github.com/muratataturo/IAEA/releases/download/v1.1.0/aircraft-atlas-1.1.0.zip) · [全件の3Dモデル](https://github.com/muratataturo/AircraftPlot/releases/download/v1.1.0/aircraft-models-1.1.0.zip)

[翼胴一体機](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja)を回転しながら形状を確認し、[28種類の基本形状](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=layouts)や[太陽電池機](https://muratataturo.github.io/AircraftPlot/?creative=solar&lang=ja)を試せます。標準のビューアから「この寸法で自由設計」を押すと、対応する主要寸法を引き継ぎます。

公開諸元12,242件、研究例18件、基本形状28件を収録。資料の重複、派生型、試作・計画機を含みます。文献と研究例の索引は重複を除いて1,329件です。[解析に使った資料から該当する例を開く](https://muratataturo.github.io/AircraftPlot/?creative=box&show=papers&analyses=1&lang=ja)と、実測値との比較やモデルへの入力条件を確認できます。実機の完全な再現、製造、運航、安全判断には使えません。

[Creative Mode in English](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=en) supports parametric concept studies, comparison, and links between the two apps. See the [guide](CREATIVE.md#english-guide) and [data credits](aircraftplot/creative/data/SOURCES.md) for the scope of the models and the licenses of the individual tables.

<details>
<summary>全機のCFD・FEM、電動機、振動、風洞比較の詳細リンク</summary>

[**構造メッシュを細かくして変位分布を比べる**](https://muratataturo.github.io/AircraftPlot/examples/?study=airframes&airframe=box24&axis=y&station=13&component=FzN&lang=ja&mesh=refined&view=difference) · [8分割して解き直す](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume&case=sa-box24&plot=movement&order=10&mesh=refined) · [8条件・218断面の検証](examples/volume/prisms/refined/)

[**尾翼・主翼・胴体を切って荷重を調べる**](https://muratataturo.github.io/AircraftPlot/examples/?study=airframes&airframe=fin&axis=z&station=29&lang=ja) · [箱翼の10節点FEMを実行](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume&case=sa-box24&plot=movement&order=10) · [11条件・302断面の検証](examples/volume/prisms/airframes/)

[**翼の曲げを全幅の非線形FEMで比較**](https://muratataturo.github.io/AircraftPlot/examples/?study=quadratic&eta=0.502&side=right&order=10&lang=ja) · [荷重1.5倍で試す](https://muratataturo.github.io/AircraftPlot/examples/?study=quadratic&eta=0.502&side=right&order=10&load=1.5&young=110&rule=14&lang=ja) · [18断面の照合と再現手順](examples/volume/prisms/quadratic/)

[**NASAの2風洞と全幅3D CFDを比較**](https://muratataturo.github.io/AircraftPlot/examples/?study=pressure&tunnel=ntf&level=131&point=2&match=lift&eta=0.603&lang=ja) · [209測点から差が最大の場所を開く](https://muratataturo.github.io/AircraftPlot/examples/?study=pressure&tunnel=ames&level=131&point=2&match=lift&eta=0.502&tap=128&side=upper&lang=ja) · [圧力を積分して荷重を調べる](https://muratataturo.github.io/AircraftPlot/examples/?study=pressure&tunnel=ntf&level=131&point=2&match=lift&eta=0.502&tap=127&side=upper&strips=1&lang=ja) · [出典・再現手順](examples/volume/prisms/pressure/)

[**電池の配置と熱応力を比較**](https://muratataturo.github.io/AircraftPlot/examples/?study=placement&run=x57-24&pos=0&field=stress&gain=20&lang=ja) · [距離と搭載範囲を変えて解く](https://muratataturo.github.io/AircraftPlot/examples/?study=placement&run=long-24&mode=live&lang=ja) · [配置10条件の再現手順](examples/volume/placement/)

[**重さを支える迎角と外板応力を3格子で比較**](https://muratataturo.github.io/AircraftPlot/examples/?study=balance&run=box-32&field=membrane&gain=20&compare=1&lang=ja) · [電動機の変形](https://muratataturo.github.io/AircraftPlot/examples/?study=balance&run=evlift-32&field=movement&compare=1&lang=ja) · [条件を変えて再計算](examples/volume/balance/)

[**風洞の3D計測と翼の変形を比較**](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&lang=ja&s10=wind&chart=markers&trial=a10-v60&marker=26) · [実測の振動を再生](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&lang=ja&s10=motion) · [フラッターの開始点](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&lang=ja&s10=onset&flutter=4035) · [制約から桁を選ぶ](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&lang=ja&s10=design&bend=55&hz=4.3&stress=400&decay=1&spar=2.4) · [S10の再現手順](examples/s10/)

[**自分の設計を3D CFDから熱・非線形FEMまで解く**](https://muratataturo.github.io/AircraftPlot/examples/?study=wake&wake=live&cell=standard&n=8&lang=ja) · [機体の周囲を流れる空気を3Dで見る](https://muratataturo.github.io/AircraftPlot/examples/?study=wake&slice=three&air=1&station=0.5&x=0.35&y=0.35&lang=ja) · [論文との比較](https://muratataturo.github.io/AircraftPlot/examples/?study=wake&wake=profiles&lang=ja) · [設計例と計算法](examples/wake/)

[**13機のホバリングを公表値と比較**](https://muratataturo.github.io/AircraftPlot/examples/?study=rotor&lang=ja) · [3D熱解析で電池を再選定](https://muratataturo.github.io/AircraftPlot/examples/?study=rotor&design=w79963777&rotor=battery&cell=standard&lang=ja) · [入力・出典・再現手順](examples/rotor/)

[**板厚と質量を変えて主翼のフラッター境界を解く**](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=flutter) · [振動の増幅と減衰](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=flutter&wing=sweep&branch=2&point=134) · [全機の過渡応答と電池の配置](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=pulse) · [再現方法・Python](examples/volume/flutter/)

[**全幅の粘性流れと非線形FEMを重ねる**](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=prisms&run=sa-bwb24) · [風洞と等揚力で比較](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=lift) · [電池と機体の過渡熱](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=flightheat) · [12条件で電池を再選定](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=sizing&design=quad&sample=10) · [NASA X-57の飛行負荷](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=x57&run=soc20)

[**揚力を重量に合わせ、抗力から電池を選ぶ**](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=power) · [セルの発熱と機体応力](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=expansion&design=quad&step=141) · [巡航中の熱変形](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=expansion&design=evlift&step=225)

[**ブラウザで全機CFDと非線形FEMを連成する**](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=euler&body=fin) · [小さな格子で試す](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=euler&body=body) · [7条件と3解法の比較](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=euler)

[**全機3D解析を開く**](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=bwb&plot=pressure) · [SU2の圧力で四面体FEMを解く](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=su2&plot=stress) · [12,288案の結果](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume-data) · [NASA CRM 4例](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=crm85m&plot=mach) · [10件の実験](examples/volume/) · [数値解法と検証](VOLUME.md)

</details>

## 全機3D解析

[電池配置と振動・熱応力を比較](https://muratataturo.github.io/AircraftPlot/examples/?study=modes&site=pair&modeN=48&mode=2&lang=ja) · [自分の機体で固有振動を計算](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=engineering&module=structure&vibration=1&lang=ja) · [自由振動の仮定と検証](examples/volume/prisms/#modes) · [NASA X-57 の地上振動試験](https://muratataturo.github.io/AircraftPlot/examples/?study=gvt&gvt=pairs&test=11&lang=ja)

[全幅RANSと非線形FEMの手順](examples/volume/prisms/)では、公開された主翼・胴体の格子、尾翼・ナセル付き機体、翼胴一体型、箱翼などを扱います。[格子を変えた比較](https://muratataturo.github.io/AircraftPlot/examples/?study=levels&design=box&lang=ja)で形状の影響を、[発熱と除荷](https://muratataturo.github.io/AircraftPlot/examples/?study=wallheat&run=unload&lang=ja)で残留変位を確認できます。ブラウザで Euler 流れや構造、熱を計算し、粘性流れの新規計算は PC の SU2 8.6 で実行します。

[カタログの3D解析](https://muratataturo.github.io/AircraftPlot/?creative=evlift&lang=ja&show=volume-data&survey=ready)で、12,288 件の格子と 4,726 件の境界層格子の準備状況を確認し、対象を絞ってバッチ計算を開始できます。[粘性流れを解いたケース](examples/volume/prisms/comparison.csv)と[電池・構造の過渡熱計算77件](examples/volume/prisms/survey/time-checks.csv)は別に掲載しています。

[Full-span RANS, FEM and battery experiments](examples/volume/prisms/#english) · [NASA X-57 schedule](examples/engineering/x57/#english) · [RANS datasets](https://github.com/muratataturo/AircraftPlot/releases/tag/v1.8.0) · [Dynamics and wheels](https://github.com/muratataturo/AircraftPlot/releases/tag/v1.9.0)

[**全機の双方向連成を15条件で比較**](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=equilibrium&run=fin85p-pair) · [箱翼機で再計算](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=equilibrium&run=auto-box) · [手順と検算](examples/volume/equilibrium/) · [流体・構造の格子と連成結果](https://github.com/muratataturo/AircraftPlot/releases/download/v1.7.0/equilibrium.zip)

同じ機体で搭載物の位置を変え、空気力、慣性力、構造変形を反復できます。垂直尾翼付きの研究形状に厚さ2 mmの外板を追加し、仮定した総質量233 tのうち左右に5 tずつ配分した例では、初期圧力による最大変位は155.29 mm、流体格子を4回更新した後は142.80 mmでした。定常・非粘性の圧縮性流れと、超弾性の中実体に密着した膜を使う概念設計用モデルです。

[Compare two-way coupling with distributed mass](https://muratataturo.github.io/AircraftPlot/examples/?lang=en&study=equilibrium). Edit the restraint, payload, material or bonded skin after the first flow solve. A converged study transfers the new pressure and the matching structural settings to the 3D lab.

[**固定なしの全機で搭載位置を比較**](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=relief) · [全機の弾塑性と除荷](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=cycle) · [3Dで左右に5 tずつ配分](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=fin85p&lang=ja&plot=movement&fem=%7B%22steps%22%3A2%2C%22pressurePa%22%3A12000%2C%22support%22%3A%22inertia%22%2C%22inertiaKg%22%3A233000%2C%22skinThicknessMm%22%3A2%2C%22payloadKg%22%3A10000%2C%22payloadLayout%22%3A%22pair%22%2C%22payloadXPct%22%3A52%2C%22payloadYPct%22%3A48%2C%22payloadZPct%22%3A26%2C%22payloadRadiusPct%22%3A8%7D)

尾翼とナセルを含む全機の非線形FEMで、荷重の段階を選び、内部を切断して応力や相当塑性ひずみを調べられます。外力と慣性力を釣り合わせる「慣性リリーフ」と中央固定を選べます。[支持と質量の12条件](examples/volume/relief/)と[有限ひずみJ2の192段階](examples/volume/cycle/)には、VTKから独立に検算する手順があります。中実の研究形状に仮の材料と質量分布を与えた比較です。

[Compare free and clamped airframes](https://muratataturo.github.io/AircraftPlot/examples/?lang=en&study=relief) · [Inspect permanent deformation](https://muratataturo.github.io/AircraftPlot/examples/?lang=en&study=cycle) · [Download the full fields](https://github.com/muratataturo/AircraftPlot/releases/tag/v1.6.0)

[**この設計で全機CFDを試す**](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume&case=euler&body=design&grid=32) · [6機体で分割数の影響を比べる](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=paired) · [自作機・STLの手順と18件の照合](examples/volume/paired/) · [格子、連成履歴、VTK](https://github.com/muratataturo/AircraftPlot/releases/download/v1.5.0/paired-fields-1.5.0.zip)

編集した設計や手元のSTLから、流体と構造の四面体格子をブラウザ内で同時に生成できます。まず **全機3D → Euler 3D → この設計** を選び、24〜32分割で形状を点検します。格子の粗さで翼厚・抗力・変形が変わります。**格子を点検・保存** から3つの入力ファイルと検査結果を取得できます。

[Build both grids from an edited aircraft](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=en&show=volume&case=euler&body=design) or an imported STL, then couple the pressure to a finite-strain solid in the browser. [Check mesh sensitivity and repeat the experiments](examples/volume/paired/#english).

**Euler 3D** で機体と飛行条件を選び、**流れを計算** → **双方向連成を実行** → **連成後の変形と応力を見る** の順に操作します。全幅の機体を囲む流体格子と非線形FEMの壁面を更新し、残差・力・モーメントと変形の収束を調べられます。マッハ数・迎角・横滑り角・主流静圧・解法を変更して再計算できます。

- [大変形での降伏と除荷を比較](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=material) · [有限ひずみJ2弾塑性を実行](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume&case=finite&plot=plastic) · [18件と材料点試験](examples/volume/material/)
- [自作機やSTLを使う手順](examples/volume/euler/) · [4機体の格子を保存](https://muratataturo.github.io/AircraftPlot/examples/volume/euler-airframe.zip) · [21計算の流れ場と4機体の連成結果](https://github.com/muratataturo/AircraftPlot/releases/download/v1.4.0/euler-fields-1.4.0.zip)
- [SU2との照合](examples/volume/euler/su2.csv)は同じ格子での数値比較です。内蔵Eulerは非粘性・推力なし、構造は均質な中実体を仮定します。実機の強度や燃費の判断には使えません。

- [自分の設計でSU2と非線形FEMを連成](examples/volume/custom/) · [BWBの計算例](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=bwb35&plot=movement) · [設計入力・収束履歴・VTK](https://muratataturo.github.io/AircraftPlot/examples/volume/custom-airframe.zip)
- [流れと変形の反復を追う](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=elastic) · [連成後のマッハ数の断面](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=flex85&plot=mach) · [変位の3D表示](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=flex85&plot=movement) · [再現手順](examples/volume/elastic/)
- [NASA V15 の翼箱を開く](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=wingbox) · [RANS から荷重を受けたリブと桁](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=wingbox&load=viscous&field=component) · [翼箱の6解をダウンロード](https://muratataturo.github.io/AircraftPlot/examples/volume/wingbox-airframe.zip) · [シェルとはりをPythonで解く](examples/volume/wingbox/)

- [垂直尾翼を加えて横滑り +3° の変形を見る](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=fin85p&plot=movement) · [−3° の応力](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=fin85n&plot=stress) · [8条件の比較と反転試験](examples/volume/vertical/)。ONERAの垂直尾翼をNASA CRMに組み合わせた全幅のEuler計算です。尾翼の有無と横滑り角を変え、横力・ヨー・変位を比べられます。尾翼付きの構造格子は98,065四面体で、2要素に形状警告があります。
- [外板2 mmの応力を見る](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=fin85p&lang=ja&plot=membrane&fem=%7B%22pressurePa%22%3A500%2C%22youngGpa%22%3A0.7%2C%22skinThicknessMm%22%3A2%7D) · [厚さ7条件の質量・変位と検算](examples/volume/vertical/#skin)。中実の内部と外板に異なる材料を指定できます。外板には全面に密着した膜要素を使い、外板単独の曲げ剛性・座屈・はく離は扱いません。
- [風洞で測った翼のねじれと比較](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=tunnel) · [5条件と測定値・荷重の記録](examples/volume/tunnel/) · [WBTのSU2出力](https://github.com/muratataturo/AircraftPlot/releases/download/v1.4.0/su2-tunnel-1.4.0.zip)
- [主翼と胴体の壁面摩擦を見る](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=rans&plot=friction) · [マッハ数の断面](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=rans&plot=mach) · [RANSと風洞の比較](examples/volume/rans/)。SU2で粘性と乱流を含む対称半機の流れを解き、圧力と壁面せん断力を左右に展開します。圧力のみの場合と全幅の変形を比較できます。
- [新しいSU2計算の生出力と荷重データ](https://github.com/muratataturo/AircraftPlot/releases/download/v1.4.0/su2-research-1.4.0.zip) · [全幅Eulerの4例](https://muratataturo.github.io/AircraftPlot/examples/volume/vertical-airframe.zip) · [粘性流と構造の例](https://muratataturo.github.io/AircraftPlot/examples/volume/rans-airframe.zip)

[![NASA CRM の全幅モデルと計算した変形](web/public/crm.jpg)](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=crm85m&plot=mach)

[NASAの研究形状で遷音速の流れを開く](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=crm85m&plot=mach)と、マッハ数・圧力の断面と3D変形を調べられます。SU2で事前計算した4つの圧力分布から、ブラウザが91,474個の四面体で有限変形を解きます。構成を変えた12条件の風洞比較で、Eulerの抗力係数は実験値より約83〜104%高くなりました。[格子感度・風洞比較・再現手順](examples/volume/crm/)を確認してください。

[4例の計算結果とVTK](https://muratataturo.github.io/AircraftPlot/examples/volume/crm-airframe.zip) · [SU2の流体格子と生データ](https://github.com/muratataturo/AircraftPlot/releases/download/v1.3.0/su2-fitted-1.3.0.zip) · [全設計の低Re CFDと3D FEMの集計](https://github.com/muratataturo/AircraftPlot/releases/download/v1.4.0/aircraft-3d-1.4.0.zip)

[翼胴一体機](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=bwb&lang=ja&plot=pressure)では、圧力・流線・速度断面を確認し、格子分割や迎角を変えて、圧力で生じる変位と応力を比較できます。ほかにも[ボックス翼の除荷](https://muratataturo.github.io/AircraftPlot/?creative=box&show=volume&case=plastic&lang=ja)、[発熱による機体の変形](https://muratataturo.github.io/AircraftPlot/?creative=evlift&show=volume&case=heat&lang=ja)、[STLの読み込み](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=volume&case=stl&lang=ja)を試せます。

[![翼胴一体機の3次元流れ場、表面圧力と応力の計算画面](web/public/volume.jpg)](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=bwb&plot=pressure)

ブラウザとPythonは共通の計算コードを使います。低レイノルズ数の格子ボルツマン法、有限変形の超弾性、微小ひずみと有限ひずみのJ2塑性、定常熱伝導を扱います。構造は均質な中実体が基本で、四面体の表面には弾性膜を追加できます。SU2の例では外部で計算したEulerの圧力またはRANSの圧力と壁面摩擦を読み込み、構造を解き直します。形状・支持・格子に敏感な教育用の計算です。

垂直尾翼を含む全幅モデルは、同じ迎角・マッハ数で壁面を変形させて外部SU2の流れを解き直すと、最大変位が353.99 mmから322.77 mmになりました。[連成の全段階の入出力](https://github.com/muratataturo/AircraftPlot/releases/download/v1.4.0/su2-elastic-1.4.0.zip)があります。別の右半翼モデルでは、NASAの公開デッキに基づくシェルとはりで線形・幾何学的非線形の6解を比較できます。ページではこの翼箱の計算結果を表示し、Pythonで荷重、板厚や剛性を変えて再計算できます。

[Static aeroelasticity](https://muratataturo.github.io/AircraftPlot/examples/?lang=en&study=elastic) · [Look inside the V15 wingbox](https://muratataturo.github.io/AircraftPlot/examples/?lang=en&study=wingbox) · [3D FEM and CFD guide](VOLUME.md#english-guide) · [Download ten experiments with results, CSV and VTK](https://muratataturo.github.io/AircraftPlot/examples/volume/volume-examples.zip)

## 工学解析

Creative Mode の **解析** から、[熱解析と熱応力](https://muratataturo.github.io/AircraftPlot/?creative=solar&show=engineering&module=thermal&preset=solar&lang=ja)、[翼の構造解析](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=engineering&module=structure&preset=bwb&lang=ja)、[弾塑性と除荷](https://muratataturo.github.io/AircraftPlot/?creative=box&show=engineering&module=plasticity&preset=box&lang=ja)、[電池最適化と質量反復](https://muratataturo.github.io/AircraftPlot/?creative=evlift&show=engineering&module=battery&preset=evlift&lang=ja) を試せます。材料・熱・電池の初期値は仮定です。条件を固定して比較し、解析JSONと系列CSVを保存できます。

[![翼桁の変形と引張・圧縮の分布を3D表示する](web/public/engineering.jpg)](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=engineering&module=structure&preset=bwb&lang=ja)

[Engineering guide](ENGINEERING.md#english-guide) · [Download five worked studies and 600 wing variants](https://muratataturo.github.io/AircraftPlot/examples/engineering/engineering-examples.zip)

## 標準モード

機体の寸法や色を変えながら、3Dで形状を確認できます。ブラウザとPythonで同じCSVと機体モデルを使っています。

[![AircraftPlotで通常機の翼幅・後退角・上反角を調整する画面](web/public/preview.jpg)](https://muratataturo.github.io/AircraftPlot/)

## モデルを選ぶ

| モデル | 編集できる形状 | 元データ |
| --- | --- | --- |
| [A320 コンセプト](https://muratataturo.github.io/AircraftPlot/?lang=ja&model=a320) | 胴体長、翼幅、後退角、上反角、翼根弦長 | [a320.csv](AircraftData/a320.csv) |
| [分散ファン機の分解表示](https://muratataturo.github.io/AircraftPlot/?lang=ja&model=a320_dist&explode=1&dark=1) | 通常機と同じ5項目。分散ファンを個別表示 | [a320_dist.csv](AircraftData/a320_dist.csv) |
| [6ロータードローン](https://muratataturo.github.io/AircraftPlot/?lang=ja&model=drone&paint=orange) | 胴体長、アーム延長、ローター半径、取付高の差 | [drone.csv](AircraftData/drone.csv) |

- ドラッグで回転、ホイールまたはピンチで拡大縮小。Shift＋ドラッグ、右ドラッグ、または2本指で移動できます。
- キーボードはビューアにフォーカスして矢印キーで回転、＋と−で拡大縮小、Homeで初期位置に戻ります。
- ソリッド、ワイヤー、点群を切り替えられます。部品名を押すと表示・非表示が変わります。
- 共有リンクは機体、寸法、色、視点、部品の表示状態を再現します。書き出しは端末上で行います。

通常機と分散ファン機では [IAEA](https://muratataturo.github.io/IAEA/) に翼幅と台形近似の翼面積を渡して、定常水平飛行の必要推力を試算できます。翼面積は翼幅 ×（翼根弦長 ＋ 翼端弦長）÷ 2 です。推進系の形状や分散ファンの効果は計算に含まれません。

## Standard mode export

| Format | Browser | Python | Contents |
| --- | --- | --- | --- |
| GLB | ✓ | | Colored surface meshes grouped by component, Y up |
| OBJ | ✓ | ✓ | Triangles with named groups, Z up |
| CSV | ✓ | ✓ | Component, material, X, Y and Z vertex positions in metres |
| PNG | ✓ | ✓ | Browser viewport or transparent CPU-rendered Python image |
| SVG / PDF | | ✓ | Matplotlib figure |

The browser exports visible components in their current positions, including exploded offsets. Use the assembled view for nominal positions. CSV includes repeated vertices at seams. The native axes are X aft from the nose, Y across the span and Z up.

**These are illustrative concept surfaces.** The provided dimensions are examples and can differ from actual aircraft. Panels, windows, radii, winglets and nacelles are stylized. Open seams and intersections are possible. These meshes have no structural, aerodynamic or manufacturing validation.

Creative Mode also exports the current design as JSON, scenario comparisons as CSV and full models as GLB with `python -m aircraftplot.creative`. The [design guide](CREATIVE.md) covers shared inputs and reference data.

## Python 3.11+

```sh
python -m pip install "aircraftplot[rans] @ https://github.com/muratataturo/AircraftPlot/releases/download/v1.18.0/aircraftplot-1.18.0-py3-none-any.whl"
python -m aircraftplot.creative.volume bwb --mode coupled --grid 24 --vtk airframe
python -m aircraftplot.creative.volume.hybrid cruise --id evlift evlift.zip > power.json
python -m aircraftplot.creative.volume.hybrid transient evlift.zip flight --power power.json
python -m aircraftplot.creative.volume.hybrid.sizing battery-search --id w57163251 --sweep --limit 20
python -m aircraftplot.creative.engineering evlift --fixed-kg 2700 --save engineering.json --csv histories.csv
python -m aircraftplot.creative --find "Airbus A320"
python -m aircraftplot.creative bwb --glb wing.glb --save wing.json
python -m aircraftplot.creative --read wing.json --set span=80 --mesh resized.obj
python -m aircraftplot.creative new-sail --glb glider.glb
aircraftplot --cname a320
aircraftplot --cname a320_dist --span 38 --sweep 30 -o concept.obj
aircraftplot --cname drone --rotor 0.64 --component propeller -o rotors.csv
```

Core mesh generation requires NumPy. For snapshots, SVG, PDF and interactive Matplotlib, install the plot extra from a checkout with `python -m pip install '.[plot]'` or add `matplotlib>=3.8` and `pillow>=10` to the environment.

```sh
aircraftplot --cname a320 --view top -o plan.png
aircraftplot --cname drone --show
aircraftplot --cname AircraftData/a320.csv --component main_wing --component engine -o wing.obj
```

```python
from aircraftplot import build, load

jet = build("a320", length=36, span=34.1, sweep=25, dihedral=4, root=6.19)
print(jet.groups)
print(jet.points("engine").shape)
jet.select("main_wing", "engine").save("assembly.obj")

params = load("a320_dist").updated(dist_fan_settings="upper_mainwing")
build(params).save("distributed.csv")
```

Use a single-record CSV with the appropriate original header to try custom geometry. Angles are in degrees. The reader recognizes `lower_mainwing`, `upper_mainwing` and `upper_cabin`. Distributed configurations mirror `nfan` pods on each side except at the centreline. Drone `txs` and `angles` contain matching slash-separated lists. Every entry is mirrored.

## Development

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install '.[dev]'
python -m pytest
ruff check .
python -m build
cd web
npm ci --ignore-scripts
npm run build
npx playwright install chromium --only-shell
npm test
npm run dev
```

The Node.js 24 build runs [scripts/webdata.py](scripts/webdata.py) with Python. It packs each preset into indexed surfaces and per-coordinate vertex displacements. Angles become physical wingtip offsets before interpolation. Tests compare edited coordinates against fresh Python geometry. The viewer renders with Three.js and falls back to a software depth buffer if WebGL 2 is unavailable. The [workflow](.github/workflows/ci.yml) publishes `web/dist` only after the Python and browser suites pass on `master`.

The original `view.py`, `main_normal.py`, `main_dist_fan.py` and `main_drone.py` entry points in the checkout delegate to the new renderer. Component arrays now sample mesh vertices, so row counts and order differ. Earlier standalone plots are [archived examples](legacy/plots) with the [2020 tree](https://github.com/muratataturo/AircraftPlot/tree/79cf8e264797beddfd5d9cf9ddaf29526020b8d6) available for reference.

[Original code · MIT](LICENSE) · [Data terms](aircraftplot/creative/data/SOURCES.md) · [Report an issue](https://github.com/muratataturo/AircraftPlot/issues)
