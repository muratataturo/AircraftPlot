# Creative Mode

[IAEA で試す](https://muratataturo.github.io/IAEA/?creative=box&lang=ja) · [AircraftPlot で編集](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja) · [機体データ](https://muratataturo.github.io/IAEA/?creative=oa-a320&show=data&lang=ja) · [文献と研究例](https://muratataturo.github.io/IAEA/?creative=box&show=papers&lang=ja) · [English guide](#english-guide)

## Examples

[構造メッシュの影響を見る](https://muratataturo.github.io/IAEA/examples/?study=airframes&airframe=box24&axis=y&station=13&component=FzN&lang=ja&mesh=refined&view=difference) · [8分割で非線形FEMを実行](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=volume&case=sa-box24&plot=movement&order=10&mesh=refined) · [同一荷重での8条件](examples/volume/prisms/refined/) · [Structural refinement](examples/volume/prisms/refined/#english)

[機体11条件の断面を比較](https://muratataturo.github.io/IAEA/examples/?study=airframes&airframe=fin&axis=z&station=29&lang=ja) · [箱翼のせん断力](https://muratataturo.github.io/AircraftPlot/examples/?study=airframes&airframe=box24&axis=y&station=13&component=FzN&lang=ja) · [体積メッシュで10節点を試す](https://muratataturo.github.io/IAEA/?creative=box&lang=ja&show=volume&case=sa-box24&plot=movement&order=10) · [再現手順](examples/volume/prisms/airframes/) · [All 302 sections](examples/volume/prisms/airframes/#english)

[10節点四面体で全幅の曲げを解く](https://muratataturo.github.io/IAEA/examples/?study=quadratic&eta=0.502&side=right&order=10&lang=ja) · [固定領域の近くで断面力を照合](https://muratataturo.github.io/AircraftPlot/examples/?study=quadratic&eta=0.131&side=right&order=10&lang=ja) · [検証とPythonの手順](examples/volume/prisms/quadratic/) · [Full-span bending](examples/volume/prisms/quadratic/#english)

[NASAの風洞2施設と翼面圧力を比較](https://muratataturo.github.io/AircraftPlot/examples/?study=pressure&tunnel=ames&level=131&point=2&match=lift&eta=0.502&tap=128&side=upper&lang=ja) · [測点の間隔と圧力積分](https://muratataturo.github.io/IAEA/examples/?study=pressure&tunnel=ntf&level=131&point=2&match=lift&eta=0.502&tap=127&side=upper&strips=1&lang=ja) · [測点の出典と手順](examples/volume/prisms/pressure/) · [Pressure data](examples/volume/prisms/pressure/#english)

[電池を移して熱応力とピッチモーメントを調べる](https://muratataturo.github.io/IAEA/examples/?study=placement&run=x57-24&pos=0&field=stress&gain=20&lang=ja) · [電動垂直離着陸機の外板](https://muratataturo.github.io/AircraftPlot/examples/?study=placement&run=evlift-48&field=membrane&lang=ja) · [ブラウザで再計算](https://muratataturo.github.io/AircraftPlot/examples/?study=placement&run=long-24&mode=live&lang=ja) · [位置と姿勢の探索](examples/volume/placement/)

[ボックス翼の3格子を比較](https://muratataturo.github.io/IAEA/examples/?study=balance&run=box-32&field=membrane&gain=20&compare=1&lang=ja) · [電動機の変形](https://muratataturo.github.io/AircraftPlot/examples/?study=balance&run=evlift-32&field=movement&compare=1&lang=ja) · [自由支持の全機で迎角を探索する手順](examples/volume/balance/)

[風洞試験と翼の大変形を比較](https://muratataturo.github.io/IAEA/examples/?study=s10&s10=wind&chart=markers&lang=ja)し、[たわみ・応力・振動から桁厚を選ぶ](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&s10=design&bend=55&hz=4.3&stress=400&lang=ja)例を追加しました。「3モード」の減衰条件を切り替えて、最軽量の候補が変わる理由を確認できます。[S10の実験・計算・入力例](examples/s10/)には、迎角・動圧・板厚を指定してPythonで再計算する手順もあります。

[4軸機を編集](https://muratataturo.github.io/IAEA/?creative=w79963777&lang=ja)し、ローターの直径や機体の質量を変えて[後流と電池・構造を解く](https://muratataturo.github.io/AircraftPlot/examples/?study=wake&wake=live&cell=standard&n=8&lang=ja)ことができます。3D流線はドラッグと矢印キーで回転します。[計算の例と26件の入力](examples/wake/)に、電池が収まらない例と弾塑性の実験も用意しました。

[13機のホバリング比較](examples/rotor/)では、[IAEA](https://muratataturo.github.io/IAEA/examples/?study=rotor&lang=ja) と [AircraftPlot](https://muratataturo.github.io/AircraftPlot/examples/?study=rotor&lang=ja) のどちらからでも公表時間・推定誤差・ローター配置を確認できます。設計画面の「資料」は機種別のメーカー資料とプロペラ表にリンクします。元の12,288件の3D一括計算は旧版入力のままです。変更した13件の一括計算には注意書きと現在の機体へのリンクがあります。

[IAEA](https://muratataturo.github.io/IAEA/examples/?lang=ja) と [AircraftPlot](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja) のどちらでも、ボックス翼、翼胴一体機、eVTOL、太陽電池機、水素機を試せます。スライダーで条件を変えてから Creative Mode で開くと、元の案と比較できます。[初期案のJSONと資料](examples/)も用意しています。

## 全機3D解析

[翼胴一体型の全幅RANSとFEM](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=prisms&run=sa-bwb24) · [風洞と揚力を合わせる](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=lift) · [飛行中の熱と構造](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=flightheat) · [電池を12条件で選ぶ](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=sizing&design=quad&sample=10)

[電池配置と振動・熱応力を比較](https://muratataturo.github.io/AircraftPlot/examples/?study=modes&site=pair&modeN=48&mode=2&lang=ja) · [自分の機体で固有振動を計算](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=engineering&module=structure&vibration=1&lang=ja) · [NASA X-57 の地上振動試験](https://muratataturo.github.io/AircraftPlot/examples/?study=gvt&gvt=pairs&test=11&lang=ja)

[850 kgの電動機で抗力から電池まで計算](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=power) · [全機の熱変形を時刻ごとに追う](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=expansion&design=quad&step=141)

[全幅の粘性流れと熱の手順](examples/volume/prisms/) · [NASA X-57 の電力履歴と電池選定](examples/engineering/x57/) · [Full-span RANS and FEM](examples/volume/prisms/#english) · [NASA X-57 cases](examples/engineering/x57/#english)

[搭載位置と変形を変えて流れを解き直す](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=equilibrium&run=fin85p-pair) · [AircraftPlotで箱翼機を試す](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=equilibrium&run=auto-box)

同じ格子で初期の流れと連成後を比較できます。**流れを計算** の後に、中央固定か慣性リリーフを選び、必要に応じて外板、総質量と搭載位置を設定します。**双方向連成を実行** で表面圧力を更新し、収束後は **連成後の変形と応力を見る** で断面や節点力を調べられます。 [15条件と独立検算](examples/volume/equilibrium/)

[慣性リリーフと搭載位置を比較](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=relief) · [荷重と除荷で残る変形](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=cycle)

圧力を受けた左右の翼を82断面で比較し、全機の変形を確認できます。有限ひずみの弾塑性解析では、負荷と除荷の途中の状態を切り替え、内部断面の要素ごとの応力や塑性ひずみを表示できます。[搭載質量と支持の条件](examples/volume/relief/) · [荷重履歴と検算](examples/volume/cycle/)

[編集した設計を自動で格子分割](https://muratataturo.github.io/IAEA/?creative=box&show=volume&case=euler&body=design&grid=32&lang=ja)できます。全機3Dの **Euler 3D** でこの設計か、事前に読み込んだSTLを選びます。**流れを計算 → 双方向連成を実行** で、圧力と変位を反復します。[6機体の格子感度](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=paired)と[再現手順](examples/volume/paired/)も参照してください。

[NASA CRM の遷音速と変形](examples/volume/crm/) · [機体全体のCFDと変形](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=bwb&plot=pressure) · [SU2の圧力を四面体に転送](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=ja&show=volume&case=su2&plot=stress) · [全案の一覧](https://muratataturo.github.io/IAEA/?creative=box&lang=ja&show=volume-data) · [操作手順・数値解法・限界](VOLUME.md)

[全幅形状で流れと変形を繰り返す](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=elastic) · [NASA V15の翼箱を開く](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=wingbox) · [翼のねじれを風洞と比較](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=tunnel) · [横滑りでの垂直尾翼の効果](examples/volume/vertical/) · [主翼と胴体での壁面摩擦](examples/volume/rans/)

[Euler 3Dでマッハ数や迎角を指定して再計算](https://muratataturo.github.io/IAEA/?creative=bwb&lang=ja&show=volume&case=euler&body=fin) · [7条件の解法比較](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja&study=euler) · [大変形での降伏と除荷](https://muratataturo.github.io/IAEA/examples/?lang=ja&study=material)

各設計から低速CFDと立体FEMを起動できます。内蔵Euler 3Dは4種類の機体格子を用意し、[自作機の格子](examples/volume/euler/)も扱えます。変形した壁面で流れを更新する双方向連成もブラウザ内で実行します。外部SU2の研究例は機体形状と流れの条件を固定した別の計算です。設定を変える場合は[計算方法と再実行手順](VOLUME.md)で、どの荷重が固定されるかを確認してください。

## 工学解析

どの案でも「解析」を開き、飛行区間・熱・熱応力・構造・弾塑性・電池を調べられます。対象外のモデルには理由が表示されます。[手順とモジュールの計算式](ENGINEERING.md)、[5機の条件](examples/engineering/)、[テーパー比4通りの構造比較](https://muratataturo.github.io/IAEA/?creative=box&lang=ja&show=engineering&module=structure&compare=table6) を収録しています。

## 最初の実験

1. [ボックス翼で600案を生成](https://muratataturo.github.io/IAEA/?creative=box&show=explore&lang=ja)します。[Xuらの論文](https://doi.org/10.3390/aerospace13111060)の表6に合わせて、翼面積6通り、翼幅5通り、翼面荷重5通り、先細り比4通りを組み合わせています。総質量も翼面積と翼面荷重に応じて変わります。
2. [翼幅24.05 m以下、揚抗比15以上](https://muratataturo.github.io/IAEA/?creative=box&show=explore&cap=24.05&goal=15&lang=ja)で4案に絞れます。4案は先細り比だけが異なり、式11の構造質量は約3,022〜3,142 kg、簡易モデルの揚抗比は全て約15.12です。[揚抗比を14以上に緩める](https://muratataturo.github.io/IAEA/?creative=box&show=explore&cap=24.05&goal=14&lang=ja)と、88案の違いを比較できます。橙色の点は、翼構造がより軽く揚抗比も同等以上の案や、同じ質量で揚抗比が高い案が見当たらない候補です。同一の評価点は重なります。設計の成立性は別途検討が必要です。
3. 点とプレビューを選び「この案で編集」を押します。元の設計は空きがあれば比較用に残ります。「性能」で翼幅を動かし、「比較」で最大3つの基準案と並べます。飛行条件を揃えるチェックは比較表とそのCSVにのみ反映します。
4. 「3Dで編集」でAircraftPlotへ移ります。部品表示や分解、断面の位置関係を確認し、組み立て状態に戻してGLBを保存します。「IAEAで解析」で作業を戻せます。
5. 公開資料にない機体は[基本形状を選ぶ](https://muratataturo.github.io/AircraftPlot/?creative=new-jet&show=layouts&lang=ja)から始めます。機体名、寸法、飛行条件を更新し、「案を生成」の「発想」で別案を作れます。新しい形状では引き継ぐ値と初期化する値を確認してください。

## 資料と仮定を読み分ける

「資料」には原資料へのリンクと単位換算後の値を掲載しています。入力欄の色分けは資料値、仮定・換算、編集済みの3種類です。除外した項目のうち、数値の範囲や不整合を検出したものには理由を付けています。「研究例あり」を選ぶと数値や設計条件を確認した事例を探せます。文献索引の「基本形状から」は題名に基づく仮の形状です。数値は原著と照合して編集してください。

| 収録区分 | 件数 | 内容 |
| --- | ---: | --- |
| 翼・質量・巡航 | 3,904 | 翼幅、面積、総質量または最大離陸質量、巡航速度またはマッハ数 |
| 翼またはローターと質量 | 5,085 | 翼幅・面積と質量、またはローターの直径・枚数と質量 |
| 寸法あり | 2,612 | 分類に必要な一部の寸法、円板直径またはガス容積 |
| 一部のみ | 641 | 上記の条件を満たすには追加情報が必要 |
| 研究例 | 18 | 論文・大学の設計報告・研究機関の公開資料など17件から条件を選定 |
| 自由設計 | 28 | 独自の初期形状。数値は仮定 |

機体資料12,242件は、英語版Wikipedia由来11,286件（うち13件はDJI資料で更新）、FAST AEROBASE 468件、FAA 388件、HAW Hamburg 63件、OpenAP 37件です。同一機種の別資料・派生型、歴史的な機体、提案段階の機体を含みます。全世界の機種数を表す集計ではありません。個別機種ごとに翼型や胴体断面を測定したものではなく、形状の分類と欠測値の補完に誤りがあり得ます。

内蔵のCrossref書誌は2024年368件、2025年466件、2026年470件です。2026年12月18日に取得した1,304件に研究例の出典を重ね、同じURLをまとめると1,315件です。さらに[各解析で使った14件](https://muratataturo.github.io/IAEA/?creative=box&show=papers&analyses=1&lang=ja)を加えた1,329件を検索できます。「実測と比較」「計算条件の出典」「計算法の参考」を区別し、ボタンで該当する解析画面が開きます。査読状況や論文の質によるランキングは行いません。「追加検索」を押した場合だけ、検索語またはDOIで[Crossref](https://www.crossref.org/documentation/retrieve-metadata/rest-api/)に問い合わせます。題名検索は2024年以降の最大40件から候補を選びます。DOIでの照会は年代を問いません。オンライン検索結果はダイアログを閉じると消えます。自由設計に使ったDOIは設計と一緒に保存できます。

## 原資料と試算の照合

| 研究例 | 報告値 | 初期案での試算 | 注記 |
| --- | ---: | ---: | --- |
| [HEART](https://muratataturo.github.io/IAEA/?creative=heart&show=performance&lang=ja) | 16.9 km | 16.91 km | 高度1,000 mからの無風滑空。報告の揚力係数から速度を設定 |
| [FREYA](https://muratataturo.github.io/IAEA/?creative=freya&show=performance&lang=ja) | 揚抗比11.5 | 9.35 | 報告書の抗力内訳を維持。差を表示 |
| [UAM Quad](https://muratataturo.github.io/IAEA/?creative=evquad&show=performance&lang=ja) | 381 kW | 376.23 kW | 総合効率を含むホバー入力動力 |
| [UAM Lift + Cruise](https://muratataturo.github.io/IAEA/?creative=evlift&show=performance&lang=ja) | 932 kW | 942.00 kW | 同一研究の別構成。巡航分のエネルギーと分離 |
| [Aurora](https://muratataturo.github.io/IAEA/?creative=solar&show=performance&lang=ja) | 1.54 kWh | 1.537 kWh | 1日の太陽電池発電量。消費量の試算は原資料と異なる |

出典は[DLR設計課題のHEART報告書](https://www.dlr.de/en/careers-and-education/research-and-promotion/dlr-design-challenge/overview/2026-theme-x-design-the-demonstrator-of-the-future/tudarmstadt_heart_report-1.pdf/@@download/file)、[FREYA報告書](https://www.dlr.de/en/careers-and-education/research-and-promotion/dlr-design-challenge/overview/2026-theme-x-design-the-demonstrator-of-the-future/universitat-stuttgart_freya_report-1.pdf/@@download/file)、[Yanev & Staack](https://doi.org/10.3390/aerospace13070566)、[太陽電池機の研究](https://doi.org/10.1016/j.trpro.2026.01.034)です。BWBなどには報告値に合わせた初期設定があり、値の一致を独立した検証とみなすことはできません。

## 使える範囲

- 資料に総質量がなければ、最大離陸質量の85%と空虚・最大質量の中間値の大きい方を採用します。最大値もなければ空虚質量の1.25倍、さらに情報がなければ基本形状と全長を基に仮定します。研究例には個別設定があります。
- 翼面積が不明なら翼幅の2乗をアスペクト比で割ります。巡航速度がなければマッハ数と音速、または仮の揚力係数などから求めます。進入速度を巡航速度に代用しません。
- 定常水平飛行の概算はマッハ0.9以下、揚力係数2.5以下、アスペクト比0.35〜85の範囲に限ります。111案では初期状態の巡航計算を保留します。空欄は不明または対象外です。オートジャイロは円板荷重、飛行船は静浮力を表示します。
- ホバーでは独立した有効円板を仮定し、通常のヘリには1枚の有効円板を使います。蓄電池・燃料を含む総質量は「性能」で固定質量と使用可能な割合を設定して反復します。解が収束しても搭載可能とは限りません。
- 3D形状は概念図です。部品の重なりや開いた面を含みます。失速、造波抵抗、操縦安定性、構造強度、予備燃料、認証条件は評価していません。飛行計画、運航、製造、安全判断には使えません。

## 保存・共有・一括取得

保存先はこのブラウザのローカルストレージです。ブラウザのデータを消す前にJSONを書き出してください。共有URLには設計名、寸法、比較基準、表示設定、指定したDOIが含まれます。公開できる内容だけを共有してください。JSONの読み込み時には計算結果を再計算します。

- [設計・性能・書誌のZIP](https://github.com/muratataturo/IAEA/releases/download/v1.1.0/aircraft-atlas-1.1.0.zip) に全12,288案のJSON、一覧、試算CSV、文献CSVを収録。
- [3DモデルのZIP](https://github.com/muratataturo/AircraftPlot/releases/download/v1.1.0/aircraft-models-1.1.0.zip) に同じIDのGLBを収録。
- どちらも展開後に `index.html` を開くとオフラインで検索できます。Webアプリと原資料のリンクはオンラインで開きます。各リリースの `SHA256SUMS.txt` でファイルを確認できます。
- [資料別の出典とライセンス](https://github.com/muratataturo/IAEA/blob/v1.1.0/iaea/creative/data/SOURCES.md)を参照してください。表やモデルの再配布時には帰属と利用条件を引き継いでください。

## English guide

[IAEA](https://muratataturo.github.io/IAEA/?creative=box&lang=en) and [AircraftPlot](https://muratataturo.github.io/AircraftPlot/?creative=bwb&lang=en) use a common parametric surface generator, catalog, interchangeable design files and SI calculation kernel. IAEA emphasizes projections, model behavior and comparisons. AircraftPlot provides an orbit camera, component visibility, exploded views, and mesh and point exports. Both apps calculate in your browser.

### Try a design study

[Compare a flexible wing with wind-tunnel data](https://muratataturo.github.io/IAEA/examples/?study=s10&lang=en). Inspect measured 3D trajectories, local modes and the onset of oscillations. [Try a different spar](https://muratataturo.github.io/AircraftPlot/examples/?study=s10&s10=design&lang=en) or [solve a new load case in Python](examples/s10/#reproduce).

- Start with the [600 configurations](https://muratataturo.github.io/IAEA/?creative=box&show=explore&lang=en) from the grid in [Xu et al., Table 6](https://doi.org/10.3390/aerospace13111060). At [span ≤ 24.05 m and L/D ≥ 15](https://muratataturo.github.io/IAEA/?creative=box&show=explore&lang=en&cap=24.05&goal=15), four tapers remain. Each has 55 m² total area, a mass of 24,200 kg and an estimated L/D of 15.124. Taper changes the structural fit but does not affect this parabolic polar. Relax the L/D target to 14 for 88 candidate points.
- The frontier favors smaller horizontal values and the indicated direction on the vertical axis. Coincident points can share one marker. The generator CSV keeps every trial inside the numeric bounds, including unplotted candidates. It records targets, plotted and frontier flags, the seed and the inputs. The frontier is specific to those two criteria, simplified models and finite samples.
- Try [28 starting layouts](https://muratataturo.github.io/AircraftPlot/?creative=new-jet&show=layouts&lang=en). Compatible layouts can keep body dimensions, mass, altitude and paint. Wings can carry over span, area, speed and distance. Rotor systems can share diameter and time. Check the remaining defaults. Remix produces up to 72 seeded alternatives. A dimensional sweep uses 13 × 13 wing samples, five twist offsets with lifting line, or 25 disk or airship sizes.
- Pin up to three other designs, then open Compare. Matching the mission applies the current altitude, speed, distance and hover time only to the table and its own CSV. The shared link contains the current inputs, name, pins, optional inspiration DOI and view. Only share data you intend to disclose. Save uses this browser's local storage. Export JSON for a portable copy.
- The [catalog](https://muratataturo.github.io/IAEA/?creative=oa-a320&show=data&lang=en) contains 12,242 source records. Each source and variant stands alone. Historical and proposed aircraft and multiple records for related types are included. Only 3,904 records include span, area, a gross or maximum mass and an explicit cruise speed or Mach number. Even those records require assumptions. Layouts are estimated categories.
- The [research index](https://muratataturo.github.io/IAEA/?creative=heart&show=papers&lang=en) combines 1,304 Crossref entries from 2024–2026 with 17 sources for 18 exercises. Six links overlap. The [fourteen additional references for linked analyses](https://muratataturo.github.io/AircraftPlot/?creative=box&show=papers&analyses=1&lang=en) bring the index to 1,329 records. The action opens a specific numerical example. Each label indicates whether we used measurements, inputs or the method. Try searching for <code>Pazy</code> or <code>X-57</code>. Start concept uses a suggested theme and assumed dimensions. An explicit online lookup sends the entered terms or DOI to Crossref without the design URL. Title searches select from up to 40 recent results. A DOI can predate 2024. Unclassified DOI results use the conventional jet template. Check dates, status, units and methods in the originals.

### Python and reproducibility

Use Python 3.11+ and the wheel in either project release. The independent packages share the Creative Mode API. The examples below use the IAEA module. Replace `iaea.creative` with `aircraftplot.creative` in AircraftPlot.

```sh
python -m iaea.creative --find "Cessna 172"
python -m iaea.creative --papers "box wing"
python -m iaea.creative oa-a320 --save initial.json
python -m iaea.creative --read initial.json --set speed=211.5 --save modified.json
python -m iaea.creative box --explore table6 --batch trials.csv
python -m iaea.creative new-sail --set solver=line --explore ideas --seed 7 --batch gliders.csv
python -m iaea.creative evlift --balance 1550 --usable .8 --save sized.json
python -m iaea.creative --source openap --batch clean-polars.csv
python -m iaea.creative --batch records-and-studies.csv
python -m iaea.creative solar --glb solar.glb --save solar.json
```

```python
from iaea.creative import analyze, catalog, design, explore, grade, reference

record = catalog()["oa-a320"]
print(grade(record), reference(record))
print(round(analyze(design("oa-a320"))["ld"], 3))  # 18.403
candidates = []
for trial in explore(design("box"), "table6"):
    results = analyze(trial)
    if trial["span"] <= 24.05 and results.get("ld", 0) >= 15:
        candidates.append((trial["taper"], results["wingKg"]))
assert len(candidates) == 4
```

With AircraftPlot installed, use `python -m aircraftplot.creative --read modified.json --mesh modified.obj` or `from aircraftplot import concept` and `concept("bwb", span=80).save("wing.obj")`. GLB uses metres and Y up. OBJ and native mesh CSV use X aft, Y spanwise and Z up. The browser exports visible parts at their displayed positions. The Python models represent the assembled concept.

The single-design JSON schema is `aero-design/1`. Importers check the complete `design` object and recompute results. An unknown or incompatible catalog ID falls back to a matching template. The web importer accepts files up to 4 MiB. Optional `aero-study/1` overrides and duty segments travel with each study. See [Engineering](ENGINEERING.md#english-guide) for the modular analysis CLI and its separate batch export. The original Creative Mode CLI batch without a source includes the 12,242 source records and the 18 research examples. The downloadable archives also include all 28 starting layouts. Extract a ZIP and open `index.html` for offline lookup.

| Column family | Interpretation |
| --- | --- |
| `source_*` | Available observation, source model coefficient, locator or unit conversion |
| `omitted` | Selected discarded field/reason codes from the importer |
| `reported_*` | Target from the original exercise, including calibrated cases |
| `scenario_*` | Inputs after applying defaults, assumptions and edits |
| `estimate_*` | Results of the simplified equations, blank when unavailable |
| `regime` | Calculation type in the CLI and complete archives |

The source code and [source notes](scripts/sources/README.md) describe the dated snapshot. The original code is MIT. Keep the [collection-specific notices](https://github.com/muratataturo/IAEA/blob/v1.1.0/iaea/creative/data/SOURCES.md) and licenses with exports. From an IAEA checkout, run `python -m scripts.build_atlas out` to recreate both archives. The generated web modules derive from the Python files with PScript. Run the web build before the browser tests.

### Model scope

The educational estimates do not establish airworthiness, operational performance or design feasibility. The conceptual meshes can have open seams, self-intersections and simplified cross sections. Do not use these results for flight planning, operational or safety decisions, structural analysis or manufacturing.

| Model | Interpretation and bounds |
| --- | --- |
| Atmosphere | Dry US standard atmosphere with geopotential conversion, 0–20 km geometric altitude |
| Level flight | q = ρV²/2, AR = b²/S, CL = mg/(qS), CD = CD₀ + CL²/(π AR e), D = qS CD. No projection beyond Mach 0.9, CL 2.5 or AR outside 0.35–85. Stall and wave drag are omitted. 111 initial cases have no cruise projection |
| [OpenAP](https://openap.dev/drag_thrust.html) | The 37 clean polars preserve k at reference geometry by setting e = S/(π b² k), then keep e fixed on resizing |
| Optional lifting line | Nine odd Fourier modes for selected straight, tapered wings. Multiply the span efficiency by e. Mach ≤ 0.5, AR 4–40, absolute sweep ≤ 15°, CL ≤ 1.5. No body, strut or propeller coupling |
| Glide | Still-air distance is altitude × L/D. Wind, reserves, turns and flare are omitted |
| Box wing | [Xu et al. Eq. 11](https://doi.org/10.3390/aerospace13111060) only. Span 20.15–27.95 m, total area 55–67 m², loading 360–440 kg/m² and taper 0.45–0.60. Other structural assumptions are fixed |
| Hover | A = nπR² and shaft power = (mg)^(3/2) / (FM √(2ρA)). Ideal independent disks. No ground effect, interference or transition. Conventional helicopters use one effective disk. Autogyros report disk loading only |
| Buoyancy | Net gas lift in equivalent kg uses air and helium at equal temperature and pressure. Assumed volume is independent of rendered dimensions |
| Energy | Thrust power or hover shaft power divided by the selected efficiency. Battery pack Wh/kg, hydrogen 120 MJ/kg or liquid fuel 43 MJ/kg. No tank mass, climb, reserves or in-flight mass change. Daily solar yield uses covered area, cell efficiency and peak sun hours |
| Mass iteration | Fixed non-energy mass plus required storage divided by usable fraction. Default fixed mass is 68% of starting total for batteries or 85% otherwise. Default usable fractions are 80% or 100%. Check the returned state, trace and any reference mass exceedance. Convergence alone cannot prove feasibility |

Use SI units in files except angles in degrees, `km`, `range` and `glideKm` in kilometres, `minutes` in minutes, `sun` in hours, `pack` in Wh/kg and `load` in watts. The suffixes Kw, Kwh and Kn denote kW, kWh and kN. The browser may scale a display value. CSV drag is N and dynamic pressure is Pa. Wing and disk loadings are kg/m².
